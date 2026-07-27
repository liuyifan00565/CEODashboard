/*
 * 更新时间: 2026-07-24 18:00:00 CST
 * 更新内容: 覆盖登录判定（多设备任一密钥、放行/要求/错误/锁定）与按设备管理核心
 *          （列表/添加/确认/删除/主开关）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkLoginLock,
  clearLoginThrottle,
  hashPassword,
  recordLoginFailure,
  resolveTotpChallenge,
} from './auth.js';
import {
  addTotpDevice,
  confirmTotpDevice,
  listTotpDevices,
  removeTotpDevice,
  setTotpEnabled,
} from './totpAuth.js';
import { encryptSecret } from './secretVault.js';
import { generateTotp, generateTotpSecret, matchTotpStep } from './totp.js';

// 通用模拟连接：按 SQL 关键字路由，execute 统一返回 [rows]/[result] 以配合 queryRows。
function makeConn({
  totpRow = null, confirmedDevices = [], deviceById = null,
  accountRow = null, insertId = 101, deleteAffected = 1, confirmedCount = null,
  throttleRow = null, existingSecrets = [],
} = {}) {
  const executed = [];
  const conn = {
    async end() {},
    async execute(sql, params = []) {
      const s = String(sql).trim();
      executed.push({ sql: s, params });
      if (/^SELECT[\s\S]*COUNT\(\*\)[\s\S]*FROM dim_user_totp_device/i.test(s)) {
        return [[{ n: confirmedCount != null ? confirmedCount : confirmedDevices.length }]];
      }
      if (/^SELECT[\s\S]*FROM dim_user_totp_device[\s\S]*confirmed_at IS NOT NULL/i.test(s)) return [confirmedDevices];
      if (/^SELECT label, secret FROM dim_user_totp_device/i.test(s)) return [existingSecrets];
      if (/^SELECT[\s\S]*FROM dim_user_totp_device[\s\S]*id = \?/i.test(s)) return [deviceById ? [deviceById] : []];
      if (/^SELECT[\s\S]*FROM auth_login_throttle/i.test(s)) return [throttleRow ? [throttleRow] : []];
      if (/^SELECT[\s\S]*FROM dim_user_totp\b/i.test(s)) return [totpRow ? [totpRow] : []];
      if (/^SELECT[\s\S]*FROM dim_user\b/i.test(s)) return [accountRow ? [accountRow] : []];
      if (/^INSERT INTO dim_user_totp_device/i.test(s)) return [{ insertId }];
      if (/^DELETE FROM dim_user_totp_device/i.test(s)) return [{ affectedRows: deleteAffected }];
      return [[]];
    },
  };
  return { conn, executed };
}

const USER_ROW = { user_id: 7 };
const USER = { id: 7, username: 'admin' };

test('resolveTotpChallenge passes when the master switch is off', async () => {
  const { conn } = makeConn({ totpRow: { is_enabled: 0 } });
  assert.deepEqual(await resolveTotpChallenge(conn, USER_ROW, '000000'), { status: 'passed' });
});

test('resolveTotpChallenge passes when enabled but no confirmed devices exist', async () => {
  const { conn } = makeConn({ totpRow: { is_enabled: 1, failed_attempts: 0, locked_until: null }, confirmedDevices: [] });
  assert.deepEqual(await resolveTotpChallenge(conn, USER_ROW, '000000'), { status: 'passed' });
});

test('resolveTotpChallenge requires a token when enabled with devices and none supplied', async () => {
  const { conn } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 0, locked_until: null },
    confirmedDevices: [{ id: 1, secret: generateTotpSecret() }],
  });
  assert.deepEqual(await resolveTotpChallenge(conn, USER_ROW, ''), { status: 'required' });
});

test('resolveTotpChallenge accepts a code from any bound device and stamps last_used', async () => {
  const secretA = generateTotpSecret();
  const secretB = generateTotpSecret();
  const { conn, executed } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 2, locked_until: null },
    confirmedDevices: [{ id: 11, secret: secretA }, { id: 22, secret: secretB }],
  });
  const now = Date.now();
  const token = generateTotp(secretB, { now });
  assert.deepEqual(await resolveTotpChallenge(conn, USER_ROW, token), { status: 'passed' });
  const stamp = executed.find((e) => /UPDATE dim_user_totp_device SET last_used_at/i.test(e.sql));
  assert.equal(stamp.params[0], matchTotpStep(secretB, token, { now }), 'stores the matched time-step');
  assert.equal(stamp.params[1], 22, 'the matching device is stamped');
  assert.ok(executed.some((e) => /UPDATE dim_user_totp SET failed_attempts = 0/i.test(e.sql)));
});

test('resolveTotpChallenge rejects a replayed code (step not newer than last_used_step)', async () => {
  const secret = generateTotpSecret();
  const now = Date.now();
  const usedStep = matchTotpStep(secret, generateTotp(secret, { now }), { now });
  const { conn } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 0, locked_until: null },
    confirmedDevices: [{ id: 11, secret, last_used_step: usedStep }],
  });
  // 同一时间步的口令已被使用，重放应判为无效。
  assert.equal((await resolveTotpChallenge(conn, USER_ROW, generateTotp(secret, { now }))).status, 'invalid');
});

test('resolveTotpChallenge rejects a wrong code and increments attempts', async () => {
  const { conn, executed } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 1, locked_until: null },
    confirmedDevices: [{ id: 11, secret: generateTotpSecret() }],
  });
  assert.deepEqual(await resolveTotpChallenge(conn, USER_ROW, '000000'), { status: 'invalid' });
  const update = executed.find((e) => /UPDATE dim_user_totp SET failed_attempts = \?/i.test(e.sql));
  assert.equal(update.params[0], 2);
});

test('resolveTotpChallenge locks after the 5th consecutive failure', async () => {
  const { conn } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 4, locked_until: null },
    confirmedDevices: [{ id: 11, secret: generateTotpSecret() }],
  });
  const result = await resolveTotpChallenge(conn, USER_ROW, '000000');
  assert.equal(result.status, 'locked');
  assert.ok(result.retryAfterSeconds > 0);
});

test('resolveTotpChallenge reports locked without a write while lock is active', async () => {
  const { conn, executed } = makeConn({
    totpRow: { is_enabled: 1, failed_attempts: 0, locked_until: new Date(Date.now() + 60 * 1000) },
    confirmedDevices: [{ id: 11, secret: generateTotpSecret() }],
  });
  assert.equal((await resolveTotpChallenge(conn, USER_ROW, '000000')).status, 'locked');
  assert.equal(executed.filter((e) => /^UPDATE/i.test(e.sql)).length, 0);
});

test('listTotpDevices returns the master switch and confirmed devices', async () => {
  const { conn } = makeConn({
    totpRow: { is_enabled: 1 },
    confirmedDevices: [{ id: 3, label: 'CEO 手机', created_at: 'T1', last_used_at: 'T2' }],
  });
  const result = await listTotpDevices(conn, USER);
  assert.equal(result.enabled, true);
  assert.deepEqual(result.devices, [{ id: 3, label: 'CEO 手机', createdAt: 'T1', lastUsedAt: 'T2' }]);
});

test('addTotpDevice requires a non-empty label', async () => {
  const { conn } = makeConn({});
  await assert.rejects(() => addTotpDevice(conn, USER, '   '), /设备名称/);
});

test('addTotpDevice rejects a duplicate name up front, ignoring case and padding', async () => {
  const { conn } = makeConn({ existingSecrets: [{ label: 'CEO 手机', secret: encryptSecret(generateTotpSecret()) }] });
  await assert.rejects(() => addTotpDevice(conn, USER, 'CEO 手机'), /名称已存在/);
  await assert.rejects(() => addTotpDevice(conn, USER, '  ceo 手机 '), /名称已存在/);
});

test('addTotpDevice issues a ticket and QR without writing anything to the database', async () => {
  const { conn, executed } = makeConn({});
  const result = await addTotpDevice(conn, USER, 'CEO 手机');
  assert.match(result.secret, /^[A-Z2-7]+$/);
  assert.match(result.qrDataUrl, /^data:image\/png;base64,/);
  // 票据是加密的不透明串，且不含明文密钥。
  assert.match(result.ticket, /^v1:/);
  assert.equal(result.ticket.includes(result.secret), false);
  assert.equal(result.deviceId, undefined, 'no row id — nothing was persisted');
  assert.equal(executed.filter((e) => /^INSERT/i.test(e.sql)).length, 0);
});

test('confirmTotpDevice rejects a tampered or foreign ticket', async () => {
  const { conn } = makeConn({});
  await assert.rejects(() => confirmTotpDevice(conn, USER, 'not-a-ticket', '000000'), /已失效/);
  // 别的用户签发的票据不能被当前用户使用。
  const otherTicket = (await addTotpDevice(conn, { id: 999, username: 'other' }, '别人的手机')).ticket;
  await assert.rejects(() => confirmTotpDevice(conn, USER, otherTicket, '000000'), /已失效/);
});

test('confirmTotpDevice rejects an expired ticket', async () => {
  const { conn } = makeConn({});
  const expired = encryptSecret(JSON.stringify({ u: USER.id, l: '过期设备', s: generateTotpSecret(), e: Date.now() - 1000 }));
  await assert.rejects(() => confirmTotpDevice(conn, USER, expired, '000000'), /超时/);
});

test('confirmTotpDevice rejects a wrong code and still writes nothing', async () => {
  const { conn, executed } = makeConn({});
  const { ticket } = await addTotpDevice(conn, USER, 'CEO 手机');
  await assert.rejects(() => confirmTotpDevice(conn, USER, ticket, '000000'), /验证码错误/);
  assert.equal(executed.filter((e) => /INSERT INTO dim_user_totp_device/i.test(e.sql)).length, 0);
});

test('confirmTotpDevice re-checks the name at write time (added elsewhere meanwhile)', async () => {
  const draftConn = makeConn({});
  const { ticket, secret } = await addTotpDevice(draftConn.conn, USER, 'CEO 手机');
  // 起草时还没有同名设备，确认时已经有了。
  const { conn, executed } = makeConn({ existingSecrets: [{ label: 'CEO 手机', secret: encryptSecret(generateTotpSecret()) }] });
  const token = generateTotp(secret, { now: Date.now() });
  await assert.rejects(() => confirmTotpDevice(conn, USER, ticket, token), /名称已存在/);
  assert.equal(executed.filter((e) => /INSERT INTO dim_user_totp_device/i.test(e.sql)).length, 0);
});

test('confirmTotpDevice persists a confirmed device (encrypted) and turns on the master switch', async () => {
  const { conn, executed } = makeConn({ insertId: 55 });
  const { ticket, secret } = await addTotpDevice(conn, USER, 'CEO 手机');
  const token = generateTotp(secret, { now: Date.now() });
  assert.deepEqual(await confirmTotpDevice(conn, USER, ticket, token), { ok: true });
  const insert = executed.find((e) => /^INSERT INTO dim_user_totp_device/i.test(e.sql));
  assert.match(insert.sql, /confirmed_at\) VALUES \(\?, \?, \?, NOW\(\)\)/, 'inserted already-confirmed');
  assert.equal(insert.params[1], 'CEO 手机');
  assert.match(insert.params[2], /^v1:/, 'the stored secret is encrypted');
  assert.notEqual(insert.params[2], secret);
  assert.ok(executed.some((e) => /INSERT INTO dim_user_totp\b/i.test(e.sql)), 'master switch upsert to enabled');
});

test('confirmTotpDevice refuses to bind the same secret twice (ticket replay)', async () => {
  const draftConn = makeConn({});
  const { ticket, secret } = await addTotpDevice(draftConn.conn, USER, 'CEO 手机');
  // 该密钥已在库中（名称不同，只有密钥重复）：重复提交同一票据不得再插入一行，
  // 否则两行共用密钥，删除其一无法真正吊销。
  const { conn, executed } = makeConn({ existingSecrets: [{ label: '另一台', secret: encryptSecret(secret) }] });
  const token = generateTotp(secret, { now: Date.now() });
  await assert.rejects(() => confirmTotpDevice(conn, USER, ticket, token), /已绑定/);
  assert.equal(executed.filter((e) => /INSERT INTO dim_user_totp_device/i.test(e.sql)).length, 0);
});

test('removeTotpDevice rejects an unknown device', async () => {
  const { conn } = makeConn({ deleteAffected: 0 });
  await assert.rejects(() => removeTotpDevice(conn, USER, 999), /设备不存在/);
});

test('removeTotpDevice deletes and turns off the master switch when the last device goes', async () => {
  const { conn, executed } = makeConn({ deleteAffected: 1, confirmedCount: 0 });
  assert.deepEqual(await removeTotpDevice(conn, USER, 5), { ok: true });
  assert.ok(executed.some((e) => /DELETE FROM dim_user_totp_device/i.test(e.sql)));
  assert.ok(executed.some((e) => /UPDATE dim_user_totp SET is_enabled = 0/i.test(e.sql)));
});

test('removeTotpDevice keeps the switch on while other devices remain', async () => {
  const { conn, executed } = makeConn({ deleteAffected: 1, confirmedCount: 2 });
  await removeTotpDevice(conn, USER, 5);
  assert.equal(executed.filter((e) => /UPDATE dim_user_totp SET is_enabled = 0/i.test(e.sql)).length, 0);
});

test('setTotpEnabled(true) refuses when there is no confirmed device', async () => {
  const { conn } = makeConn({ confirmedCount: 0 });
  await assert.rejects(() => setTotpEnabled(conn, USER, true), /至少一台设备/);
});

test('setTotpEnabled(false) requires the correct current password', async () => {
  const accountRow = { password_hash: await hashPassword('right-password') };
  const { conn } = makeConn({ accountRow });
  await assert.rejects(() => setTotpEnabled(conn, USER, false, 'wrong'), /当前密码错误/);
  const { conn: conn2, executed } = makeConn({ accountRow });
  assert.deepEqual(await setTotpEnabled(conn2, USER, false, 'right-password'), { ok: true });
  assert.ok(executed.some((e) => /UPDATE dim_user_totp SET is_enabled = 0/i.test(e.sql)));
});

test('checkLoginLock reports an active lock with a positive retry window', async () => {
  const locked = makeConn({ throttleRow: { locked_until: new Date(Date.now() + 60 * 1000) } });
  const result = await checkLoginLock(locked.conn, 'admin');
  assert.equal(result.locked, true);
  assert.ok(result.retryAfterSeconds > 0 && result.retryAfterSeconds <= 60);
  const clear = makeConn({ throttleRow: null });
  assert.deepEqual(await checkLoginLock(clear.conn, 'admin'), { locked: false });
});

test('recordLoginFailure counts up and locks on the 10th failure', async () => {
  const notYet = makeConn({ throttleRow: { failed_attempts: 3 } });
  const r1 = await recordLoginFailure(notYet.conn, 'admin');
  assert.equal(r1.locked, false);
  const upsert1 = notYet.executed.find((e) => /INSERT INTO auth_login_throttle/i.test(e.sql));
  assert.equal(upsert1.params[1], 4, 'attempts go from 3 to 4');
  assert.equal(upsert1.params[2], null, 'not locked yet');

  const atLimit = makeConn({ throttleRow: { failed_attempts: 9 } });
  const r2 = await recordLoginFailure(atLimit.conn, 'admin');
  assert.equal(r2.locked, true);
  assert.ok(r2.retryAfterSeconds > 0);
  const upsert2 = atLimit.executed.find((e) => /INSERT INTO auth_login_throttle/i.test(e.sql));
  assert.equal(upsert2.params[1], 0, 'counter resets when locking');
  assert.ok(upsert2.params[2] instanceof Date, 'locked_until is set');
});

test('clearLoginThrottle removes the row', async () => {
  const { conn, executed } = makeConn({});
  await clearLoginThrottle(conn, 'admin');
  assert.ok(executed.some((e) => /DELETE FROM auth_login_throttle/i.test(e.sql)));
});
