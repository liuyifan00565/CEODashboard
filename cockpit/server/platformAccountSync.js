// 更新时间: 2026-07-28 CST
// 更新内容: 新增平台账号主表同步：把「当前客户」列表（get-list）与算力看板（getCustomerBoardList）
//          按上游主键 id 合并成 dim_platform_account 的一行账号级事实。
//          新增增量刷新：按开通时间水位线只翻最新几页 get-list，补新账号并刷新这批账号的
//          档案与余额字段，供「当前客户」页的刷新按钮调用。
import { withBusinessWriteLock } from './businessWriteLock.js';
import {
  computeApiConfigFromEnv,
  getJson,
  percentValue,
} from './computeApi.js';
import { buildComputeSyncWindow } from './computeTokenUsageSync.js';
import { currentCustomerConfigFromEnv, loadCurrentCustomers } from './currentCustomersApi.js';
import { resolveComputeCustomerIds } from './computeCustomerIdentity.js';
import { queryRows } from './db.js';

const CUSTOMER_BOARD_PATH = '/api/v1/customer-management/getCustomerBoardList';
// get-list 服务端把 page_size 限制在 100，算力看板允许更大分页。
const ACCOUNT_PAGE_SIZE = 100;
const BOARD_PAGE_SIZE = 200;
// sort_type=1 按窗口算力用量降序，sort_type=2 按算力余额降序。
// 全量分页必须用 2：用量维度下约 4400 个账号并列为 0，这一大片并列的内部顺序在每次请求间
// 重排，偏移分页因此漏号——实测 5737 个账号只取回 3997 个不重复账号，接口自报 total 也只有 5088。
// 余额几乎没有并列值，分页实测稳定（5741 行 / 5741 个不重复 id）。余额本身会随扣费变化，
// 所以稳定性是实测结论而非接口保证；同步结果里的 matched/unmatched 计数就是它的护栏。
const BOARD_SORT_TYPE = 2;
const INSERT_CHUNK_SIZE = 200;
// 失控保护：正常 5700+ 账号约 58 页，上游若一直返回满页就会无限翻下去。
const MAX_ACCOUNT_PAGES = 500;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
// 累计用量没有专门的接口字段，靠一个足够早的起点把窗口拉成「开户至今」。
// 实测起点取 2015/2018/2020/2022 返回的合计完全一致（967,145,565），说明已经覆盖全部历史；
// start_time=0 会被上游拒绝（HTTP 400），因此固定用 2020-01-01。
const LIFETIME_START_UNIX = Math.floor(Date.UTC(2020, 0, 1) / 1000);
// 累计窗口要在上游聚合多年数据，单页明显慢于 30 天窗口，共用的 8 秒默认超时会直接打断同步。
const BOARD_TIMEOUT_MS = 60000;

export function platformAccountConfigFromEnv(env = process.env) {
  const compute = computeApiConfigFromEnv(env);
  const current = currentCustomerConfigFromEnv(env);
  return {
    baseUrl: compute.baseUrl,
    token: compute.token,
    customerBoardPath: compute.customerBoardPath || CUSTOMER_BOARD_PATH,
    listPath: current.listPath,
  };
}

function intValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function beijingDate(unixSeconds) {
  return new Date((unixSeconds * 1000) + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

function dateOrNull(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

function timestampOrNull(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  return /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(trimmed) ? trimmed : null;
}

function boardParams(window, page) {
  return {
    customer_manager: '',
    sales_manager: '',
    start_time: window.start_time,
    end_time: window.end_time,
    level: 0,
    limit_type: 1,
    page,
    page_size: BOARD_PAGE_SIZE,
    sort_type: BOARD_SORT_TYPE,
  };
}

function boardPayloadRows(payload, label) {
  const status = Number(payload?.status_code ?? payload?.code ?? 200);
  if (status !== 200 && status !== 0) {
    throw new Error(payload?.message || `${label}返回状态 ${status}`);
  }
  const list = payload?.data?.customer_list;
  return {
    rows: Array.isArray(list?.list) ? list.list : [],
    total: intValue(list?.total),
  };
}

async function loadAllAccounts(config) {
  const rows = [];
  for (let page = 1; page <= MAX_ACCOUNT_PAGES; page += 1) {
    const result = await loadCurrentCustomers({
      ...config,
      request: { page, pageSize: ACCOUNT_PAGE_SIZE, sortType: 1 },
    });
    if (!result) throw new Error('当前客户接口未配置。');
    rows.push(...result.rows);
    if (result.rows.length < ACCOUNT_PAGE_SIZE) return { rows, total: result.total };
    if (rows.length >= result.total) return { rows, total: result.total };
  }
  throw new Error(`当前客户分页超过 ${MAX_ACCOUNT_PAGES} 页仍未取完（已取 ${rows.length}），本次不落库以免维表残缺。`);
}

async function loadAllBoardRows({ baseUrl, token, customerBoardPath, fetchImpl }, window) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const payload = await getJson({
      baseUrl,
      token,
      path: customerBoardPath,
      params: boardParams(window, page),
      fetchImpl,
      timeoutMs: BOARD_TIMEOUT_MS,
    });
    const parsed = boardPayloadRows(payload, `算力看板第 ${page} 页`);
    rows.push(...parsed.rows);
    if (parsed.rows.length < BOARD_PAGE_SIZE) return { rows, total: parsed.total };
    if (rows.length >= parsed.total) return { rows, total: parsed.total };
  }
}

/**
 * get-list 单独能提供的那部分字段。
 * 增量刷新只允许写这些列：算力看板的窗口用量、累计用量和回复率必须留给全量同步，
 * 否则一次没有看板数据的刷新会把它们清成 0。
 */
export function platformAccountListFields(account) {
  return {
    accountId: intValue(account.id),
    userId: intValue(account.userId),
    nickName: account.owner ?? '',
    phone: account.phone ?? '',
    companyName: account.company ?? '',
    industryCategory: account.industry ?? '',
    level: intValue(account.accountLevel),
    salesManager: account.salesOwner ?? '',
    customerManager: account.successOwner ?? '',
    shopCount: intValue(account.shopCount),
    status: intValue(account.status),
    openedAt: timestampOrNull(account.openedAt),
    expiresAt: dateOrNull(account.expiresAt),
    balancePoints: intValue(account.balance),
    usageYesterdayPoints: intValue(account.yesterdayUsage),
    usagePrevDayPoints: intValue(account.previousDayUsage),
    usage7dPoints: intValue(account.last7DaysUsage),
    remark: account.remark ?? '',
    assignedAccounts: Array.isArray(account.assignedAccounts) ? account.assignedAccounts : [],
  };
}

/**
 * 按上游主键 id 把账号档案和窗口内算力指标合并。
 * 余额只取 get-list 的 balance_power：两个接口分别请求，中间用量会继续变化，
 * 同时存两份余额会在同一行里产生互相矛盾的数字。
 */
export function mergePlatformAccountRows(accounts, boardRows, window, lifetimeRows = []) {
  const boardById = new Map(boardRows.map((row) => [intValue(row.id), row]));
  const lifetimeById = new Map(lifetimeRows.map((row) => [intValue(row.id), row]));
  const windowStart = beijingDate(window.start_time);
  const windowEnd = beijingDate(window.end_time);
  let matched = 0;

  const rows = accounts.map((account) => {
    const listFields = platformAccountListFields(account);
    const board = boardById.get(listFields.accountId);
    if (board) matched += 1;
    return {
      ...listFields,
      usageWindowPoints: intValue(board?.deduct),
      videoWindowPoints: intValue(board?.video_deduct),
      vocWindowPoints: intValue(board?.voc_deduct),
      avgAiReplyRate: board ? percentValue(board.avg_ai_reply_rate) : 0,
      usageTotalPoints: intValue(lifetimeById.get(listFields.accountId)?.deduct),
      usageWindowStart: windowStart,
      usageWindowEnd: windowEnd,
    };
  });

  return {
    rows,
    matched,
    unmatchedAccounts: accounts.length - matched,
    unmatchedBoardRows: boardRows.length - matched,
  };
}

export async function loadPlatformAccountSnapshot({
  baseUrl,
  token,
  customerBoardPath = CUSTOMER_BOARD_PATH,
  listPath,
  now = new Date(),
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!baseUrl || !token) throw new Error('外部算力接口未配置。');
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node 环境不支持 fetch，无法读取外部接口。');

  // 口径统一为「本月 1 日至 D-1」（MTD），与 fact_compute_customer_snapshot 一致，
  // 这样算力页换成读本表时不会有任何指标发生位移。
  // 回复率不能由 fact_platform_account_daily 的日均值反推：期间平均需要按对话量加权，
  // 而上游从不返回分母，所以当期指标必须直接向上游要一次 MTD 窗口。
  const window = buildComputeSyncWindow(now);
  const accounts = await loadAllAccounts({ baseUrl, token, listPath, fetchImpl });
  const board = await loadAllBoardRows({ baseUrl, token, customerBoardPath, fetchImpl }, window);
  const lifetime = await loadAllBoardRows(
    { baseUrl, token, customerBoardPath, fetchImpl },
    { start_time: LIFETIME_START_UNIX, end_time: window.end_time },
  );
  const merged = mergePlatformAccountRows(accounts.rows, board.rows, window, lifetime.rows);

  return {
    window,
    accountTotal: accounts.total,
    boardTotal: board.total,
    lifetimeTotal: lifetime.total,
    ...merged,
  };
}

const INSERT_COLUMNS = [
  'account_id', 'user_id', 'nick_name', 'phone', 'company_name', 'industry_category', 'level',
  'sales_manager', 'customer_manager', 'shop_count', 'status', 'opened_at', 'expires_at',
  'balance_points', 'usage_yesterday_points', 'usage_prev_day_points', 'usage_7d_points',
  'usage_window_points', 'video_window_points', 'voc_window_points', 'avg_ai_reply_rate',
  'usage_total_points', 'usage_window_start', 'usage_window_end', 'remark', 'assigned_accounts',
];

function rowValues(row) {
  return [
    row.accountId, row.userId, row.nickName, row.phone, row.companyName, row.industryCategory,
    row.level, row.salesManager, row.customerManager, row.shopCount, row.status, row.openedAt,
    row.expiresAt, row.balancePoints, row.usageYesterdayPoints, row.usagePrevDayPoints,
    row.usage7dPoints, row.usageWindowPoints, row.videoWindowPoints, row.vocWindowPoints,
    row.avgAiReplyRate, row.usageTotalPoints, row.usageWindowStart, row.usageWindowEnd,
    row.remark, JSON.stringify(row.assignedAccounts),
  ];
}

// 该表是上游账号列表的镜像，本地没有人工编辑，因此整表重建即可让被删除的账号自然消失。
export async function writePlatformAccounts(connection, rows) {
  await connection.execute('DELETE FROM dim_platform_account');
  const placeholders = `(${INSERT_COLUMNS.map(() => '?').join(', ')})`;

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + INSERT_CHUNK_SIZE);
    await connection.execute(
      `INSERT INTO dim_platform_account (${INSERT_COLUMNS.join(', ')})
       VALUES ${chunk.map(() => placeholders).join(', ')}`,
      chunk.flatMap(rowValues),
    );
  }
  return rows.length;
}

