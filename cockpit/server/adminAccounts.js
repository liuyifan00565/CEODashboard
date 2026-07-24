/*
 * 更新时间: 2026-07-17 23:10:00 CST
 * 更新内容: 提供账户生命周期管理，并统一账户写事务的超管哨兵锁、权限复核与并发冲突响应。
 */
import { randomBytes } from 'node:crypto';

import {
  ACCOUNT_ROLES,
  SYSTEM_ADMIN_ROLES,
  authenticationGateError,
  hashPassword,
  readJsonBody,
  sendJson,
  validatePassword,
} from './auth.js';
import { createDbConnection, isDeadlock, isForeignKeyViolation, isLockTimeout, isUniqueViolation, queryRows } from './db.js';

const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;


function accountError(message, statusCode = 400, code = 'INVALID_ACCOUNT_INPUT') {
  return Object.assign(new Error(message), { statusCode, code });
}

function validAccountId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw accountError('账号 ID 不合法', 400, 'INVALID_ACCOUNT_ID');
  }
  return id;
}

function validateRole(role) {
  const value = String(role || '');
  if (!ACCOUNT_ROLES.includes(value)) {
    throw accountError('账号角色不合法', 400, 'INVALID_ACCOUNT_ROLE');
  }
  return value;
}

function validateDisplayName(displayName) {
  const value = String(displayName || '').trim();
  if (!value || value.length > 64) {
    throw accountError('显示名称长度必须为 1–64 位', 400, 'INVALID_DISPLAY_NAME');
  }
  return value;
}

