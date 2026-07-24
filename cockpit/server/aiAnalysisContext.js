/*
 * AI 经营分析的「数据库权威事实」构建。
 * 不再依赖前端快照：直接从 ceo_dashboard 读取真实回款事实、逐月趋势、目标与数据边界，
 * 供 /api/ai/analyze 作为权威口径注入。构建异常返回 null，由接口层阻止权威分析退回旧快照口径。
 */
import { createDbConnection, queryRows } from './db.js';
import { loadComputeDbSnapshot } from './computeDb.js';
import { buildCategoryMix, buildReplyRateStats } from './customerCategory.js';
import { buildForwardLookingCues } from './marketCalendar.js';
import { buildReplyRateReference } from './industryBenchmark.js';
import { activePolicies } from './policyRegistry.js';
import { chinaReportingDate, chinaToday } from './reportingCutoff.js';

/**
 * 客户品类结构（据客户名称推测）。政策是按品类落地的，没有这一层，
 * 「家电国补延续」这类外部事实就只能泛泛说行业受益，接不到我们自己的客户上。
 * 任何异常都返回 null——这是锦上添花的维度，不能拖垮主分析。
 * @param {{ execute: Function }} connection
 */
async function loadCustomerCategoryMix(connection) {
  try {
    const [latest] = await queryRows(
      connection,
      'SELECT MAX(snapshot_date) AS d FROM fact_compute_customer_snapshot',
    );
    if (!latest?.d) return null;
    const rows = await queryRows(
      connection,
      `SELECT nick_name, deduct_points, avg_ai_reply_rate
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = ? AND nick_name IS NOT NULL AND nick_name <> ''`,
      [latest.d],
    );
    const snapshotDate = latest.d instanceof Date ? latest.d.toISOString().slice(0, 10) : String(latest.d);
    const mix = buildCategoryMix(rows, snapshotDate);
    return mix && { ...mix, replyRateStats: buildReplyRateStats(rows) };
  } catch (error) {
    console.error('[aiAnalysisContext] loadCustomerCategoryMix failed:', error);
    return null;
  }
}

