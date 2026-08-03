/*
 更新时间: 2026-07-20 10:40:00 CST
 更新内容: 积分本地快照增加完整性、窗口一致性与时效性校验，异常快照返回 503，避免旧趋势与
          缺失汇总拼成全零经营指标。
 更新时间: 2026-07-16 22:04:08 CST
 更新内容: 新增本地库直读版 /api/compute-data 与 /api/compute-customers——积分页数据每日由
          npm run sync:compute 落库，页面加载不再实时请求外部积分平台（此前每次加载发 4 个外部请求、
          单个超时 8s，客户列表还要继续分页拉取），改为直接查询同步落库表，秒开且口径与
          /api/dashboard-data 的本地库回退路径一致（SQL 与 dashboardData.js 积分段互为镜像，
          资源健康/回复率归一化复用 computeApi.js 的 buildResourceHealth/percentValue）。
          外部接口请求逻辑保留在 computeApi.js，仅供同步脚本使用。
*/
import { createDbConnection, queryRows } from './db.js';
import { buildResourceHealth, percentValue } from './computeApi.js';
import { loadComputeHealthPage } from './computeHealthDb.js';
import { loadComputeHealthComparison } from './computeHealthSnapshot.js';

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round0(value) {
  return Math.round(num(value));
}

function normalizeDate(value) {
  return value ? String(value).slice(0, 10) : '';
}

function beijingDateDaysAgo(now, daysAgo) {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  shifted.setUTCDate(shifted.getUTCDate() - daysAgo);
  return shifted.toISOString().slice(0, 10);
}

export function assessComputeDbReadiness({ sourceState = {}, overview = null } = {}, {
  now = new Date(),
  maxAgeDays = 2,
} = {}) {
  const dates = {
    platform: normalizeDate(sourceState.platformDate),
    customerSummary: normalizeDate(sourceState.customerSummaryDate),
    usage: normalizeDate(sourceState.usageDate),
    customerSnapshot: normalizeDate(sourceState.customerSnapshotDate),
  };
  const missingSources = [];
  if (!dates.platform) missingSources.push('平台汇总');
  if (!dates.customerSummary) missingSources.push('客户汇总');
  if (!dates.usage) missingSources.push('日趋势');
  if (round0(overview?.total_customers) > 0 && !dates.customerSnapshot) missingSources.push('客户快照');

  if (missingSources.length) {
    return {
      status: 'incomplete',
      latestDate: dates.usage,
      message: `积分同步数据不完整（缺少${missingSources.join('、')}），请运行 npm run sync:compute。`,
    };
  }

  const requiredDates = [dates.platform, dates.customerSummary, dates.usage];
  if (round0(overview?.total_customers) > 0) requiredDates.push(dates.customerSnapshot);
  if (new Set(requiredDates).size > 1) {
    return {
      status: 'inconsistent',
      latestDate: dates.usage,
      message: `积分同步数据窗口不一致（${requiredDates.join(' / ')}），请重新运行 npm run sync:compute。`,
    };
  }

  const minimumFreshDate = beijingDateDaysAgo(now, maxAgeDays);
  if (dates.usage < minimumFreshDate) {
    return {
      status: 'stale',
      latestDate: dates.usage,
      message: `积分同步数据已过期（最新 ${dates.usage}，至少应更新到 ${minimumFreshDate}），请运行 npm run sync:compute。`,
    };
  }

  return { status: 'ready', latestDate: dates.usage, message: '' };
}

