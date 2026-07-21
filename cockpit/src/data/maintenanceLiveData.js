import { notifyAuthResponse } from '../lib/auth.js';

/**
 * 拉取某维护页的真实数据库快照。
 * @param {string} page pageKey（update-monitor-maintenance / target-maintenance / cost-maintenance / org-maintenance / channel-maintenance / presale-trial-maintenance / delivery-maintenance）
 * @param {number} year 年份
 * @returns {Promise<object>} 形如 { orgTree, rows } / { channels, rows, laborRows } / { departments, users } / { groups, sources } / { summary: { orders, targets, engineers } }
 */
export async function fetchMaintenanceData(page, year, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境不支持 fetch，无法加载维护页数据。');
  }
  const url = `/api/maintenance/data?page=${encodeURIComponent(page)}&year=${encodeURIComponent(year)}`;
  const response = await fetchImpl(url, {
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
    throw new Error(payload?.error || `维护页数据接口返回 ${response.status}`);
  }
  return payload?.data ?? {};
}