function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function nextMonthStart(ym) {
  const [year, month] = ym.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function addDays(dateText, amount) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function daysBetween(start, end) {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(Math.round((to - from) / 86400000), 0);
}

const DAILY_REVENUE_SOURCE_KINDS = new Set(['daily', 'order']);
const MONTHLY_REVENUE_SOURCE_KINDS = new Set(['company_monthly', 'monthly_override']);

export function deriveRevenueCoverage({
  month,
  today,
  expectedDataDate,
  sourceKinds = [],
  minDate = null,
  maxDate = null,
}) {
  const totalDays = daysInMonth(month);
  const currentMonth = today.slice(0, 7);
  const inCurrentMonth = month === currentMonth;
  const isPastMonth = month < currentMonth;
  const todayDay = inCurrentMonth
    ? Number(today.slice(8, 10))
    : isPastMonth
    ? totalDays
    : 0;
  const kinds = [...new Set(sourceKinds.filter(Boolean))];
  const dailyPaceAvailable = kinds.length > 0
    && kinds.every((kind) => DAILY_REVENUE_SOURCE_KINDS.has(kind));
  const hasMonthlyAggregate = kinds.some((kind) => MONTHLY_REVENUE_SOURCE_KINDS.has(kind));
  const calendarProgressPercent = totalDays
    ? +((todayDay / totalDays) * 100).toFixed(1)
    : null;

  if (hasMonthlyAggregate) {
    if (isPastMonth) {
      const asOfDate = `${month}-${String(totalDays).padStart(2, '0')}`;
      return {
        asOfDate,
        asOfDay: totalDays,
        isPartialMonth: false,
        calendarProgressPercent,
        dataCoveragePercent: 100,
        dataLagDays: 0,
        dailyPaceAvailable: false,
        coverageKind: 'monthly_complete',
      };
    }
    return {
      asOfDate: null,
      asOfDay: null,
      isPartialMonth: inCurrentMonth,
      calendarProgressPercent,
      dataCoveragePercent: null,
      dataLagDays: null,
      dailyPaceAvailable: false,
      coverageKind: 'monthly_cutoff_unknown',
    };
  }

  const normalizedMaxDate = maxDate && String(maxDate).slice(0, 7) === month
    ? String(maxDate).slice(0, 10)
    : null;
  const asOfDay = normalizedMaxDate ? Number(normalizedMaxDate.slice(8, 10)) : null;
  const isPartialMonth = inCurrentMonth
    ? asOfDay == null || asOfDay < totalDays
    : Boolean(asOfDay && asOfDay < totalDays);
  return {
    asOfDate: normalizedMaxDate,
    asOfDay,
    isPartialMonth,
    calendarProgressPercent,
    dataCoveragePercent: totalDays && asOfDay
      ? +((asOfDay / totalDays) * 100).toFixed(1)
      : null,
    dataLagDays: inCurrentMonth && normalizedMaxDate
      ? daysBetween(normalizedMaxDate, expectedDataDate)
      : inCurrentMonth
      ? null
      : 0,
    dailyPaceAvailable,
    coverageKind: dailyPaceAvailable ? 'daily' : 'unknown',
    sourceMinDate: minDate ? String(minDate).slice(0, 10) : null,
  };
}

export function assessRevenueOrderDetail({
  sourceKinds = [],
  orderCount = 0,
  customerCount = 0,
  detailNetWan = 0,
  crmOrderCount = 0,
  crmCustomerCount = 0,
  crmDetailNetWan = 0,
  canonicalNetWan = 0,
}) {
  const canonicalUsesOrders = sourceKinds.length > 0
    && sourceKinds.every((kind) => kind === 'order');
  const canonicalUsesMonthly = sourceKinds.some(
    (kind) => MONTHLY_REVENUE_SOURCE_KINDS.has(kind),
  );
  const detailMode = canonicalUsesOrders
    ? 'canonical_order'
    : canonicalUsesMonthly && crmOrderCount > 0
    ? 'crm_payment'
    : null;
  const eligibleOrderCount = detailMode === 'crm_payment' ? crmOrderCount : orderCount;
  const eligibleCustomerCount = detailMode === 'crm_payment' ? crmCustomerCount : customerCount;
  const eligibleDetailNetWan = detailMode === 'crm_payment' ? crmDetailNetWan : detailNetWan;
  const reconciliationDeltaWan = +(eligibleDetailNetWan - canonicalNetWan).toFixed(2);
  const available = detailMode != null
    && eligibleOrderCount > 0
    && Math.abs(reconciliationDeltaWan) <= 0.1;
  if (available) {
    return {
      available: true,
      source: 'fact_revenue_order',
      detailMode,
      sourceKinds,
      orderCount: eligibleOrderCount,
      customerCount: eligibleCustomerCount,
      detailNetWan: +eligibleDetailNetWan.toFixed(2),
      canonicalNetWan: +canonicalNetWan.toFixed(2),
      reconciliationDeltaWan,
      topCustomers: [],
    };
  }
  return {
    available: false,
    sourceKinds,
    orderCount: eligibleOrderCount,
    customerCount: eligibleCustomerCount,
    detailNetWan: eligibleOrderCount ? +eligibleDetailNetWan.toFixed(2) : null,
    canonicalNetWan: +canonicalNetWan.toFixed(2),
    reconciliationDeltaWan: eligibleOrderCount ? reconciliationDeltaWan : null,
    reason: detailMode == null
      ? `本月权威回款来源为 ${sourceKinds.join('、') || '未知'}，没有同口径的订单级事实；不能分析大额订单或客户集中度。`
      : eligibleOrderCount
      ? `fact_revenue_order 明细净额与权威净回款相差 ${reconciliationDeltaWan} 万，未通过对账，不能用于订单或客户结构分析。`
      : `本月权威回款来源为 ${sourceKinds.join('、') || '未知'}，且 fact_revenue_order 没有同月明细，不能分析大额订单或客户集中度。`,
  };
}

function fillCalendarDays(rows, ym) {
  if (!rows.length) return { rows: [], missingDates: [] };
  const latest = String(rows.at(-1).date).slice(0, 10);
  const lastDay = Number(latest.slice(8, 10));
  const byDate = new Map(rows.map((row) => [String(row.date).slice(0, 10), Number(row.wan) || 0]));
  const missingDates = [];
  const filled = Array.from({ length: lastDay }, (_, index) => {
    const date = `${ym}-${String(index + 1).padStart(2, '0')}`;
    if (!byDate.has(date)) missingDates.push(date);
    return { date, wan: byDate.get(date) || 0 };
  });
  return { rows: filled, missingDates };
}

function channelFactKey(row) {
  return row?.channel_id == null ? `name:${row?.channel || '未归类'}` : `id:${row.channel_id}`;
}

/**
 * 渠道事实必须取回款、目标、成本三者的并集。
 * 否则“有目标但零回款”的渠道会从缺口排序和行动建议中消失。
 */
export function mergeRevenueChannelFacts(revenueRows = [], targetRows = [], costRows = []) {
  const merged = new Map();
  const ensure = (row) => {
    const key = channelFactKey(row);
    if (!merged.has(key)) {
      merged.set(key, {
        channel_id: row?.channel_id ?? null,
        channel: row?.channel || '未归类',
        gross_wan: 0,
        refund_wan: 0,
        recovered_wan: 0,
        cost_wan: null,
        target_wan: null,
      });
    }
    return merged.get(key);
  };

  revenueRows.forEach((row) => {
    Object.assign(ensure(row), {
      gross_wan: Number(row.gross_wan || 0),
      refund_wan: Number(row.refund_wan || 0),
      recovered_wan: Number(row.recovered_wan || 0),
    });
  });
  targetRows.forEach((row) => {
    ensure(row).target_wan = Number(row.target_wan || 0);
  });
  costRows.forEach((row) => {
    ensure(row).cost_wan = Number(row.cost_wan || 0);
  });

  return [...merged.values()]
    .map((row) => ({
      ...row,
      roi: row.cost_wan ? +(row.recovered_wan / row.cost_wan).toFixed(2) : null,
      cost_ratio_percent: row.cost_wan && row.recovered_wan
        ? +((row.cost_wan / row.recovered_wan) * 100).toFixed(1)
        : null,
      completion_percent: row.target_wan
        ? +((row.recovered_wan / row.target_wan) * 100).toFixed(1)
        : null,
      target_gap_wan: row.target_wan != null
        ? +Math.max(row.target_wan - row.recovered_wan, 0).toFixed(1)
        : null,
    }))
    .sort((a, b) => b.recovered_wan - a.recovered_wan);
}

/**
 * 基于当月每日回款做「近期日均 + 动量」预测，优于「累计÷时间进度」的线性外推。
 * 关键：自动剔除数据不完整的截止日（否则会得出假的“减速”），并给出达标所需日均。
 * @param {Array<{date:string, wan:number}>} daily 已按日期升序
 * @param {string} ym
 * @param {number|null} targetWan
 * @param {{ missingDates?: string[] }} quality
 */
function computeDailyForecast(daily, ym, targetWan, { missingDates = [] } = {}) {
  if (!Array.isArray(daily) || daily.length < 2) return null;
  const vals = daily.map((d) => Number(d.wan) || 0);
  const sorted = [...vals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const last = daily[daily.length - 1];
  // 截止日若明显低于中位数（<40%），判为数据不完整，从日均/动量口径中剔除（但仍计入累计）。
  const lastIncomplete = median > 0 && Number(last.wan) < 0.4 * median;
  const completeRows = lastIncomplete ? daily.slice(0, -1) : daily;
  if (!completeRows.length) return null;

  const completeVals = completeRows.map((d) => Number(d.wan) || 0);
  const cumWan = vals.reduce((a, b) => a + b, 0);
  const completeAvg = completeVals.reduce((a, b) => a + b, 0) / completeVals.length;
  const k = Math.min(3, completeVals.length);
  const recent = completeVals.slice(-k);
  const earlier = completeVals.slice(0, Math.max(completeVals.length - k, 0));
  const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
  const earlierAvg = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : recentAvg;
  const momentumPercent = earlierAvg ? +(((recentAvg - earlierAvg) / earlierAvg) * 100).toFixed(1) : 0;
  const momentum = Math.abs(momentumPercent) < 5 ? '平稳' : momentumPercent > 0 ? '加速' : '减速';

  const totalDays = daysInMonth(ym);
  const asOfDay = Number(String(last.date).slice(8, 10)) || completeVals.length;
  const remainingDays = Math.max(totalDays - asOfDay, 0);
  const requiredDaily = (targetWan != null && remainingDays)
    ? +((Math.max(targetWan - cumWan, 0) / remainingDays).toFixed(2))
    : null;
  // 月初完整日太少（<3 天）时，单日噪声会被放大 31 倍，外推毫无意义——直接不给预测，
  // 让上层回落到「线性锚点」口径，避免月初出现荒唐的达标判断。
  if (completeVals.length < 3) return null;

  const isFinishedMonth = remainingDays === 0;
  const hasMissingDates = missingDates.length > 0;
  const projConservative = isFinishedMonth ? null : Math.round(completeAvg * totalDays);
  const projMomentum = isFinishedMonth ? null : Math.round(recentAvg * totalDays);

  return {
    completeDays: hasMissingDates ? null : completeVals.length,
    coveredCalendarDays: completeVals.length,
    missingDatesWithinCoverage: missingDates,
    forecastEligible: !hasMissingDates,
    monthFinished: isFinishedMonth,
    excludedIncompleteAsOfDay: lastIncomplete ? last.date : null,
    dailyAvgCompleteWan: hasMissingDates ? null : +completeAvg.toFixed(2),
    recentDaysAvgWan: hasMissingDates ? null : +recentAvg.toFixed(2),
    momentum: hasMissingDates ? '不可判' : momentum,
    momentumPercent: hasMissingDates ? null : momentumPercent,
    requiredDailyToHitTargetWan: requiredDaily,
    onPace: hasMissingDates || requiredDaily == null ? null : recentAvg >= requiredDaily,
    projectionRangeWan: isFinishedMonth || hasMissingDates
      ? null
      : [Math.min(projConservative, projMomentum), Math.max(projConservative, projMomentum)],
    method: hasMissingDates
      ? `数据覆盖区间内缺少 ${missingDates.join('、')} 的自然日记录，无法区分“当日零回款”与“数据缺失”，因此不计算近期日均、动量和月底外推。`
      : isFinishedMonth
      ? '本月自然日已走完，不再外推；日均与动量用于回看节奏，不用于预测。'
      : '按当月完整日的日均与近 3 日动量外推（已剔除不完整的截止日，且完整日不足 3 天时不外推），比“累计÷时间进度”的线性外推更贴近真实节奏；仍为推理估计、非统计模型。',
  };
}

async function resolveMonth(connection, month) {
  if (month && /^\d{4}-\d{2}$/.test(month)) return month;
  const rows = await queryRows(
    connection,
    'SELECT MAX(stat_date) AS max_d FROM v_revenue_gross_canonical',
  );
  return rows[0]?.max_d ? String(rows[0].max_d).slice(0, 7) : null;
}

/**
 * @param {{ month?: string }} options 指定报告月（YYYY-MM）；缺省取库中最新回款事实月。
 * @returns {Promise<object|null>} 权威事实对象，失败时为 null。
 */
export async function buildRevenueDbContext({ month } = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const ym = await resolveMonth(connection, month);
    if (!ym) return null;

    const monthStart = `${ym}-01`;
    const monthEnd = nextMonthStart(ym);
    const today = chinaToday();
    const expectedDataDate = chinaReportingDate();
    const sourceRows = await queryRows(
      connection,
      `SELECT DISTINCT source_kind
         FROM v_revenue_gross_canonical
        WHERE stat_date >= ? AND stat_date < ?
        ORDER BY source_kind`,
      [monthStart, monthEnd],
    );
    const sourceKinds = sourceRows.map((row) => row.source_kind).filter(Boolean);

    const [coverageRow] = await queryRows(
      connection,
      'SELECT MIN(stat_date) AS min_d, MAX(stat_date) AS max_d FROM v_revenue_gross_canonical',
    );
    const [monthCoverageRow] = await queryRows(
      connection,
      `SELECT MIN(stat_date) AS min_d, MAX(stat_date) AS max_d
         FROM v_revenue_gross_canonical
        WHERE stat_date >= ? AND stat_date < ?`,
      [monthStart, monthEnd],
    );
    const periodStatus = deriveRevenueCoverage({
      month: ym,
      today,
      expectedDataDate,
      sourceKinds,
      minDate: monthCoverageRow?.min_d,
      maxDate: monthCoverageRow?.max_d,
    });

    const revenueChannelRows = await queryRows(
      connection,
      `WITH gross AS (
         SELECT channel_id, SUM(recovered_amount_yuan) AS gross_yuan
           FROM v_revenue_gross_canonical
          WHERE stat_date >= ? AND stat_date < ?
          GROUP BY channel_id
       ), refunds AS (
         SELECT channel_id, SUM(refund_amount_yuan) AS refund_yuan
           FROM v_revenue_refund_canonical
          WHERE year_month = ?
          GROUP BY channel_id
       ), channel_keys AS (
         SELECT channel_id FROM gross
         UNION
         SELECT channel_id FROM refunds
       )
       SELECT channel_keys.channel_id,
              COALESCE(c.channel_key, '') AS channel_key,
              COALESCE(c.channel_name, '未归类') AS channel,
              ROUND(COALESCE(gross.gross_yuan, 0) / 10000, 1) AS gross_wan,
              ROUND(COALESCE(refunds.refund_yuan, 0) / 10000, 1) AS refund_wan,
              ROUND((COALESCE(gross.gross_yuan, 0) - COALESCE(refunds.refund_yuan, 0)) / 10000, 1) AS recovered_wan
         FROM channel_keys
         LEFT JOIN gross
           ON gross.channel_id = channel_keys.channel_id
           OR (gross.channel_id IS NULL AND channel_keys.channel_id IS NULL)
         LEFT JOIN refunds
           ON refunds.channel_id = channel_keys.channel_id
           OR (refunds.channel_id IS NULL AND channel_keys.channel_id IS NULL)
         LEFT JOIN dim_channel c ON c.channel_id = channel_keys.channel_id
        ORDER BY recovered_wan DESC`,
      [monthStart, monthEnd, ym],
    );

    const channelTargetRows = await queryRows(
      connection,
      `SELECT t.channel_id,
              COALESCE(c.channel_name, '未归类') AS channel,
              ROUND(SUM(t.target_amount_yuan) / 10000, 1) AS target_wan
         FROM v_target_monthly_effective t
         LEFT JOIN dim_channel c ON c.channel_id = t.channel_id
        WHERE t.year_month = ?
          AND t.staff_id IS NULL
          AND t.channel_id IS NOT NULL
        GROUP BY t.channel_id, c.channel_name`,
      [ym],
    );
    // 附加渠道盈利质量（ROI＝回款/成本，费比＝成本/回款%），供分析按盈利而非只按体量判断渠道。
    const costRows = await queryRows(
      connection,
      `SELECT k.channel_id,
              COALESCE(c.channel_name, '未归类') AS channel,
              ROUND(SUM(COALESCE(k.operations_amount_yuan, 0) + COALESCE(k.labor_amount_yuan, 0)) / 10000, 1) AS cost_wan
         FROM biz_channel_cost_monthly k
         LEFT JOIN dim_channel c ON c.channel_id = k.channel_id
        WHERE k.year_month = ?
        GROUP BY k.channel_id, c.channel_name`,
      [ym],
    );
    const channels = mergeRevenueChannelFacts(revenueChannelRows, channelTargetRows, costRows);

    const channelTargets = channels
      .filter((row) => row.target_wan != null)
      .map((row) => ({
        channel: row.channel,
        targetWan: row.target_wan,
        recoveredWan: row.recovered_wan,
        completionPercent: row.completion_percent,
        gapWan: row.target_gap_wan,
      }))
      .sort((a, b) => b.gapWan - a.gapWan);

    // 渠道效率排名在服务端算好再喂给模型：跨行比大小是模型最容易翻车的地方
    // （实测把费比 37.4% 说成「高于 42.8%」并据此认错最弱渠道），确定性计算不外包。
    const rated = channels.filter((row) => row.roi != null);
    const byRoiDesc = [...rated].sort((a, b) => b.roi - a.roi);
    const feeRatioText = (row) => row.cost_ratio_percent == null
      ? '费比不可算（净回款为 0）'
      : `费比 ${row.cost_ratio_percent}%`;
    const channelEfficiency = rated.length
      ? {
          rankingDesc: byRoiDesc.map(
            (row, i) => `${i + 1}. ${row.channel}：ROI ${row.roi}，${feeRatioText(row)}，回款 ${row.recovered_wan}万`,
          ),
          best: byRoiDesc[0].channel,
          weakest: byRoiDesc[byRoiDesc.length - 1].channel,
          weakestNote: `效率最弱渠道＝${byRoiDesc[byRoiDesc.length - 1].channel}（ROI ${byRoiDesc[byRoiDesc.length - 1].roi} 全渠道最低，${feeRatioText(byRoiDesc[byRoiDesc.length - 1])}）。此结论已由服务端算出，禁止改写。`,
          uncostedChannels: channels.filter((row) => row.roi == null).map((row) => row.channel),
        }
      : null;

    const grossTrendRows = await queryRows(
      connection,
      `SELECT stat_date, SUM(recovered_amount_yuan) AS gross_yuan
         FROM v_revenue_gross_canonical
        GROUP BY stat_date
        ORDER BY stat_date`,
    );
    const refundTrendRows = await queryRows(
      connection,
      `SELECT year_month AS ym, SUM(refund_amount_yuan) AS refund_yuan
         FROM v_revenue_refund_canonical
        GROUP BY year_month
        ORDER BY year_month`,
    );
    const grossByMonth = new Map();
    grossTrendRows.forEach((row) => {
      const rowMonth = String(row.stat_date).slice(0, 7);
      grossByMonth.set(
        rowMonth,
        (grossByMonth.get(rowMonth) || 0) + Number(row.gross_yuan || 0),
      );
    });
    const refundsByMonth = new Map(
      refundTrendRows.map((row) => [row.ym, Number(row.refund_yuan || 0)]),
    );
    const trend = [...new Set([...grossByMonth.keys(), ...refundsByMonth.keys()])]
      .sort()
      .map((rowMonth) => ({
        ym: rowMonth,
        recovered_wan: +(
          ((grossByMonth.get(rowMonth) || 0) - (refundsByMonth.get(rowMonth) || 0)) / 10000
        ).toFixed(1),
      }));

    // 与首页一致：有效目标视图已处理父子组织覆盖，只汇总部门级目标。
    const [targetRow] = await queryRows(
      connection,
      `SELECT ROUND(SUM(target_amount_yuan) / 10000, 1) AS target_wan
         FROM v_target_monthly_effective
        WHERE staff_id IS NULL AND year_month = ?`,
      [ym],
    );

    const monthGrossWan = channels.reduce((sum, row) => sum + Number(row.gross_wan || 0), 0);
    const monthRefundWan = channels.reduce((sum, row) => sum + Number(row.refund_wan || 0), 0);
    const monthTotalWan = channels.reduce((sum, row) => sum + Number(row.recovered_wan || 0), 0);
    const unassignedRevenueWan = Number(
      channels.find((row) => row.channel === '未归类')?.recovered_wan || 0,
    );
    const assignedChannelTargetWan = channelTargets.reduce(
      (sum, row) => sum + Number(row.targetWan || 0),
      0,
    );
    const totalTargetWan = targetRow?.target_wan != null ? Number(targetRow.target_wan) : null;
    const unallocatedTargetWan = totalTargetWan == null
      ? null
      : +Math.max(totalTargetWan - assignedChannelTargetWan, 0).toFixed(1);
    const monthIndex = trend.findIndex((row) => row.ym === ym);
    const prev = monthIndex > 0 ? trend[monthIndex - 1] : null;
    const prevWan = prev ? Number(prev.recovered_wan || 0) : null;
    const momPercent = prevWan ? +(((monthTotalWan - prevWan) / prevWan) * 100).toFixed(1) : null;

    // 日粒度：近期日均 + 动量预测（自动剔除不完整截止日），替代粗糙的线性外推。
    const dailyRows = periodStatus.dailyPaceAvailable
      ? await queryRows(
        connection,
        `WITH daily_gross AS (
           SELECT stat_date, channel_id, SUM(recovered_amount_yuan) AS gross_yuan
             FROM v_revenue_gross_canonical
            WHERE stat_date >= ? AND stat_date < ?
            GROUP BY stat_date, channel_id
         ), monthly_gross AS (
           SELECT channel_id, SUM(gross_yuan) AS gross_yuan
             FROM daily_gross
            GROUP BY channel_id
         ), refunds AS (
           SELECT channel_id, SUM(refund_amount_yuan) AS refund_yuan
             FROM v_revenue_refund_canonical
            WHERE year_month = ?
            GROUP BY channel_id
         )
         SELECT daily_gross.stat_date AS date,
                ROUND(SUM(
                  daily_gross.gross_yuan
                  - CASE
                      WHEN monthly_gross.gross_yuan <> 0
                      THEN COALESCE(refunds.refund_yuan, 0) * daily_gross.gross_yuan / monthly_gross.gross_yuan
                      ELSE 0
                    END
                ) / 10000, 2) AS wan
           FROM daily_gross
           JOIN monthly_gross
             ON monthly_gross.channel_id = daily_gross.channel_id
             OR (monthly_gross.channel_id IS NULL AND daily_gross.channel_id IS NULL)
           LEFT JOIN refunds
             ON refunds.channel_id = daily_gross.channel_id
             OR (refunds.channel_id IS NULL AND daily_gross.channel_id IS NULL)
          GROUP BY daily_gross.stat_date
          ORDER BY daily_gross.stat_date`,
        [monthStart, monthEnd, ym],
      )
      : [];
    const denseDailyRows = fillCalendarDays(
      dailyRows.map((row) => ({ date: String(row.date).slice(0, 10), wan: Number(row.wan) })),
      ym,
    );
    const dailyForecast = periodStatus.dailyPaceAvailable
      ? computeDailyForecast(
        denseDailyRows.rows,
        ym,
        targetRow?.target_wan != null ? Number(targetRow.target_wan) : null,
        { missingDates: denseDailyRows.missingDates },
      )
      : null;
    if (dailyForecast) {
      dailyForecast.dailyBasis = '权威毛回款按月度渠道退款比例分摊后的自然日净回款';
    }

    const totalDays = daysInMonth(ym);
    const inCurrentMonth = today.slice(0, 7) === ym;
    const todayDay = inCurrentMonth ? Number(today.slice(8, 10)) : ym < today.slice(0, 7) ? totalDays : 0;
    const {
      asOfDate,
      asOfDay,
      isPartialMonth,
      calendarProgressPercent,
      dataCoveragePercent,
      dataLagDays,
      coverageKind,
    } = periodStatus;

    const earliestYear = coverageRow?.min_d ? String(coverageRow.min_d).slice(0, 4) : null;
    const currentYear = ym.slice(0, 4);
    const hasYoY = Boolean(earliestYear && earliestYear < currentYear);

    const dataGaps = [];
    if (!hasYoY) {
      dataGaps.push(`库内回款事实仅覆盖 ${earliestYear || '?'} 年起，缺少 ${Number(currentYear) - 1} 年同期，无法做真实同比，也无法验证本月变化是否具有季节性；大促节点只能作为面向未来的待验证背景，不能解释已经发生的环比。`);
    }
    if (coverageKind === 'monthly_cutoff_unknown') {
      dataGaps.push(`当前月 ${ym} 使用月度汇总事实，但库内没有明确的数据截止日；不能把月初占位日期当作入库截止日，也不计算日均、近 3 日动量、数据覆盖率或滞后天数。`);
    } else if (coverageKind === 'monthly_complete') {
      dataGaps.push(`${ym} 使用历史月度汇总事实，按完整月口径复盘；月初占位日期不代表真实发生日，因此不计算日均或月内动量。`);
    } else if (isPartialMonth && asOfDate) {
      dataGaps.push(`当前月 ${ym} 数据仅截止到 ${asOfDate}（覆盖 ${asOfDay}/${totalDays} 天），是未完成月；与整月环比口径不一致，不能据此判定异常。`);
    }
    if (dataLagDays > 0) {
      dataGaps.push(`按北京时间 D-1 口径应更新至 ${expectedDataDate}，当前尚缺 ${addDays(String(asOfDate).slice(0, 10), 1)} 至 ${expectedDataDate} 共 ${dataLagDays} 天的入库金额。`);
    }
    if (targetRow?.target_wan == null) {
      dataGaps.push(`库内 ${ym} 部门级月目标缺失或口径不唯一，请核对目标口径后再谈完成率。`);
    }
    if (!channelTargets.length) {
      dataGaps.push(`${ym} 目标仅有公司总额或未按渠道维护，无法把目标差距归因到具体渠道。`);
    }
    if (unassignedRevenueWan !== 0) {
      dataGaps.push(`${ym} 有 ${unassignedRevenueWan.toFixed(1)} 万净回款尚未归属经营渠道；渠道表必须保留“未归类”行，不能用已归类渠道直接解释公司总额。`);
    }

    const [orderTotals] = await queryRows(
      connection,
      `SELECT COUNT(*) AS order_count,
              COUNT(DISTINCT COALESCE(NULLIF(customer_name, ''), NULLIF(system_owner_name, ''))) AS customer_count,
              COALESCE(SUM(net_amount_yuan), 0) AS net_yuan,
              SUM(CASE WHEN source_row_hash LIKE 'crm:PaymentObj:%' THEN 1 ELSE 0 END) AS crm_order_count,
              COUNT(DISTINCT CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%'
                THEN COALESCE(NULLIF(customer_name, ''), NULLIF(system_owner_name, ''))
                ELSE NULL
              END) AS crm_customer_count,
              COALESCE(SUM(CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%' THEN net_amount_yuan
                ELSE 0
              END), 0) AS crm_net_yuan
         FROM fact_revenue_order
        WHERE stat_date >= ? AND stat_date < ?
          AND stat_date < ?`,
      [monthStart, monthEnd, today],
    );
    const canonicalNetWanForReconciliation = (
      (grossByMonth.get(ym) || 0) - (refundsByMonth.get(ym) || 0)
    ) / 10000;
    let orderSummary = assessRevenueOrderDetail({
      sourceKinds,
      orderCount: Number(orderTotals?.order_count || 0),
      customerCount: Number(orderTotals?.customer_count || 0),
      detailNetWan: Number(orderTotals?.net_yuan || 0) / 10000,
      crmOrderCount: Number(orderTotals?.crm_order_count || 0),
      crmCustomerCount: Number(orderTotals?.crm_customer_count || 0),
      crmDetailNetWan: Number(orderTotals?.crm_net_yuan || 0) / 10000,
      canonicalNetWan: canonicalNetWanForReconciliation,
    });
    if (orderSummary.available) {
      const crmOnly = orderSummary.detailMode === 'crm_payment';
      const topCustomers = await queryRows(
        connection,
        `SELECT COALESCE(NULLIF(customer_name, ''), NULLIF(system_owner_name, ''), '未命名客户') AS customer,
                ROUND(SUM(net_amount_yuan) / 10000, 1) AS net_wan
           FROM fact_revenue_order
          WHERE stat_date >= ? AND stat_date < ?
            AND stat_date < ?
            ${crmOnly ? "AND source_row_hash LIKE 'crm:PaymentObj:%'" : ''}
          GROUP BY 1
          ORDER BY net_wan DESC
          LIMIT 5`,
        [monthStart, monthEnd, today],
      );
      orderSummary = {
        ...orderSummary,
        topCustomers: topCustomers.map((row) => ({
          customer: row.customer,
          netWan: Number(row.net_wan || 0),
        })),
      };
    } else if (orderSummary.orderCount > 0) {
      dataGaps.push(orderSummary.reason);
    }

    return {
      source: 'ceo_dashboard.v_revenue_gross_canonical - ceo_dashboard.v_revenue_refund_canonical',
      metric: '净回款（毛回款减退款，单位：万元）',
      month: ym,
      asOfDate,
      expectedDataDate,
      isPartialMonth,
      calendarProgressPercent,
      dataCoveragePercent,
      dataLagDays,
      coverageKind,
      sourceKinds,
      // 兼容整体分析旧字段；它现在代表真实日历进度，不再代表数据覆盖。
      timeProgress: calendarProgressPercent,
      monthGrossWan: +monthGrossWan.toFixed(1),
      monthRefundWan: +monthRefundWan.toFixed(1),
      monthTotalWan: +monthTotalWan.toFixed(1),
      monthTargetWan: targetRow?.target_wan ?? null,
      completionPercent:
        targetRow?.target_wan ? +((monthTotalWan / Number(targetRow.target_wan)) * 100).toFixed(1) : null,
      momPercent,
      momNote: isPartialMonth
        ? '环比分母为整月、分子为未完成月，属口径不对齐，仅供参考。'
        : null,
      dailyForecast,
      // 达标所需日均的保守口径：分母用「今天到月末的真实剩余自然日」，而不是「数据截止日到月末」。
      // 数据滞后 11 天时两者差一倍以上（12.08 万 vs 28.70 万），直接决定「大概率达标」还是「不够」。
      conservativeRequired: (() => {
        const remain = inCurrentMonth ? Math.max(totalDays - todayDay, 0) : 0;
        if (!inCurrentMonth || !remain || targetRow?.target_wan == null) return null;
        return {
          剩余自然日: remain,
          所需日均万元: +((Math.max(Number(targetRow.target_wan) - monthTotalWan, 0) / remain).toFixed(2)),
          说明: dataLagDays == null
            ? `分母为今天到月末的真实剩余 ${remain} 天；当前事实是没有明确截止日的月度汇总，`
              + '因此这里只能把库内累计额视为当前已知值计算压力，不能声称缺了多少天，也不能与近 3 日日均比较。'
            : `分母为今天到月末的真实剩余 ${remain} 天；分子把 ${dataLagDays} 天尚未入库回款按 0 处理，`
              + '因此是假设未入库回款为零时的保守压力上限，补录后所需日均只会下降。'
              + '与「日节奏预测」里按数据截止日算的所需日均并列看：后者偏乐观，前者偏保守。',
        };
      })(),
      channels,
      channelTargets,
      targetAllocation: {
        assignedChannelTargetWan: +assignedChannelTargetWan.toFixed(1),
        unallocatedTargetWan,
      },
      unassignedRevenue: {
        amountWan: +unassignedRevenueWan.toFixed(1),
        sharePercent: monthTotalWan
          ? +((unassignedRevenueWan / monthTotalWan) * 100).toFixed(1)
          : null,
      },
      channelEfficiency,
      orderSummary,
      trend,
      coverage: { earliest: coverageRow?.min_d || null, latest: asOfDate },
      hasYearOverYear: hasYoY,
      dataGaps,
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildRevenueDbContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 连接关闭失败不影响分析主流程。
    }
  }
}

function buildRevenueRecommendedActions(revenue) {
  if (!revenue) return [];
  const actions = [];
  if (revenue.dataLagDays > 0 && revenue.asOfDate && revenue.expectedDataDate) {
    actions.push({
      priority: 1,
      text: `补齐 ${addDays(revenue.asOfDate, 1)} 至 ${revenue.expectedDataDate} 的净回款入库；`
        + `针对当前数据截止 ${revenue.asOfDate}、滞后 ${revenue.dataLagDays} 天；`
        + `验收条件是权威口径截止日推进到 ${revenue.expectedDataDate}，并重新计算累计回款、目标差距和达标所需日均；`
        + '时限为下一次自动分析前。',
    });
  }

  const forecast = revenue.dailyForecast;
  const conservative = revenue.conservativeRequired;
  if (forecast && conservative) {
    if (forecast.recentDaysAvgWan != null) {
      actions.push({
        priority: 2,
        text: `在补录完成后重算全渠道达标节奏；当前近 3 个完整自然日日均 ${forecast.recentDaysAvgWan} 万，`
          + `未入库按 0 计时的保守所需日均为 ${conservative.所需日均万元} 万；`
          + '验收条件是重算结果同时列出真实剩余天数、近 3 日日均和所需日均，并据同一口径判断是否够速；'
          + '时限为数据补录完成后立即。',
      });
    } else if (forecast.missingDatesWithinCoverage?.length) {
      actions.push({
        priority: 2,
        text: `核验覆盖区间缺失日期 ${forecast.missingDatesWithinCoverage.join('、')} 是零回款还是漏数；`
          + '当前近期日均、动量与月底外推均不可判；'
          + '验收条件是为每个缺失日期补齐权威金额或明确标记零回款，随后重新生成日节奏；'
          + '时限为下一次达标节奏判断前。',
      });
    }
  }

  const gapChannel = revenue.channelTargets?.[0];
  if (gapChannel && gapChannel.gapWan > 0) {
    actions.push({
      priority: 3,
      text: `复盘 ${gapChannel.channel} 的渠道目标缺口；当前净回款 ${gapChannel.recoveredWan} 万、`
        + `目标 ${gapChannel.targetWan} 万、缺口 ${gapChannel.gapWan} 万；`
        + `验收条件是下一次同口径计算的缺口小于当前 ${gapChannel.gapWan} 万，并列明新增回款来源；`
        + '时限为下次渠道经营复盘前。',
    });
  } else {
    const weakestName = revenue.channelEfficiency?.weakest;
    const weakest = revenue.channels?.find((row) => row.channel === weakestName);
    if (weakest) {
      actions.push({
        priority: 3,
        text: `下钻 ${weakest.channel} 的成本与订单转化来源；当前 ROI ${weakest.roi}、费比 ${weakest.cost_ratio_percent}%；`
          + `验收条件是形成可对账的计划级成本与订单来源清单，下一次同口径 ROI 高于当前且费比低于当前；`
          + '时限为下次渠道经营复盘前。当前上下文没有点击单价或转化率明细，不设置任何关停阈值。',
      });
    }
  }
  return actions.slice(0, 3);
}

/**
 * 回款卡专用增强上下文：保留净回款事实，补充精简的前瞻证据与服务端确定性动作。
 * 不引入续费、算力闲置、产品质量等跨模块字段，避免单卡分析变成全公司报告。
 */
export async function buildRevenueAnalysisContext({ month } = {}) {
  const revenue = await buildRevenueDbContext({ month });
  if (!revenue) return null;

  let connection;
  let forwardEvidence = null;
  try {
    connection = await createDbConnection();
    const categoryMix = await loadCustomerCategoryMix(connection);
    const policies = activePolicies();
    const cues = buildForwardLookingCues(
      categoryMix,
      categoryMix?.snapshotDate || revenue.expectedDataDate || revenue.asOfDate,
      policies,
    );
    const policyEvidence = [
      ...(policies?.生效中 || []),
      ...(policies?.即将生效 || []),
    ].slice(0, 3).map((policy) => ({
      name: policy.名称,
      issuer: policy.发文机构,
      documentNo: policy.文号,
      publishedAt: policy.发布日期,
      effectiveAt: policy.生效日期,
      authority: policy.效力,
      url: policy.链接,
      verifiedAt: policy.核验日期,
      allowedClaims: policy.可引条款,
      forbiddenClaims: policy.禁止表述,
    }));

    if (cues || policyEvidence.length) {
      forwardEvidence = {
        basis: categoryMix?.basis || '未取得可识别的客户品类结构。',
        snapshotDate: categoryMix?.snapshotDate || null,
        categoryCoverage: categoryMix?.coverage || null,
        upcomingCues: (cues?.临近节点 || []).slice(0, 2),
        policyEvidence,
        limitation: '这些证据只用于未来回款机会或待验证假设，不能反向证明本月环比变化由大促或政策造成。'
          + '外部信息必须带发布机构、发布日期与官网链接；缺任一要件就不写具体政策数字。',
      };
    }
  } catch {
    // 前瞻证据缺失不影响净回款主事实。
  } finally {
    try {
      await connection?.end();
    } catch {
      // 连接关闭失败不影响分析。
    }
  }

  return {
    ...revenue,
    forwardEvidence,
    recommendedActions: buildRevenueRecommendedActions(revenue),
    actionEvidenceGap: '当前没有推广计划级点击单价、点击量、转化率与预算字段；'
      + '禁止生成“点击单价高于均值 20%”“转化率低于 1%”“费比降至 40%”等关停或改善阈值。',
  };
}

/**
 * 渠道盈利质量：回款 × 成本 → ROI(回款/成本) 与 费比(成本/回款)。
 * 把「回款体量」的分析升级到「赚不赚钱」，常能推翻只看体量得到的“最弱渠道”判断。
 * @param {{ month?: string }} options
 * @returns {Promise<object|null>}
 */
export async function buildCostRoiContext({ month } = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const ym = await resolveMonth(connection, month);
    if (!ym) return null;
    const monthStart = `${ym}-01`;
    const monthEnd = nextMonthStart(ym);

    const rev = await queryRows(
      connection,
      `SELECT COALESCE(c.channel_name, '未归类') AS channel,
              ROUND(SUM(v.recovered_amount_yuan) / 10000, 1) AS recovered_wan
         FROM v_revenue_gross_canonical v
         LEFT JOIN dim_channel c ON c.channel_id = v.channel_id
        WHERE v.stat_date >= ? AND v.stat_date < ?
        GROUP BY 1`,
      [monthStart, monthEnd],
    );
    const cost = await queryRows(
      connection,
      `SELECT COALESCE(c.channel_name, '未归类') AS channel,
              ROUND((COALESCE(k.operations_amount_yuan, 0) + COALESCE(k.labor_amount_yuan, 0)) / 10000, 1) AS cost_wan,
              (k.labor_amount_yuan IS NULL) AS labor_missing
         FROM biz_channel_cost_monthly k
         LEFT JOIN dim_channel c ON c.channel_id = k.channel_id
        WHERE k.year_month = ?`,
      [ym],
    );
    const costMap = new Map(cost.map((r) => [r.channel, { cost: Number(r.cost_wan || 0), laborMissing: Number(r.labor_missing) === 1 }]));

    const channels = rev
      .filter((r) => r.channel !== '未归类')
      .map((r) => {
        const recovered = Number(r.recovered_wan || 0);
        const costEntry = costMap.get(r.channel);
        const costWan = costEntry ? costEntry.cost : null;
        const roi = costWan ? +(recovered / costWan).toFixed(2) : null;
        const costRatio = costWan && recovered ? +((costWan / recovered) * 100).toFixed(1) : null;
        return {
          channel: r.channel,
          recoveredWan: recovered,
          costWan,
          roi,
          costRatioPercent: costRatio,
          // 阈值对齐看板：ROI<2 红（费比>50%），ROI≥3 优（费比≤33%）。
          tag: roi == null ? '缺成本' : roi < 2 ? 'ROI偏低' : roi >= 3 ? 'ROI优' : '中性',
        };
      });

    const scored = channels.filter((c) => c.roi != null);
    const byRoi = [...scored].sort((a, b) => a.roi - b.roi);
    const byVolume = [...channels].sort((a, b) => b.recoveredWan - a.recoveredWan);
    const totalRecovered = channels.reduce((s, c) => s + c.recoveredWan, 0);
    const totalCost = channels.reduce((s, c) => s + (c.costWan || 0), 0);

    const anyLaborMissing = cost.some((r) => Number(r.labor_missing) === 1);
    const dataGaps = [
      anyLaborMissing ? '部分渠道人力成本为空（5-6 月起费用按 all-inclusive 并入运营口径），ROI 分母可能仅含运营费，跨月口径不完全一致。' : null,
      '成本表含未来月份为经营计划（预算），非实际发生；本分析只用报告月实际口径。',
      '回款为未完成月口径时，ROI 会因分子偏低而低估，应结合时间进度看。',
    ].filter(Boolean);

    return {
      month: ym,
      metric: '渠道盈利质量（ROI＝回款/成本，费比＝成本/回款%）',
      thresholds: 'ROI<2 偏低（费比>50%）；ROI≥3 优（费比≤33%）；口径为当月回款/当月渠道成本。',
      channels,
      companyRoi: totalCost ? +(totalRecovered / totalCost).toFixed(2) : null,
      volumeRanking: byVolume.map((c) => c.channel),
      roiRanking: byRoi.map((c) => `${c.channel}(ROI ${c.roi})`),
      lowestRoi: byRoi[0] || null,
      highestRoi: byRoi[byRoi.length - 1] || null,
      insight: '注意：回款体量最低的渠道未必 ROI 最差；下结论前先看 ROI/费比，不要只按回款额判定“最弱渠道”。',
      dataGaps,
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildCostRoiContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 忽略连接关闭异常。
    }
  }
}

