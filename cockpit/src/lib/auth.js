async function parseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const AUTH_REFRESH_EVENT = 'ceo-dashboard:auth-refresh';

export function notifyAuthResponse(response) {
  if (response?.status !== 401 && response?.status !== 428) return;
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new window.CustomEvent(AUTH_REFRESH_EVENT, {
    detail: { status: response.status },
  }));
}

export async function authAwareFetch(input, init = {}) {
  const response = await globalThis.fetch(input, {
    credentials: 'include',
    ...init,
  });
  notifyAuthResponse(response);
  return response;
}

async function requestJson(path, init = {}) {
  const response = await authAwareFetch(path, init);
  const body = await parseJson(response);
  if (!response.ok) {
    const error = new Error(body?.error || `请求失败（${response.status}）`);
    error.status = response.status;
    error.code = body?.code || '';
    error.details = body;
    throw error;
  }
  return body ?? {};
}

/** 查询当前登录状态；仅 401 表示未登录，其它故障交给页面保留当前身份并重试。 */
export async function fetchCurrentUser() {
  const response = await fetch('/api/auth/me', { credentials: 'include' });
  const body = await parseJson(response);
  if (response.status === 401) return null;
  if (!response.ok) {
    const error = new Error(body?.error || `身份服务暂时不可用（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return body?.user ?? null;
}

/**
 * 登录：返回 { user } 表示成功；返回 { totpRequired: true } 表示密码正确但需再输两步验证码。
 * 失败抛出带中文提示的 Error，并在 error 上带 code / totpRequired / retryAfterSeconds 供页面区分。
 */
export async function login(username, password, token) {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, token }),
  });
  const body = await parseJson(response);
  if (response.ok) {
    if (body?.totpRequired) return { totpRequired: true };
    return { user: body.user };
  }
  const error = new Error(body?.error || '登录失败');
  error.code = body?.code || '';
  error.totpRequired = body?.totpRequired === true;
  error.retryAfterSeconds = body?.retryAfterSeconds;
  throw error;
}

export async function logout() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
}

export async function changePassword(currentPassword, newPassword) {
  const body = await requestJson('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return body.user ?? null;
}

function postJson(path, payload) {
  return requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
}

/** 两步验证状态与设备列表：{ enabled, devices: [{ id, label, createdAt, lastUsedAt }] }。 */
export async function fetchTotpDevices() {
  return requestJson('/api/auth/totp/devices', { headers: { Accept: 'application/json' }, cache: 'no-store' });
}

/** 起草一台待确认设备：返回 { deviceId, secret, otpauthUri, qrDataUrl }。 */
export async function addTotpDevice(label) {
  return postJson('/api/auth/totp/devices', { label });
}

/** 确认设备：校验验证码后启用；返回最新 { enabled, devices }。 */
export async function confirmTotpDevice(deviceId, token) {
  return postJson('/api/auth/totp/confirm-device', { deviceId, token });
}

/** 删除设备（吊销其密钥）；返回最新 { enabled, devices }。 */
export async function removeTotpDevice(deviceId) {
  return postJson('/api/auth/totp/remove-device', { deviceId });
}

/** 主开关启停：关闭需当前密码；返回最新 { enabled, devices }。 */
export async function toggleTotp(enabled, currentPassword) {
  return postJson('/api/auth/totp/toggle', { enabled, currentPassword });
}

export async function fetchAccountManagement() {
  const body = await requestJson('/api/admin/accounts', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return {
    accounts: Array.isArray(body.accounts) ? body.accounts : [],
    staff: Array.isArray(body.staff) ? body.staff : [],
  };
}

export async function fetchAccounts() {
  return (await fetchAccountManagement()).accounts;
}

export async function createAccount(account) {
  return requestJson('/api/admin/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  });
}

export async function updateAccount(accountId, patch) {
  return requestJson(`/api/admin/accounts/${encodeURIComponent(accountId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteAccount(accountId) {
  return requestJson(`/api/admin/accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
  });
}

export async function resetAccountPassword(accountId) {
  return requestJson(`/api/admin/accounts/${encodeURIComponent(accountId)}/reset-password`, {
    method: 'POST',
  });
}
