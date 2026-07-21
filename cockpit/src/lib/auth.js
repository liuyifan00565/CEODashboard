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

/** 登录成功返回 user；失败抛出带中文提示的 Error。 */
export async function login(username, password) {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await parseJson(response);
  if (!response.ok) {
    throw new Error(body?.error || '登录失败');
  }
  return body.user;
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

export async function setAccountPassword(accountId, password) {
  return requestJson(`/api/admin/accounts/${encodeURIComponent(accountId)}/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
}

export async function resetAccountPassword(accountId) {
  return requestJson(`/api/admin/accounts/${encodeURIComponent(accountId)}/reset-password`, {
    method: 'POST',
  });
}
