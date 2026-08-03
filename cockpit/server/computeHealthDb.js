// 更新时间: 2026-08-03 CST
// 更新内容: 健康分窗口按北京时间 06:00 的同步时点逐日验空，暴露缺失日期并阻断不完整窗口。
// 更新时间: 2026-07-29 CST
// 更新内容: 新增健康分数据层——从 dim_platform_account + fact_platform_account_daily
//          组装逐账号打分输入，含近 5/7/20/30 日窗口、20 日标准差与均值标准分。
import { createDbConnection, queryRows } from './db.js';

/**
 * 窗口定义：短窗 7 日 vs 长窗 30 日。
 *
 * 后台「积分消耗异常客户」用的是 5/20（下降率 = 1 − 近5日均值 / 近20日均值，
 * 逐行验算过页面上的 10 行，全部吻合到小数点后两位）。这里改用 7/30，两个理由：
 * 一是与模型其他部分同口径（沉睡线、用量维都按 7/30 走），读表的人不用在
 * 一张表里换算两套窗口；二是标准差的样本从 20 个变 30 个，σ 估得更稳。
 *
 * 代价要说清楚：**这不会减少对日表的依赖，反而把需要的深度从 20 天提到 30 天**。
 * dim_platform_account 上确实有 usage_7d_points 这个现成的 7 日列，
 * 但 usage_window_points 是**本月至今**不是滚动 30 天（实测窗口 07-01~07-28，
 * 每月 1 日只含 1 天），而标准差任何聚合列都给不了——它必须要日序列。
 */
