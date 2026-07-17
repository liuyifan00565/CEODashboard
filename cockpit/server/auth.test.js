import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hashPassword,
  verifyPassword,
  parseCookies,
  createSession,
  getSessionUser,
  deleteSession,
  hasMaintenanceAccess,
  getAutoLoginProfile,
  shouldSkipAutoLogin,
  ensureAutoLoginUser,
  requireAuth,
  requireMaintenanceAccess,
} from './auth.js';

function makeConn({ userRow, sessionExpired = false } = {}) {
  const execs = [];
  const conn = {
    async end() {},
    async execute(sql, params = []) {
      const normalized = String(sql).trim();
      if (/^INSERT INTO user_session/i.test(normalized)) {
        execs.push({ sql: normalized, params });
        return [{}];
      }
      if (/^SELECT[\s\S]*FROM user_session/i.test(normalized)) {
        if (!userRow || sessionExpired) return [[]];
        return [[{ ...userRow }]];
      }
      if (/^DELETE FROM user_session/i.test(normalized)) {
        execs.push({ sql: normalized, params });
        return [{ affectedRows: 1 }];
      }
      return [[]];
    },
  };
  return { conn, execs };
}

function makeResponse() {
  return {
    statusCode: null,
    payload: null,
    writeHead(statusCode) { this.statusCode = statusCode; },
    end(body) { this.payload = body ? JSON.parse(body) : null; },
  };
}

test('hashPassword produces a salted hash that verifyPassword accepts, and rejects wrong passwords', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.match(hash, /^[0-9a-f]{32}:[0-9a-f]+$/);
  assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await verifyPassword('wrong password', hash), false);
});

test('hashPassword salts each call differently even for the same password', async () => {
  const first = await hashPassword('same-password');
  const second = await hashPassword('same-password');
  assert.notEqual(first, second);
});

test('verifyPassword rejects malformed stored hashes instead of throwing', async () => {
  assert.equal(await verifyPassword('anything', ''), false);
  assert.equal(await verifyPassword('anything', 'not-a-valid-hash'), false);
});

test('parseCookies reads the session cookie out of a raw Cookie header', () => {
  const cookies = parseCookies({ headers: { cookie: 'foo=bar; ceo_session=abc123; baz=qux' } });
  assert.equal(cookies.get('ceo_session'), 'abc123');
  assert.equal(cookies.get('foo'), 'bar');
});

test('parseCookies returns an empty map when there is no Cookie header', () => {
  const cookies = parseCookies({ headers: {} });
  assert.equal(cookies.size, 0);
});

test('createSession inserts a session row and returns a token usable by getSessionUser', async () => {
  const { conn, execs } = makeConn({
    userRow: { user_id: 1, username: 'ceo', display_name: 'CEO', role: 'admin', can_access_maintenance: 1, is_enabled: 1 },
  });
  const token = await createSession(conn, 1);
  assert.equal(typeof token, 'string');
  assert.equal(token.length, 64);
  assert.equal(execs.length, 1);
  assert.match(execs[0].sql, /INSERT INTO user_session/);

  const user = await getSessionUser(conn, token);
  assert.deepEqual(user, {
    id: 1,
    username: 'ceo',
    displayName: 'CEO',
    role: 'admin',
    permissions: { canAccessMaintenance: true },
  });
});

test('getSessionUser maps the lyf role maintenance permission to false', async () => {
  const { conn } = makeConn({
    userRow: { user_id: 3, username: 'lyf', display_name: 'lyf', role: 'lyf', can_access_maintenance: 0, is_enabled: 1 },
  });

  const user = await getSessionUser(conn, 'token');

  assert.deepEqual(user, {
    id: 3,
    username: 'lyf',
    displayName: 'lyf',
    role: 'lyf',
    permissions: { canAccessMaintenance: false },
  });
  assert.equal(hasMaintenanceAccess(user), false);
});

test('hasMaintenanceAccess defaults legacy users to allowed', () => {
  assert.equal(hasMaintenanceAccess({ role: 'admin' }), true);
  assert.equal(hasMaintenanceAccess({ permissions: { canAccessMaintenance: true } }), true);
  assert.equal(hasMaintenanceAccess({ permissions: { canAccessMaintenance: false } }), false);
});

