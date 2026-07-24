/*
 * 更新时间: 2026-07-17 18:00:00 CST
 * 更新内容: 引入超级管理员、管理员、员工三级权限，生产禁用自动登录并增加强制改密门禁。
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { createDbConnection, queryRows } from './db.js';

const scrypt = promisify(scryptCallback);

const SESSION_COOKIE = 'ceo_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SKIP_AUTO_LOGIN_COOKIE = 'ceo_skip_auto_login';
const SKIP_AUTO_LOGIN_TTL_SECONDS = 60 * 60;
const SCRYPT_KEYLEN = 64;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

export const ACCOUNT_ROLES = Object.freeze(['super_admin', 'admin', 'ceo', 'employee']);

// CEO 是超级管理员的经营视角变体：系统管理（全量数据/日数据修正/账户管理）与超管一致，
// 仅数据维护中的主数据与业务导入页对其隐藏（见 src/lib/permissions.js 的 CEO 限制清单）。
export const SYSTEM_ADMIN_ROLES = Object.freeze(['super_admin', 'ceo']);

const EMPTY_PERMISSIONS = Object.freeze({
  canWriteBusinessData: false,
  canAccessMaintenance: false,
  canManageAccounts: false,
  canBulkImport: false,
  canClearData: false,
});

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(String(password), salt, SCRYPT_KEYLEN);
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const [salt, hex] = String(storedHash || '').split(':');
  if (!salt || !hex) return false;
  const derived = await scrypt(String(password), salt, SCRYPT_KEYLEN);
  const stored = Buffer.from(hex, 'hex');
  if (stored.length !== derived.length) return false;
  return timingSafeEqual(stored, derived);
}

export function validatePassword(password) {
  const value = String(password || '');
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    const error = new Error(`密码长度必须为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位`);
    error.statusCode = 400;
    error.code = 'INVALID_PASSWORD_LENGTH';
    throw error;
  }
  return value;
}

export function parseCookies(req) {
  const header = req.headers?.cookie;
  const map = new Map();
  if (!header) return map;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) map.set(key, decodeURIComponent(value));
  }
  return map;
}

export function isSecureRequest(req, env = process.env) {
  if (String(env.NODE_ENV || '').toLowerCase() === 'production') return true;
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return forwardedProto === 'https' || req.socket?.encrypted === true;
}

function appendSetCookie(res, cookieValue) {
  const existing = res.getHeader?.('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieValue);
    return;
  }
  const cookies = Array.isArray(existing) ? existing : [existing];
  res.setHeader('Set-Cookie', [...cookies, cookieValue]);
}

function setSessionCookie(req, res, token, maxAgeSeconds) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function clearSessionCookie(req, res) {
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecureRequest(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function setSkipAutoLoginCookie(req, res) {
  const attrs = [
    `${SKIP_AUTO_LOGIN_COOKIE}=1`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SKIP_AUTO_LOGIN_TTL_SECONDS}`,
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function clearSkipAutoLoginCookie(req, res) {
  const attrs = [`${SKIP_AUTO_LOGIN_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecureRequest(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

export function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

export function readJsonBody(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { statusCode: 400, code: 'INVALID_JSON' }));
      }
    });
    req.on('error', reject);
  });
}

function isKnownRole(role) {
  return ACCOUNT_ROLES.includes(String(role || ''));
}

export function permissionsFromRow(row) {
  if (!isKnownRole(row?.role)) return { ...EMPTY_PERMISSIONS };
  return {
    canWriteBusinessData: Number(row.can_write_business_data) === 1,
    canAccessMaintenance: Number(row.can_access_maintenance) === 1,
    canManageAccounts: Number(row.can_manage_accounts) === 1,
    canBulkImport: Number(row.can_bulk_import) === 1,
    canClearData: Number(row.can_clear_data) === 1,
  };
}

export function toUserPayload(row) {
  return {
    id: Number(row.user_id),
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    mustChangePassword: Number(row.must_change_password) === 1,
    permissions: permissionsFromRow(row),
  };
}

export function hasMaintenanceAccess(user) {
  return hasPermission(user, 'canAccessMaintenance');
}

export function hasPermission(user, permissionKey) {
  return user?.permissions?.[permissionKey] === true;
}

export function authenticationGateError(user) {
  if (!user) return { status: 401, payload: { error: '请先登录' } };
  if (user.mustChangePassword === true) {
    return {
      status: 428,
      payload: { error: '请先修改临时密码', code: 'PASSWORD_CHANGE_REQUIRED' },
    };
  }
  return null;
}

export function isDevAutoLoginEnabled(env = process.env) {
  return String(env.NODE_ENV || '').toLowerCase() !== 'production'
    && String(env.AUTH_DEV_AUTO_LOGIN || '').toLowerCase() === 'true';
}

export function getAutoLoginProfile(env = process.env) {
  return {
    username: env.AUTH_DEV_AUTO_LOGIN_USERNAME || 'admin',
    password: env.AUTH_DEV_AUTO_LOGIN_PASSWORD || '12345678',
    displayName: env.AUTH_DEV_AUTO_LOGIN_DISPLAY_NAME || '开发超管',
    role: env.AUTH_DEV_AUTO_LOGIN_ROLE || 'super_admin',
  };
}

export function shouldSkipAutoLogin(req) {
  return parseCookies(req).get(SKIP_AUTO_LOGIN_COOKIE) === '1';
}

async function findUserByUsername(connection, username) {
  const rows = await queryRows(
    connection,
    `SELECT u.user_id, u.username, u.password_hash, u.display_name, u.role, u.is_enabled,
            u.must_change_password, r.can_write_business_data, r.can_access_maintenance,
            r.can_manage_accounts, r.can_bulk_import, r.can_clear_data
     FROM dim_user u
     LEFT JOIN dim_role r ON r.role_key = u.role
     WHERE u.username = ?
     LIMIT 1`,
    [username],
  );
  return rows[0] || null;
}

export async function ensureAutoLoginUser(connection, profile = getAutoLoginProfile()) {
  let user = await findUserByUsername(connection, profile.username);
  if (!user) {
    const role = isKnownRole(profile.role) ? profile.role : 'employee';
    const passwordHash = await hashPassword(profile.password);
    await connection.execute(
      `INSERT INTO dim_user (
         username, password_hash, display_name, role, is_enabled,
         must_change_password, password_changed_at
       ) VALUES (?, ?, ?, ?, 1, 0, NOW())`,
      [profile.username, passwordHash, profile.displayName, role],
    );
    user = await findUserByUsername(connection, profile.username);
  }
  if (!user || Number(user.is_enabled) !== 1) return null;
  return toUserPayload(user);
}

export async function createSession(connection, userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await connection.execute(
    'INSERT INTO user_session (session_token, user_id, expires_at) VALUES (?, ?, ?)',
    [token, userId, expiresAt],
  );
  return token;
}

export async function getSessionUser(connection, token) {
  if (!token) return null;
  const rows = await queryRows(
    connection,
    `SELECT u.user_id, u.username, u.display_name, u.role, u.is_enabled,
            u.must_change_password, r.can_write_business_data, r.can_access_maintenance,
            r.can_manage_accounts, r.can_bulk_import, r.can_clear_data
     FROM user_session s
     JOIN dim_user u ON u.user_id = s.user_id
     LEFT JOIN dim_role r ON r.role_key = u.role
     WHERE s.session_token = ? AND s.expires_at > NOW()
     LIMIT 1`,
    [token],
  );
  const user = rows[0];
  if (!user || Number(user.is_enabled) !== 1) return null;
  return toUserPayload(user);
}

export async function deleteSession(connection, token) {
  if (!token) return;
  await connection.execute('DELETE FROM user_session WHERE session_token = ?', [token]);
}

function authError(message, statusCode, code) {
  return Object.assign(new Error(message), { statusCode, code });
}

export async function changeCurrentUserPassword(connection, {
  userId,
  currentSessionToken,
  currentPassword,
  newPassword,
}) {
  const password = validatePassword(newPassword);
  await connection.beginTransaction();
  try {
    const rows = await queryRows(
      connection,
      `SELECT user_id, password_hash, is_enabled, must_change_password
       FROM dim_user
       WHERE user_id = ?
       FOR UPDATE`,
      [userId],
    );
    const user = rows[0];
    if (!user || Number(user.is_enabled) !== 1) {
      throw authError('当前账号不可用', 401, 'ACCOUNT_UNAVAILABLE');
    }
    // 强制首次改密时会话已凭临时密码建立，无需再次核对；自愿改密仍要求验证当前密码，
    // 防止他人借用未退出的会话直接改密。是否强制以锁定后的数据库行为准，不信任客户端。
    if (Number(user.must_change_password) !== 1
        && !(await verifyPassword(currentPassword, user.password_hash))) {
      throw authError('当前密码错误', 400, 'CURRENT_PASSWORD_INVALID');
    }

    const passwordHash = await hashPassword(password);
    await connection.execute(
      `UPDATE dim_user
       SET password_hash = ?, must_change_password = 0,
           password_changed_at = NOW(), updated_at = NOW()
       WHERE user_id = ?`,
      [passwordHash, userId],
    );
    await connection.execute(
      'DELETE FROM user_session WHERE user_id = ? AND session_token <> ?',
      [userId, currentSessionToken],
    );
    await connection.execute(
      `INSERT INTO admin_audit_log (
         actor_user_id, target_user_id, action_type, status,
         target_type, target_id, metadata_json, error_summary
       ) VALUES (?, ?, 'self_password_changed', 'success', 'account', ?, ?, NULL)`,
      [
        userId,
        userId,
        String(userId),
        JSON.stringify({ invalidatedOtherSessions: true }),
      ],
    );
    await connection.commit();
    return { ok: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

/** POST /api/auth/login { username, password } */
export async function handleAuthLoginRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, error.statusCode || 400, { error: error.message, code: error.code });
    return;
  }

  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  if (!username || !password) {
    sendJson(res, 400, { error: '请输入账号和密码' });
    return;
  }

  const connection = await createDbConnection();
  try {
    const user = await findUserByUsername(connection, username);
    if (!user || Number(user.is_enabled) !== 1 || !(await verifyPassword(password, user.password_hash))) {
      sendJson(res, 401, { error: '账号或密码错误' });
      return;
    }
    const token = await createSession(connection, user.user_id);
    setSessionCookie(req, res, token, SESSION_TTL_MS / 1000);
    clearSkipAutoLoginCookie(req, res);
    sendJson(res, 200, { user: toUserPayload(user) });
  } finally {
    await connection.end();
  }
}

