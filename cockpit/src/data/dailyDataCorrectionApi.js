import { authAwareFetch } from '../lib/auth.js';

const DAILY_DATA_BASE = '/api/maintenance/daily-data';
const AMBIGUOUS_STATUS = new Set([408, 425, 429]);

export class DailyDataApiError extends Error {
  constructor(message, { status = 0, code = '', body = null, ambiguous = false } = {}) {
    super(message);
    this.name = 'DailyDataApiError';
    this.status = status;
    this.code = code;
    this.body = body;
    this.ambiguous = ambiguous;
  }
}

async function parseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorMessage(body, fallback) {
  return body?.error || body?.message || fallback;
}

async function requestJson(path, options = {}, { mutation = false } = {}) {
  let response;
  try {
    response = await authAwareFetch(path, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (error) {
    throw new DailyDataApiError(error?.message || '网络连接失败', {
      code: 'NETWORK_ERROR',
      ambiguous: mutation,
    });
  }

  const body = await parseJson(response);
  if (!response.ok) {
    throw new DailyDataApiError(
      errorMessage(body, `请求失败（${response.status}）`),
      {
        status: response.status,
        code: body?.code || '',
        body,
        ambiguous: mutation && (AMBIGUOUS_STATUS.has(response.status) || response.status >= 500),
      },
    );
  }
  return body ?? {};
}

function searchParams(entries) {
  const params = new URLSearchParams();
  Object.entries(entries).forEach(([key, value]) => {
    if (value == null || value === '') return;
    params.set(key, String(value));
  });
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function chinaDateKey(now = Date.now(), offsetDays = 0) {
  const time = now instanceof Date ? now.getTime() : Number(now);
  const safeTime = Number.isFinite(time) ? time : Date.now();
  return new Date(safeTime + (8 * 60 * 60 * 1000) + (offsetDays * 24 * 60 * 60 * 1000))
    .toISOString()
    .slice(0, 10);
}

export function defaultDailyDataDate(now = Date.now()) {
  return chinaDateKey(now, -1);
}

export function shiftDateKey(dateKey, offsetDays) {
  const timestamp = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return dateKey;
  return new Date(timestamp + (offsetDays * 24 * 60 * 60 * 1000)).toISOString().slice(0, 10);
}

export function createDailyDataRequestKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `daily-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function loadDailyDataMeta({ signal } = {}) {
  return requestJson(`${DAILY_DATA_BASE}/meta`, { signal });
}

export function loadDailyDataCalendar(month, { signal } = {}) {
  return requestJson(`${DAILY_DATA_BASE}/calendar${searchParams({ month })}`, { signal });
}

export function loadDailyDataRows({ dataset, date, cursor = '', limit = 100, signal } = {}) {
  return requestJson(
    `${DAILY_DATA_BASE}/${encodeURIComponent(dataset)}${searchParams({ date, cursor, limit })}`,
    { signal },
  );
}

export function previewDailyDataChanges(payload, { signal } = {}) {
  return requestJson(`${DAILY_DATA_BASE}/preview`, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
}

export function executeDailyDataChanges(payload, { signal } = {}) {
  return requestJson(`${DAILY_DATA_BASE}/execute`, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  }, { mutation: true });
}

export function loadDailyDataChanges({ date = '', cursor = '', limit = 50, signal } = {}) {
  return requestJson(
    `${DAILY_DATA_BASE}/changes${searchParams({ date, cursor, limit })}`,
    { signal },
  );
}

export function loadDailyDataChangeByRequestKey(requestKey, { signal } = {}) {
  return requestJson(
    `${DAILY_DATA_BASE}/changes/by-request/${encodeURIComponent(requestKey)}`,
    { signal },
  );
}

export function previewDailyDataUndo(changeId, { signal } = {}) {
  return requestJson(
    `${DAILY_DATA_BASE}/changes/${encodeURIComponent(changeId)}/undo/preview`,
    { method: 'POST', signal },
  );
}

export function executeDailyDataUndo(changeId, payload, { signal } = {}) {
  return requestJson(
    `${DAILY_DATA_BASE}/changes/${encodeURIComponent(changeId)}/undo/execute`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
    { mutation: true },
  );
}