/**
 * 写入当日全量等级快照，供成交识别比对相邻两天的版本变化。
 * 必须覆盖全部账号（含零用量试用号），不能复用 fact_platform_account_daily——
 * 那张表只存当天有消耗的账号，缺行代表零消耗，拿它比等级会把大量试用号误判成流失。
 */
export async function writeAccountLevelDaily(connection, statDate, rows) {
  await connection.execute('DELETE FROM fact_account_level_daily WHERE stat_date = ?', [statDate]);
  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + INSERT_CHUNK_SIZE);
    await connection.execute(
      `INSERT INTO fact_account_level_daily (stat_date, account_id, level)
       VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`,
      chunk.flatMap((row) => [statDate, row.accountId, row.level]),
    );
  }
  return rows.length;
}

export async function persistPlatformAccounts(connection, snapshot) {
  // 整表重建：一旦上游返回空列表就会把维表清空，当前客户页和算力页会一起变成空白，
  // 等级历史也会缺一天，成交识别会把所有试用号误判成流失。宁可整批不落库。
  if (!snapshot.rows?.length) {
    throw new Error('平台账号列表返回 0 条记录，本次不落库以免清空维表与等级历史。');
  }
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const accounts = await writePlatformAccounts(connection, snapshot.rows);
      // 维表是整表重建的，customer_id 每次都会被清掉，因此必须在同一个事务里重新解析。
      const identity = await resolveComputeCustomerIds(connection, 'dim_platform_account');
      // 等级快照与账号表同一批写入：同一次上游拉取供两个用途，不再单独全量翻一遍 get-list。
      const levelDate = snapshot.rows[0]?.usageWindowEnd ?? null;
      const levelRows = levelDate ? await writeAccountLevelDaily(connection, levelDate, snapshot.rows) : 0;
      await connection.commit();
      return {
        accounts,
        linkedCustomers: identity.linkedCustomers,
        linkedRows: identity.linkedRows,
        levelDate,
        levelRows,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    }
  });
}

