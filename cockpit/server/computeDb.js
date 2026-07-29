/*
 更新时间: 2026-07-20 10:40:00 CST
 更新内容: 算力本地快照增加完整性、窗口一致性与时效性校验，异常快照返回 503，避免旧趋势与
          缺失汇总拼成全零经营指标。
 更新时间: 2026-07-16 22:04:08 CST
 更新内容: 新增本地库直读版 /api/compute-data 与 /api/compute-customers——算力页数据每日由
          npm run sync:compute 落库，页面加载不再实时请求外部算力平台（此前每次加载发 4 个外部请求、
          单个超时 8s，客户列表还要继续分页拉取），改为直接查询同步落库表，秒开且口径与
          /api/dashboard-data 的本地库回退路径一致（SQL 与 dashboardData.js 算力段互为镜像，
          资源健康/回复率归一化复用 computeApi.js 的 buildResourceHealth/percentValue）。
          外部接口请求逻辑保留在 computeApi.js，仅供同步脚本使用。
*/
import { createDbConnection, queryRows } from './db.js';
import { buildResourceHealth, percentValue } from './computeApi.js';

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
      message: `算力同步数据不完整（缺少${missingSources.join('、')}），请运行 npm run sync:compute。`,
    };
  }

  const requiredDates = [dates.platform, dates.customerSummary, dates.usage];
  if (round0(overview?.total_customers) > 0) requiredDates.push(dates.customerSnapshot);
  if (new Set(requiredDates).size > 1) {
    return {
      status: 'inconsistent',
      latestDate: dates.usage,
      message: `算力同步数据窗口不一致（${requiredDates.join(' / ')}），请重新运行 npm run sync:compute。`,
    };
  }

  const minimumFreshDate = beijingDateDaysAgo(now, maxAgeDays);
  if (dates.usage < minimumFreshDate) {
    return {
      status: 'stale',
      latestDate: dates.usage,
      message: `算力同步数据已过期（最新 ${dates.usage}，至少应更新到 ${minimumFreshDate}），请运行 npm run sync:compute。`,
    };
  }

  return { status: 'ready', latestDate: dates.usage, message: '' };
}

