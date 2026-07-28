// 更新时间: 2026-07-28 CST
// 更新内容: 当前客户页改为直读 dim_platform_account，不再逐页代理外部接口。
//          新增 /api/current-customers/refresh 增量刷新入口，并把全量同步时间与增量刷新时间
//          拆成 syncedAt / refreshedAt 两个字段返回。
import { createDbConnection, queryRows } from './db.js';
import { platformAccountConfigFromEnv, refreshPlatformAccounts } from './platformAccountSync.js';

const MAX_PAGE_SIZE = 100;

const ACCOUNT_LEVEL_NAMES = Object.freeze({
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

// 前端筛选字段到本地列的白名单映射；未命中一律退回 nick_name，避免把用户输入拼进 SQL。
// 上游的 search_shop_name（店铺名称）无法在本地复现：get-list 只返回 shop_count，
// 不返回店铺名列表，assigned_accounts 装的是关联子账号名而不是店铺名。
const SEARCH_COLUMNS = Object.freeze({
  nick_name: 'nick_name',
  phone: 'phone',
  company_name: 'company_name',
  sales_manager: 'sales_manager',
  customer_manager: 'customer_manager',
  industry_category: 'industry_category',
});

// 排序键与表头列的 key 一一对应：页面点哪一列表头就传哪个 key，方向单独传。
// 值要拼进 SQL，因此只能来自这张白名单，未命中一律退回默认排序。
// 关联账号（assigned_accounts）是 jsonb 数组，没有有意义的排序口径，故不在表内。
// 文本列在库里是 NOT NULL DEFAULT ''，空值是空字符串而不是 NULL，
// 光靠 NULLS LAST 沉不下去：升序会让一整页显示为「—」的空值排在最前面。
// NULLIF 把空串转回 NULL，空值在两个方向上都沉底。
const textSort = (column) => `NULLIF(${column}, '')`;

const SORT_COLUMNS = Object.freeze({
  owner: textSort('nick_name'),
  company: textSort('company_name'),
  industry: textSort('industry_category'),
  accountType: 'level',
  salesOwner: textSort('sales_manager'),
  successOwner: textSort('customer_manager'),
  balance: 'balance_points',
  yesterdayUsage: 'usage_yesterday_points',
  last7DaysUsage: 'usage_7d_points',
  usage30Days: 'usage_window_points',
  usageTotal: 'usage_total_points',
  averageReplyRate: 'avg_ai_reply_rate',
  // 较前日是环比百分比，表里没有这一列，按同样的口径在 SQL 里算：
  // 前一日为 0 时前端显示「—」，排序也让它走 NULLS LAST 沉到最后。
  usageChange: `CASE WHEN usage_prev_day_points = 0 THEN NULL
                     ELSE (usage_yesterday_points - usage_prev_day_points)::numeric / usage_prev_day_points END`,
  openedAt: 'opened_at',
  phone: textSort('phone'),
  status: 'status',
  remark: textSort('remark'),
  expiresAt: 'expires_at',
});

const DEFAULT_SORT_FIELD = 'openedAt';

// 状态筛选按钮对应的上游 status 值：1 正常、0 已停用、3 已过期。
export const FILTERABLE_STATUSES = Object.freeze([1, 0, 3]);

function normalizeStatuses(statuses) {
  if (statuses == null) return [...FILTERABLE_STATUSES];
  const raw = Array.isArray(statuses) ? statuses : String(statuses).split(',');
  const picked = raw
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => FILTERABLE_STATUSES.includes(value));
  return [...new Set(picked)];
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function accountLevelName(level) {
  return ACCOUNT_LEVEL_NAMES[Number(level)] ?? String(level ?? '');
}

export function buildPlatformAccountQuery({
  searchField = 'nick_name',
  query = '',
  level = 0,
  sortField = DEFAULT_SORT_FIELD,
  sortDir = 'desc',
  statuses = null,
} = {}) {
  const conditions = [];
  const params = [];

  const search = String(query ?? '').trim();
  if (search) {
    conditions.push(`${SEARCH_COLUMNS[searchField] ?? SEARCH_COLUMNS.nick_name} ILIKE ?`);
    params.push(`%${search}%`);
  }

  const levelValue = Math.max(0, Number.parseInt(level, 10) || 0);
  if (levelValue > 0) {
    conditions.push('level = ?');
    params.push(levelValue);
  }

  // 状态筛选一律走上游的 status 字段，不用 expires_at 另算一套：状态列显示的就是它，
  // 两套口径会让当天到期的账号显示「已过期」却落在「正常」筛选里。
  const selectedStatuses = normalizeStatuses(statuses);
  if (!selectedStatuses.length) {
    // 三个状态全部取消勾选就是「什么都不要」，照实返回空列表，
    // 而不是悄悄退回全选——后者会让人以为筛选没生效。
    conditions.push('false');
  } else if (selectedStatuses.length < FILTERABLE_STATUSES.length) {
    conditions.push(`status IN (${selectedStatuses.map(() => '?').join(', ')})`);
    params.push(...selectedStatuses);
  }
  // 三个全选时不加条件：万一上游冒出 0/1/3 之外的新状态值，默认视图仍然看得到，
  // 只有用户主动收窄筛选时才会被排除。

  const column = SORT_COLUMNS[sortField] ?? SORT_COLUMNS[DEFAULT_SORT_FIELD];
  const direction = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  return {
    where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
    // 空值一律沉底，升序时才不会让一堆「—」占满第一页。
    orderBy: `${column} ${direction} NULLS LAST`,
  };
}

export function mapPlatformAccountRow(row) {
  return {
    id: String(row.account_id),
    owner: row.nick_name ?? '',
    company: row.company_name ?? '',
    industry: row.industry_category ?? '',
    accountLevel: numberValue(row.level),
    accountType: accountLevelName(row.level),
    salesOwner: row.sales_manager ?? '',
    successOwner: row.customer_manager ?? '',
    assignedAccounts: Array.isArray(row.assigned_accounts) ? row.assigned_accounts : [],
    balance: numberValue(row.balance_points),
    yesterdayUsage: numberValue(row.usage_yesterday_points),
    previousDayUsage: numberValue(row.usage_prev_day_points),
    last7DaysUsage: numberValue(row.usage_7d_points),
    usage30Days: numberValue(row.usage_window_points),
    usageTotal: numberValue(row.usage_total_points),
    averageReplyRate: numberValue(row.avg_ai_reply_rate),
    openedAt: row.opened_at_text ?? '',
    phone: row.phone ?? '',
    status: numberValue(row.status),
    remark: row.remark ?? '',
    expiresAt: row.expires_at_text ?? '',
  };
}

export async function loadPlatformAccountPage(connection, request = {}) {
  const page = positiveInt(request.page, 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, positiveInt(request.pageSize, 50));
  const { where, params, orderBy } = buildPlatformAccountQuery(request);

  const [{ total }] = await queryRows(
    connection,
    `SELECT COUNT(*)::int AS total FROM dim_platform_account ${where}`,
    params,
  );
  const rows = await queryRows(
    connection,
    `SELECT account_id, nick_name, company_name, industry_category, level, sales_manager,
            customer_manager, assigned_accounts, balance_points, usage_yesterday_points,
            usage_prev_day_points, usage_7d_points, usage_window_points, usage_total_points,
            avg_ai_reply_rate,
            phone, status, remark,
            to_char(opened_at, 'YYYY-MM-DD HH24:MI:SS') AS opened_at_text,
            to_char(expires_at, 'YYYY-MM-DD') AS expires_at_text
     FROM dim_platform_account
     ${where}
     ORDER BY ${orderBy}, account_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );

  // synced_at / refreshed_at 是 UTC 裸时间戳（docker-compose 把库的 TZ/PGTZ 都钉成 UTC），
  // 不带偏移量发给前端会被 new Date() 当成本地时间，北京用户看到的时间因此少 8 小时。
  // 补上 Z 之后交给浏览器换算。
  const [freshness] = await queryRows(
    connection,
    `SELECT to_char(MAX(synced_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS synced_at,
            to_char(MAX(refreshed_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS refreshed_at,
            to_char(MAX(usage_window_start), 'YYYY-MM-DD') AS window_start,
            to_char(MAX(usage_window_end), 'YYYY-MM-DD') AS window_end
     FROM dim_platform_account`,
  );

  return {
    rows: rows.map(mapPlatformAccountRow),
    total: numberValue(total),
    page,
    pageSize,
    syncedAt: freshness?.synced_at ?? '',
    refreshedAt: freshness?.refreshed_at ?? '',
    usageWindow: {
      start: freshness?.window_start ?? '',
      end: freshness?.window_end ?? '',
    },
  };
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export async function handleCurrentCustomersRequest(req, res) {
  let connection;
  try {
    const requestUrl = new URL(req.url || '/api/current-customers', 'http://internal');
    connection = await createDbConnection();
    const result = await loadPlatformAccountPage(connection, {
      page: requestUrl.searchParams.get('page'),
      pageSize: requestUrl.searchParams.get('pageSize'),
      searchField: requestUrl.searchParams.get('searchField'),
      query: requestUrl.searchParams.get('query'),
      level: requestUrl.searchParams.get('level'),
      sortField: requestUrl.searchParams.get('sortField'),
      sortDir: requestUrl.searchParams.get('sortDir'),
      statuses: requestUrl.searchParams.get('statuses'),
    });

    if (!result.total && !result.syncedAt) {
      sendJson(res, 503, { error: '平台账号表为空，请先执行 npm run sync:platform-accounts。' });
      return;
    }

    sendJson(res, 200, { ...result, fetchedAt: result.syncedAt });
  } catch (error) {
    sendJson(res, 500, { error: `当前客户读取失败：${error.message}` });
  } finally {
    if (connection) await connection.end();
  }
}

// 同一个进程内同时只跑一次增量刷新：连点按钮不该变成对上游的并发翻页。
let refreshInFlight = null;

export async function handleCurrentCustomersRefreshRequest(req, res) {
  if (refreshInFlight) {
    sendJson(res, 409, { error: '刷新正在进行中，请稍候。' });
    return;
  }

  refreshInFlight = (async () => {
    let connection;
    try {
      connection = await createDbConnection();
      return await refreshPlatformAccounts(connection, platformAccountConfigFromEnv(process.env));
    } finally {
      if (connection) await connection.end();
    }
  })();

  try {
    const result = await refreshInFlight;
    sendJson(res, 200, result);
  } catch (error) {
    sendJson(res, 500, { error: `新客户刷新失败：${error.message}` });
  } finally {
    refreshInFlight = null;
  }
}