const DAILY_COLUMNS = ['stat_date', 'account_id', 'deduct_points', 'video_deduct_points', 'voc_deduct_points', 'avg_ai_reply_rate'];

export function beijingDayWindow(statDate) {
  const [year, month, day] = String(statDate).split('-').map(Number);
  const start = Math.floor(Date.UTC(year, month - 1, day) / 1000) - (8 * 3600);
  return { start_time: start, end_time: start + 86399 };
}

/**
 * 拉取某一个自然日（北京时间）内每个账号的真实消耗。
 * 日粒度可以再聚合成任意窗口，滚动窗口值则无法反向拆开，所以事实表只存日粒度。
 */
export async function loadPlatformAccountDaily({
  baseUrl,
  token,
  customerBoardPath = CUSTOMER_BOARD_PATH,
  statDate,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!baseUrl || !token) throw new Error('外部算力接口未配置。');
  const board = await loadAllBoardRows(
    { baseUrl, token, customerBoardPath, fetchImpl },
    beijingDayWindow(statDate),
  );
  const rows = board.rows.map((row) => ({
    statDate,
    accountId: intValue(row.id),
    deductPoints: intValue(row.deduct),
    videoDeductPoints: intValue(row.video_deduct),
    vocDeductPoints: intValue(row.voc_deduct),
    avgAiReplyRate: percentValue(row.avg_ai_reply_rate),
  }));

  return {
    statDate,
    returnedAccounts: rows.length,
    // 只保留当天真的有消耗的账号：实测约 84% 的行是全零，缺行即代表当天零消耗。
    // 读取方必须用 LEFT JOIN + COALESCE，不能把「没有行」当成「没同步」——
    // 每个已同步的日期都有上千个活跃账号，整天没有任何行才表示该日未同步。
    rows: rows.filter((row) => row.deductPoints > 0 || row.videoDeductPoints > 0 || row.vocDeductPoints > 0),
  };
}

export async function writePlatformAccountDaily(connection, statDate, rows) {
  // 同一天重跑要覆盖而不是叠加，先清掉当天再整批写入。
  await connection.execute('DELETE FROM fact_platform_account_daily WHERE stat_date = ?', [statDate]);
  const placeholders = `(${DAILY_COLUMNS.map(() => '?').join(', ')})`;

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + INSERT_CHUNK_SIZE);
    await connection.execute(
      `INSERT INTO fact_platform_account_daily (${DAILY_COLUMNS.join(', ')})
       VALUES ${chunk.map(() => placeholders).join(', ')}`,
      chunk.flatMap((row) => [
        row.statDate, row.accountId, row.deductPoints,
        row.videoDeductPoints, row.vocDeductPoints, row.avgAiReplyRate,
      ]),
    );
  }
  return rows.length;
}

export async function persistPlatformAccountDaily(connection, daily) {
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const written = await writePlatformAccountDaily(connection, daily.statDate, daily.rows);
      await connection.commit();
      return { statDate: daily.statDate, dailyRows: written };
    } catch (err) {
      await connection.rollback();
      throw err;
    }
  });
}

// ---------------------------------------------------------------------------
// 增量刷新：只补新开户账号 + 刷新最新一批账号的 get-list 字段。
// 全量同步要跑 116 次上游请求（实测约 10.5 分钟，其中累计用量窗口就占 7.8 分钟），
// 不可能挂在一次点击后面；get-list 的 sort_type=1 是开通时间降序，
// 第 1 页就是最新开户的 100 个账号，一次请求（约 1.1 秒）即可覆盖日常增量。
// ---------------------------------------------------------------------------

// 每天新开户约 17 个，一页 100 行足够；上限只是给「很久没跑全量」兜底，
// 不让一次点击把上游翻穿。真正的补齐由每日全量同步负责。
const INCREMENTAL_MAX_PAGES = 5;

const LIST_INSERT_COLUMNS = [
  'account_id', 'user_id', 'nick_name', 'phone', 'company_name', 'industry_category', 'level',
  'sales_manager', 'customer_manager', 'shop_count', 'status', 'opened_at', 'expires_at',
  'balance_points', 'usage_yesterday_points', 'usage_prev_day_points', 'usage_7d_points',
  'remark', 'assigned_accounts',
];

function listRowValues(row) {
  return [
    row.accountId, row.userId, row.nickName, row.phone, row.companyName, row.industryCategory,
    row.level, row.salesManager, row.customerManager, row.shopCount, row.status, row.openedAt,
    row.expiresAt, row.balancePoints, row.usageYesterdayPoints, row.usagePrevDayPoints,
    row.usage7dPoints, row.remark, JSON.stringify(row.assignedAccounts),
  ];
}