test('default auto login profile is a maintenance-enabled admin account', () => {
  assert.deepEqual(getAutoLoginProfile({}), {
    username: 'admin',
    password: '12345678',
    displayName: '管理员',
    role: 'admin',
  });
});

test('shouldSkipAutoLogin is controlled by the logout skip cookie', () => {
  assert.equal(shouldSkipAutoLogin({ headers: { cookie: 'ceo_skip_auto_login=1' } }), true);
  assert.equal(shouldSkipAutoLogin({ headers: { cookie: 'ceo_skip_auto_login=0' } }), false);
  assert.equal(shouldSkipAutoLogin({ headers: {} }), false);
});

test('ensureAutoLoginUser creates the default admin account when it is missing', async () => {
  const execs = [];
  let selectCount = 0;
  const conn = {
    async execute(sql, params = []) {
      const normalized = String(sql).trim();
      if (/^SELECT[\s\S]*FROM dim_user/i.test(normalized)) {
        selectCount += 1;
        if (selectCount === 1) return [[]];
        return [[{
          user_id: 7,
          username: 'admin',
          display_name: '管理员',
          role: 'admin',
          is_enabled: 1,
          can_access_maintenance: 1,
        }]];
      }
      if (/^INSERT INTO dim_user/i.test(normalized)) {
        execs.push({ sql: normalized, params });
        return [{ insertId: 7 }];
      }
      return [[]];
    },
  };

  const user = await ensureAutoLoginUser(conn, {
    username: 'admin',
    password: '12345678',
    displayName: '管理员',
    role: 'admin',
  });

  assert.equal(selectCount, 2);
  assert.equal(execs.length, 1);
  assert.match(execs[0].sql, /INSERT INTO dim_user/);
  assert.equal(execs[0].params[0], 'admin');
  assert.equal(execs[0].params[2], '管理员');
  assert.equal(execs[0].params[3], 'admin');
  assert.deepEqual(user, {
    id: 7,
    username: 'admin',
    displayName: '管理员',
    role: 'admin',
    permissions: { canAccessMaintenance: true },
  });
});

test('getSessionUser returns null for a missing or expired session', async () => {
  const { conn } = makeConn({ sessionExpired: true });
  assert.equal(await getSessionUser(conn, 'some-token'), null);
  assert.equal(await getSessionUser(conn, ''), null);
});

test('getSessionUser returns null for a disabled account even with a valid session row', async () => {
  const { conn } = makeConn({
    userRow: { user_id: 2, username: 'disabled', display_name: 'Disabled', role: 'admin', is_enabled: 0 },
  });
  assert.equal(await getSessionUser(conn, 'token'), null);
});

test('deleteSession issues a DELETE keyed on the session token', async () => {
  const { conn, execs } = makeConn();
  await deleteSession(conn, 'token-to-remove');
  assert.equal(execs.length, 1);
  assert.match(execs[0].sql, /DELETE FROM user_session WHERE session_token = \?/);
  assert.deepEqual(execs[0].params, ['token-to-remove']);
});

test('requireAuth returns 401 before a protected presale reader runs', async () => {
  const { conn } = makeConn();
  const response = makeResponse();
  let called = false;
  const protectedHandler = requireAuth(() => { called = true; }, {
    createConnection: async () => conn,
  });

  await protectedHandler({ headers: {} }, response);

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.payload, { error: '请先登录' });
  assert.equal(called, false);
});

test('requireMaintenanceAccess returns 403 for a logged-in readonly user', async () => {
  const { conn } = makeConn({
    userRow: { user_id: 3, username: 'lyf', display_name: 'lyf', role: 'lyf', can_access_maintenance: 0, is_enabled: 1 },
  });
  const response = makeResponse();
  let called = false;
  const protectedHandler = requireMaintenanceAccess(() => { called = true; }, {
    createConnection: async () => conn,
  });

  await protectedHandler({ headers: { cookie: 'ceo_session=readonly-token' } }, response);

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.payload, { error: '当前账号无数据维护权限' });
  assert.equal(called, false);
});