/** POST /api/auth/logout */
export async function handleAuthLogoutRequest(req, res) {
  const token = parseCookies(req).get(SESSION_COOKIE);
  const connection = await createDbConnection();
  try {
    await deleteSession(connection, token);
  } finally {
    await connection.end();
  }
  clearSessionCookie(req, res);
  setSkipAutoLoginCookie(req, res);
  sendJson(res, 200, { ok: true });
}

/** GET /api/auth/me */
export async function handleAuthMeRequest(req, res) {
  const token = parseCookies(req).get(SESSION_COOKIE);
  const connection = await createDbConnection();
  try {
    const user = await getSessionUser(connection, token);
    if (user) {
      sendJson(res, 200, { user });
      return;
    }
    if (!isDevAutoLoginEnabled(process.env) || shouldSkipAutoLogin(req)) {
      sendJson(res, 401, { user: null });
      return;
    }
    const autoUser = await ensureAutoLoginUser(connection);
    if (!autoUser) {
      sendJson(res, 401, { user: null });
      return;
    }
    const autoToken = await createSession(connection, autoUser.id);
    setSessionCookie(req, res, autoToken, SESSION_TTL_MS / 1000);
    clearSkipAutoLoginCookie(req, res);
    sendJson(res, 200, { user: autoUser });
  } finally {
    await connection.end();
  }
}