export const HEALTH_WINDOWS = Object.freeze({
  short: 7,
  anomaly: 30,
  // 消化率的观察窗。原来读的是「近 365 天消耗」，那个字段在新结构里没有来源
  // （日表最早只到 2026-01-30），而实测全库没有任何账号开户超过两年、
  // 75% 不满一年，所以用 180 天实测消耗按在册天数折算即可，
  // 不必为了一个 365 天的数再去多打一次累计窗口的接口。
  digest: 180,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const HEALTH_SYNC_HOUR = 6;

function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function dateRange(from, to) {
  if (!from || !to || from > to) return [];
  const dates = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) dates.push(date);
  return dates;
}

function expectedHealthAnchorDate(now = new Date()) {
  const beijingNow = new Date(now.getTime() + BEIJING_OFFSET_MS);
  // 06:00 任务开始前，D-1 还没有到约定落库时间，最新应有日期仍是 D-2。
  const lagDays = beijingNow.getUTCHours() < HEALTH_SYNC_HOUR ? 2 : 1;
  return new Date(beijingNow.getTime() - lagDays * DAY_MS).toISOString().slice(0, 10);
}

/**
 * 健康分同时依赖近 30 天异常窗和近 180 天消化窗；两段都必须逐日完整。
 * 新库或旧服务器只有浅历史时也不能降级短算，否则同一批客户会因观察窗不同而得出不同分数。
 */
export function summarizeHealthDateCoverage(
  observedDates,
  { now = new Date(), windows = HEALTH_WINDOWS } = {},
) {
  const dates = [...new Set((observedDates ?? []).map(dateOnly).filter(Boolean))].sort();
  const expectedAnchorDate = expectedHealthAnchorDate(now);
  const anomalyStart = shiftDate(expectedAnchorDate, 1 - windows.anomaly);
  const digestFloor = shiftDate(expectedAnchorDate, 1 - windows.digest);
  const earliestDate = dates[0] ?? '';
  const anchorDate = dates.at(-1) ?? '';
  const expectedDates = dateRange(digestFloor, expectedAnchorDate);
  const anomalyDates = dateRange(anomalyStart, expectedAnchorDate);
  const observed = new Set(dates);
  const missingDates = expectedDates.filter((date) => !observed.has(date));
  const anomalyMissingDates = anomalyDates.filter((date) => !observed.has(date));
  const anomalyDays = anomalyDates.length - anomalyMissingDates.length;
  const digestDays = expectedDates.length - missingDates.length;
  const anomalyComplete = anomalyMissingDates.length === 0 && anchorDate === expectedAnchorDate;
  const digestComplete = missingDates.length === 0 && anchorDate === expectedAnchorDate;

  return {
    anchorDate,
    expectedAnchorDate,
    earliestDate,
    totalDays: dates.length,
    anomalyDays,
    digestDays,
    // 窗口完整时这是实际日历跨度；不完整时页面会拒算，不再用“少了几天”缩小分母掩盖缺口。
    digestWindowDays: expectedDates.length,
    anomalyComplete,
    digestComplete,
    windowComplete: anomalyComplete && digestComplete,
    missingDates,
  };
}

/**
 * **缺行代表当天零消耗，不是当天没同步。**
 *
 * fact_platform_account_daily 只写当天真有消耗的账号（约 84% 的行是全零，被丢弃），
 * 所以任何 AVG(x)/COUNT(*) 都会算成「活跃日的均值」而不是「窗口日均」。
 * 全部窗口聚合必须用常数分母，入口也必须从 dim_platform_account 左连过去——
 * 否则整窗零消耗的账号会直接从结果里消失，而那批人恰恰是「近期停用」要抓的。
 *
 * 标准差同理：这里用 Σx 与 Σx² 的代数恒等式
 *   sd = sqrt( (Σx² − (Σx)²/n) / (n−1) )
 * 缺行天然对两个和都贡献 0，等价于「补零后再求样本标准差」，且不用生成日期骨架。
 *
 * **均值标准分的分母是 sd/√5 而不是 sd。**
 * 被检验的是「近 5 日的均值」，不是「某一天的值」，均值的标准误是 sd/√n。
 * 后台那边用的是「20 天切 4 个 5 日块、对块均值求标准差」——在独立同分布假设下
 * 二者估计的是同一个量（实测两种 z 的相关系数 0.947），但块口径只有 4 个样本点，
 * 估出来的 σ 抖得多。同一个量用 20 个点估，比用 4 个点估稳。
 */
const HEALTH_ROW_SELECT = `
  WITH anchor AS (
    -- 锚点取日表最大日期而不是系统时钟的 D-1：同步失败时窗口整体后退，
    -- 而不是凭空给最近几天补零、伪造出一片「断崖」。
    SELECT MAX(stat_date) AS d FROM fact_platform_account_daily
  ),
  agg AS (
    SELECT
      f.account_id,
      SUM(f.deduct_points) FILTER (WHERE f.stat_date > a.d - $SHORT)   AS sum_short,
      SUM(f.deduct_points) FILTER (WHERE f.stat_date > a.d - $ANOMALY) AS sum_anomaly,
      SUM(f.deduct_points)                                             AS sum_digest,
      SUM(f.deduct_points * f.deduct_points)
        FILTER (WHERE f.stat_date > a.d - $ANOMALY)                    AS sumsq_anomaly,
      -- 试用版判档要的两个量，正式版用不上。
      -- 活跃天数：缺行代表当天零消耗，所以只能数「有行且 deduct > 0」的天，
      -- 与 last_used 的口径一致（同一个 deduct_points > 0）。
      COUNT(*) FILTER (
        WHERE f.stat_date > a.d - $SHORT AND f.deduct_points > 0)      AS active_days_short,
      -- 前一个等长窗口（d−14, d−7]，用来比「这周比上周多还是少」。
      -- 两个窗口必须等长且不重叠，否则比值没有意义。
      SUM(f.deduct_points) FILTER (
        WHERE f.stat_date > a.d - $SHORT * 2 AND f.stat_date <= a.d - $SHORT)
                                                                       AS sum_prev_short
    FROM fact_platform_account_daily f
    CROSS JOIN anchor a
    WHERE f.stat_date > a.d - $DIGEST AND f.stat_date <= a.d
    GROUP BY f.account_id
  ),
  last_used AS (
    SELECT account_id, MAX(stat_date) AS d
    FROM fact_platform_account_daily
    WHERE deduct_points > 0
    GROUP BY account_id
  )
  SELECT
    p.account_id                        AS "accountId",
    p.nick_name                         AS owner,
    p.phone                             AS phone,
    COALESCE(l.level_name, '')          AS "accountType",
    p.balance_points                    AS balance,
    p.usage_total_points                AS "usageTotal",
    p.avg_ai_reply_rate                 AS "averageReplyRate",
    -- 展示用：usage 是本月至今（MTD），与打分用的滚动窗口不是一回事，
    -- 两者同时存在，明细表列与健康分各取所需，不要互相替代。
    p.usage_window_points               AS usage,
    p.video_window_points               AS "videoUsage",
    p.voc_window_points                 AS "vocUsage",
    COALESCE(p.sales_manager, '')       AS "salesOwner",
    COALESCE(p.customer_manager, '')    AS "successOwner",
    p.opened_at::date                   AS "openedAt",
    p.expires_at                        AS "serviceExpiresAt",
    COALESCE(p.remark, '')              AS "opsRemark",
    COALESCE(g.sum_short, 0)            AS "usageShort",
    COALESCE(g.sum_anomaly, 0)          AS "usageAnomaly",
    COALESCE(g.sum_digest, 0)           AS "usageDigest",
    COALESCE(g.sumsq_anomaly, 0)        AS "usageAnomalySq",
    COALESCE(g.active_days_short, 0)    AS "activeDaysShort",
    COALESCE(g.sum_prev_short, 0)       AS "usagePrevShort",
    lu.d                                AS "lastUsedDate"
  FROM dim_platform_account p
  LEFT JOIN dim_compute_level l ON l.level = p.level
  LEFT JOIN agg g ON g.account_id = p.account_id
  LEFT JOIN last_used lu ON lu.account_id = p.account_id
  ORDER BY p.balance_points DESC, p.account_id
`;

function bindWindows(sql, windows) {
  return sql
    .replaceAll('$SHORT', String(windows.short))
    .replaceAll('$ANOMALY', String(windows.anomaly))
    .replaceAll('$DIGEST', String(windows.digest));
}

// pgAdapter 把 BIGINT 与 NUMERIC 全部按字符串返回（types.setTypeParser 20/1700）。
// 打分是纯 JS 算术，漏一个 Number() 就会静默变成字符串拼接或 NaN，且不报错。
function num(value) {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateOnly(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/**
 * 把一行原始查询结果补成打分输入：所有金额转数字，并算出日均、标准差与标准分。
 * 分母一律是常数窗口天数，不是「有行的天数」。
 */
export function mapHealthRow(row, windows = HEALTH_WINDOWS) {
  const short = num(row.usageShort);
  const anomaly = num(row.usageAnomaly);
  const anomalySq = num(row.usageAnomalySq);
  const n = windows.anomaly;

  const dailyShort = short / windows.short;
  const dailyAnomaly = anomaly / n;

  // 样本方差：(Σx² − (Σx)²/n) / (n−1)。GREATEST 挡住浮点误差造成的微小负值。
  const variance = Math.max(anomalySq - (anomaly * anomaly) / n, 0) / (n - 1);
  const sd = Math.sqrt(variance);
  const standardError = sd / Math.sqrt(windows.short);

  return {
    accountId: num(row.accountId),
    owner: row.owner ?? '',
    nickName: row.owner ?? '',
    phone: row.phone ?? '',
    accountType: row.accountType ?? '',
    balance: num(row.balance),
    usageTotal: num(row.usageTotal),
    averageReplyRate: num(row.averageReplyRate),
    usage: num(row.usage),
    videoUsage: num(row.videoUsage),
    vocUsage: num(row.vocUsage),
    salesOwner: row.salesOwner ?? '',
    successOwner: row.successOwner ?? '',
    openedAt: dateOnly(row.openedAt),
    serviceExpiresAt: dateOnly(row.serviceExpiresAt),
    opsRemark: row.opsRemark ?? '',
    lastUsedDate: dateOnly(row.lastUsedDate),

    usageShort: short,
    usageAnomaly: anomaly,
    usageDigest: num(row.usageDigest),
    // 试用分档用：近 7 日活跃天数，以及前一个 7 日窗口的消耗。
    activeDaysShort: num(row.activeDaysShort),
    usagePrevShort: num(row.usagePrevShort),
    // 短窗即近 7 日、长窗即近 30 日，引擎里的 daily7 / daily30 直接读这两个别名，
    // 不再单独跑一遍同窗口的聚合。
    usageRecent: short,
    usageWindow: anomaly,

    dailyShort,
    dailyAnomaly,
    // 下降率与后台「积分消耗异常客户」同口径：1 − 近5日均值 / 近20日均值。
    dropRate: dailyAnomaly > 0 ? 1 - dailyShort / dailyAnomaly : null,
    // 标准分为 null 表示「这个客户消耗恒定或无消耗，算不出波动」，不是 0。
    // 写成 0 会让它看起来像「完全正常」，从而混进正常客户里。
    anomalyScore: standardError > 0 ? (dailyShort - dailyAnomaly) / standardError : null,
  };
}

/**
 * 窗口完整性守卫。调度器会读取 missingDates 自动补天；如果上游失败，页面和快照都拒算。
 * 一旦窗口里少几天，常数分母会把缺口当成零消耗，凭空造出「断崖」——
 * 实测某账号 20 天里只有 3 天被同步过、每天 1000，常数分母给出日均 150，
 * 真实活跃日均是 1000，等于伪造 85% 的降幅。所以缺天就拒算，不照算。
 */
export async function loadHealthWindowIntegrity(
  connection,
  windows = HEALTH_WINDOWS,
  { now = new Date() } = {},
) {
  const rows = await queryRows(connection, `
    SELECT DISTINCT stat_date AS "statDate"
    FROM fact_platform_account_daily
    ORDER BY stat_date
  `);
  return summarizeHealthDateCoverage(rows.map((row) => row.statDate), { now, windows });
}

/**
 * 分页版。明细表按页拉，健康分要全量——两者共用同一条 SELECT，
 * 保证「表格里看到的那一行」和「打分用的那一行」永远是同一份数据。
 * 曾经分成两个接口各查各的，结果面板点击筛不动表格（行对象根本不是同一批）。
 */
export async function loadComputeHealthPage({ page = 1, pageSize = 500, windows = HEALTH_WINDOWS } = {}) {
  const connection = await createDbConnection();
  try {
    const offset = (page - 1) * pageSize;
    const [rows, totalRows, integrity] = await Promise.all([
      queryRows(connection, `${bindWindows(HEALTH_ROW_SELECT, windows)} LIMIT ${pageSize} OFFSET ${offset}`),
      queryRows(connection, 'SELECT COUNT(*) AS total FROM dim_platform_account'),
      loadHealthWindowIntegrity(connection, windows),
    ]);
    return {
      rows: rows.map((row) => mapHealthRow(row, windows)),
      total: Number(totalRows[0]?.total ?? 0),
      page,
      pageSize,
      integrity,
    };
  } finally {
    await connection.end();
  }
}

export async function loadComputeHealthRows({ windows = HEALTH_WINDOWS } = {}) {
  const connection = await createDbConnection();
  try {
    return await loadComputeHealthRowsFromConnection(connection, { windows });
  } finally {
    await connection.end();
  }
}

export async function loadComputeHealthRowsFromConnection(
  connection,
  { windows = HEALTH_WINDOWS } = {},
) {
  const [rows, integrity] = await Promise.all([
    queryRows(connection, bindWindows(HEALTH_ROW_SELECT, windows)),
    loadHealthWindowIntegrity(connection, windows),
  ]);
  return {
    rows: rows.map((row) => mapHealthRow(row, windows)),
    integrity,
    windows,
  };
}
