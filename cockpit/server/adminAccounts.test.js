/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 账号「关联人员」下线，改覆盖可见页面（visible_pages）的读写与角色预设回落。
 * 更新时间: 2026-07-17 23:10:00 CST
 * 更新内容: 覆盖账户生命周期、统一锁序、事务内权限复核、并发冲突映射与审计脱敏。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createAccount,
  deleteAccount,
  listAccounts,
  resetAccountPassword,
  updateAccount,
  validateNewAccountInput,
} from './adminAccounts.js';
import { verifyPassword } from './auth.js';
import { derivePermissions, ROLE_PAGE_PRESETS } from '../src/lib/pageAccess.js';

function accountRow(overrides = {}) {
  return {
    user_id: 1,
    username: 'admin',
    display_name: '超级管理员',
    role: 'super_admin',
    visible_pages: null,
    is_enabled: 1,
    must_change_password: 0,
    password_changed_at: '2026-07-17 10:00:00',
    created_at: '2026-07-17 09:00:00',
    updated_at: '2026-07-17 10:00:00',
    ...overrides,
  };
}

function fakeConnection(initialAccounts = [], options = {}) {
  const accounts = new Map(initialAccounts.map((row) => [Number(row.user_id), { ...row }]));
  const calls = [];
  let nextId = Math.max(0, ...accounts.keys()) + 1;
  let conflictCode = options.conflictCode || null;
  return {
    accounts,
    calls,
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    async execute(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      calls.push([normalized, params]);

      if (normalized.startsWith('SELECT role_key FROM dim_role')) {
        if (conflictCode) {
          const code = conflictCode;
          conflictCode = null;
          throw Object.assign(new Error('lock conflict'), { code });
        }
        return [options.hasSuperAdminSentinel === false ? [] : [{ role_key: 'super_admin' }]];
      }
      if (normalized.startsWith('SELECT u.user_id, u.role')) {
        const row = accounts.get(Number(params[0]));
        if (!row) return [[]];
        return [[{
          user_id: row.user_id,
          role: row.role,
          visible_pages: row.visible_pages,
          is_enabled: row.is_enabled,
          must_change_password: row.must_change_password,
          can_manage_accounts: options.canManageAccounts ?? (row.role === 'super_admin' ? 1 : 0),
        }]];
      }

      if (normalized.startsWith('SELECT user_id, username') && normalized.includes('WHERE user_id = ?')) {
        const row = accounts.get(Number(params[0]));
        return [row ? [{ ...row }] : []];
      }
      if (normalized.startsWith('SELECT user_id, username') && normalized.includes('ORDER BY username')) {
        return [[...accounts.values()].sort((a, b) => a.username.localeCompare(b.username))];
      }
      if (normalized.startsWith('SELECT user_id FROM dim_user')) {
        return [[...accounts.values()]
          .filter((row) => row.role === 'super_admin' && Number(row.is_enabled) === 1)
          .map((row) => ({ user_id: row.user_id }))];
      }
      if (normalized.startsWith('INSERT INTO dim_user')) {
        const [username, passwordHash, displayName, role, visiblePages] = params;
        if ([...accounts.values()].some((row) => row.username === username)) {
          throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' });
        }
        const userId = nextId++;
        accounts.set(userId, accountRow({
          user_id: userId,
          username,
          password_hash: passwordHash,
          display_name: displayName,
          role,
          visible_pages: visiblePages,
          is_enabled: 1,
          must_change_password: 1,
          password_changed_at: null,
        }));
        return [{ insertId: userId }];
      }
      if (normalized.startsWith('UPDATE dim_user SET password_hash')) {
        const accountId = Number(params.at(-1));
        const row = accounts.get(accountId);
        row.password_hash = params[0];
        row.must_change_password = Number(params[1]);
        row.password_changed_at = normalized.includes('password_changed_at = NULL') ? null : '2026-07-17 11:00:00';
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('UPDATE dim_user SET')) {
        const accountId = Number(params.at(-1));
        const row = accounts.get(accountId);
        let index = 0;
        if (normalized.includes('display_name = ?')) row.display_name = params[index++];
        if (normalized.includes('role = ?')) row.role = params[index++];
        if (normalized.includes('visible_pages = ?')) row.visible_pages = params[index++];
        if (normalized.includes('is_enabled = ?')) row.is_enabled = params[index++];
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('DELETE FROM dim_user')) {
        if (options.foreignKeyOnUserDelete) {
          throw Object.assign(new Error('row is referenced'), { code: 'ER_ROW_IS_REFERENCED_2' });
        }
        const accountId = Number(params[0]);
        accounts.delete(accountId);
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 1 }];
    },
  };
}

