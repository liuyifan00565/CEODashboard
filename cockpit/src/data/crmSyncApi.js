import { authAwareFetch } from '../lib/auth.js';

export class CrmSyncApiError extends Error {
  constructor(message, { status = 0, code = '', details = null } = {}) {
    super(message);
    this.name = 'CrmSyncApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function requestSync(path, options = {}) {
  const response = await authAwareFetch(path, {
    headers: { Accept: 'application/json' },
    ...options,
  });
  const body = await parseJson(response);
  if (!response.ok) {
    throw new CrmSyncApiError(body?.error || `CRM sync request failed (${response.status}).`, {
      status: response.status,
      code: body?.code || '',
      details: body,
    });
  }
  return body?.sync ?? null;
}

export function fetchCrmSyncStatus({ signal } = {}) {
  return requestSync('/api/crm-sync/status', {
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  });
}

export function startCrmSync({ signal } = {}) {
  return requestSync('/api/crm-sync', {
    method: 'POST',
    ...(signal ? { signal } : {}),
  });
}