function mapAccountRow(row) {
  return {
    id: Number(row.user_id),
    username: row.username,
    displayName: row.display_name,
    staffId: row.staff_id == null ? null : String(row.staff_id),
    role: row.role,
    isEnabled: Number(row.is_enabled) === 1,
    mustChangePassword: Number(row.must_change_password) === 1,
    passwordChangedAt: row.password_changed_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export function generateTemporaryPassword() {
  return randomBytes(12).toString('base64url');
}

export function validateNewAccountInput(body) {
  const username = String(body?.username || '').trim();
  if (!USERNAME_PATTERN.test(username)) {
    throw accountError('用户名需为 3–64 位字母、数字、点、下划线或连字符', 400, 'INVALID_USERNAME');
  }
  return {
    username,
    displayName: validateDisplayName(body?.displayName),
    role: validateRole(body?.role),
    staffId: validateStaffId(body?.staffId),
  };
}

function validateStaffId(value) {
  if (value == null || value === '') return null;
  const normalized = String(value).trim();
  if (!/^[1-9]\d*$/.test(normalized) || BigInt(normalized) > 9223372036854775807n) {
    throw accountError('关联人员主键不合法', 400, 'INVALID_STAFF_ID');
  }
  return normalized;
}

function selectAccountSql(whereClause = '') {
  return `SELECT user_id, username, display_name, staff_id, role, is_enabled,
                 must_change_password, password_changed_at, created_at, updated_at
          FROM dim_user
          ${whereClause}`;
}

async function findAccountById(connection, accountId, { forUpdate = false } = {}) {
  const rows = await queryRows(
    connection,
    `${selectAccountSql('WHERE user_id = ?')} ${forUpdate ? 'FOR UPDATE' : ''}`,
    [accountId],
  );
  return rows[0] || null;
}

async function writeAudit(connection, { actorUserId, targetUserId, action, details }) {
  await connection.execute(
    `INSERT INTO admin_audit_log (
       actor_user_id, target_user_id, action_type, status,
       target_type, target_id, metadata_json, error_summary
     ) VALUES (?, ?, ?, 'success', 'account', ?, ?, NULL)`,
    [
      actorUserId,
      targetUserId,
      action,
      targetUserId == null ? null : String(targetUserId),
      details == null ? null : JSON.stringify(details),
    ],
  );
}

function mapAccountWriteError(error) {
  if (isDeadlock(error) || isLockTimeout(error)) {
    return accountError(
      '账户信息正在被其他管理员修改，请稍后重试',
      409,
      'ACCOUNT_UPDATE_CONFLICT',
    );
  }
  return error;
}

async function lockAndVerifyAccountManager(connection, actorUserId) {
  // Every account mutation takes the same role-row lock first. This serializes
  // role/status changes before any actor or target user row can be locked.
  const sentinelRows = await queryRows(
    connection,
    `SELECT role_key
     FROM dim_role
     WHERE role_key = 'super_admin'
     FOR UPDATE`,
  );
  if (sentinelRows.length !== 1) {
    throw accountError('账户管理权限已失效，请重新登录', 403, 'ACCOUNT_MANAGEMENT_PERMISSION_REVOKED');
  }

  const actorRows = await queryRows(
    connection,
    `SELECT u.user_id, u.role, u.is_enabled, u.must_change_password,
            r.can_manage_accounts
     FROM dim_user u
     INNER JOIN dim_role r ON r.role_key = u.role
     WHERE u.user_id = ?
     FOR UPDATE`,
    [actorUserId],
  );
  const actor = actorRows[0];
  const canManageAccounts = actor?.can_manage_accounts === 1;
  if (!actor
      || !SYSTEM_ADMIN_ROLES.includes(actor.role)
      || Number(actor.is_enabled) !== 1
      || Number(actor.must_change_password) !== 0
      || canManageAccounts !== true) {
    throw accountError('账户管理权限已失效，请重新登录', 403, 'ACCOUNT_MANAGEMENT_PERMISSION_REVOKED');
  }
}

export async function listAccounts(connection) {
  const rows = await queryRows(
    connection,
    `${selectAccountSql()} ORDER BY username, user_id`,
  );
  return rows.map(mapAccountRow);
}

export async function listAccountStaff(connection) {
  const rows = await queryRows(connection, `
    SELECT staff.staff_id, staff.staff_code, staff.staff_name, staff.is_enabled,
           u.user_id AS linked_user_id, u.username AS linked_username
    FROM dim_staff staff
    LEFT JOIN dim_user u ON u.staff_id = staff.staff_id
    ORDER BY staff.is_enabled DESC, staff.staff_name, staff.staff_id
  `);
  return rows.map((row) => ({
    id: String(row.staff_id),
    code: row.staff_code,
    name: row.staff_name,
    isEnabled: Number(row.is_enabled) === 1,
    linkedAccountId: row.linked_user_id == null ? null : String(row.linked_user_id),
    linkedUsername: row.linked_username || null,
  }));
}

async function lockAndValidateStaffLink(connection, staffId, targetUserId = null) {
  if (staffId == null) return;
  const rows = await queryRows(connection, `
    SELECT staff.staff_id, staff.is_enabled, u.user_id AS linked_user_id
    FROM dim_staff staff
    LEFT JOIN dim_user u ON u.staff_id = staff.staff_id
    WHERE staff.staff_id = ?
    FOR UPDATE OF staff
  `, [staffId]);
  const staff = rows[0];
  if (!staff || Number(staff.is_enabled) !== 1) {
    throw accountError('关联人员不存在或已停用', 400, 'STAFF_NOT_AVAILABLE');
  }
  if (staff.linked_user_id != null && String(staff.linked_user_id) !== String(targetUserId ?? '')) {
    throw accountError('该人员已关联其他登录账号', 409, 'STAFF_ACCOUNT_EXISTS');
  }
}

export async function createAccount(connection, actorUserId, body, options = {}) {
  const input = validateNewAccountInput(body);
  const temporaryPassword = options.temporaryPassword || generateTemporaryPassword();
  validatePassword(temporaryPassword);
  const passwordHash = await hashPassword(temporaryPassword);

  await connection.beginTransaction();
  try {
    await lockAndVerifyAccountManager(connection, actorUserId);
    await lockAndValidateStaffLink(connection, input.staffId);
    const [result] = await connection.execute(
      `INSERT INTO dim_user (
         username, password_hash, display_name, staff_id, role, is_enabled,
         must_change_password, password_changed_at
       ) VALUES (?, ?, ?, ?, ?, 1, 1, NULL)`,
      [input.username, passwordHash, input.displayName, input.staffId, input.role],
    );
    const accountId = Number(result.insertId);
    await writeAudit(connection, {
      actorUserId,
      targetUserId: accountId,
      action: 'account_created',
      details: { username: input.username, role: input.role, staffId: input.staffId, temporaryPasswordIssued: true },
    });
    const created = await findAccountById(connection, accountId);
    await connection.commit();
    return { account: mapAccountRow(created), temporaryPassword };
  } catch (error) {
    await connection.rollback();
    if (isUniqueViolation(error)) {
      throw input.staffId == null
        ? accountError('用户名已存在', 409, 'USERNAME_EXISTS')
        : accountError('用户名已存在或人员已关联其他账号', 409, 'ACCOUNT_IDENTITY_EXISTS');
    }
    throw mapAccountWriteError(error);
  }
}

function parseAccountPatch(body) {
  if (Object.hasOwn(body || {}, 'username')) {
    throw accountError('用户名创建后不可修改', 400, 'USERNAME_IMMUTABLE');
  }
  const patch = {};
  if (Object.hasOwn(body || {}, 'displayName')) patch.displayName = validateDisplayName(body.displayName);
  if (Object.hasOwn(body || {}, 'role')) patch.role = validateRole(body.role);
  if (Object.hasOwn(body || {}, 'staffId')) patch.staffId = validateStaffId(body.staffId);
  if (Object.hasOwn(body || {}, 'isEnabled')) {
    if (typeof body.isEnabled !== 'boolean') {
      throw accountError('启用状态必须为布尔值', 400, 'INVALID_ENABLED_STATE');
    }
    patch.isEnabled = body.isEnabled;
  }
  if (!Object.keys(patch).length) {
    throw accountError('没有可更新的账号字段', 400, 'EMPTY_ACCOUNT_PATCH');
  }
  return patch;
}

async function protectLastEnabledSuperAdmin(connection, current, patch) {
  const removesEnabledSuperAdmin = current.role === 'super_admin'
    && Number(current.is_enabled) === 1
    && (patch.role && patch.role !== 'super_admin' || patch.isEnabled === false);
  if (!removesEnabledSuperAdmin) return;

  const enabledSuperAdmins = await queryRows(
    connection,
    `SELECT user_id
     FROM dim_user
     WHERE role = 'super_admin' AND is_enabled = 1
     ORDER BY user_id
     FOR UPDATE`,
  );
  if (enabledSuperAdmins.length <= 1) {
    throw accountError('必须至少保留一个启用的超级管理员', 409, 'LAST_SUPER_ADMIN');
  }
}

export async function updateAccount(connection, actorUserId, accountIdValue, body) {
  const accountId = validAccountId(accountIdValue);
  const patch = parseAccountPatch(body);

  await connection.beginTransaction();
  try {
    await lockAndVerifyAccountManager(connection, actorUserId);
    const current = await findAccountById(connection, accountId, { forUpdate: true });
    if (!current) throw accountError('账号不存在', 404, 'ACCOUNT_NOT_FOUND');

    if (Number(actorUserId) === accountId) {
      if (patch.role && patch.role !== current.role) {
        throw accountError('不能修改自己的角色', 403, 'SELF_ROLE_CHANGE_FORBIDDEN');
      }
      if (patch.isEnabled === false) {
        throw accountError('不能停用自己的账号', 403, 'SELF_DISABLE_FORBIDDEN');
      }
    }
    await protectLastEnabledSuperAdmin(connection, current, patch);
    if (Object.hasOwn(patch, 'staffId')) await lockAndValidateStaffLink(connection, patch.staffId, accountId);

    const assignments = [];
    const params = [];
    if (patch.displayName != null) {
      assignments.push('display_name = ?');
      params.push(patch.displayName);
    }
    if (patch.role != null) {
      assignments.push('role = ?');
      params.push(patch.role);
    }
    if (Object.hasOwn(patch, 'staffId')) {
      assignments.push('staff_id = ?');
      params.push(patch.staffId);
    }
    if (patch.isEnabled != null) {
      assignments.push('is_enabled = ?');
      params.push(patch.isEnabled ? 1 : 0);
    }
    params.push(accountId);
    await connection.execute(
      `UPDATE dim_user SET ${assignments.join(', ')}, updated_at = NOW() WHERE user_id = ?`,
      params,
    );

    const roleChanged = patch.role != null && patch.role !== current.role;
    const statusChanged = patch.isEnabled != null && patch.isEnabled !== (Number(current.is_enabled) === 1);
    if (roleChanged || statusChanged) {
      await connection.execute('DELETE FROM user_session WHERE user_id = ?', [accountId]);
    }
    await writeAudit(connection, {
      actorUserId,
      targetUserId: accountId,
      action: 'account_updated',
      details: {
        changedFields: Object.keys(patch),
        roleChanged,
        statusChanged,
        invalidatedSessions: roleChanged || statusChanged,
      },
    });
    const updated = await findAccountById(connection, accountId);
    await connection.commit();
    return mapAccountRow(updated);
  } catch (error) {
    await connection.rollback();
    if (isUniqueViolation(error)) {
      throw accountError('该人员已关联其他登录账号', 409, 'STAFF_ACCOUNT_EXISTS');
    }
    throw mapAccountWriteError(error);
  }
}

async function replaceAccountPassword(connection, actorUserId, accountIdValue, password, mustChangePassword) {
  const accountId = validAccountId(accountIdValue);
  const passwordHash = await hashPassword(validatePassword(password));

  await connection.beginTransaction();
  try {
    await lockAndVerifyAccountManager(connection, actorUserId);
    const current = await findAccountById(connection, accountId, { forUpdate: true });
    if (!current) throw accountError('账号不存在', 404, 'ACCOUNT_NOT_FOUND');
    await connection.execute(
      `UPDATE dim_user
       SET password_hash = ?, must_change_password = ?,
           password_changed_at = ${mustChangePassword ? 'NULL' : 'NOW()'}, updated_at = NOW()
       WHERE user_id = ?`,
      [passwordHash, mustChangePassword ? 1 : 0, accountId],
    );
    await connection.execute('DELETE FROM user_session WHERE user_id = ?', [accountId]);
    await writeAudit(connection, {
      actorUserId,
      targetUserId: accountId,
      action: mustChangePassword ? 'password_reset' : 'password_set',
      details: { temporaryPasswordIssued: mustChangePassword, invalidatedSessions: true },
    });
    await connection.commit();
    return { ok: true };
  } catch (error) {
    await connection.rollback();
    throw mapAccountWriteError(error);
  }
}

export async function deleteAccount(connection, actorUserId, accountIdValue) {
  const accountId = validAccountId(accountIdValue);
  if (Number(actorUserId) === accountId) {
    throw accountError('不能删除自己的账号', 403, 'SELF_DELETE_FORBIDDEN');
  }

  await connection.beginTransaction();
  try {
    await lockAndVerifyAccountManager(connection, actorUserId);
    const current = await findAccountById(connection, accountId, { forUpdate: true });
    if (!current) throw accountError('账号不存在', 404, 'ACCOUNT_NOT_FOUND');
    // 删除等同于移除该账号，套用与停用/降权相同的最后一名超管保护。
    await protectLastEnabledSuperAdmin(connection, current, { isEnabled: false });

    // 审计先写、账号后删：target_user_id 外键为 ON DELETE SET NULL，删除后仅置空关联，
    // 用户名等信息保留在 metadata 中，操作留痕不丢。
    await writeAudit(connection, {
      actorUserId,
      targetUserId: accountId,
      action: 'account_deleted',
      details: { username: current.username, role: current.role, invalidatedSessions: true },
    });
    // actor_user_id 外键为 RESTRICT，会挡下删除；但账号“对自己”的生命周期留痕
    // （actor==target，如自助改密）与已置空的 target 记录同性质，删除时一并清掉，
    // 不再阻断删除。对其他账号或业务数据的跨账号操作仍会命中 RESTRICT，走停用兜底。
    // account_deleted 由上方 writeAudit 写入，其 actor 为操作人而非本账号，故不受影响。
    await connection.execute(
      'DELETE FROM admin_audit_log WHERE actor_user_id = ? AND target_user_id = ?',
      [accountId, accountId],
    );
    await connection.execute('DELETE FROM user_session WHERE user_id = ?', [accountId]);
    await connection.execute('DELETE FROM dim_user WHERE user_id = ?', [accountId]);
    await connection.commit();
    return { ok: true, deletedId: accountId, username: current.username };
  } catch (error) {
    await connection.rollback();
    if (isForeignKeyViolation(error)) {
      throw accountError('该账号存在操作或审计记录，无法直接删除，请改用停用', 409, 'ACCOUNT_HAS_HISTORY');
    }
    throw mapAccountWriteError(error);
  }
}

export async function resetAccountPassword(connection, actorUserId, accountId, options = {}) {
  const temporaryPassword = options.temporaryPassword || generateTemporaryPassword();
  await replaceAccountPassword(connection, actorUserId, accountId, temporaryPassword, true);
  return { ok: true, temporaryPassword };
}

function accountIdFromRequest(req) {
  const pathname = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`).pathname;
  const match = pathname.match(/^\/api\/admin\/accounts\/(\d+)(?:\/(?:password|reset-password))?$/);
  if (!match) throw accountError('账号接口路径不合法', 400, 'INVALID_ACCOUNT_PATH');
  return validAccountId(match[1]);
}

function hasAccountManagementPermission(req, res) {
  const gateError = authenticationGateError(req.user);
  if (gateError) {
    sendJson(res, gateError.status, gateError.payload);
    return false;
  }
  if (req.user.permissions?.canManageAccounts !== true) {
    sendJson(res, 403, { error: '当前账号无账户管理权限' });
    return false;
  }
  return true;
}

async function withAccountConnection(res, operation) {
  const connection = await createDbConnection();
  try {
    return await operation(connection);
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.message, code: error.code });
    return undefined;
  } finally {
    await connection.end();
  }
}

/** GET/POST /api/admin/accounts */
export async function handleAdminAccountsRequest(req, res) {
  if (!hasAccountManagementPermission(req, res)) return;
  if (req.method === 'GET') {
    await withAccountConnection(res, async (connection) => {
      const [accounts, staff] = await Promise.all([
        listAccounts(connection),
        listAccountStaff(connection),
      ]);
      sendJson(res, 200, { accounts, staff });
    });
    return;
  }
  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, error.statusCode || 400, { error: error.message, code: error.code });
      return;
    }
    await withAccountConnection(res, async (connection) => {
      const result = await createAccount(connection, req.user.id, body);
      sendJson(res, 201, result);
    });
    return;
  }
  sendJson(res, 405, { error: '不支持的请求方法' });
}

/** PATCH /api/admin/accounts/:id */
export async function handleAdminAccountUpdateRequest(req, res) {
  if (!hasAccountManagementPermission(req, res)) return;
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, error.statusCode || 400, { error: error.message, code: error.code });
    return;
  }
  await withAccountConnection(res, async (connection) => {
    const account = await updateAccount(connection, req.user.id, accountIdFromRequest(req), body);
    sendJson(res, 200, { account });
  });
}

/** DELETE /api/admin/accounts/:id */
export async function handleAdminAccountDeleteRequest(req, res) {
  if (!hasAccountManagementPermission(req, res)) return;
  await withAccountConnection(res, async (connection) => {
    const result = await deleteAccount(connection, req.user.id, accountIdFromRequest(req));
    sendJson(res, 200, result);
  });
}

/** POST /api/admin/accounts/:id/reset-password */
export async function handleAdminAccountResetPasswordRequest(req, res) {
  if (!hasAccountManagementPermission(req, res)) return;
  await withAccountConnection(res, async (connection) => {
    const result = await resetAccountPassword(connection, req.user.id, accountIdFromRequest(req));
    sendJson(res, 200, result);
  });
}