function assertAccountWriteLockOrder(connection) {
  const beginIndex = connection.calls.findIndex(([sql]) => sql === 'begin');
  assert.notEqual(beginIndex, -1);
  assert.match(connection.calls[beginIndex + 1][0], /^SELECT role_key FROM dim_role .* FOR UPDATE$/);
  assert.match(connection.calls[beginIndex + 2][0], /^SELECT u\.user_id, u\.role, .* FOR UPDATE$/);
}

test('validates new account names and the three fixed roles', () => {
  assert.deepEqual(validateNewAccountInput({
    username: 'staff.001', displayName: '员工一', role: 'employee',
  }), {
    username: 'staff.001', displayName: '员工一', role: 'employee', visiblePages: null,
  });
  assert.throws(() => validateNewAccountInput({
    username: 'a', displayName: '员工一', role: 'employee',
  }), /3–64/);
  assert.throws(() => validateNewAccountInput({
    username: 'staff.001', displayName: '员工一', role: 'owner',
  }), /角色/);
});

test('creates a temporary-password account and never writes plaintext into its audit row', async () => {
  const connection = fakeConnection([accountRow()]);
  const result = await createAccount(connection, 1, {
    username: 'staff.001', displayName: '员工一', role: 'employee',
  }, { temporaryPassword: 'Temp-pass-1234' });

  assert.equal(result.temporaryPassword, 'Temp-pass-1234');
  assert.deepEqual(result.account, {
    id: 2,
    username: 'staff.001',
    displayName: '员工一',
    role: 'employee',
    visiblePages: [...ROLE_PAGE_PRESETS.employee],
    isEnabled: true,
    mustChangePassword: true,
    passwordChangedAt: null,
    createdAt: '2026-07-17 09:00:00',
    updatedAt: '2026-07-17 10:00:00',
  });
  const audit = connection.calls.find(([sql]) => sql.startsWith('INSERT INTO admin_audit_log'));
  assert.doesNotMatch(JSON.stringify(audit[1]), /Temp-pass-1234/);
  assert.equal(connection.calls.at(-1)[0], 'commit');
});

test('an account without an explicit page list falls back to its role preset', async () => {
  const connection = fakeConnection([accountRow()]);
  const created = await createAccount(connection, 1, {
    username: 'staff.101', displayName: '员工一', role: 'employee',
  }, { temporaryPassword: 'Temp-pass-1234' });

  assert.deepEqual(created.account.visiblePages, [...ROLE_PAGE_PRESETS.employee]);
});

test('a custom account stores its page list comma separated and drops unknown keys', async () => {
  const connection = fakeConnection([accountRow()]);
  await createAccount(connection, 1, {
    username: 'staff.102', displayName: '员工二', role: 'employee',
  }, { temporaryPassword: 'Temp-pass-1234' });

  const updated = await updateAccount(connection, 1, 2, {
    role: 'custom', visiblePages: ['compute', 'no-such-page', 'overview'],
  });

  assert.deepEqual(updated.visiblePages, ['overview', 'compute']);
  const write = connection.calls.findLast(([sql]) => sql.startsWith('UPDATE dim_user SET'));
  assert.ok(write[0].includes('visible_pages = ?'));
  assert.deepEqual(write[1], ['custom', 'overview,compute', 2]);
});

