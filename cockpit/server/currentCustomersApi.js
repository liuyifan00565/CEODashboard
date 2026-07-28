const CURRENT_CUSTOMER_LIST_PATH = '/api/v1/customer-management/get-list';
const EXTERNAL_API_TIMEOUT_MS = 8000;
const MAX_PAGE_SIZE = 100;

export const ACCOUNT_LEVEL_NAMES = Object.freeze({
  1: '个人版',
  2: '试用版',
  3: '企业版',
  4: '旗舰版',
  5: '免费版',
  6: '卓越版',
  7: '创世版',
  8: '至尊版ultra',
  9: '启航版',
  10: '定制尊享版',
  11: '双年版',
});

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

export function buildCurrentCustomerEndpoint(baseUrl, path) {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedPath = String(path || '').startsWith('/') ? String(path || '') : `/${path || ''}`;
  const basePath = new URL(normalizedBase).pathname.replace(/\/+$/, '');
  const firstPathSegment = normalizedPath.split('/').filter(Boolean)[0];

  if (firstPathSegment && basePath.endsWith(`/${firstPathSegment}`)) {
    return `${normalizedBase}${normalizedPath.slice(firstPathSegment.length + 1)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function finiteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function text(value) {
  return String(value ?? '').trim();
}

function plainText(value) {
  return text(value)
    .replace(/<img[^>]*>/gi, '[图片]')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function accountLevelName(level) {
  return ACCOUNT_LEVEL_NAMES[Number(level)] ?? text(level);
}

function accountName(account) {
  if (typeof account === 'string') return text(account);
  return text(account?.account_name ?? account?.name ?? account?.nick_name ?? account?.account);
}

export function normalizeCurrentCustomerRow(row = {}, index = 0) {
  const assignedAccounts = Array.isArray(row.assigned_accounts)
    ? row.assigned_accounts.map(accountName).filter(Boolean)
    : [];
  const snapshotAccountKey = text(row.id) || text(row.user_id) || text(row.phone);

  return {
    id: snapshotAccountKey || `customer-${index}`,
    snapshotAccountKey,
    owner: text(row.nick_name ?? row.owner ?? row.customer_name),
    company: text(row.company_name),
    industry: text(row.industry_category),
    accountLevel: finiteNumber(row.level),
    accountType: accountLevelName(row.level),
    salesOwner: text(row.sales_manager),
    successOwner: text(row.customer_manager),
    assignedAccounts,
    balance: finiteNumber(row.balance_power ?? row.pool),
    yesterdayUsage: finiteNumber(row.total_usage_yesterday),
    previousDayUsage: finiteNumber(row.total_usage_before_yesterday),
    last7DaysUsage: finiteNumber(row.total_usage_last_7_days),
    openedAt: text(row.created_at),
    phone: text(row.phone),
    status: finiteNumber(row.status),
    remark: plainText(row.remark ?? row.lineNote),
    expiresAt: text(row.service_expiration_time),
  };
}

function normalizeApiPayload(payload) {
  const status = Number(payload?.status_code ?? payload?.code ?? 200);
  if (status !== 200 && status !== 0) {
    throw new Error(payload?.message || `上游接口返回状态 ${status}`);
  }

  const data = payload?.data ?? payload ?? {};
  const rows = Array.isArray(data.list) ? data.list : [];
  return {
    rows: rows.map(normalizeCurrentCustomerRow),
    total: finiteNumber(data.total ?? rows.length),
  };
}

export function currentCustomerConfigFromEnv(env = process.env) {
  return {
    baseUrl: env.COMPUTE_API_BASE_URL,
    token: env.COMPUTE_API_TOKEN,
    listPath: env.CURRENT_CUSTOMER_LIST_PATH || CURRENT_CUSTOMER_LIST_PATH,
  };
}

export function buildCurrentCustomerRequestBody({
  page = 1,
  pageSize = 50,
  searchField = 'nick_name',
  query = '',
  level = 0,
  sortType = 1,
} = {}) {
  const search = text(query);
  const allowedSearchFields = new Set([
    'nick_name',
    'phone',
    'company_name',
    'search_shop_name',
    'sales_manager',
    'customer_manager',
    'industry_category',
  ]);
  const selectedField = allowedSearchFields.has(searchField) ? searchField : 'nick_name';

  return {
    page: positiveInt(page, 1),
    page_size: Math.min(MAX_PAGE_SIZE, positiveInt(pageSize, 50)),
    search_nick_name: selectedField === 'nick_name' ? search : '',
    search_phone: selectedField === 'phone' ? search : '',
    search_user_name: '',
    search_shop_name: selectedField === 'search_shop_name' ? search : '',
    sales_manager: selectedField === 'sales_manager' ? search : '',
    customer_manager: selectedField === 'customer_manager' ? search : '',
    industry_category: selectedField === 'industry_category' ? search : '',
    company_name: selectedField === 'company_name' ? search : '',
    level: Math.max(0, Number.parseInt(level, 10) || 0),
    sort_type: Math.max(1, Number.parseInt(sortType, 10) || 1),
  };
}

export async function loadCurrentCustomers({
  baseUrl,
  token,
  listPath = CURRENT_CUSTOMER_LIST_PATH,
  request = {},
  fetchImpl = globalThis.fetch,
  timeoutMs = EXTERNAL_API_TIMEOUT_MS,
} = {}) {
  if (!baseUrl || !token) return null;
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前 Node 环境不支持 fetch，无法读取当前客户接口。');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetchImpl(buildCurrentCustomerEndpoint(baseUrl, listPath), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-token': token,
      },
      body: JSON.stringify(buildCurrentCustomerRequestBody(request)),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`当前客户接口请求超时（${timeoutMs}ms）`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(`当前客户接口请求失败：HTTP ${response.status}`);
  }

  return normalizeApiPayload(payload);
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export async function handleCurrentCustomersRequest(req, res) {
  try {
    const config = currentCustomerConfigFromEnv();
    if (!config.baseUrl || !config.token) {
      sendJson(res, 503, { error: '当前客户接口未配置（COMPUTE_API_BASE_URL/TOKEN）。' });
      return;
    }

    const requestUrl = new URL(req.url || '/api/current-customers', 'http://internal');
    const result = await loadCurrentCustomers({
      ...config,
      request: {
        page: requestUrl.searchParams.get('page'),
        pageSize: requestUrl.searchParams.get('pageSize'),
        searchField: requestUrl.searchParams.get('searchField'),
        query: requestUrl.searchParams.get('query'),
        level: requestUrl.searchParams.get('level'),
        sortType: requestUrl.searchParams.get('sortType'),
      },
    });

    sendJson(res, 200, {
      ...result,
      page: positiveInt(requestUrl.searchParams.get('page'), 1),
      pageSize: Math.min(MAX_PAGE_SIZE, positiveInt(requestUrl.searchParams.get('pageSize'), 50)),
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    sendJson(res, 502, { error: `当前客户接口异常：${error.message}` });
  }
}
