// 更新时间: 2026-07-28 CST
// 更新内容: 新增平台账号主表同步：把「当前客户」列表（get-list）与积分看板（getCustomerBoardList）
//          按上游主键 id 合并成 dim_platform_account 的一行账号级事实。
//          新增增量刷新：按开通时间水位线只翻最新几页 get-list，补新账号并刷新这批账号的
//          档案与余额字段，供「当前客户」页的刷新按钮调用。
import { withBusinessWriteLock } from './businessWriteLock.js';
import {
  computeApiConfigFromEnv,
  getJson,
  percentValue,
} from './computeApi.js';
import { buildComputeSyncWindow } from './computeUsageSync.js';
import { currentCustomerConfigFromEnv, loadCurrentCustomers } from './currentCustomersApi.js';
import { resolveComputeCustomerIds } from './computeCustomerIdentity.js';
import { queryRows } from './db.js';
import {
  EXTERNAL_OPENING_METRIC_TYPES,
  TRIAL_LEVEL,
  openingMetricTypeSql,
} from './openingMetricTypes.js';
import { FIRST_CONVERSION_PER_ACCOUNT_SQL } from './conversionEvents.js';

const CUSTOMER_BOARD_PATH = '/api/v1/customer-management/getCustomerBoardList';
// 两个接口的耗时几乎只取决于请求次数和窗口宽度，与每页行数无关：
// 实测 board 单日窗口 200 行 565ms、2000 行 401ms；get-list 100 行 1232ms、2000 行 1441ms。
// 按 2000 行分页后 5700+ 账号由 29 页降到 3 页，累计窗口那一轮从约 7 分钟降到约 45 秒。
export const ACCOUNT_PAGE_SIZE = 2000;
export const BOARD_PAGE_SIZE = 2000;
// sort_type=1 按窗口积分用量降序，sort_type=2 按积分余额降序。
// 全量分页必须用 2：用量维度下约 4400 个账号并列为 0，这一大片并列的内部顺序在每次请求间
// 重排，偏移分页因此漏号——实测 5737 个账号只取回 3997 个不重复账号，接口自报 total 也只有 5088。
// 余额几乎没有并列值，分页实测稳定（5741 行 / 5741 个不重复 id）。余额本身会随扣费变化，
// 所以稳定性是实测结论而非接口保证；同步结果里的 matched/unmatched 计数就是它的护栏。
const BOARD_SORT_TYPE = 2;
const INSERT_CHUNK_SIZE = 200;
// 失控保护：2000 行分页下 5700+ 账号只需 3 页，上游若一直返回满页就会无限翻下去。
const MAX_ACCOUNT_PAGES = 50;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
// 累计用量没有专门的接口字段，靠一个足够早的起点把窗口拉成「开户至今」。
// 实测起点取 2015/2018/2020/2022 返回的合计完全一致（967,145,565），说明已经覆盖全部历史；
// start_time=0 会被上游拒绝（HTTP 400），因此固定用 2020-01-01。
// 上游积分 = 旧口径 / 5。积分字段缺失时按此换算兜底，避免两种量纲混进同一列。
const LEGACY_POINTS_DIVISOR = 5;

function pointsValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function boardPoints(pointsField, legacyField) {
  if (pointsField !== null && pointsField !== undefined && pointsField !== '') return pointsValue(pointsField);
  return pointsValue(legacyField) / LEGACY_POINTS_DIVISOR;
}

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
      request: { page, pageSize: REFRESH_PAGE_SIZE, sortType: 1 },
    });
    if (!result) throw new Error('当前客户接口未配置。');
    rows.push(...result.rows);
    // 判断「是否还有下一页」必须用本次实际请求的分页大小。这里请求的是
    // REFRESH_PAGE_SIZE，早先却拿 ACCOUNT_PAGE_SIZE 来比：500 < 2000 恒成立，
    // 第一页就返回，维表永远只有 500 个账号（实测 accounts 500 / 看板未匹配 5250）。
    // loadAccountsSince 里已经修过同一个坑，见那里的同名注释。
    if (result.rows.length < REFRESH_PAGE_SIZE) return { rows, total: result.total };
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
    const parsed = boardPayloadRows(payload, `积分看板第 ${page} 页`);
    rows.push(...parsed.rows);
    if (parsed.rows.length < BOARD_PAGE_SIZE) return { rows, total: parsed.total };
    if (rows.length >= parsed.total) return { rows, total: parsed.total };
  }
}

