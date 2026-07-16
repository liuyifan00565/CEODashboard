/*
 * 更新时间: 2026-07-16 19:09:00 CST
 * 更新内容: 恢复 lyf 账号的数据维护查看权限，避免旧角色权限字段为 0 时隐藏数据维护入口。
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { createDbConnection, queryRows } from './db.js';

const scrypt = promisify(scryptCallback);

const SESSION_COOKIE = 'ceo_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天
const SKIP_AUTO_LOGIN_COOKIE = 'ceo_skip_auto_login';
const SKIP_AUTO_LOGIN_TTL_SECONDS = 60 * 60; // 退出后 1 小时内停用自动登录，方便测试其它账号
const SCRYPT_KEYLEN = 64;
const MAINTENANCE_ACCESS_ACCOUNT_OVERRIDES = new Set(['lyf']);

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

function isHttps(req) {
  return req.headers?.['x-forwarded-proto'] === 'https';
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
  if (isHttps(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function clearSessionCookie(req, res) {
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) attrs.push('Secure');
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
  if (isHttps(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function clearSkipAutoLoginCookie(req, res) {
  const attrs = [`${SKIP_AUTO_LOGIN_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) attrs.push('Secure');
  appendSetCookie(res, attrs.join('; '));
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('请求体过大'));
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
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function toUserPayload(row) {
  const hasAccountOverride = MAINTENANCE_ACCESS_ACCOUNT_OVERRIDES.has(String(row.username || '').toLowerCase())
    || MAINTENANCE_ACCESS_ACCOUNT_OVERRIDES.has(String(row.role || '').toLowerCase());
  return {
    id: row.user_id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    permissions: {
      canAccessMaintenance: hasAccountOverride || Number(row.can_access_maintenance ?? 1) === 1,
    },
  };
}

export function hasMaintenanceAccess(user) {
  return user?.permissions?.canAccessMaintenance !== false;
}

export function getAutoLoginProfile(env = process.env) {
  return {
    username: env.DEFAULT_AUTO_LOGIN_USERNAME || 'admin',
    password: env.DEFAULT_AUTO_LOGIN_PASSWORD || '12345678',
    displayName: env.DEFAULT_AUTO_LOGIN_DISPLAY_NAME || '管理员',
    role: env.DEFAULT_AUTO_LOGIN_ROLE || 'admin',
  };
}

export function shouldSkipAutoLogin(req) {
  return parseCookies(req).get(SKIP_AUTO_LOGIN_COOKIE) === '1';
}

async function findUserByUsername(connection, username) {
  const rows = await queryRows(
    connection,
    `SELECT u.user_id, u.username, u.password_hash, u.display_name, u.role, u.is_enabled,
            COALESCE(r.can_access_maintenance, 1) AS can_access_maintenance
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
    const passwordHash = await hashPassword(profile.password);
    await connection.execute(
      `INSERT INTO dim_user (username, password_hash, display_name, role, is_enabled)
       VALUES (?, ?, ?, ?, 1)`,
      [profile.username, passwordHash, profile.displayName, profile.role],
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
            COALESCE(r.can_access_maintenance, 1) AS can_access_maintenance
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

/** POST /api/auth/login { username, password } */
export async function handleAuthLoginRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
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
    if (!user || Number(user.is_enabled) !== 1) {
      sendJson(res, 401, { error: '账号或密码错误' });
      return;
    }
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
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
    if (shouldSkipAutoLogin(req)) {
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

/**
 * 供后续接入权限体系时复用：包一层 session 校验，未登录直接 401，已登录把 user 挂到 req.user 再调用 handler。
 * 本次未接入既有业务接口。
 */
export function requireAuth(handler) {
  return async function wrapped(req, res) {
    const token = parseCookies(req).get(SESSION_COOKIE);
    const connection = await createDbConnection();
    let user;
    try {
      user = await getSessionUser(connection, token);
    } finally {
      await connection.end();
    }
    if (!user) {
      sendJson(res, 401, { error: '请先登录' });
      return;
    }
    req.user = user;
    return handler(req, res);
  };
}

export function requireMaintenanceAccess(handler) {
  return requireAuth((req, res) => {
    if (!hasMaintenanceAccess(req.user)) {
      sendJson(res, 403, { error: '当前账号无数据维护权限' });
      return undefined;
    }
    return handler(req, res);
  });
}