const RENEWAL_VERSION_NAME = {
  qihang: '启航版', zhuoyue: '卓越版', zhizun: '至尊版', custom: '定制版', trial: '试用版', addon: '增购包',
};

/**
 * 续费权威事实：直读 fact_renewal_daily。
 * @param {{ month?: string }} options
 * @returns {Promise<object|null>}
 */
export async function buildRenewalDbContext({ month } = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const monthRow = await queryRows(
      connection,
      'SELECT MAX(stat_date) AS max_d FROM fact_renewal_daily',
    );
    const ym = (month && /^\d{4}-\d{2}$/.test(month))
      ? month
      : monthRow[0]?.max_d
      ? String(monthRow[0].max_d).slice(0, 7)
      : null;
    if (!ym) return null;
    const monthStart = `${ym}-01`;
    const monthEnd = nextMonthStart(ym);

    const [coverageRow] = await queryRows(
      connection,
      'SELECT MIN(stat_date) AS min_d, MAX(stat_date) AS max_d FROM fact_renewal_daily',
    );
    const [totalRow] = await queryRows(
      connection,
      `SELECT SUM(due_count) AS due, SUM(renewed_count) AS renewed,
              ROUND(SUM(renewal_amount_yuan) / 10000, 1) AS amount_wan
         FROM fact_renewal_daily
        WHERE stat_date >= ? AND stat_date < ?`,
      [monthStart, monthEnd],
    );
    const byVersionRows = await queryRows(
      connection,
      `SELECT pv.version_key AS version_key,
              SUM(r.due_count) AS due, SUM(r.renewed_count) AS renewed
         FROM fact_renewal_daily r
         LEFT JOIN dim_product_version pv ON pv.version_id = r.version_id
        WHERE r.stat_date >= ? AND r.stat_date < ?
        GROUP BY pv.version_key
        ORDER BY due DESC`,
      [monthStart, monthEnd],
    );

    const due = Number(totalRow?.due || 0);
    const renewed = Number(totalRow?.renewed || 0);
    const byVersion = byVersionRows.map((row) => {
      const d = Number(row.due || 0);
      const p = Number(row.renewed || 0);
      return {
        version: RENEWAL_VERSION_NAME[row.version_key] || row.version_key || '未知版本',
        due: d,
        renewed: p,
        renewalRatePercent: d ? +((p / d) * 100).toFixed(1) : null,
      };
    });

    const asOfDate = coverageRow?.max_d || null;
    const totalDays = daysInMonth(ym);
    const asOfDay = asOfDate && String(asOfDate).slice(0, 7) === ym ? Number(String(asOfDate).slice(8, 10)) : totalDays;
    const isPartialMonth = Boolean(asOfDate && String(asOfDate).slice(0, 7) === ym && asOfDay < totalDays);

    const dataGaps = [];
    if (isPartialMonth) {
      dataGaps.push(`续费事实仅截止到 ${asOfDate}（约 ${asOfDay}/${totalDays} 天），当月续费为未完成口径。`);
    }
    dataGaps.push('续费事实覆盖时间短，缺少历史同期，无法做续费率同比，只能看当期结构。');

    return {
      source: 'ceo_dashboard.fact_renewal_daily',
      metric: '续费（到期/已续/续费金额）',
      month: ym,
      asOfDate,
      isPartialMonth,
      dueCount: due,
      renewedCount: renewed,
      unrenewedCount: Math.max(due - renewed, 0),
      renewalRatePercent: due ? +((renewed / due) * 100).toFixed(1) : null,
      renewalAmountWan: totalRow?.amount_wan ?? null,
      byVersion,
      coverage: { earliest: coverageRow?.min_d || null, latest: asOfDate },
      dataGaps,
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildRenewalDbContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 忽略连接关闭异常。
    }
  }
}

