/*
 * 更新时间: 2026-07-17 18:00:00 CST
 * 更新内容: 覆盖三级权限 fail-closed、开发自动登录开关、强制改密门禁与本人改密会话策略。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authenticationGateError,
  changeCurrentUserPassword,
  createSession,
  deleteSession,
  ensureAutoLoginUser,
  getAutoLoginProfile,
  getSessionUser,
  hasMaintenanceAccess,
  hasPermission,
  hashPassword,
  isDevAutoLoginEnabled,
  isSecureRequest,
  parseCookies,
  permissionsFromRow,
  shouldSkipAutoLogin,
  validatePassword,
  verifyPassword,
  requireAuth,
  requireAccountManagement,
  requireBulkImportAccess,
  requireClearDataAccess,
  requireMaintenanceAccess,
  requireSuperAdminMaintenanceWriteAccess,
  requireStrictSuperAdminMaintenanceWriteAccess,
} from './auth.js';

import { resolveSeedRole } from './seedAuthUser.js';

test('production cookies are always Secure and forwarded proto lists use their first value', () => {
  assert.equal(isSecureRequest({ headers: {} }, { NODE_ENV: 'production' }), true);
  assert.equal(isSecureRequest({ headers: { 'x-forwarded-proto': 'https, http' } }, { NODE_ENV: 'development' }), true);
  assert.equal(isSecureRequest({ headers: { 'x-forwarded-proto': 'http, https' } }, { NODE_ENV: 'development' }), false);
});

function permissionRow(role, enabled) {
  return {
    role,
    can_write_business_data: enabled ? 1 : 0,
    can_access_maintenance: enabled ? 1 : 0,
    can_manage_accounts: enabled ? 1 : 0,
    can_bulk_import: enabled ? 1 : 0,
    can_clear_data: enabled ? 1 : 0,
  };
}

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

test('hashPassword uses independent salts and verifyPassword rejects bad input', async () => {
  const first = await hashPassword('correct horse battery staple');
  const second = await hashPassword('correct horse battery staple');
  assert.match(first, /^[0-9a-f]{32}:[0-9a-f]+$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('correct horse battery staple', first), true);
  assert.equal(await verifyPassword('wrong password', first), false);
  assert.equal(await verifyPassword('anything', 'not-a-valid-hash'), false);
});

test('password validation enforces the 8–128 character contract', () => {
  assert.equal(validatePassword('12345678'), '12345678');
  assert.throws(() => validatePassword('1234567'), /8–128/);
  assert.throws(() => validatePassword('x'.repeat(129)), /8–128/);
});

test('parseCookies reads session and skip-auto-login cookies', () => {
  const request = { headers: { cookie: 'foo=bar; ceo_session=abc123; ceo_skip_auto_login=1' } };
  const cookies = parseCookies(request);
  assert.equal(cookies.get('ceo_session'), 'abc123');
  assert.equal(shouldSkipAutoLogin(request), true);
  assert.equal(parseCookies({ headers: {} }).size, 0);
});

test('role permissions use explicit booleans and unknown roles always fail closed', () => {
  assert.deepEqual(permissionsFromRow(permissionRow('super_admin', true)), {
    canWriteBusinessData: true,
    canAccessMaintenance: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
  assert.deepEqual(permissionsFromRow({
    ...permissionRow('admin', false),
    can_write_business_data: 1,
    can_access_maintenance: 1,
  }), {
    canWriteBusinessData: true,
    canAccessMaintenance: true,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
  assert.deepEqual(permissionsFromRow(permissionRow('employee', false)), {
    canWriteBusinessData: false,
    canAccessMaintenance: false,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
  assert.deepEqual(permissionsFromRow(permissionRow('legacy_owner', true)), {
    canWriteBusinessData: false,
    canAccessMaintenance: false,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
});

test('permission checks only accept the literal boolean true', () => {
  assert.equal(hasPermission({ permissions: { canAccessMaintenance: true } }, 'canAccessMaintenance'), true);
  assert.equal(hasPermission({ permissions: { canAccessMaintenance: 1 } }, 'canAccessMaintenance'), false);
  assert.equal(hasMaintenanceAccess({ permissions: { canAccessMaintenance: false } }), false);
  assert.equal(hasMaintenanceAccess({ role: 'admin' }), false);
});

test('authentication gate returns 428 only for an authenticated temporary-password user', () => {
  assert.deepEqual(authenticationGateError(null), { status: 401, payload: { error: '请先登录' } });
  assert.deepEqual(authenticationGateError({ mustChangePassword: true }), {
    status: 428,
    payload: { error: '请先修改临时密码', code: 'PASSWORD_CHANGE_REQUIRED' },
  });
  assert.equal(authenticationGateError({ mustChangePassword: false }), null);
});

test('auto login requires an explicit non-production switch', () => {
  assert.equal(isDevAutoLoginEnabled({}), false);
  assert.equal(isDevAutoLoginEnabled({ AUTH_DEV_AUTO_LOGIN: 'true', NODE_ENV: 'development' }), true);
  assert.equal(isDevAutoLoginEnabled({ AUTH_DEV_AUTO_LOGIN: 'TRUE', NODE_ENV: 'test' }), true);
  assert.equal(isDevAutoLoginEnabled({ AUTH_DEV_AUTO_LOGIN: 'true', NODE_ENV: 'production' }), false);
  assert.deepEqual(getAutoLoginProfile({}), {
    username: 'admin',
    password: '12345678',
    displayName: '开发超管',
    role: 'super_admin',
  });
});

test('seed-user defaults only the admin username to super admin', () => {
  assert.equal(resolveSeedRole('admin'), 'super_admin');
  assert.equal(resolveSeedRole('manager'), 'employee');
  assert.equal(resolveSeedRole('manager', 'admin'), 'admin');
  assert.throws(() => resolveSeedRole('manager', 'legacy_owner'), /角色必须为/);
});

test('createSession and getSessionUser return the complete super-admin payload', async () => {
  const { conn, execs } = makeConn({
    userRow: {
      user_id: 1,
      username: 'ceo',
      display_name: 'CEO',
      is_enabled: 1,
      must_change_password: 0,
      ...permissionRow('super_admin', true),
    },
  });
  const token = await createSession(conn, 1);
  assert.equal(token.length, 64);
  assert.match(execs[0].sql, /INSERT INTO user_session/);
  assert.deepEqual(await getSessionUser(conn, token), {
    id: 1,
    username: 'ceo',
    displayName: 'CEO',
    role: 'super_admin',
    mustChangePassword: false,
    totpEnabled: false,
    permissions: {
      canWriteBusinessData: true,
      canAccessMaintenance: true,
      canManageAccounts: true,
      canBulkImport: true,
      canClearData: true,
    },
  });
});

test('getSessionUser rejects expired and disabled sessions', async () => {
  const expired = makeConn({ sessionExpired: true });
  assert.equal(await getSessionUser(expired.conn, 'some-token'), null);
  assert.equal(await getSessionUser(expired.conn, ''), null);

  const disabled = makeConn({
    userRow: {
      user_id: 2,
      username: 'disabled',
      display_name: 'Disabled',
      is_enabled: 0,
      must_change_password: 0,
      ...permissionRow('admin', false),
    },
  });
  assert.equal(await getSessionUser(disabled.conn, 'token'), null);
});

test('ensureAutoLoginUser creates a non-temporary development super admin', async () => {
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
          display_name: '开发超管',
          is_enabled: 1,
          must_change_password: 0,
          ...permissionRow('super_admin', true),
        }]];
      }
      if (/^INSERT INTO dim_user/i.test(normalized)) {
        execs.push({ sql: normalized, params });
        return [{ insertId: 7 }];
      }
      return [[]];
    },
  };

  const user = await ensureAutoLoginUser(conn);
  assert.equal(selectCount, 2);
  assert.equal(execs.length, 1);
  assert.match(execs[0].sql, /must_change_password/);
  assert.equal(execs[0].params[3], 'super_admin');
  assert.equal(user.role, 'super_admin');
  assert.equal(user.mustChangePassword, false);
  assert.equal(user.permissions.canManageAccounts, true);
});

test('changeCurrentUserPassword keeps the current session and removes all other sessions', async () => {
  const oldHash = await hashPassword('old-password');
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    async execute(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      calls.push([normalized, params]);
      if (normalized.startsWith('SELECT user_id, password_hash')) {
        return [[{ user_id: 5, password_hash: oldHash, is_enabled: 1 }]];
      }
      return [{ affectedRows: 1 }];
    },
  };

  await changeCurrentUserPassword(connection, {
    userId: 5,
    currentSessionToken: 'keep-this-token',
    currentPassword: 'old-password',
    newPassword: 'new-password',
  });

  const update = calls.find(([sql]) => String(sql).startsWith('UPDATE dim_user'));
  assert.equal(await verifyPassword('new-password', update[1][0]), true);
  assert.ok(calls.some(([sql, params]) =>
    String(sql).includes('DELETE FROM user_session WHERE user_id = ? AND session_token <> ?')
      // 用当前会话令牌的哈希做保留条件，而非明文。
      && /^[0-9a-f]{64}$/.test(params[1]) && params[1] !== 'keep-this-token'));
  const audit = calls.find(([sql]) => String(sql).startsWith('INSERT INTO admin_audit_log'));
  assert.match(audit[0], /action_type, status/);
  assert.match(audit[0], /target_type, target_id, metadata_json, error_summary/);
  assert.doesNotMatch(JSON.stringify(audit[1]), /old-password|new-password/);
  assert.equal(calls.at(-1)[0], 'commit');
});

test('changeCurrentUserPassword rolls back when the current password is wrong', async () => {
  const oldHash = await hashPassword('old-password');
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    async execute(sql) {
      calls.push([String(sql).replace(/\s+/g, ' ').trim()]);
      if (String(sql).includes('FROM dim_user')) {
        return [[{ user_id: 5, password_hash: oldHash, is_enabled: 1 }]];
      }
      return [{ affectedRows: 1 }];
    },
  };
  await assert.rejects(() => changeCurrentUserPassword(connection, {
    userId: 5,
    currentSessionToken: 'token',
    currentPassword: 'wrong-password',
    newPassword: 'new-password',
  }), /当前密码错误/);
  assert.equal(calls.at(-1)[0], 'rollback');
  assert.equal(calls.some(([sql]) => String(sql).startsWith('UPDATE dim_user')), false);
});

test('changeCurrentUserPassword skips current-password check for a forced first change', async () => {
  const oldHash = await hashPassword('temp-password');
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    async execute(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      calls.push([normalized, params]);
      if (normalized.includes('FROM dim_user')) {
        return [[{ user_id: 5, password_hash: oldHash, is_enabled: 1, must_change_password: 1 }]];
      }
      return [{ affectedRows: 1 }];
    },
  };

  await changeCurrentUserPassword(connection, {
    userId: 5,
    currentSessionToken: 'keep-this-token',
    currentPassword: '',
    newPassword: 'brand-new-password',
  });

  const update = calls.find(([sql]) => String(sql).startsWith('UPDATE dim_user'));
  assert.match(update[0], /must_change_password = 0/);
  assert.equal(await verifyPassword('brand-new-password', update[1][0]), true);
  assert.equal(calls.at(-1)[0], 'commit');
});

test('deleteSession issues a token-scoped delete keyed by the hashed token', async () => {
  const { conn, execs } = makeConn();
  await deleteSession(conn, 'token-to-remove');
  assert.match(execs[0].sql, /DELETE FROM user_session WHERE session_token = \?/);
  // 落库/查询用的是 sha256 哈希，而非明文令牌。
  assert.match(execs[0].params[0], /^[0-9a-f]{64}$/);
  assert.notEqual(execs[0].params[0], 'token-to-remove');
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

test('system-management guards reject an ordinary admin even when role permissions are misconfigured', async () => {
  const userRow = {
    user_id: 8,
    username: 'business-admin',
    display_name: 'Business Admin',
    is_enabled: 1,
    must_change_password: 0,
    ...permissionRow('admin', true),
  };
  const guards = [
    requireAccountManagement,
    requireBulkImportAccess,
    requireClearDataAccess,
    requireSuperAdminMaintenanceWriteAccess,
  ];

  for (const guard of guards) {
    const { conn } = makeConn({ userRow });
    const response = makeResponse();
    let called = false;
    const protectedHandler = guard(() => { called = true; }, {
      createConnection: async () => conn,
    });

    await protectedHandler({ headers: { cookie: 'ceo_session=admin-token' } }, response);

    assert.equal(response.statusCode, 403);
    assert.match(response.payload.error, /超级管理员/);
    assert.equal(called, false);
  }
});

test('daily correction requires a super admin with both maintenance and business-write permissions', async () => {
  const run = async (permissionOverrides) => {
    const { conn } = makeConn({
      userRow: {
        user_id: 1,
        username: 'root',
        display_name: 'Root',
        is_enabled: 1,
        must_change_password: 0,
        ...permissionRow('super_admin', true),
        ...permissionOverrides,
      },
    });
    const response = makeResponse();
    let called = false;
    const protectedHandler = requireSuperAdminMaintenanceWriteAccess(() => { called = true; }, {
      createConnection: async () => conn,
    });
    await protectedHandler({ headers: { cookie: 'ceo_session=super-token' } }, response);
    return { called, response };
  };

  const noMaintenance = await run({ can_access_maintenance: 0 });
  assert.equal(noMaintenance.response.statusCode, 403);
  assert.deepEqual(noMaintenance.response.payload, { error: '当前账号无数据维护权限' });
  assert.equal(noMaintenance.called, false);

  const noWrite = await run({ can_write_business_data: 0 });
  assert.equal(noWrite.response.statusCode, 403);
  assert.deepEqual(noWrite.response.payload, { error: '当前账号无业务数据写入权限' });
  assert.equal(noWrite.called, false);

  const allowed = await run({});
  assert.equal(allowed.response.statusCode, null);
  assert.equal(allowed.called, true);
});

test('strict CRM maintenance guard permits only a fully authorized super admin', async () => {
  const run = async ({ role, permissionOverrides = {}, sessionExpired = false, mustChangePassword = false }) => {
    const { conn } = makeConn({
      sessionExpired,
      userRow: {
        user_id: 1,
        username: 'root',
        display_name: 'Root',
        is_enabled: 1,
        must_change_password: mustChangePassword ? 1 : 0,
        ...permissionRow(role, true),
        ...permissionOverrides,
      },
    });
    const response = makeResponse();
    let called = false;
    const protectedHandler = requireStrictSuperAdminMaintenanceWriteAccess(() => { called = true; }, {
      createConnection: async () => conn,
    });

    await protectedHandler({ headers: { cookie: 'ceo_session=test-token' } }, response);
    return { called, response };
  };

  for (const role of ['ceo', 'admin', 'employee']) {
    const result = await run({ role });
    assert.equal(result.response.statusCode, 403);
    assert.equal(result.called, false);
  }

  for (const permissionOverrides of [
    { can_access_maintenance: 0 },
    { can_write_business_data: 0 },
  ]) {
    const result = await run({ role: 'super_admin', permissionOverrides });
    assert.equal(result.response.statusCode, 403);
    assert.equal(result.called, false);
  }

  const allowed = await run({ role: 'super_admin' });
  assert.equal(allowed.response.statusCode, null);
  assert.equal(allowed.called, true);

  const expired = await run({ role: 'super_admin', sessionExpired: true });
  assert.equal(expired.response.statusCode, 401);
  assert.equal(expired.called, false);

  const forcedPasswordChange = await run({ role: 'super_admin', mustChangePassword: true });
  assert.equal(forcedPasswordChange.response.statusCode, 428);
  assert.equal(forcedPasswordChange.called, false);
});
