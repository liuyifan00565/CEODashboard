/*
 * 更新时间: 2026-07-24 18:00:00 CST
 * 更新内容: 超级管理员两步验证（TOTP）改为按设备管理：列出设备、添加设备（起草+确认）、删除设备、
 *          主开关启停（关闭需当前密码）。每台设备独立密钥；删除即吊销该设备，删空自动关闭主开关；
 *          首台设备确认即自动开启。仅 super_admin 本人可调用，关键操作写入审计。
 *          核心逻辑抽为接收连接的纯函数便于单测；HTTP 处理器仅做连接与错误翻译，写操作后回传最新列表。
 */
import QRCode from 'qrcode';

import { readJsonBody, sendJson, verifyPassword } from './auth.js';
import { createDbConnection, queryRows } from './db.js';
import { decryptSecret, encryptSecret } from './secretVault.js';
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from './totp.js';

const ISSUER = '福客经营驾驶舱';
const LABEL_MAX = 64;

function totpError(message, statusCode, code) {
  return Object.assign(new Error(message), { statusCode, code });
}

async function writeAudit(connection, userId, actionType, metadata) {
  await connection.execute(
    `INSERT INTO admin_audit_log (
       actor_user_id, target_user_id, action_type, status,
       target_type, target_id, metadata_json, error_summary
     ) VALUES (?, ?, ?, 'success', 'account', ?, ?, NULL)`,
    [userId, userId, actionType, String(userId), JSON.stringify(metadata || {})],
  );
}

async function setEnabled(connection, userId, enabled) {
  await connection.execute(
    `INSERT INTO dim_user_totp (user_id, is_enabled, updated_at)
     VALUES (?, ?, NOW())
     ON CONFLICT (user_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled, updated_at = NOW()`,
    [userId, enabled ? 1 : 0],
  );
}

async function countConfirmedDevices(connection, userId) {
  const rows = await queryRows(
    connection,
    'SELECT COUNT(*) AS n FROM dim_user_totp_device WHERE user_id = ? AND confirmed_at IS NOT NULL',
    [userId],
  );
  return Number(rows[0]?.n || 0);
}

/** 主开关状态 + 已确认设备列表（不含密钥）。 */
export async function listTotpDevices(connection, user) {
  const stateRows = await queryRows(connection, 'SELECT is_enabled FROM dim_user_totp WHERE user_id = ? LIMIT 1', [user.id]);
  const enabled = stateRows.length > 0 && Number(stateRows[0].is_enabled) === 1;
  const rows = await queryRows(
    connection,
    `SELECT id, label, created_at, last_used_at FROM dim_user_totp_device
     WHERE user_id = ? AND confirmed_at IS NOT NULL
     ORDER BY created_at`,
    [user.id],
  );
  return {
    enabled,
    devices: rows.map((d) => ({
      id: Number(d.id),
      label: d.label,
      createdAt: d.created_at,
      lastUsedAt: d.last_used_at,
    })),
  };
}

/** 起草一台待确认设备（独立密钥），返回二维码与密钥文本。 */
export async function addTotpDevice(connection, user, label) {
  const clean = String(label || '').trim();
  if (!clean) throw totpError('请输入设备名称', 400, 'LABEL_REQUIRED');
  if (clean.length > LABEL_MAX) throw totpError(`设备名称不能超过 ${LABEL_MAX} 个字符`, 400, 'LABEL_TOO_LONG');
  const secret = generateTotpSecret();
  // 密钥静态加密落库；明文仅用于本次二维码/手动录入，不入库。
  const [result] = await connection.execute(
    'INSERT INTO dim_user_totp_device (user_id, label, secret) VALUES (?, ?, ?)',
    [user.id, clean, encryptSecret(secret)],
  );
  const deviceId = Number(result?.insertId);
  const otpauthUri = buildOtpauthUri({ secret, accountName: `${user.username}·${clean}`, issuer: ISSUER });
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 220 });
  return { deviceId, secret, otpauthUri, qrDataUrl };
}