/**
 * 算力权威事实：复用 loadComputeDbSnapshot（与算力页同源），避免口径二次实现导致与页面矛盾。
 * @returns {Promise<object|null>}
 */
export async function buildComputeDbContext() {
  let connection;
  try {
    const snapshot = await loadComputeDbSnapshot();
    if (!snapshot?.computeOverview) return null;
    const o = snapshot.computeOverview;
    const utilizationPercent = o.totalCapacity ? +((o.consumedCapacity / o.totalCapacity) * 100).toFixed(2) : null;

    // 功能采纳：近 30 日各增值能力的消耗拆分，反映高阶功能是否真的被用起来。
    let featureAdoption = null;
    let categoryMix = null;
    try {
      connection = await createDbConnection();
      categoryMix = await loadCustomerCategoryMix(connection);
      const [latestUsage] = await queryRows(
        connection,
        'SELECT MAX(stat_date) AS max_d FROM fact_compute_usage_daily',
      );
      const usageWindowStart = latestUsage?.max_d
        ? addDays(String(latestUsage.max_d).slice(0, 10), -29)
        : null;
      const [f] = await queryRows(
        connection,
        `SELECT ROUND(SUM(ocr_deduct_points) / 10000.0) AS ocr_wan,
                ROUND(SUM(voc_deduct_points) / 10000.0) AS voc_wan,
                ROUND(SUM(video_deduct_points) / 10000.0) AS video_wan,
                ROUND(SUM(reply_intercept_deduct_points) / 10000.0) AS reply_wan,
                ROUND(SUM(dialogue_test_deduct_points) / 10000.0) AS test_wan,
                ROUND(SUM(deduct_points) / 10000.0) AS total_wan
           FROM fact_compute_usage_daily
          WHERE stat_date >= ?`,
        [usageWindowStart],
      );
      if (f) {
        const total = Number(f.total_wan || 0);
        const byFeature = [
          { feature: 'VOC 洞察', usageWan: Number(f.voc_wan || 0) },
          { feature: 'OCR 识别', usageWan: Number(f.ocr_wan || 0) },
          { feature: '回复拦截', usageWan: Number(f.reply_wan || 0) },
          { feature: '视频识别', usageWan: Number(f.video_wan || 0) },
          { feature: '对话测试', usageWan: Number(f.test_wan || 0) },
        ].sort((a, b) => b.usageWan - a.usageWan);
        const namedTotal = byFeature.reduce((s, x) => s + x.usageWan, 0);
        featureAdoption = {
          windowDays: 30,
          totalConsumedWan: total,
          byFeature,
          namedFeatureShareOfTotalPercent: total ? +((namedTotal / total) * 100).toFixed(1) : null,
          nearZeroAdoption: byFeature.filter((x) => x.usageWan <= 5).map((x) => x.feature),
          note: '分项只覆盖已标注的增值能力，其余绝大部分为基础对话消耗；分项占比低不代表产品没被用，但可反映高阶增值功能的采纳度。',
        };
      }
    } catch {
      featureAdoption = null;
    }

    return {
      source: 'ceo_dashboard 算力周期/快照（loadComputeDbSnapshot，与算力页同源）',
      metric: '算力用量（单位：点）',
      capacity: {
        totalCapacity: o.totalCapacity,
        addedCapacity: o.addedCapacity,
        consumedCapacity: o.consumedCapacity,
        utilizationPercent,
      },
      customers: {
        // 接口原始客户数，含免费/个人/试用；与算力页「在用账户」(按版本过滤后)不同，勿混用。
        rawInterfaceCustomerNum: o.customerCount,
        rawTotalCustomers: o.totalCustomers,
        newCustomers: o.newCustomers,
        averageReplyRatePercent: o.averageReplyRate,
      },
      usageDistribution: snapshot.computeUsageDistribution,
      versionConsumption: snapshot.computeVersionConsumption,
      featureAdoption,
      categoryMix,
      dataGaps: [
        '算力为外部接口最新同步口径，与经营月份不做同期比较。',
        '功能采纳的分项只覆盖已标注的增值能力（VOC/OCR/回复拦截/视频/对话测试），其余为基础对话消耗；只能用于判断高阶功能采纳度，不能当作产品整体使用率。',
        '客户数为接口原始口径（含免费/个人/试用版），与算力页经版本过滤后的「在用账户/零用量/低用量」分层口径不同，谈客户分层请以算力页数值为准。',
        '利用率=周期消耗/总容量，容量是预置池，低利用率（约 4%）不等于经营异常，应结合客户活跃与消耗结构判断。',
      ],
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildComputeDbContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 忽略连接关闭异常。
    }
  }
}