test('switching back to a fixed role clears the explicit list so the preset applies again', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({
      user_id: 2, username: 'analyst', display_name: '分析', role: 'custom',
      visible_pages: 'overview,cost-maintenance',
    }),
  ]);

  const updated = await updateAccount(connection, 1, 2, { role: 'employee', visiblePages: ['overview'] });

  assert.deepEqual(updated.visiblePages, [...ROLE_PAGE_PRESETS.employee]);
  const write = connection.calls.findLast(([sql]) => sql.startsWith('UPDATE dim_user SET'));
  assert.deepEqual(write[1], ['employee', null, 2]);
});

test('a fixed-role account cannot get a hand-edited page list without becoming custom', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'analyst', display_name: '分析', role: 'employee' }),
  ]);

  await assert.rejects(
    () => updateAccount(connection, 1, 2, { visiblePages: ['overview'] }),
    (error) => error.code === 'ROLE_PAGES_FIXED' && error.statusCode === 400,
  );
});

test('page changes invalidate the target sessions so revoked pages disappear at once', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({
      user_id: 2, username: 'analyst', display_name: '分析', role: 'custom',
      visible_pages: 'overview,compute',
    }),
  ]);

  await updateAccount(connection, 1, 2, { role: 'custom', visiblePages: ['overview'] });

  assert.ok(connection.calls.some(([sql]) => sql.startsWith('DELETE FROM user_session WHERE user_id = ?')));
});

test('a custom account derives its permissions from the pages it can see', async () => {
  const connection = fakeConnection([accountRow()]);
  const created = await createAccount(connection, 1, {
    username: 'ceo', displayName: 'CEO', role: 'custom',
    visiblePages: ['overview', 'cost-maintenance', 'admin-accounts'],
  }, { temporaryPassword: 'Temp-pass-1234' });

  assert.deepEqual(created.account.visiblePages, ['overview', 'cost-maintenance', 'admin-accounts']);
  assert.deepEqual(derivePermissions(created.account.visiblePages), {
    canWriteBusinessData: true,
    canAccessMaintenance: true,
    canManageAccounts: true,
    canBulkImport: false,
    canClearData: false,
  });
});

test('forbids editing your own visible pages so an admin cannot lock themselves out', async () => {
  const connection = fakeConnection([accountRow()]);

  await assert.rejects(
    () => updateAccount(connection, 1, 1, { visiblePages: ['overview'] }),
    (error) => error.code === 'SELF_PAGES_CHANGE_FORBIDDEN' && error.statusCode === 403,
  );
});

test('rejects duplicate usernames with a stable conflict code', async () => {
  const connection = fakeConnection([accountRow()]);
  await assert.rejects(
    () => createAccount(connection, 1, {
      username: 'admin', displayName: '另一个管理员', role: 'admin',
    }, { temporaryPassword: 'Temp-pass-1234' }),
    (error) => error.statusCode === 409 && error.code === 'USERNAME_EXISTS',
  );
  assert.equal(connection.calls.at(-1)[0], 'rollback');
});

test('all account write transactions lock the super-admin sentinel before the actor and target rows', async () => {
  const initialAccounts = [
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ];
  const cases = [
    async (connection) => createAccount(connection, 1, {
      username: 'staff.002', displayName: '员工二', role: 'employee',
    }, { temporaryPassword: 'Temporary-pass-2' }),
    async (connection) => updateAccount(connection, 1, 2, { displayName: '员工新名字' }),
    async (connection) => resetAccountPassword(connection, 1, 2, {
      temporaryPassword: 'Temporary-pass-3',
    }),
    async (connection) => deleteAccount(connection, 1, 2),
  ];

  for (const operation of cases) {
    const connection = fakeConnection(initialAccounts);
    await operation(connection);
    assertAccountWriteLockOrder(connection);
    const targetLockIndex = connection.calls.findIndex(([sql]) =>
      sql.startsWith('SELECT user_id, username') && sql.includes('FOR UPDATE'));
    if (targetLockIndex !== -1) assert.ok(targetLockIndex > 2);
  }
});