// 北京时区当前自然月，与同步脚本/开户卡口径一致。
function beijingYearMonth(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

// 客户明细与版本/区间聚合都改为直读 dim_platform_account：
// 它的 usage_window_points 与快照表同为 MTD 口径，指标不会位移，
// 而且账号总体完整（快照表按 sort_type=1 分页时会漏掉零用量账号）。
const CUSTOMER_ROW_SELECT = `
  SELECT p.account_id AS "accountId", p.phone AS phone, p.nick_name AS owner,
         COALESCE(l.level_name, '') AS "accountType",
         p.usage_window_points AS usage, p.balance_points AS balance,
         p.avg_ai_reply_rate AS "averageReplyRate",
         COALESCE(p.sales_manager, '') AS "salesOwner", COALESCE(p.customer_manager, '') AS "successOwner",
         p.video_window_points AS "videoUsage", p.voc_window_points AS "vocUsage"
  FROM dim_platform_account p
  LEFT JOIN dim_compute_level l ON l.level = p.level
  ORDER BY p.usage_window_points DESC, p.account_id
`;

function mapCustomerRow(row) {
  return {
    ...row,
    usage: round0(row.usage),
    balance: round0(row.balance),
    averageReplyRate: percentValue(row.averageReplyRate),
    videoUsage: round0(row.videoUsage),
    vocUsage: round0(row.vocUsage),
  };
}

export async function loadComputeDbSnapshot({ now = new Date() } = {}) {
  const connection = await createDbConnection();
  try {
    const [sourceStateRows, overviewRows, usageDaily, versionRows, distributionRows, customerRows, resourceAggRows, openingRows] = await Promise.all([
      queryRows(connection, `
        SELECT
          (SELECT to_timestamp(MAX(end_time))::date FROM fact_compute_platform_period) AS "platformDate",
          (SELECT to_timestamp(MAX(end_time))::date FROM fact_compute_customer_summary_period) AS "customerSummaryDate",
          (SELECT MAX(stat_date) FROM fact_compute_usage_daily) AS "usageDate",
          (SELECT MAX(usage_window_end) FROM dim_platform_account) AS "customerSnapshotDate"
      `),
      queryRows(connection, `
        SELECT
          -- 统计窗口的真实天数，由落库的 start_time/end_time 反算。
          -- 副标此前硬编码「近30天累计消耗」，而同步窗口是本月至今——
          -- 实测当前是 28 天，每月 1 号还会缩到 1 天，那句话今天就是假的。
          (SELECT ROUND((p.end_time - p.start_time + 1) / 86400.0)
             FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS consumed_window_days,
          (SELECT p.total_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS total_capacity,
          (SELECT p.incr_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS added_capacity,
          (SELECT p.deduct_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS consumed_capacity,
          -- 客户数/用量/余额改为直接由账号表聚合，和客户明细、版本消耗、区间分布同源，
          -- 否则顶部 KPI 与下方表格会各自描述不同的账号总体（5088 / 5737 / 5742）。
          (SELECT COUNT(*) FROM dim_platform_account) AS customer_count,
          (SELECT COALESCE(SUM(usage_window_points), 0) FROM dim_platform_account) AS customer_usage,
          (SELECT COALESCE(SUM(balance_points), 0) FROM dim_platform_account) AS customer_balance,
          (SELECT COUNT(*) FROM dim_platform_account) AS total_customers,
          s.new_customer_num AS new_customers,
          s.new_shop_num AS new_stores,
          s.avg_ai_reply_rate AS average_reply_rate
        FROM fact_compute_customer_summary_period s
        ORDER BY s.end_time DESC
        LIMIT 1
      `),
      queryRows(connection, `
        SELECT stat_date, usage_points, added_points, capacity_points,
               ocr_deduct_points, voc_deduct_points, video_deduct_points,
               reply_intercept_deduct_points, dialogue_test_deduct_points
        FROM fact_compute_usage_daily
        ORDER BY stat_date
      `),
      // 版本消耗由账号表按版本聚合，不再单独落一张周期表；口径同为 MTD。
      queryRows(connection, `
        SELECT l.level_name AS name, SUM(p.usage_window_points) AS value
        FROM dim_platform_account p
        JOIN dim_compute_level l ON l.level = p.level
        WHERE p.level <> 1
        GROUP BY l.level_name
        HAVING SUM(p.usage_window_points) > 0
        ORDER BY value DESC
      `),
      // 用量区间分布同样由账号表现场分桶，桶边界与上游 range_customer_details 保持一致。
      queryRows(connection, `
        SELECT bucket AS name, COUNT(*) AS value, sort_key
        FROM (
          SELECT CASE
                   WHEN usage_window_points = 0 THEN '积分=0'
                   WHEN usage_window_points <= 20 THEN '0<积分<=20'
                   WHEN usage_window_points <= 200 THEN '20<积分<=200'
                   WHEN usage_window_points <= 1000 THEN '200<积分<=1000'
                   WHEN usage_window_points <= 2000 THEN '1000<积分<=2000'
                   ELSE '积分>2000'
                 END AS bucket,
                 CASE
                   WHEN usage_window_points = 0 THEN 0
                   WHEN usage_window_points <= 20 THEN 1
                   WHEN usage_window_points <= 200 THEN 2
                   WHEN usage_window_points <= 1000 THEN 3
                   WHEN usage_window_points <= 2000 THEN 4
                   ELSE 5
                 END AS sort_key
          FROM dim_platform_account
        ) buckets
        GROUP BY bucket, sort_key
        ORDER BY sort_key
      `),
      loadComputeHealthPage({ page: 1, pageSize: 20 }),
      queryRows(connection, `
        SELECT
          (SELECT p.deduct_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS platform_deduct,
          (SELECT p.reply_intercept_deduct_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS reply_intercept_deduct,
          (SELECT p.dialogue_test_deduct_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS dialogue_test_deduct,
          (SELECT c.deduct_points FROM fact_compute_customer_summary_period c ORDER BY c.end_time DESC LIMIT 1) AS customer_deduct,
          (SELECT c.voc_deduct_points FROM fact_compute_customer_summary_period c ORDER BY c.end_time DESC LIMIT 1) AS customer_voc_deduct,
          (SELECT c.video_deduct_points FROM fact_compute_customer_summary_period c ORDER BY c.end_time DESC LIMIT 1) AS customer_video_deduct,
          SUM(d.ocr_deduct_points) AS ocr_deduct,
          SUM(d.voc_deduct_points) AS voc_deduct,
          SUM(d.video_deduct_points) AS video_deduct,
          SUM(d.reply_intercept_deduct_points) AS daily_reply_intercept_deduct,
          SUM(d.dialogue_test_deduct_points) AS daily_dialogue_test_deduct
        FROM fact_compute_usage_daily d
        WHERE d.stat_date >= (SELECT MAX(stat_date) FROM fact_compute_usage_daily) - INTERVAL '29 day'
      `),
      queryRows(connection, `
        SELECT 'month' AS metric, COALESCE(SUM(opening_count), 0) AS value
        FROM fact_opening_account_daily
        WHERE to_char(stat_date, 'YYYY-MM') = ?
        UNION ALL
        SELECT 'yesterday' AS metric, COALESCE(SUM(opening_count), 0) AS value
        FROM fact_opening_account_daily
        WHERE stat_date = (SELECT MAX(stat_date) FROM fact_opening_account_daily)
      `, [beijingYearMonth(now)]),
    ]);

    const sourceState = sourceStateRows[0] ?? {};
    const overview = overviewRows[0];
    if (!overview && !usageDaily.length) return null;

    const openingByMetric = new Map(openingRows.map((row) => [row.metric, row.value]));
    const agg = resourceAggRows[0];
    const computeSyncStatus = assessComputeDbReadiness({ sourceState, overview }, { now });
    const computeHealthComparison = await loadComputeHealthComparison(connection, {
      asOfDate: customerRows.integrity?.anchorDate,
    });

    return {
      computeSyncStatus,
      computeOverview: {
        // 页面用它拼「近 N 天累计消耗」并做年化，前端只留 30 天兜底。
        consumedWindowDays: round0(overview?.consumed_window_days),
        totalCapacity: round0(overview?.total_capacity),
        addedCapacity: round0(overview?.added_capacity),
        consumedCapacity: round0(overview?.consumed_capacity),
        customerCount: round0(overview?.customer_count),
        customerUsage: round0(overview?.customer_usage),
        customerBalance: round0(overview?.customer_balance),
        newCustomers: round0(overview?.new_customers),
        newStores: round0(overview?.new_stores),
        averageReplyRate: percentValue(overview?.average_reply_rate),
        totalCustomers: round0(overview?.total_customers),
        monthOpeningCustomers: round0(openingByMetric.get('month')),
        yesterdayOpeningCustomers: round0(openingByMetric.get('yesterday')),
      },
      computeUsageTrend: usageDaily.map((row) => ({
        day: String(row.stat_date).slice(5),
        range: String(row.stat_date),
        usage: round0(num(row.usage_points) / 10000),
        addOn: round0(num(row.added_points) / 10000),
        capacity: round0(num(row.capacity_points) / 10000),
        // 堆叠趋势图要的是**原始点数**，不能用上面那个已折万又取整的 usage：
        // 五个增值功能的日度金额只有几百到一万多点，折万取整后全变成 0，
        // 图上只剩一根「主对话消耗」，等于白堆。
        usagePoints: num(row.usage_points),
        breakdown: {
          ocr: num(row.ocr_deduct_points),
          voc: num(row.voc_deduct_points),
          video: num(row.video_deduct_points),
          replyIntercept: num(row.reply_intercept_deduct_points),
          dialogueTest: num(row.dialogue_test_deduct_points),
        },
      })),
      computeVersionConsumption: versionRows.map((row) => ({ name: row.name, value: round0(row.value) })),
      computeUsageDistribution: distributionRows.map((row) => ({ name: row.name, value: round0(row.value) })),
      // 与分页接口同源：首屏这 20 行也必须带健康分字段，
      // 否则点分档下钻时前 20 名客户会被静默漏掉。
      computeCustomerRows: customerRows.rows,
      computeHealthIntegrity: customerRows.integrity,
      computeHealthComparison,
      computeResourceHealth: agg
        ? buildResourceHealth({
          deduct: num(agg.platform_deduct),
          reply_intercept_deduct: num(agg.reply_intercept_deduct),
          dialogue_test_deduct: num(agg.dialogue_test_deduct),
          last_30_day_details: [{
            ocr_deduct: num(agg.ocr_deduct),
            voc_deduct: num(agg.voc_deduct),
            video_deduct: num(agg.video_deduct),
            reply_intercept_deduct: num(agg.daily_reply_intercept_deduct),
            dialogue_test_deduct: num(agg.daily_dialogue_test_deduct),
          }],
        }, {
          deduct: num(agg.customer_deduct),
          voc_deduct: num(agg.customer_voc_deduct),
          video_deduct: num(agg.customer_video_deduct),
        })
        : [],
    };
  } finally {
    await connection.end();
  }
}

/**
 * 客户明细分页。改走 computeHealthDb 的同一条 SELECT——
 * 它同时给出展示字段（usage/videoUsage/vocUsage）与打分字段
 * （近7/30/180日窗口、下降率、均值标准分、开通日、到期日、最后使用日）。
 *
 * 曾经明细表和健康分各查各的：面板上点分档、归因、交叉表全都筛不动表格，
 * 因为两边的行对象根本不是同一批数据。一条查询是这个问题的根治办法。
 */
export async function loadComputeDbCustomerPage({ page = 1, pageSize = 200 } = {}) {
  return loadComputeHealthPage({ page, pageSize });
}

export const MAX_COMPUTE_CUSTOMER_PAGE_SIZE = 10_000;

function parsePositiveInt(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

export async function handleComputeDataRequest(_req, res, { loadSnapshot = loadComputeDbSnapshot } = {}) {
  try {
    const snapshot = await loadSnapshot();
    if (!snapshot) {
      sendJson(res, 503, { error: '本地库暂无积分数据，请先运行 npm run sync:compute 同步落库。' });
      return;
    }
    if (snapshot.computeSyncStatus?.status !== 'ready') {
      sendJson(res, 503, {
        error: snapshot.computeSyncStatus?.message || '积分同步数据不可用，请运行 npm run sync:compute。',
        syncStatus: snapshot.computeSyncStatus,
      });
      return;
    }
    sendJson(res, 200, { source: 'mysql', ...snapshot });
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: `积分本地库数据接口异常：${err.message}` }));
  }
}

export async function handleComputeCustomersRequest(
  req,
  res,
  { loadPage = loadComputeDbCustomerPage } = {},
) {
  try {
    const requestUrl = new URL(req.url, 'http://internal');
    const page = parsePositiveInt(requestUrl.searchParams.get('page'), 1);
    const pageSize = Math.min(
      MAX_COMPUTE_CUSTOMER_PAGE_SIZE,
      parsePositiveInt(requestUrl.searchParams.get('pageSize'), 200),
    );

    const result = await loadPage({ page, pageSize });
    sendJson(res, 200, { source: 'mysql', ...result });
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: `积分本地库客户分页接口异常：${err.message}` }));
  }
}