// 付费口径兜底值（仅当 dim_compute_level 读不到时使用）：排除 个人版/试用版/免费版。
const PAYING_LEVELS_FALLBACK = [3, 4, 6, 7, 8, 9, 10];

/**
 * 按「版本名称」动态解析付费等级与核心版本映射——不写死 level ID。
 * 新增付费版本时会自动纳入，避免硬编码导致新版本被静默排除。
 */
async function resolveComputeLevels(connection) {
  try {
    const rows = await queryRows(connection, 'SELECT level, level_name FROM dim_compute_level');
    if (!rows.length) return { paying: PAYING_LEVELS_FALLBACK, versionByLevel: {}, derived: false };
    const paying = [];
    const versionByLevel = {};
    rows.forEach((row) => {
      const level = Number(row.level);
      const name = String(row.level_name || '');
      if (!Number.isFinite(level) || level <= 0) return;
      // 免费/试用/个人版不计入付费口径
      if (!/个人|试用|免费/.test(name)) paying.push(level);
      if (/启航/.test(name)) versionByLevel[level] = '启航版';
      else if (/卓越/.test(name)) versionByLevel[level] = '卓越版';
      else if (/至尊/.test(name)) versionByLevel[level] = '至尊版';
      else if (/定制|尊享/.test(name)) versionByLevel[level] = '定制版';
    });
    return {
      paying: paying.length ? paying : PAYING_LEVELS_FALLBACK,
      versionByLevel,
      derived: paying.length > 0,
    };
  } catch {
    return { paying: PAYING_LEVELS_FALLBACK, versionByLevel: {}, derived: false };
  }
}