test('rechecks account-management authority inside every write transaction', async () => {
  const revokedActors = [
    { label: 'role', actor: accountRow({ role: 'admin' }) },
    { label: 'enabled state', actor: accountRow({ is_enabled: 0 }) },
    { label: 'forced password change', actor: accountRow({ must_change_password: 1 }) },
    { label: 'role permission', actor: accountRow(), options: { canManageAccounts: 0 } },
    { label: 'non-boolean-like database permission', actor: accountRow(), options: { canManageAccounts: '1' } },
  ];

  for (const { label, actor, options } of revokedActors) {
    const connection = fakeConnection([
      actor,
      accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
    ], options);
    await assert.rejects(
      () => updateAccount(connection, 1, 2, { displayName: `blocked-${label}` }),
      (error) => error.statusCode === 403 && error.code === 'ACCOUNT_MANAGEMENT_PERMISSION_REVOKED',
    );
    assertAccountWriteLockOrder(connection);
    assert.equal(connection.calls.some(([sql]) => sql.startsWith('UPDATE dim_user SET')), false);
    assert.equal(connection.calls.at(-1)[0], 'rollback');
  }
});

test('maps MySQL deadlocks and lock timeouts from every account write path to a stable 409', async () => {
  const initialAccounts = [
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ];
  const cases = [
    {
      code: 'ER_LOCK_DEADLOCK',
      run: (connection) => createAccount(connection, 1, {
        username: 'staff.003', displayName: '员工三', role: 'employee',
      }, { temporaryPassword: 'Temporary-pass-4' }),
    },
    {
      code: 'ER_LOCK_WAIT_TIMEOUT',
      run: (connection) => updateAccount(connection, 1, 2, { displayName: '不会生效' }),
    },
    {
      code: 'ER_LOCK_DEADLOCK',
      run: (connection) => deleteAccount(connection, 1, 2),
    },
    {
      code: 'ER_LOCK_WAIT_TIMEOUT',
      run: (connection) => resetAccountPassword(connection, 1, 2, {
        temporaryPassword: 'Temporary-pass-5',
      }),
    },
  ];

  for (const { code, run } of cases) {
    const connection = fakeConnection(initialAccounts, { conflictCode: code });
    await assert.rejects(
      () => run(connection),
      (error) => error.statusCode === 409 && error.code === 'ACCOUNT_UPDATE_CONFLICT',
    );
    assert.equal(connection.calls.at(-1)[0], 'rollback');
  }
});

test('lists accounts without password hashes', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ]);
  const accounts = await listAccounts(connection);
  assert.equal(accounts.length, 2);
  assert.equal(Object.hasOwn(accounts[0], 'passwordHash'), false);
});

test('role and enabled-state changes invalidate all target sessions', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'manager', display_name: '管理员', role: 'admin' }),
  ]);
  const updated = await updateAccount(connection, 1, 2, { role: 'employee', isEnabled: false });
  assert.equal(updated.role, 'employee');
  assert.equal(updated.isEnabled, false);
  assert.ok(connection.calls.some(([sql, params]) =>
    sql === 'DELETE FROM user_session WHERE user_id = ?' && Number(params[0]) === 2));
  assert.equal(connection.calls.at(-1)[0], 'commit');
});

test('display-name-only changes preserve existing sessions', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'manager', display_name: '管理员', role: 'admin' }),
  ]);
  const updated = await updateAccount(connection, 1, 2, { displayName: '新名字' });
  assert.equal(updated.displayName, '新名字');
  assert.equal(connection.calls.some(([sql]) => sql === 'DELETE FROM user_session WHERE user_id = ?'), false);
});

test('forbids changing username, self-demotion and self-disable', async () => {
  await assert.rejects(
    () => updateAccount(fakeConnection([accountRow()]), 1, 1, { username: 'renamed' }),
    (error) => error.code === 'USERNAME_IMMUTABLE',
  );
  await assert.rejects(
    () => updateAccount(fakeConnection([accountRow()]), 1, 1, { role: 'admin' }),
    (error) => error.code === 'SELF_ROLE_CHANGE_FORBIDDEN',
  );
  await assert.rejects(
    () => updateAccount(fakeConnection([accountRow()]), 1, 1, { isEnabled: false }),
    (error) => error.code === 'SELF_DISABLE_FORBIDDEN',
  );
});