/**
 * get-list 单独能提供的那部分字段。
 * 增量刷新只允许写这些列：积分看板的窗口用量、累计用量和回复率必须留给全量同步，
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
    status: intValue(account.status),
    openedAt: timestampOrNull(account.openedAt),
    expiresAt: dateOrNull(account.expiresAt),
    balancePoints: pointsValue(account.balance),
    usageYesterdayPoints: pointsValue(account.yesterdayUsage),
    dayChangePct: account.dayChangePct ?? null,
    usage7dPoints: pointsValue(account.last7DaysUsage),
    remark: account.remark ?? '',
    assignedAccounts: Array.isArray(account.assignedAccounts) ? account.assignedAccounts : [],
  };
}

/**
 * 按上游主键 id 把账号档案和窗口内积分指标合并。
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
      usageWindowPoints: boardPoints(board?.deduct_points, board?.deduct),
      videoWindowPoints: boardPoints(board?.video_deduct_points, board?.video_deduct),
      vocWindowPoints: boardPoints(board?.voc_deduct_points, board?.voc_deduct),
      avgAiReplyRate: board ? percentValue(board.avg_ai_reply_rate) : 0,
      usageTotalPoints: boardPoints(
        lifetimeById.get(listFields.accountId)?.deduct_points,
        lifetimeById.get(listFields.accountId)?.deduct,
      ),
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
  if (!baseUrl || !token) throw new Error('外部积分接口未配置。');
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node 环境不支持 fetch，无法读取外部接口。');

  // 口径统一为「本月 1 日至 D-1」（MTD），与 fact_compute_customer_snapshot 一致，
  // 这样积分页换成读本表时不会有任何指标发生位移。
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
  'sales_manager', 'customer_manager', 'status', 'opened_at', 'expires_at',
  'balance_points', 'usage_yesterday_points', 'day_change_pct', 'usage_7d_points',
  'usage_window_points', 'video_window_points', 'voc_window_points', 'avg_ai_reply_rate',
  'usage_total_points', 'usage_window_start', 'usage_window_end', 'remark', 'assigned_accounts',
];

function rowValues(row) {
  return [
    row.accountId, row.userId, row.nickName, row.phone, row.companyName, row.industryCategory,
    row.level, row.salesManager, row.customerManager, row.status, row.openedAt,
    row.expiresAt, row.balancePoints, row.usageYesterdayPoints, row.dayChangePct,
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

/**
 * 开户日报的外部口径：直接由账号维表的 opened_at 逐日汇总，按版本分三组。
 * 不再读算力看板的 new_customer_num——实测那个字段是「当日开通且查询时仍未到期」的账号数，
 * 同一天越晚查越小（2026-07-13 入库 12，隔半月再查只剩 4，实际开通 14）。
 * 维表每晚整表重建，所以这里也整段重建：既能自愈，也不存在同步接口覆盖不到的历史缺口。
 * 只写到北京时间 D-1：事实表统一只存已完成日，且算力页用 MAX(stat_date) 当「昨日」，
 * 写进当天会让它读到一个还在增长的半天。
 *
 * 分组必须用「开通当时的等级」，不能用账号当前的等级。整段重建 + 当前等级会让历史自己改写：
 * 3 月开的试用号 6 月转正后，当晚重建就把它算进 3 月的「新增正式版」，
 * 3 月的「新增试用版」同时少一个——CEO 昨天看到的 3 月数字今天就变了。
 * 这里用成交事件反推：存在晚于开通日的转化，说明这个账号开通时是试用版。
 */
export async function rebuildOpeningDailyFromAccounts(connection, now = new Date()) {
  await connection.execute(
    `DELETE FROM fact_opening_account_daily
     WHERE opening_metric_type IN (${EXTERNAL_OPENING_METRIC_TYPES.map(() => '?').join(', ')})`,
    [...EXTERNAL_OPENING_METRIC_TYPES],
  );
  // 转化发生在开通当天时不算「开通时是试用」：当天开号当天付费，开通口径就是正式版。
  const openingLevelSql = `
    SELECT p.opened_at::date AS opened_on,
           CASE WHEN c.account_id IS NULL THEN p.level ELSE ${TRIAL_LEVEL} END AS opening_level
    FROM dim_platform_account p
    LEFT JOIN (${FIRST_CONVERSION_PER_ACCOUNT_SQL}) c
      ON c.account_id = p.account_id AND c.deal_date > p.opened_at::date
    WHERE p.opened_at IS NOT NULL AND p.opened_at::date <= ?`;
  const metricTypeSql = openingMetricTypeSql('opening_level');
  const [result] = await connection.execute(`
    INSERT INTO fact_opening_account_daily
      (stat_date, channel_id, staff_id, opening_count, opening_metric_type)
    SELECT opened_on, NULL, NULL, COUNT(*),${metricTypeSql}
    FROM (${openingLevelSql}) AS opened
    GROUP BY opened_on,${metricTypeSql}
  `, [yesterdayBeijingDate(now)]);
  return Number(result?.affectedRows || 0);
}