function normName(value) {
  return String(value || '').toLowerCase().replace(/[\s　]/g, '');
}

/**
 * 客户级回款来源解析：仅使用真实订单表 fact_revenue_order。
 * PostgreSQL 基线已移除 sim_customer_revenue；没有真实订单时显式返回不可用，不能伪造金额敞口。
 * @returns {Promise<{ map: Map<string, number>, isSimulated: false, available: boolean, source: string|null }>}
 */
async function resolveCustomerRevenueSource(connection) {
  const [ro] = await queryRows(connection, 'SELECT COUNT(*) AS n FROM fact_revenue_order');
  if (Number(ro?.n || 0) > 0) {
    const rows = await queryRows(
      connection,
      `SELECT COALESCE(NULLIF(customer_name, ''), system_owner_name) AS name,
              SUM(net_amount_yuan) AS amt
         FROM fact_revenue_order
        WHERE COALESCE(NULLIF(customer_name, ''), system_owner_name) IS NOT NULL
        GROUP BY 1`,
    );
    const map = new Map();
    rows.forEach((r) => map.set(normName(r.name), Number(r.amt || 0)));
    return { map, isSimulated: false, available: true, source: 'fact_revenue_order' };
  }
  return { map: new Map(), isSimulated: false, available: false, source: null };
}

/**
 * 跨模块经营联动权威事实：算力用量（领先） → 续费（中间） → 回款（滞后）。
 * 复用回款/续费引擎，并在真库上把「付费客户闲置」与「续费率」按版本对齐。
 * @returns {Promise<object|null>}
 */