test('preserves one enabled super admin when two super admins attempt competing demotions', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'root2', display_name: '第二超管', role: 'super_admin' }),
  ]);

  const demoted = await updateAccount(connection, 2, 1, { role: 'admin' });
  assert.equal(demoted.role, 'admin');
  await assert.rejects(
    () => updateAccount(connection, 1, 2, { role: 'admin' }),
    (error) => error.statusCode === 403 && error.code === 'ACCOUNT_MANAGEMENT_PERMISSION_REVOKED',
  );
  const enabledSuperAdmins = [...connection.accounts.values()]
    .filter((row) => row.role === 'super_admin' && Number(row.is_enabled) === 1);
  assert.equal(enabledSuperAdmins.length, 1);
  assert.equal(enabledSuperAdmins[0].user_id, 2);
});

test('deletes an account, drops its sessions and records an account_deleted audit', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ]);
  const result = await deleteAccount(connection, 1, 2);
  assert.deepEqual(result, { ok: true, deletedId: 2, username: 'staff' });
  assert.equal(connection.accounts.has(2), false);
  assert.ok(connection.calls.some(([sql, params]) =>
    sql === 'DELETE FROM user_session WHERE user_id = ?' && Number(params[0]) === 2));
  const audit = connection.calls.find(([sql]) => sql.startsWith('INSERT INTO admin_audit_log'));
  assert.match(String(audit[1][2]), /account_deleted/);
  assert.equal(connection.calls.at(-1)[0], 'commit');
});

test('clears self-referential audit rows so a self-only account can be deleted', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ]);
  await deleteAccount(connection, 1, 2);
  assert.ok(connection.calls.some(([sql, params]) =>
    sql === 'DELETE FROM admin_audit_log WHERE actor_user_id = ? AND target_user_id = ?'
    && Number(params[0]) === 2 && Number(params[1]) === 2));
});

test('forbids deleting your own account', async () => {
  const connection = fakeConnection([accountRow()]);
  await assert.rejects(
    () => deleteAccount(connection, 1, 1),
    (error) => error.statusCode === 403 && error.code === 'SELF_DELETE_FORBIDDEN',
  );
});

test('refuses to delete the last enabled super admin', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({
      user_id: 3, username: 'ceo', display_name: 'CEO', role: 'custom',
      visible_pages: 'overview,admin-data,admin-accounts',
    }),
  ], { canManageAccounts: 0 });
  await assert.rejects(
    () => deleteAccount(connection, 3, 1),
    (error) => error.statusCode === 409 && error.code === 'LAST_SUPER_ADMIN',
  );
  assert.equal(connection.accounts.has(1), true);
  assert.equal(connection.calls.at(-1)[0], 'rollback');
});

test('maps a foreign-key restriction on delete to a friendly conflict', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ], { foreignKeyOnUserDelete: true });
  await assert.rejects(
    () => deleteAccount(connection, 1, 2),
    (error) => error.statusCode === 409 && error.code === 'ACCOUNT_HAS_HISTORY',
  );
  assert.equal(connection.accounts.has(2), true);
  assert.equal(connection.calls.at(-1)[0], 'rollback');
});

test('reset password returns a one-time temporary password and forces first-login change', async () => {
  const connection = fakeConnection([
    accountRow(),
    accountRow({ user_id: 2, username: 'staff', display_name: '员工', role: 'employee' }),
  ]);
  const result = await resetAccountPassword(connection, 1, 2, { temporaryPassword: 'Temporary-pass-2' });
  assert.equal(result.temporaryPassword, 'Temporary-pass-2');
  const row = connection.accounts.get(2);
  assert.equal(row.must_change_password, 1);
  assert.equal(row.password_changed_at, null);
  assert.equal(await verifyPassword('Temporary-pass-2', row.password_hash), true);
  const audit = connection.calls.find(([sql]) => sql.startsWith('INSERT INTO admin_audit_log'));
  assert.doesNotMatch(JSON.stringify(audit[1]), /Temporary-pass-2/);
});