export async function newestOpenedAt(connection) {
  const [row] = await queryRows(
    connection,
    `SELECT to_char(MAX(opened_at), 'YYYY-MM-DD HH24:MI:SS') AS opened_at FROM dim_platform_account`,
  );
  return row?.opened_at ?? '';
}

/**
 * 从第 1 页开始按开通时间降序翻页，直到整页都落在水位线之后（即已经翻进本地已有的账号）。
 * 水位线为空（表还没同步过）时只取第 1 页：空表要的是全量同步，不是让按钮去翻 58 页。
 */
export async function loadPlatformAccountListPages({
  baseUrl,
  token,
  listPath,
  watermark = '',
  maxPages = INCREMENTAL_MAX_PAGES,
  fetchImpl = globalThis.fetch,
} = {}) {
  const rows = [];
  let pages = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const result = await loadCurrentCustomers({
      baseUrl,
      token,
      listPath,
      fetchImpl,
      request: { page, pageSize: ACCOUNT_PAGE_SIZE, sortType: 1 },
    });
    if (!result) throw new Error('当前客户接口未配置。');
    rows.push(...result.rows);
    pages = page;

    if (result.rows.length < ACCOUNT_PAGE_SIZE) break;
    if (!watermark) break;
    // 本页最后一行都不比水位线新，说明新开户的账号已经全部取到了。
    const oldestOnPage = result.rows[result.rows.length - 1]?.openedAt ?? '';
    if (oldestOnPage && oldestOnPage <= watermark) break;
  }

  return { rows: rows.map(platformAccountListFields), pages };
}

/**
 * 只写 get-list 字段的 upsert。
 * synced_at 恒为 NULL：它表示「上一次全量同步写入本行」，增量插入的新账号从未被全量覆盖过，
 * 冲突时也不进 SET，已有行的全量时间戳因此不会被这次刷新改写。
 */
export async function upsertPlatformAccountListRows(connection, rows) {
  if (!rows.length) return { inserted: 0, updated: 0 };

  const placeholders = `(${LIST_INSERT_COLUMNS.map(() => '?').join(', ')}, NULL, CURRENT_TIMESTAMP)`;
  const updates = LIST_INSERT_COLUMNS
    .filter((column) => column !== 'account_id')
    .map((column) => `${column} = EXCLUDED.${column}`)
    .join(', ');

  let inserted = 0;
  let updated = 0;

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + INSERT_CHUNK_SIZE);
    // xmax = 0 只在本条语句刚插入的行上成立，用它区分新增与更新，
    // 避免「先查后写」在两步之间被并发同步插队。
    const [result] = await connection.execute(
      `INSERT INTO dim_platform_account (${LIST_INSERT_COLUMNS.join(', ')}, synced_at, refreshed_at)
       VALUES ${chunk.map(() => placeholders).join(', ')}
       ON CONFLICT (account_id) DO UPDATE SET ${updates}, refreshed_at = EXCLUDED.refreshed_at
       RETURNING (xmax = 0) AS inserted`,
      chunk.flatMap(listRowValues),
    );
    for (const row of result) {
      if (row.inserted) inserted += 1;
      else updated += 1;
    }
  }

  return { inserted, updated };
}

export async function refreshPlatformAccounts(connection, config, { fetchImpl = globalThis.fetch } = {}) {
  if (!config.baseUrl || !config.token) throw new Error('外部算力接口未配置。');

  const watermark = await newestOpenedAt(connection);
  const { rows, pages } = await loadPlatformAccountListPages({ ...config, watermark, fetchImpl });

  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const counts = await upsertPlatformAccountListRows(connection, rows);
      // 新账号带进来的昵称也要挂上稳定客户身份，否则客户概览会漏掉它们。
      await resolveComputeCustomerIds(connection, 'dim_platform_account');
      await connection.commit();
      return { ...counts, fetched: rows.length, pages, watermark };
    } catch (err) {
      await connection.rollback();
      throw err;
    }
  });
}

export function beijingDateRange(from, to) {
  const dates = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let cursor = Date.parse(`${from}T00:00:00Z`); cursor <= end; cursor += 86400000) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
  }
  return dates;
}

export function yesterdayBeijingDate(now = new Date()) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS - 86400000).toISOString().slice(0, 10);
}