export async function buildCrossModuleDbContext() {
  let connection;
  try {
    const [revenue, renewal] = await Promise.all([
      buildRevenueDbContext({}),
      buildRenewalDbContext({}),
    ]);
    connection = await createDbConnection();

    const levels = await resolveComputeLevels(connection);
    const payingList = levels.paying.join(',');
    const coreLevels = Object.keys(levels.versionByLevel).map(Number).filter(Number.isFinite);
    const coreList = coreLevels.length ? coreLevels.join(',') : payingList;
    const [churn] = await queryRows(
      connection,
      `SELECT COUNT(*) AS paying,
              SUM(CASE WHEN deduct_points = 0 THEN 1 ELSE 0 END) AS zero_use,
              SUM(CASE WHEN deduct_points <= 10000 THEN 1 ELSE 0 END) AS low_use,
              SUM(CASE WHEN deduct_points >= 400000 THEN 1 ELSE 0 END) AS high_use
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${payingList})`,
    );

    const byLevel = await queryRows(
      connection,
      `SELECT level, COUNT(*) AS cust,
              SUM(CASE WHEN deduct_points <= 10000 THEN 1 ELSE 0 END) AS low_use,
              SUM(CASE WHEN deduct_points = 0 THEN 1 ELSE 0 END) AS zero_use
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${coreList})
        GROUP BY level`,
    );

    // 客户级：闲置付费客户点名清单（有名字/版本/用量/余额/负责人，可直接派活）。
    // 注意：库内无按客户的回款金额（库内暂无按客户的回款事实表），故只能点名到人，不能给单户流失金额。
    const topRiskCustomers = await queryRows(
      connection,
      `SELECT s.nick_name AS customer,
              l.level_name AS version,
              s.deduct_points AS usage_points,
              s.pool_points AS balance_points,
              s.sales_manager AS sales_owner,
              s.customer_manager AS success_owner
         FROM fact_compute_customer_snapshot s
         LEFT JOIN dim_compute_level l ON l.level = s.level
        WHERE s.snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND s.level IN (${payingList})
          AND s.deduct_points <= 10000
          AND s.nick_name NOT LIKE '%测试%'
          AND s.nick_name NOT LIKE '%test%'
          AND s.nick_name NOT LIKE '%配置%'
          AND s.nick_name NOT LIKE '%demo%'
          AND s.nick_name NOT LIKE '%codex%'
          AND s.nick_name NOT LIKE '%已退%'
        ORDER BY s.deduct_points ASC, s.pool_points DESC
        LIMIT 20`,
    );
    // 客户级回款金额只认真实 fact_revenue_order；没有订单时保持不可用。
    const revSource = await resolveCustomerRevenueSource(connection);
    const riskCustomers = topRiskCustomers.map((r) => {
      const recoveredYuan = revSource.map.get(normName(r.customer)) ?? null;
      return {
        customer: r.customer,
        version: r.version,
        usagePoints: Number(r.usage_points || 0),
        balancePoints: Number(r.balance_points || 0),
        recoveredWan: recoveredYuan != null ? +(recoveredYuan / 10000).toFixed(2) : null,
        salesOwner: r.sales_owner || null,
        successOwner: r.success_owner || null,
        riskTag: Number(r.usage_points || 0) === 0 ? '零用量' : '低用量',
      };
    });

    // 闲置客户的回款敞口：付费客户中「用量≤1万」这批人对应的回款占全部付费回款的比例。
    const usageByNorm = await queryRows(
      connection,
      `SELECT nick_name, MIN(deduct_points) AS usage_points
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${payingList})
        GROUP BY nick_name`,
    );
    const usageMap = new Map();
    usageByNorm.forEach((row) => {
      const key = normName(row.nick_name);
      const usage = Number(row.usage_points || 0);
      if (!usageMap.has(key) || usage < usageMap.get(key)) usageMap.set(key, usage);
    });
    let totalRevYuan = 0;
    let idleRevYuan = 0;
    let idleCust = 0;
    let matchedCust = 0;
    for (const [k, amt] of revSource.map.entries()) {
      if (!usageMap.has(k)) continue;
      matchedCust += 1;
      totalRevYuan += amt;
      if (usageMap.get(k) <= 10000) {
        idleRevYuan += amt;
        idleCust += 1;
      }
    }
    const payingTotal = Number(churn?.paying || 0);
    // 覆盖率：真实订单中匹配到金额的客户 / 全部付费客户。没有真实订单时保持不可用，
    // 不把空集合包装成 0 万元敞口。
    const coveragePercent = revSource.available && payingTotal
      ? +((matchedCust / payingTotal) * 100).toFixed(1)
      : null;
    const revenueExposure = {
      available: revSource.available,
      source: revSource.source,
      matchedCustomers: revSource.available ? matchedCust : null,
      payingCustomers: payingTotal,
      coveragePercent,
      idleCustomers: revSource.available ? idleCust : null,
      totalRevenueWan: revSource.available ? +(totalRevYuan / 10000).toFixed(1) : null,
      idleRevenueWan: revSource.available ? +(idleRevYuan / 10000).toFixed(1) : null,
      idleRevenueSharePercent: revSource.available && totalRevYuan
        ? +((idleRevYuan / totalRevYuan) * 100).toFixed(1)
        : null,
      isSimulated: revSource.isSimulated,
      coverageNote: !revSource.available
        ? 'fact_revenue_order 没有真实订单，客户级回款金额与闲置回款敞口不可用。'
        : coveragePercent != null && coveragePercent < 90
        ? `仅 ${coveragePercent}% 的付费客户匹配到金额，敞口为低估值；金额来源需重新覆盖新客户。`
        : null,
    };

    const renewalByVersion = new Map((renewal?.byVersion || []).map((v) => [v.version, v]));
    const versionLinkage = byLevel
      .map((row) => {
        const version = levels.versionByLevel[row.level];
        const ren = renewalByVersion.get(version);
        const cust = Number(row.cust || 0);
        const low = Number(row.low_use || 0);
        return {
          version,
          computeCustomers: cust,
          lowUsageCount: low,
          lowUsageSharePercent: cust ? +((low / cust) * 100).toFixed(1) : null,
          renewalRatePercent: ren?.renewalRatePercent ?? null,
          unrenewedCount: ren ? Math.max(ren.due - ren.renewed, 0) : null,
        };
      })
      .filter((row) => row.version)
      .sort((a, b) => (b.lowUsageSharePercent || 0) - (a.lowUsageSharePercent || 0));

    // 必须先滤掉续费率为 null 的版本：用 `|| 0` 兜底会把「本期无到期、算不出续费率」的版本
    // 当成 0% 排到最前，于是一个根本没有续费数据的版本会被报成「续费最弱版本」。
    const weakestRenewal = (renewal?.byVersion || [])
      .filter((v) => v && v.renewalRatePercent != null)
      .sort((a, b) => a.renewalRatePercent - b.renewalRatePercent)[0] || null;

    // 人员级：按销售负责人聚合付费客户闲置情况，定位激活失败的责任归属与标杆。
    const staffRows = await queryRows(
      connection,
      `SELECT sales_manager AS owner, COUNT(*) AS cust,
              SUM(CASE WHEN deduct_points <= 10000 THEN 1 ELSE 0 END) AS idle
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${payingList})
          AND NULLIF(sales_manager, '') IS NOT NULL
        GROUP BY sales_manager
        HAVING COUNT(*) >= 20
        ORDER BY idle DESC`,
    );
    const bySales = staffRows.map((r) => {
      const cust = Number(r.cust || 0);
      const idle = Number(r.idle || 0);
      return { owner: r.owner, payingCustomers: cust, idleCount: idle, idleRatePercent: cust ? +((idle / cust) * 100).toFixed(1) : null };
    });
    const byRate = bySales.filter((s) => s.payingCustomers >= 30).sort((a, b) => (a.idleRatePercent || 0) - (b.idleRatePercent || 0));
    const staffRisk = {
      note: '按销售负责人聚合“付费客户闲置(用量≤1万)”，定位激活失败的责任归属与标杆；这是客户激活风险的人员归属，不是销售业绩/回款排名（库内无按销售回款）。',
      topByIdleCount: bySales.slice(0, 6),
      worstActivation: byRate[byRate.length - 1] || null,
      bestActivation: byRate[0] || null,
    };

    // 获客层（漏斗最上游）：开户数月度趋势，用于把链条补成「获客→激活→质量→续费→回款」。
    let acquisition = null;
    try {
      const openRows = await queryRows(
        connection,
        `SELECT stat_date, SUM(opening_count) AS n
           FROM fact_opening_account_daily
          GROUP BY stat_date
          ORDER BY stat_date`,
      );
      if (openRows.length) {
        const openingByMonth = new Map();
        openRows.forEach((row) => {
          const rowMonth = String(row.stat_date).slice(0, 7);
          openingByMonth.set(
            rowMonth,
            (openingByMonth.get(rowMonth) || 0) + Number(row.n || 0),
          );
        });
        const byMonth = [...openingByMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([rowMonth, openings]) => ({ ym: rowMonth, openings }));
        const latest = byMonth[byMonth.length - 1];
        const prev = byMonth.length > 1 ? byMonth[byMonth.length - 2] : null;
        acquisition = {
          metric: '开户数（获客，漏斗最上游）',
          byMonth,
          latestMonth: latest.ym,
          latestOpenings: latest.openings,
          prevMonthOpenings: prev ? prev.openings : null,
          momPercent: prev && prev.openings ? +(((latest.openings - prev.openings) / prev.openings) * 100).toFixed(1) : null,
          note: '最新月可能尚未走完，与整月环比会偏低，属口径差异而非获客失速；判断趋势请结合更早月份。',
        };
      }
    } catch {
      acquisition = null;
    }

    // 产品质量层：AI 回复率分布 +「低回复率 ↔ 低用量」相关性——闲置的可能根因。
    // 两个查询都必须限定 deduct_points > 0：零用量客户的回复率恒为 0，把它们统计进来，
    // 既会把回复率分布整体压低（全量均值 22.9% vs 活跃中位数 72.0%），
    // 又会让「低回复率↔闲置」变成循环论证——零用量客户按构造同时落进「低回复率」与「闲置」两侧。
    const [rrDist] = await queryRows(
      connection,
      `SELECT ROUND(AVG(avg_ai_reply_rate) * 100, 1) AS avg_pct,
              SUM(CASE WHEN avg_ai_reply_rate <= 0.5 THEN 1 ELSE 0 END) AS le50,
              SUM(CASE WHEN avg_ai_reply_rate > 0.5 AND avg_ai_reply_rate <= 0.7 THEN 1 ELSE 0 END) AS r50_70,
              SUM(CASE WHEN avg_ai_reply_rate > 0.7 THEN 1 ELSE 0 END) AS gt70
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${payingList})
          AND deduct_points > 0`,
    );
    const qualityRows = await queryRows(
      connection,
      `SELECT CASE WHEN avg_ai_reply_rate <= 0.7 THEN 'replyRateLE70' ELSE 'replyRateGT70' END AS grp,
              COUNT(*) AS cust,
              SUM(CASE WHEN deduct_points <= 10000 THEN 1 ELSE 0 END) AS idle,
              ROUND(AVG(deduct_points)) AS avg_use
         FROM fact_compute_customer_snapshot
        WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_compute_customer_snapshot)
          AND level IN (${payingList})
          AND deduct_points > 0
        GROUP BY 1`,
    );
    const qualityVsIdle = qualityRows.map((r) => {
      const cust = Number(r.cust || 0);
      const idle = Number(r.idle || 0);
      return { group: r.grp, customers: cust, idleCount: idle, idleRatePercent: cust ? +((idle / cust) * 100).toFixed(1) : null, avgUsagePoints: Number(r.avg_use || 0) };
    });
    const lowGrp = qualityVsIdle.find((g) => g.group === 'replyRateLE70');
    const highGrp = qualityVsIdle.find((g) => g.group === 'replyRateGT70');
    const idleRatio = (lowGrp?.idleRatePercent && highGrp?.idleRatePercent)
      ? +(lowGrp.idleRatePercent / highGrp.idleRatePercent).toFixed(2)
      : null;

    const productQuality = {
      note: 'AI 回复率是本产品的核心质量指标。此处只统计本期有算力消耗的客户——零用量客户回复率恒为 0，纳入统计会让「低回复率↔闲置」沦为循环论证。因此这里检验的是：在真正用起来的客户里，回复率较低的是否用量也更低。',
      activeAvgReplyRatePercent: rrDist?.avg_pct ?? null,
      replyRateDistribution: {
        le50: Number(rrDist?.le50 || 0),
        between50and70: Number(rrDist?.r50_70 || 0),
        gt70: Number(rrDist?.gt70 || 0),
      },
      qualityVsIdle,
      idleRateRatioLowVsHighReply: idleRatio,
      insight: idleRatio && idleRatio > 1.3
        ? `在有用量的客户中，回复率≤70% 的低用量比例是回复率>70% 的 ${idleRatio} 倍，且平均用量更低：对已启用的客户而言，回复质量与使用深度同向。此为同期相关性，不能断定因果；且它只解释「用了但用得浅」，完全不解释「压根没用起来」的零用量客户——后者的根因应到交付启用与客成执行去找。`
        : '未观察到回复率与闲置的明显同向关系。',
    };

    const paying = Number(churn?.paying || 0);
    const lowUse = Number(churn?.low_use || 0);
    const crossCategoryMix = await loadCustomerCategoryMix(connection);

    return {
      metric: '跨模块经营联动（获客 → 激活 → 产品质量 → 续费 → 回款 全漏斗）',
      thesis: '完整链条：开户获客 → 算力激活（用量）→ 产品质量（AI 回复率）→ 续费 → 回款。回款是最滞后的结果，越靠前的环节越早暴露问题；分析时应从最上游找根因，而不是只在回款端补救。',
      acquisition,
      revenue: revenue && {
        month: revenue.month,
        monthTotalWan: revenue.monthTotalWan,
        monthTargetWan: revenue.monthTargetWan,
        isPartialMonth: revenue.isPartialMonth,
        // 必须带上时间进度与日预测：否则跨模块分析会自行臆测外推值，
        // 与回款卡分析得出相反的达标结论。
        timeProgress: revenue.timeProgress,
        dailyForecast: revenue.dailyForecast,
      },
      renewal: renewal && {
        renewalRatePercent: renewal.renewalRatePercent,
        unrenewedCount: renewal.unrenewedCount,
        weakestVersion: weakestRenewal,
      },
      computeChurnSignal: {
        payingCustomers: paying,
        zeroUsageCount: Number(churn?.zero_use || 0),
        lowUsageCount: lowUse,
        highUsageCount: Number(churn?.high_use || 0),
        idleSharePercent: paying ? +((lowUse / paying) * 100).toFixed(1) : null,
        note: '口径：排除个人/试用/免费版；低用量=用量≤1万点（含零用量）；与算力页经营判断同口径。',
      },
      versionLinkage,
      revenueExposure,
      topRiskCustomers: riskCustomers,
      staffRisk,
      productQuality,
      categoryMix: crossCategoryMix,
      前瞻线索: buildForwardLookingCues(crossCategoryMix, crossCategoryMix?.snapshotDate, activePolicies()),
      回复率行业参照: buildReplyRateReference(crossCategoryMix?.replyRateStats, crossCategoryMix?.snapshotDate),
      政策登记簿: activePolicies(),
      dataGaps: [
        '「产品质量关联」的「回复率↔闲置」为同期相关性，不能直接断定因果；回复率低也可能是客户配置/场景不匹配所致，需产研侧结合会话样本核查。',
        '算力快照为外部接口最新同步口径，与经营月份不同期；此处只做「领先→滞后」的方向性关联，不能表述为已确认因果。',
        levels.derived
          ? null
          : '未能从版本等级表解析版本等级，已回退到内置付费等级列表；若新增了付费版本可能未纳入统计。',
        'staffRisk 的负责人名称可能存在同人不同名（如“糖宝”与“玺承-糖宝”、“张栩鸿”与“栩鸿”）导致口径拆分，用于问责/对标前需先做人名归一。',
        revSource.available
          ? '客户级回款来自 fact_revenue_order 真实订单。'
          : 'fact_revenue_order 当前没有真实订单；客户级回款金额、集中度与闲置回款敞口均不可用，不能用模拟值补位。',
        revenueExposure.coverageNote,
        '续费为渠道×版本聚合、无客户身份，无法判定「某客户是否续费」；客户级流失只能用算力闲置作为代理信号。',
        'topRiskCustomers 已按名称启发式剔除测试/内部/已退账号（含“测试/配置/demo/codex/已退”等），可能有漏网或误伤，派单前需人工确认客户真实性。',
        revenue?.isPartialMonth ? '当前回款为未完成月口径，缺口为阶段值。' : null,
      ].filter(Boolean),
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildCrossModuleDbContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 忽略连接关闭异常。
    }
  }
}