/** POST /api/auth/change-password */
export async function handleAuthChangePasswordRequest(req, res) {
  const token = parseCookies(req).get(SESSION_COOKIE);
  if (!token) {
    sendJson(res, 401, { error: '请先登录' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, error.statusCode || 400, { error: error.message, code: error.code });
    return;
  }

  const connection = await createDbConnection();
  try {
    const user = await getSessionUser(connection, token);
    if (!user) {
      sendJson(res, 401, { error: '请先登录' });
      return;
    }
    await changeCurrentUserPassword(connection, {
      userId: user.id,
      currentSessionToken: token,
      currentPassword: String(body?.currentPassword || ''),
      newPassword: body?.newPassword,
    });
    const updatedUser = await getSessionUser(connection, token);
    sendJson(res, 200, { ok: true, user: updatedUser });
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.message, code: error.code });
  } finally {
    await connection.end();
  }
}

export function requireAuth(handler, { createConnection = createDbConnection } = {}) {
  return async function wrapped(req, res) {
    const token = parseCookies(req).get(SESSION_COOKIE);
    const connection = await createConnection();
    let user;
    try {
      user = await getSessionUser(connection, token);
    } finally {
      await connection.end();
    }
    const gateError = authenticationGateError(user);
    if (gateError) {
      sendJson(res, gateError.status, gateError.payload);
      return undefined;
    }
    req.user = user;
    return handler(req, res);
  };
}

