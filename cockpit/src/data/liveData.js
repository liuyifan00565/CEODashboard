import { applyDashboardDataSnapshot } from './mock.js';
import { notifyAuthResponse } from '../lib/auth.js';

async function fetchJson(fetchImpl, path) {
  const response = await fetchImpl(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  notifyAuthResponse(response);

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(payload?.error || `真实数据接口返回 ${response.status}`);
  }

  return payload;
}

export async function loadDashboardData({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载真实数据库数据。');
  }
  const dashboardPayload = await fetchJson(fetchImpl, '/api/dashboard-data');
  applyDashboardDataSnapshot(dashboardPayload);
  return dashboardPayload;
}

export async function loadComputeData({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载算力数据。');
  }
  const computePayload = await fetchJson(fetchImpl, '/api/compute-data');
  applyDashboardDataSnapshot(computePayload);
  return computePayload;
}

export async function loadComputeCustomerPage({ page = 1, pageSize = 200, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载算力客户分页数据。');
  }

  return fetchJson(fetchImpl, `/api/compute-customers?page=${page}&pageSize=${pageSize}`);
}