// 北京时区当前自然月，与同步脚本/开户卡口径一致。
function beijingYearMonth(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

const CUSTOMER_ROW_SELECT = `
  SELECT s.phone AS phone, s.nick_name AS owner, s.user_id AS userId,
         COALESCE(l.level_name, '') AS accountType,
         s.deduct_points AS \`usage\`, s.pool_points AS balance, s.avg_ai_reply_rate AS averageReplyRate,
         COALESCE(s.sales_manager, '') AS salesOwner, COALESCE(s.customer_manager, '') AS successOwner,
         s.video_deduct_points AS videoUsage, s.voc_deduct_points AS vocUsage,
         s.deduct_points_7d AS usage7d, s.deduct_points_30d AS usage30d,
         s.deduct_points_365d AS usage365d, s.deduct_points_prior_year AS usagePriorYear,
         s.reset_points_365d AS resetPoints365d,
         s.last_used_date AS lastUsedDate, s.opened_at AS openedAt,
         s.service_expires_at AS serviceExpiresAt, s.ops_remark AS opsRemark
  FROM fact_compute_customer_snapshot s
  LEFT JOIN dim_compute_level l ON l.level = s.level
  WHERE s.snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
  ORDER BY s.deduct_points DESC
`;

// 驱动把 DATE 列取成本地时区的 Date 对象，直接序列化会偏一天；按本地日历截成 YYYY-MM-DD。
function dateOnly(value) {
  if (!value) return null;
  if (!(value instanceof Date)) return String(value).slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function mapCustomerRow(row) {
  return {
    ...row,
    usage: round0(row.usage),
    balance: round0(row.balance),
    averageReplyRate: percentValue(row.averageReplyRate),
    videoUsage: round0(row.videoUsage),
    vocUsage: round0(row.vocUsage),
    usage7d: round0(row.usage7d),
    usage30d: round0(row.usage30d),
    usage365d: round0(row.usage365d),
    usagePriorYear: round0(row.usagePriorYear),
    resetPoints365d: round0(row.resetPoints365d),
    lastUsedDate: dateOnly(row.lastUsedDate),
    openedAt: dateOnly(row.openedAt),
    serviceExpiresAt: dateOnly(row.serviceExpiresAt),
  };
}

export async function loadComputeDbSnapshot({ now = new Date() } = {}) {
  const connection = await createDbConnection();
  try {
    const [sourceStateRows, overviewRows, usageDaily, versionRows, distributionRows, customerRows, resourceAggRows, openingRows] = await Promise.all([
      queryRows(connection, `
        SELECT
          (SELECT DATE(FROM_UNIXTIME(MAX(end_time))) FROM fact_compute_platform_period) AS platformDate,
          (SELECT DATE(FROM_UNIXTIME(MAX(end_time))) FROM fact_compute_customer_summary_period) AS customerSummaryDate,
          (SELECT MAX(stat_date) FROM fact_compute_usage_daily) AS usageDate,
          (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot) AS customerSnapshotDate
      `),
      queryRows(connection, `
        SELECT
          (SELECT p.total_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS total_capacity,
          (SELECT p.incr_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS added_capacity,
          (SELECT p.deduct_points FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS consumed_capacity,
          -- 统计窗口的实际天数。同步脚本 buildComputeSyncWindow 取「昨天往前数 30 个完整日」，
          -- 与后台管理系统的「近 30 日」同口径，正常情况下这里就是 30。
          -- 仍然从落库的 start/end 反算、不写死：万一某次同步换了窗口，前端按天数外推的
          -- 「几年烧完」会跟着变，而不是拿一个假定的 30 去除出一个自信的错数。
          (SELECT ROUND((p.end_time - p.start_time + 1) / 86400)
             FROM fact_compute_platform_period p ORDER BY p.end_time DESC LIMIT 1) AS consumed_window_days,
          s.customer_num AS customer_count,
          s.deduct_points AS customer_usage,
          s.pool_points AS customer_balance,
          s.customer_total AS total_customers,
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
      queryRows(connection, `
        SELECT l.level_name AS name, d.deduct_points AS value
        FROM fact_compute_level_deduct_period d
        JOIN dim_compute_level l ON l.level = d.level
        WHERE d.end_time = (SELECT MAX(end_time) FROM fact_compute_level_deduct_period)
          AND d.level <> 1
        ORDER BY d.deduct_points DESC
      `),
      queryRows(connection, `
        SELECT usage_range AS name, customer_count AS value
        FROM fact_compute_usage_range_period
        WHERE end_time = (SELECT MAX(end_time) FROM fact_compute_usage_range_period)
        ORDER BY usage_range
      `),
      queryRows(connection, `${CUSTOMER_ROW_SELECT} LIMIT 20`),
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
        WHERE d.stat_date >= DATE_SUB((SELECT MAX(stat_date) FROM fact_compute_usage_daily), INTERVAL 29 DAY)
      `),
      queryRows(connection, `
        SELECT 'month' AS metric, COALESCE(SUM(opening_count), 0) AS value
        FROM fact_opening_account_daily
        WHERE DATE_FORMAT(stat_date, '%Y-%m') = ?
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

    return {
      computeSyncStatus,
      computeOverview: {
        totalCapacity: round0(overview?.total_capacity),
        addedCapacity: round0(overview?.added_capacity),
        consumedCapacity: round0(overview?.consumed_capacity),
        // 本期消耗覆盖的实际天数，供前端年化用——不要再假定它是 30。
        consumedWindowDays: round0(overview?.consumed_window_days) || 0,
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
        // 日度构成一律给**原始积分**，不折成万点再取整：回复拦截这类增值功能一天
        // 只有两千点上下，除以一万取整会全部变成 0，图上就是一条永远贴地的空序列。
        usagePoints: round0(row.usage_points),
        // 接口只对这五个增值功能给了日度金额，**其余约 97% 的消耗没有任何分类字段**
        // （实测 7/28：日消耗 112 万点，五项合计 3.2 万点）。前端把差额单列成一段，
        // 不给它安产品名——残差安上功能名就是在编数。
        breakdown: {
          ocr: round0(row.ocr_deduct_points),
          voc: round0(row.voc_deduct_points),
          video: round0(row.video_deduct_points),
          replyIntercept: round0(row.reply_intercept_deduct_points),
          dialogueTest: round0(row.dialogue_test_deduct_points),
        },
      })),
      computeVersionConsumption: versionRows.map((row) => ({ name: row.name, value: round0(row.value) })),
      computeUsageDistribution: distributionRows.map((row) => ({ name: row.name, value: round0(row.value) })),
      computeCustomerRows: customerRows.map(mapCustomerRow),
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

export async function loadComputeDbCustomerPage({ page = 1, pageSize = 200 } = {}) {
  const connection = await createDbConnection();
  try {
    const offset = (page - 1) * pageSize;
    const [rows, totalRows] = await Promise.all([
      queryRows(connection, `${CUSTOMER_ROW_SELECT} LIMIT ${pageSize} OFFSET ${offset}`),
      queryRows(connection, `
        SELECT COUNT(*) AS total
        FROM fact_compute_customer_snapshot s
        WHERE s.snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
      `),
    ]);

    return {
      rows: rows.map(mapCustomerRow),
      total: round0(totalRows[0]?.total),
      page,
      pageSize,
    };
  } finally {
    await connection.end();
  }
}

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
      sendJson(res, 503, { error: '本地库暂无算力数据，请先运行 npm run sync:compute 同步落库。' });
      return;
    }
    if (snapshot.computeSyncStatus?.status !== 'ready') {
      sendJson(res, 503, {
        error: snapshot.computeSyncStatus?.message || '算力同步数据不可用，请运行 npm run sync:compute。',
        syncStatus: snapshot.computeSyncStatus,
      });
      return;
    }
    sendJson(res, 200, { source: 'mysql', ...snapshot });
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: `算力本地库数据接口异常：${err.message}` }));
  }
}

export async function handleComputeCustomersRequest(req, res) {
  try {
    const requestUrl = new URL(req.url, 'http://internal');
    const page = parsePositiveInt(requestUrl.searchParams.get('page'), 1);
    const pageSize = Math.min(500, parsePositiveInt(requestUrl.searchParams.get('pageSize'), 200));

    const result = await loadComputeDbCustomerPage({ page, pageSize });
    sendJson(res, 200, { source: 'mysql', ...result });
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: `算力本地库客户分页接口异常：${err.message}` }));
  }
}
