/*
 * 更新时间: 2026-07-27 10:00:00 CST
 * 更新内容: 超级管理员两步验证（TOTP）按设备管理：列出设备、添加设备、删除设备、主开关启停（关闭需当前密码）。
 *          添加改为「票据式」：起草阶段只签发加密票据不落库，确认通过才写入已确认设备，
 *          未完成的绑定不会残留无法访问的草稿行。每台设备独立密钥；删除即吊销该设备，删空自动关闭主开关。
 *          仅 super_admin 本人可调用，关键操作写入审计。
 *          核心逻辑抽为接收连接的纯函数便于单测；HTTP 处理器仅做连接与错误翻译，写操作后回传最新列表。
 */
import QRCode from 'qrcode';

import { readJsonBody, sendJson, verifyPassword } from './auth.js';
import { createDbConnection, queryRows } from './db.js';
import { decryptSecret, encryptSecret } from './secretVault.js';
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from './totp.js';

const ISSUER = '福客经营驾驶舱';
const LABEL_MAX = 64;
// 起草票据的有效期：足够扫码并读一次动态码，过期后需重新添加。
const DRAFT_TTL_MS = 10 * 60 * 1000;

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

function fetchDeviceRows(connection, userId) {
  return queryRows(connection, 'SELECT label, secret FROM dim_user_totp_device WHERE user_id = ?', [userId]);
}

// 名称需可区分，否则删除时无法判断该吊销哪一台；比对忽略大小写与首尾空格。
function hasSameLabel(rows, clean) {
  return rows.some((row) => String(row.label).trim().toLowerCase() === clean.toLowerCase());
}

/**
 * 起草一台设备：校验名称后生成密钥并签发加密票据，**不落库**。
 * 未完成确认的绑定不会留下任何记录，避免产生无法访问的僵尸草稿行。
 */
export async function addTotpDevice(connection, user, label) {
  const clean = String(label || '').trim();
  if (!clean) throw totpError('请输入设备名称', 400, 'LABEL_REQUIRED');
  if (clean.length > LABEL_MAX) throw totpError(`设备名称不能超过 ${LABEL_MAX} 个字符`, 400, 'LABEL_TOO_LONG');
  // 重名在起草阶段就拦下，避免用户扫完码才被拒。
  if (hasSameLabel(await fetchDeviceRows(connection, user.id), clean)) {
    throw totpError('设备名称已存在，请换一个名称', 409, 'LABEL_DUPLICATE');
  }
  const secret = generateTotpSecret();
  // 票据用同一把主密钥加密：内容防篡改，且绑定用户与有效期；客户端只当作不透明字符串回传。
  const ticket = encryptSecret(JSON.stringify({
    u: user.id, l: clean, s: secret, e: Date.now() + DRAFT_TTL_MS,
  }));
  const otpauthUri = buildOtpauthUri({ secret, accountName: `${user.username}·${clean}`, issuer: ISSUER });
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 220 });
  return { ticket, secret, otpauthUri, qrDataUrl };
}

function readDraftTicket(user, ticket) {
  let draft;
  try {
    draft = JSON.parse(decryptSecret(String(ticket || '')));
  } catch {
    throw totpError('绑定信息已失效，请重新添加设备', 400, 'TICKET_INVALID');
  }
  if (!draft || Number(draft.u) !== Number(user.id)) {
    throw totpError('绑定信息已失效，请重新添加设备', 400, 'TICKET_INVALID');
  }
  if (!Number(draft.e) || Number(draft.e) < Date.now()) {
    throw totpError('绑定已超时，请重新添加设备', 400, 'TICKET_EXPIRED');
  }
  return draft;
}

/** 校验票据中的口令并落库为已确认设备；首台确认即自动开启主开关。 */
export async function confirmTotpDevice(connection, user, ticket, token) {
  const draft = readDraftTicket(user, ticket);
  if (!verifyTotp(draft.s, token)) throw totpError('验证码错误，请对照验证器 App 重新输入', 400, 'TOTP_INVALID');

  const existing = await fetchDeviceRows(connection, user.id);
  // 起草到确认之间可能已新增同名设备，落库前再判一次。
  if (hasSameLabel(existing, draft.l)) {
    throw totpError('设备名称已存在，请换一个名称', 409, 'LABEL_DUPLICATE');
  }
  // 同一密钥只允许绑定一次：票据在有效期内可被重复提交，若不拦截会生成共用密钥的重复行，
  // 那样删除其中一行并不能真正吊销该设备。
  if (existing.some((row) => decryptSecret(row.secret) === draft.s)) {
    throw totpError('该设备已绑定，无需重复添加', 409, 'DEVICE_ALREADY_BOUND');
  }
  // 确认通过才写库：密钥静态加密，且直接标记为已确认，不存在中间态。
  const [result] = await connection.execute(
    'INSERT INTO dim_user_totp_device (user_id, label, secret, confirmed_at) VALUES (?, ?, ?, NOW())',
    [user.id, draft.l, encryptSecret(draft.s)],
  );
  await setEnabled(connection, user.id, true);
  await writeAudit(connection, user.id, 'totp_device_added', { deviceId: Number(result?.insertId) });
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

/** POST /api/auth/totp/devices { label } —— 起草设备并签发票据（不落库，不回列表）。 */
export async function handleTotpDeviceAddRequest(req, res) {
  await runWithBody(req, res, (conn, body) => addTotpDevice(conn, req.user, body?.label), { respondWithList: false });
}

/** POST /api/auth/totp/confirm-device { ticket, token } */
export async function handleTotpDeviceConfirmRequest(req, res) {
  await runWithBody(req, res, (conn, body) => confirmTotpDevice(conn, req.user, body?.ticket, body?.token));
}

/** POST /api/auth/totp/devices/remove { deviceId } */
export async function handleTotpDeviceRemoveRequest(req, res) {
  await runWithBody(req, res, (conn, body) => removeTotpDevice(conn, req.user, body?.deviceId));
}

/** POST /api/auth/totp/toggle { enabled, currentPassword } */
export async function handleTotpToggleRequest(req, res) {
  await runWithBody(req, res, (conn, body) => setTotpEnabled(conn, req.user, body?.enabled === true, body?.currentPassword));
}
