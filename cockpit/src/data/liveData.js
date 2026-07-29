/*
 * 更新时间: 2026-07-17 19:20:00 CST
 * 更新内容: 经营数据支持指定分析月份，并与外部积分快照分开应用。
 */
import { applyBusinessDashboardSnapshot, applyComputeDashboardSnapshot } from './mock.js';
import { notifyAuthResponse } from '../lib/auth.js';

async function fetchJson(fetchImpl, path, { signal } = {}) {
  const response = await fetchImpl(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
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

export async function loadDashboardData({
  month = '',
  signal,
  applySnapshot = true,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载真实数据库数据。');
  }
  const query = month ? `?month=${encodeURIComponent(month)}` : '';
  const dashboardPayload = await fetchJson(fetchImpl, `/api/dashboard-data${query}`, { signal });
  if (applySnapshot) applyBusinessDashboardSnapshot(dashboardPayload);
  return dashboardPayload;
}

export async function loadComputeData({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载积分数据。');
  }
  const computePayload = await fetchJson(fetchImpl, '/api/compute-data');
  applyComputeDashboardSnapshot(computePayload);
  return computePayload;
}

export async function loadComputeCustomerPage({ page = 1, pageSize = 200, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载积分客户分页数据。');
  }

  return fetchJson(fetchImpl, `/api/compute-customers?page=${page}&pageSize=${pageSize}`);
}
