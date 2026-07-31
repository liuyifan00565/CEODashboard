export const CURRENT_CUSTOMER_PAGE_SIZE = 50;

export async function loadCurrentCustomers({
  page = 1,
  pageSize = CURRENT_CUSTOMER_PAGE_SIZE,
  searchField = 'nick_name',
  query = '',
  level = 0,
  sortField = 'openedAt',
  sortDir = 'desc',
  statuses = [1, 0, 3],
  excludedLevels = [],
  signal,
  fetchImpl = fetch,
} = {}) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    searchField,
    query,
    level: String(level),
    sortField,
    sortDir,
    // 全部取消勾选时传空串，服务端据此返回空列表；省略参数则等于「未筛选」。
    statuses: statuses.join(','),
    // 被关掉的免费版本等级，空串等于两档都保留。
    excludeLevels: excludedLevels.join(','),
  });
  const response = await fetchImpl(`/api/current-customers?${params}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `客户概览加载失败（HTTP ${response.status}）`);
  }

  return {
    rows: Array.isArray(payload.rows) ? payload.rows : [],
    total: Number(payload.total) || 0,
    page: Number(payload.page) || page,
    pageSize: Number(payload.pageSize) || pageSize,
    fetchedAt: payload.fetchedAt || '',
    refreshedAt: payload.refreshedAt || '',
  };
}

/**
 * 只补新开户账号并刷新最新一批账号的档案与余额，不触发全量同步。
 * 近 30 日用量、累计用量、平均回复率来自积分看板，仍然只有每日全量同步会更新。
 */
export async function refreshCurrentCustomers({ signal, fetchImpl = fetch } = {}) {
  const response = await fetchImpl('/api/current-customers/refresh', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `新客户刷新失败（HTTP ${response.status}）`);
  }

  return {
    inserted: Number(payload.inserted) || 0,
    updated: Number(payload.updated) || 0,
    fetched: Number(payload.fetched) || 0,
  };
}