/** 校验待确认设备的口令并确认；首台确认即自动开启主开关。 */
export async function confirmTotpDevice(connection, user, deviceId, token) {
  const rows = await queryRows(
    connection,
    'SELECT id, secret FROM dim_user_totp_device WHERE id = ? AND user_id = ? LIMIT 1',
    [deviceId, user.id],
  );
  const device = rows[0];
  if (!device) throw totpError('设备不存在或已被移除', 404, 'DEVICE_NOT_FOUND');
  if (!verifyTotp(decryptSecret(device.secret), token)) throw totpError('验证码错误，请对照验证器 App 重新输入', 400, 'TOTP_INVALID');
  await connection.execute('UPDATE dim_user_totp_device SET confirmed_at = NOW() WHERE id = ?', [device.id]);
  await setEnabled(connection, user.id, true);
  await writeAudit(connection, user.id, 'totp_device_added', { deviceId: Number(device.id) });
  return { ok: true };
}

/** 删除一台设备（吊销其密钥）；删空后自动关闭主开关。 */
export async function removeTotpDevice(connection, user, deviceId) {
  const [result] = await connection.execute(
    'DELETE FROM dim_user_totp_device WHERE id = ? AND user_id = ?',
    [deviceId, user.id],
  );
  if (!Number(result?.affectedRows)) throw totpError('设备不存在或已被移除', 404, 'DEVICE_NOT_FOUND');
  if (await countConfirmedDevices(connection, user.id) === 0) {
    await connection.execute('UPDATE dim_user_totp SET is_enabled = 0, updated_at = NOW() WHERE user_id = ?', [user.id]);
  }
  await writeAudit(connection, user.id, 'totp_device_removed', { deviceId: Number(deviceId) });
  return { ok: true };
}

/** 主开关：开启需已有确认设备；关闭需当前密码（设备保留）。 */
export async function setTotpEnabled(connection, user, enabled, currentPassword) {
  if (enabled) {
    if (await countConfirmedDevices(connection, user.id) === 0) {
      throw totpError('请先添加至少一台设备再启用', 400, 'NO_DEVICE');
    }
    await setEnabled(connection, user.id, true);
    await writeAudit(connection, user.id, 'totp_enabled', {});
  } else {
    const rows = await queryRows(
      connection,
      'SELECT password_hash FROM dim_user WHERE user_id = ? AND is_enabled = 1 LIMIT 1',
      [user.id],
    );
    const account = rows[0];
    if (!account || !(await verifyPassword(String(currentPassword || ''), account.password_hash))) {
      throw totpError('当前密码错误', 400, 'CURRENT_PASSWORD_INVALID');
    }
    await connection.execute('UPDATE dim_user_totp SET is_enabled = 0, updated_at = NOW() WHERE user_id = ?', [user.id]);
    await writeAudit(connection, user.id, 'totp_disabled', {});
  }
  return { ok: true };
}

// —— HTTP 处理器：打开连接、翻译错误码，req.user 由 requireSuperAdminRole 注入 —— //

async function runWithBody(req, res, handler, { respondWithList = true } = {}) {
  let body = {};
  if (req.method !== 'GET') {
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, error.statusCode || 400, { error: error.message, code: error.code });
      return;
    }
  }
  const connection = await createDbConnection();
  try {
    const direct = await handler(connection, body);
    if (respondWithList) {
      sendJson(res, 200, await listTotpDevices(connection, req.user));
    } else {
      sendJson(res, 200, direct);
    }
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.message, code: error.code });
  } finally {
    await connection.end();
  }
}

/** GET /api/auth/totp/devices */
export async function handleTotpDevicesRequest(req, res) {
  await runWithBody(req, res, () => {}, { respondWithList: true });
}

/** POST /api/auth/totp/devices { label } —— 起草设备，返回二维码/密钥（不回列表）。 */
export async function handleTotpDeviceAddRequest(req, res) {
  await runWithBody(req, res, (conn, body) => addTotpDevice(conn, req.user, body?.label), { respondWithList: false });
}

/** POST /api/auth/totp/devices/confirm { deviceId, token } */
export async function handleTotpDeviceConfirmRequest(req, res) {
  await runWithBody(req, res, (conn, body) => confirmTotpDevice(conn, req.user, body?.deviceId, body?.token));
}

/** POST /api/auth/totp/devices/remove { deviceId } */
export async function handleTotpDeviceRemoveRequest(req, res) {
  await runWithBody(req, res, (conn, body) => removeTotpDevice(conn, req.user, body?.deviceId));
}

/** POST /api/auth/totp/toggle { enabled, currentPassword } */
export async function handleTotpToggleRequest(req, res) {
  await runWithBody(req, res, (conn, body) => setTotpEnabled(conn, req.user, body?.enabled === true, body?.currentPassword));
}