function requirePermission(permissionKey, message, handler, dependencies) {
  return requireAuth((req, res) => {
    if (!hasPermission(req.user, permissionKey)) {
      sendJson(res, 403, { error: message });
      return undefined;
    }
    return handler(req, res);
  }, dependencies);
}

function requireSuperAdminPermission(permissionKey, message, handler, dependencies) {
  return requireAuth((req, res) => {
    if (!SYSTEM_ADMIN_ROLES.includes(req.user?.role)) {
      sendJson(res, 403, { error: '当前功能仅限超级管理员或 CEO 使用' });
      return undefined;
    }
    if (!hasPermission(req.user, permissionKey)) {
      sendJson(res, 403, { error: message });
      return undefined;
    }
    return handler(req, res);
  }, dependencies);
}

export function requireWriteBusinessData(handler, dependencies) {
  return requirePermission('canWriteBusinessData', '当前账号无业务数据写入权限', handler, dependencies);
}

export function requireMaintenanceAccess(handler, dependencies) {
  return requirePermission('canAccessMaintenance', '当前账号无数据维护权限', handler, dependencies);
}

export function requireMaintenanceWriteAccess(handler, dependencies) {
  return requireAuth((req, res) => {
    if (!hasPermission(req.user, 'canAccessMaintenance')) {
      sendJson(res, 403, { error: '当前账号无数据维护权限' });
      return undefined;
    }
    if (!hasPermission(req.user, 'canWriteBusinessData')) {
      sendJson(res, 403, { error: '当前账号无业务数据写入权限' });
      return undefined;
    }
    return handler(req, res);
  }, dependencies);
}

export function requireSuperAdminMaintenanceWriteAccess(handler, dependencies) {
  return requireAuth((req, res) => {
    if (!SYSTEM_ADMIN_ROLES.includes(req.user?.role)) {
      sendJson(res, 403, { error: '日数据修正仅限超级管理员或 CEO 使用' });
      return undefined;
    }
    if (!hasPermission(req.user, 'canAccessMaintenance')) {
      sendJson(res, 403, { error: '当前账号无数据维护权限' });
      return undefined;
    }
    if (!hasPermission(req.user, 'canWriteBusinessData')) {
      sendJson(res, 403, { error: '当前账号无业务数据写入权限' });
      return undefined;
    }
    return handler(req, res);
  }, dependencies);
}

export function requireStrictSuperAdminMaintenanceWriteAccess(handler, dependencies) {
  return requireAuth((req, res) => {
    if (req.user?.role !== 'super_admin') {
      sendJson(res, 403, { error: '当前功能仅限超级管理员使用' });
      return undefined;
    }
    if (!hasPermission(req.user, 'canAccessMaintenance')) {
      sendJson(res, 403, { error: '当前账号无数据维护权限' });
      return undefined;
    }
    if (!hasPermission(req.user, 'canWriteBusinessData')) {
      sendJson(res, 403, { error: '当前账号无业务数据写入权限' });
      return undefined;
    }
    return handler(req, res);
  }, dependencies);
}

export function requireAccountManagement(handler, dependencies) {
  return requireSuperAdminPermission('canManageAccounts', '当前账号无账户管理权限', handler, dependencies);
}

export function requireBulkImportAccess(handler, dependencies) {
  return requireSuperAdminPermission('canBulkImport', '当前账号无全量导入权限', handler, dependencies);
}

export function requireClearDataAccess(handler, dependencies) {
  return requireSuperAdminPermission('canClearData', '当前账号无清空数据权限', handler, dependencies);
}