/**
 * 售前/试用转化：未来新签回款的领先指标。
 * @returns {Promise<object|null>}
 */
export async function buildPresaleContext() {
  let connection;
  try {
    connection = await createDbConnection();
    const [f] = await queryRows(
      connection,
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN deal_at IS NOT NULL THEN 1 ELSE 0 END) AS won,
              SUM(CASE WHEN lost_at IS NOT NULL THEN 1 ELSE 0 END) AS lost,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
              ROUND(SUM(actual_deal_amount_yuan) / 10000, 1) AS deal_amt_wan,
              ROUND(AVG(NULLIF(actual_deal_amount_yuan, 0)) / 10000, 2) AS avg_deal_wan,
              ROUND(SUM(CASE WHEN status = 'active' THEN expected_price_yuan ELSE 0 END) / 10000, 1) AS pipeline_expected_wan
         FROM fact_presale_trial`,
    );
    if (!f || Number(f.total || 0) === 0) return null;
    const byChannelRows = await queryRows(
      connection,
      `SELECT COALESCE(ch.channel_name, '未归类') AS channel, COUNT(*) AS total,
              SUM(CASE WHEN t.deal_at IS NOT NULL THEN 1 ELSE 0 END) AS won,
              SUM(CASE WHEN t.lost_at IS NOT NULL THEN 1 ELSE 0 END) AS lost
         FROM fact_presale_trial t
         LEFT JOIN dim_channel ch ON ch.channel_id = t.channel_id
        GROUP BY 1
        ORDER BY total DESC`,
    );
    const [cov] = await queryRows(connection, 'SELECT MIN(trial_start_date) d0, MAX(trial_start_date) d1 FROM fact_presale_trial');

    const won = Number(f.won || 0);
    const lost = Number(f.lost || 0);
    const decided = won + lost;
    const byChannel = byChannelRows.map((r) => {
      const w = Number(r.won || 0);
      const l = Number(r.lost || 0);
      const d = w + l;
      return { channel: r.channel, trials: Number(r.total || 0), won: w, lost: l, decidedConversionPercent: d ? +((w / d) * 100).toFixed(1) : null };
    });

    return {
      metric: '售前/试用转化（未来新签回款的领先指标）',
      coverage: { earliest: cov?.d0 || null, latest: cov?.d1 || null },
      funnel: {
        totalTrials: Number(f.total || 0),
        won,
        lost,
        active: Number(f.active || 0),
        decidedConversionPercent: decided ? +((won / decided) * 100).toFixed(1) : null,
        dealAmountWan: f.deal_amt_wan ?? null,
        avgDealWan: f.avg_deal_wan ?? null,
        pipelineExpectedWan: f.pipeline_expected_wan ?? null,
      },
      byChannel,
      dataGaps: [
        `试用样本量小（累计 ${f.total} 单、已决 ${decided} 单），转化率波动大，仅作方向参考；${Number(f.active || 0)} 单仍在试用中未决。`,
        '试用事实仅覆盖 2026 年内，无历史同期，无法判断转化率季节性趋势。',
      ],
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildPresaleContext failed:', error);
    return null;
  } finally {
    try {
      await connection?.end();
    } catch {
      // 忽略连接关闭异常。
    }
  }
}

// 中国电商大促日历（按自然月），供整体分析做「日历知情」的定性预测。
const PROMO_CALENDAR = {
  '01': '年货节（春节前囤货高峰）',
  '02': '春节（物流放缓、消费转移）',
  '03': '38 女神节',
  '04': '相对平淡期',
  '05': '520 / 618 预热',
  '06': '618（年中大促高峰）',
  '07': '暑期经营窗口（是否存在大促后回落须另行核验，不能由日历直接推断）',
  '08': '七夕 / 开学季',
  '09': '99 划算节',
  '10': '国庆 / 双 11 预热',
  '11': '双 11（全年最大高峰）',
  '12': '双 12 / 年货启动',
};

/**
 * 整体经营分析：综合回款/续费/算力/跨模块四域，并附「趋势 + 时间进度 + 大促日历」的
 * 轻量预测脚手架（供模型结合联网做日历知情的推理估计，非统计模型）。
 * @returns {Promise<object|null>}
 */
export async function buildOverallAnalysisContext() {
  try {
    const [revenue, renewal, compute, crossModule, presale] = await Promise.all([
      buildRevenueDbContext({}),
      buildRenewalDbContext({}),
      buildComputeDbContext(),
      buildCrossModuleDbContext(),
      buildPresaleContext(),
    ]);

    const month = revenue?.month || null;
    const mm = month ? month.slice(5, 7) : null;
    const nextMm = mm ? String(((Number(mm) % 12) + 1)).padStart(2, '0') : null;
    const timeProgress = Number(revenue?.timeProgress) || null;
    const monthToDate = Number(revenue?.monthTotalWan) || null;
    const linearMonthEnd = (timeProgress && monthToDate)
      ? +((monthToDate / (timeProgress / 100))).toFixed(1)
      : null;

    // 整体分析上下文要控体积（否则叠加联网后一次生成过慢）：算力只留容量摘要，
    // 跨模块的高风险客户名单截断到前 6 条，够综合诊断用即可。
    const computeSlim = compute && {
      metric: compute.metric,
      capacity: compute.capacity,
      featureAdoption: compute.featureAdoption,
      dataGaps: compute.dataGaps,
    };
    const crossModuleSlim = crossModule && {
      thesis: crossModule.thesis,
      acquisition: crossModule.acquisition,
      revenue: crossModule.revenue,
      renewal: crossModule.renewal,
      computeChurnSignal: crossModule.computeChurnSignal,
      productQuality: crossModule.productQuality,
      versionLinkage: crossModule.versionLinkage,
      revenueExposure: crossModule.revenueExposure,
      topRiskCustomers: (crossModule.topRiskCustomers || []).slice(0, 6),
      // 整体分析同样需要品类结构与前瞻线索：它是给 CEO 的全景，最该回答「下一步往哪使劲」，
      // 而这两块正是把外部节奏与我们自己的客户对上号的唯一途径。
      categoryMix: crossModule.categoryMix,
      前瞻线索: crossModule.前瞻线索,
      回复率行业参照: crossModule.回复率行业参照,
      政策登记簿: crossModule.政策登记簿,
      staffRisk: crossModule.staffRisk,
      dataGaps: crossModule.dataGaps,
    };

    return {
      metric: '整体经营分析（回款 + 续费 + 算力 + 跨模块联动 + 轻量预测）',
      revenue,
      renewal,
      compute: computeSlim,
      crossModule: crossModuleSlim,
      presale,
      forecast: {
        currentMonth: month,
        asOfDate: revenue?.asOfDate || null,
        timeProgressPercent: timeProgress,
        monthToDateWan: monthToDate,
        monthTargetWan: revenue?.monthTargetWan ?? null,
        linearMonthEndProjectionWan: linearMonthEnd,
        monthlyTrendWan: revenue?.trend || [],
        promoThisMonth: mm ? PROMO_CALENDAR[mm] : null,
        promoNextMonth: nextMm ? PROMO_CALENDAR[nextMm] : null,
        promoCalendar: PROMO_CALENDAR,
        method: '预测须结合月度趋势、时间进度、大促日历与联网信息做「推理估计」，明确区分“当月月底预估”与“下月预估”。',
      },
      dataGaps: [
        '预测为推理估计，非统计模型：库内仅 2026 年、无多年历史，无法做去季节化与置信区间；linearMonthEndProjectionWan 只是线性外推，未考虑月内销售节奏与季节性，仅作参考锚点。',
        '联网信息用于补充行业大盘与大促节点，引用时必须标注来源；不得用联网内容覆盖库内经营数字。',
        '各子域自身的数据缺口（未完成月、缺同比、客户级回款不可用等）见 revenue/renewal/compute/crossModule 内的 dataGaps，需一并遵守。',
      ],
    };
  } catch (error) {
    console.error('[aiAnalysisContext] buildOverallAnalysisContext failed:', error);
    return null;
  }
}