export async function persistPlatformAccounts(connection, snapshot) {
  // 整表重建：一旦上游返回空列表就会把维表清空，当前客户页和积分页会一起变成空白，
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
      const openingRows = await rebuildOpeningDailyFromAccounts(connection);
      await connection.commit();
      return {
        accounts,
        linkedCustomers: identity.linkedCustomers,
        linkedRows: identity.linkedRows,
        levelDate,
        levelRows,
        openingRows,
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
  if (!baseUrl || !token) throw new Error('外部积分接口未配置。');
  const board = await loadAllBoardRows(
    { baseUrl, token, customerBoardPath, fetchImpl },
    beijingDayWindow(statDate),
  );
  const rows = board.rows.map((row) => ({
    statDate,
    accountId: intValue(row.id),
    deductPoints: boardPoints(row.deduct_points, row.deduct),
    videoDeductPoints: boardPoints(row.video_deduct_points, row.video_deduct),
    vocDeductPoints: boardPoints(row.voc_deduct_points, row.voc_deduct),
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

// 增量刷新单独用较小的分页：它只为补进新开户账号，抓回来的行会全部 upsert，
// 沿用全量同步的 2000 会为了找出十几个新账号而重写两千行。
// 每天新开户约 17 个，500 行可覆盖约一个月的新增，正常情况下第一页就能越过水位线；
// 上限只是给「很久没跑全量」兜底，不让一次点击把上游翻穿。
export const REFRESH_PAGE_SIZE = 500;
const INCREMENTAL_MAX_PAGES = 5;

const LIST_INSERT_COLUMNS = [
  'account_id', 'user_id', 'nick_name', 'phone', 'company_name', 'industry_category', 'level',
  'sales_manager', 'customer_manager', 'status', 'opened_at', 'expires_at',
  'balance_points', 'usage_yesterday_points', 'day_change_pct', 'usage_7d_points',
  'remark', 'assigned_accounts',
];

function listRowValues(row) {
  return [
    row.accountId, row.userId, row.nickName, row.phone, row.companyName, row.industryCategory,
    row.level, row.salesManager, row.customerManager, row.status, row.openedAt,
    row.expiresAt, row.balancePoints, row.usageYesterdayPoints, row.dayChangePct,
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
      request: { page, pageSize: REFRESH_PAGE_SIZE, sortType: 1 },
    });
    if (!result) throw new Error('当前客户接口未配置。');
    rows.push(...result.rows);
    pages = page;

    // 判断「是否还有下一页」必须用本次实际请求的分页大小，
    // 拿全量同步的 ACCOUNT_PAGE_SIZE 来比会把满页误判成末页，第 2 页永远不会被请求。
    if (result.rows.length < REFRESH_PAGE_SIZE) break;
    if (!watermark) break;
    // 本页最后一行都不比水位线新，说明新开户的账号已经全部取到了。
    const oldestOnPage = result.rows[result.rows.length - 1]?.openedAt ?? '';
    if (oldestOnPage && oldestOnPage <= watermark) break;
  }

  return { rows: rows.map(platformAccountListFields), pages };
}

// 已存在的账号在刷新时不更新这些积分列。
// 上游能给的最新用量口径只到 D-1，和昨夜全量同步完全相同，刷新不会让它们更新鲜；
// 余额虽然是实时的，但单独刷新余额会让同一行里余额是「刚才」、用量是「昨天」，
// 两个时点混在一起反而更难解释。因此积分列统一以全量同步为准。
// 新账号仍然写入这些列——它们本来就没有值，写入不会造成时点不一致。
/**
 * 只插入新账号，已存在的行完全不碰。
 * 刷新按钮的职责就是「把新开户的账号补进来」：
 * 用量口径上游最新只到 D-1，与昨夜全量同步相同；余额虽实时，但只刷余额会让同一行
 * 余额是「刚才」、用量是「昨天」。档案与状态同理，统一由每日全量同步写入，
 * 这样表里任意一行的所有字段都属于同一个时点。
 * synced_at 恒为 NULL：它表示「上一次全量同步写入本行」，新插入的账号还没被全量覆盖过。
 */
export async function upsertPlatformAccountListRows(connection, rows) {
  if (!rows.length) return { inserted: 0, skipped: 0 };

  const placeholders = `(${LIST_INSERT_COLUMNS.map(() => '?').join(', ')}, NULL, CURRENT_TIMESTAMP)`;
  let inserted = 0;

  for (let start = 0; start < rows.length; start += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + INSERT_CHUNK_SIZE);
    // DO NOTHING 时冲突行不会出现在 RETURNING 里，返回的行数即真正新增的账号数。
    const [result] = await connection.execute(
      `INSERT INTO dim_platform_account (${LIST_INSERT_COLUMNS.join(', ')}, synced_at, refreshed_at)
       VALUES ${chunk.map(() => placeholders).join(', ')}
       ON CONFLICT (account_id) DO NOTHING
       RETURNING account_id`,
      chunk.flatMap(listRowValues),
    );
    inserted += result.length;
  }

  return { inserted, skipped: rows.length - inserted };
}

export async function refreshPlatformAccounts(connection, config, { fetchImpl = globalThis.fetch } = {}) {
  if (!config.baseUrl || !config.token) throw new Error('外部积分接口未配置。');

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
