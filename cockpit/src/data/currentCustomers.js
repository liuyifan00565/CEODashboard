export const CURRENT_CUSTOMER_PAGE_SIZE = 50;

export async function loadCurrentCustomers({
  page = 1,
  pageSize = CURRENT_CUSTOMER_PAGE_SIZE,
  searchField = 'nick_name',
  query = '',
  level = 0,
  sortType = 1,
  signal,
  fetchImpl = fetch,
} = {}) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    searchField,
    query,
    level: String(level),
    sortType: String(sortType),
  });
  const response = await fetchImpl(`/api/current-customers?${params}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `当前客户加载失败（HTTP ${response.status}）`);
  }

  return {
    rows: Array.isArray(payload.rows) ? payload.rows : [],
    total: Number(payload.total) || 0,
    page: Number(payload.page) || page,
    pageSize: Number(payload.pageSize) || pageSize,
    fetchedAt: payload.fetchedAt || '',
  };
}
