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

const MONEY_COMPARISON_EPSILON_WAN = 1e-9;

/**
 * 客户品类结构（据客户名称推测）。政策是按品类落地的，没有这一层，
 * 「家电国补延续」这类外部事实就只能泛泛说行业受益，接不到我们自己的客户上。
 * 任何异常都返回 null——这是锦上添花的维度，不能拖垮主分析。
 * @param {{ execute: Function }} connection
 * @param {string|null} cutoffDate 历史报告只能使用不晚于报告截止日的快照
 */
async function loadCustomerCategoryMix(connection, cutoffDate = null) {
  try {
    const [latest] = await queryRows(
      connection,
      cutoffDate
        ? 'SELECT MAX(snapshot_date) AS d FROM fact_compute_customer_snapshot WHERE snapshot_date <= ?'
        : 'SELECT MAX(snapshot_date) AS d FROM fact_compute_customer_snapshot',
      cutoffDate ? [cutoffDate] : [],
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

function previousMonthKey(ym) {
  const [year, month] = ym.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatWanAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  const fixed = amount.toFixed(6);
  const [integer, decimals] = fixed.split('.');
  const trimmed = decimals.replace(/0+$/, '');
  return `${integer}.${trimmed || '0'}`;
}

export function computeRevenueTrendComparisons(trend, ym, currentWan) {
  const rows = Array.isArray(trend) ? trend : [];
  const previousMonth = previousMonthKey(ym);
  const priorYearMonth = `${Number(ym.slice(0, 4)) - 1}-${ym.slice(5, 7)}`;
  const prev = rows.find((row) => row.ym === previousMonth) || null;
  const priorYear = rows.find((row) => row.ym === priorYearMonth) || null;
  const prevWan = prev
    ? Number(prev.recovered_exact_wan ?? prev.recovered_wan ?? 0)
    : null;
  const priorYearWan = priorYear
    ? Number(priorYear.recovered_exact_wan ?? priorYear.recovered_wan ?? 0)
    : null;
  const amountAvailable = currentWan != null && Number.isFinite(Number(currentWan));
  const amount = amountAvailable ? Number(currentWan) : null;
  const momAbsoluteChangeWan = prevWan == null || amount == null
    ? null
    : +(amount - prevWan).toFixed(6);
  const yoyAbsoluteChangeWan = priorYearWan == null || amount == null
    ? null
    : +(amount - priorYearWan).toFixed(6);
  return {
    previousMonth,
    priorYearMonth,
    hasYearOverYear: Boolean(priorYear),
    previousMonthAvailable: Boolean(prev),
    previousMonthWan: prevWan,
    momAbsoluteChangeWan,
    momPercent: prevWan != null && prevWan > 0 && amount != null
      ? +(((amount - prevWan) / prevWan) * 100).toFixed(1)
      : null,
    priorYearWan,
    yoyAbsoluteChangeWan,
    yoyPercent: priorYearWan != null && priorYearWan > 0 && amount != null
      ? +(((amount - priorYearWan) / priorYearWan) * 100).toFixed(1)
      : null,
  };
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
const MONTHLY_REVENUE_SOURCE_KINDS = new Set([
  'company_monthly',
  'monthly_override',
  'refund_monthly',
]);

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
  const isFutureMonth = month > currentMonth;
  const todayDay = inCurrentMonth
    ? Number(today.slice(8, 10))
    : isPastMonth
    ? totalDays
    : 0;
  const kinds = [...new Set(sourceKinds.filter(Boolean))];
  const dailyPaceAvailable = !isFutureMonth
    && kinds.length > 0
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

  const rawMaxDate = maxDate && String(maxDate).slice(0, 7) === month
    ? String(maxDate).slice(0, 10)
    : null;
  // 日级经营事实统一截止北京时间 D-1。即使上游误写入 D0 或未来日期，
  // 覆盖状态也不能把这些行当成已完整结束的自然日。
  const normalizedMaxDate = isFutureMonth
    ? null
    : inCurrentMonth && rawMaxDate && rawMaxDate > expectedDataDate
    ? expectedDataDate
    : rawMaxDate;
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
  grossSourceKinds = null,
  refundSourceKinds = null,
  crmMonthlyProvenanceVerified = false,
  orderCount = 0,
  customerCount = 0,
  identifiedOrderCount = null,
  detailGrossWan = null,
  detailRefundWan = null,
  detailNetWan = 0,
  crmOrderCount = 0,
  crmCustomerCount = 0,
  crmIdentifiedOrderCount = null,
  crmDetailGrossWan = null,
  crmDetailRefundWan = null,
  crmDetailNetWan = 0,
  canonicalGrossWan = null,
  canonicalRefundWan = null,
  canonicalNetWan = 0,
}) {
  const actualGrossSourceKinds = Array.isArray(grossSourceKinds)
    ? grossSourceKinds
    : sourceKinds.filter((kind) => kind !== 'refund_monthly');
  const actualRefundSourceKinds = Array.isArray(refundSourceKinds)
    ? refundSourceKinds
    : sourceKinds.includes('refund_monthly')
    ? ['unknown']
    : [];
  const canonicalUsesOrders = actualGrossSourceKinds.length > 0
    && actualGrossSourceKinds.every((kind) => kind === 'order')
    && actualRefundSourceKinds.every((kind) => kind === 'order');
  const canonicalUsesMonthly = actualGrossSourceKinds.some(
    (kind) => MONTHLY_REVENUE_SOURCE_KINDS.has(kind),
  );
  const detailMode = canonicalUsesOrders
    ? 'canonical_order'
    : canonicalUsesMonthly && crmMonthlyProvenanceVerified && crmOrderCount > 0
    ? 'crm_payment'
    : null;
  const eligibleOrderCount = detailMode === 'crm_payment' ? crmOrderCount : orderCount;
  const eligibleCustomerCount = detailMode === 'crm_payment' ? crmCustomerCount : customerCount;
  const eligibleIdentifiedOrderCount = detailMode === 'crm_payment'
    ? (
      crmIdentifiedOrderCount == null
        ? (crmCustomerCount > 0 ? crmOrderCount : 0)
        : crmIdentifiedOrderCount
    )
    : (
      identifiedOrderCount == null
        ? (customerCount > 0 ? orderCount : 0)
        : identifiedOrderCount
    );
  const eligibleDetailGrossWan = detailMode === 'crm_payment'
    ? crmDetailGrossWan
    : detailGrossWan;
  const eligibleDetailRefundWan = detailMode === 'crm_payment'
    ? crmDetailRefundWan
    : detailRefundWan;
  const eligibleDetailNetWan = detailMode === 'crm_payment' ? crmDetailNetWan : detailNetWan;
  const rawReconciliationDeltaWan = eligibleDetailNetWan - canonicalNetWan;
  const reconciliationDeltaWan = +rawReconciliationDeltaWan.toFixed(6);
  const componentTotalsAvailable = [
    eligibleDetailGrossWan,
    eligibleDetailRefundWan,
    canonicalGrossWan,
    canonicalRefundWan,
  ].every((value) => value != null && Number.isFinite(Number(value)));
  const grossReconciliationDeltaWan = componentTotalsAvailable
    ? +(Number(eligibleDetailGrossWan) - Number(canonicalGrossWan)).toFixed(6)
    : null;
  const refundReconciliationDeltaWan = componentTotalsAvailable
    ? +(Number(eligibleDetailRefundWan) - Number(canonicalRefundWan)).toFixed(6)
    : null;
  const componentsReconciled = !componentTotalsAvailable || (
    Math.abs(Number(eligibleDetailGrossWan) - Number(canonicalGrossWan))
      <= MONEY_COMPARISON_EPSILON_WAN
    && Math.abs(Number(eligibleDetailRefundWan) - Number(canonicalRefundWan))
      <= MONEY_COMPARISON_EPSILON_WAN
  );
  const refundProvenanceCompatible = detailMode !== 'crm_payment'
    || actualRefundSourceKinds.every((kind) => kind === 'monthly' || kind === 'order');
  const available = detailMode != null
    && eligibleOrderCount > 0
    // 金额来自 DECIMAL(18,2) 元；只容忍二进制浮点换算噪声。
    // 不能用 0.1 万元（1000 元）的展示容差开放客户集中度。
    && Math.abs(rawReconciliationDeltaWan) <= MONEY_COMPARISON_EPSILON_WAN
    && componentsReconciled
    && refundProvenanceCompatible;
  const customerIdentityCoveragePercent = eligibleOrderCount > 0
    ? +((eligibleIdentifiedOrderCount / eligibleOrderCount) * 100).toFixed(1)
    : null;
  const customerConcentrationAvailable = available
    && eligibleCustomerCount > 0
    && eligibleIdentifiedOrderCount === eligibleOrderCount;
  if (available) {
    return {
      available: true,
      source: 'fact_revenue_order',
      detailMode,
      sourceKinds,
      orderCount: eligibleOrderCount,
      customerCount: eligibleCustomerCount,
      identifiedOrderCount: eligibleIdentifiedOrderCount,
      customerIdentityCoveragePercent,
      customerConcentrationAvailable,
      customerConcentrationReason: customerConcentrationAvailable
        ? null
        : `仅 ${eligibleIdentifiedOrderCount}/${eligibleOrderCount} 笔订单已关联 canonical 客户 ID（覆盖 ${customerIdentityCoveragePercent}%）；`
          + '未关联订单不能按名称或企微群猜测合并，也不能并入“未命名客户”参与排行，当前不能判断客户集中度。',
      detailNetWan: +eligibleDetailNetWan.toFixed(6),
      detailGrossWan: componentTotalsAvailable ? +Number(eligibleDetailGrossWan).toFixed(6) : null,
      detailRefundWan: componentTotalsAvailable ? +Number(eligibleDetailRefundWan).toFixed(6) : null,
      canonicalNetWan: +canonicalNetWan.toFixed(6),
      canonicalGrossWan: componentTotalsAvailable ? +Number(canonicalGrossWan).toFixed(6) : null,
      canonicalRefundWan: componentTotalsAvailable ? +Number(canonicalRefundWan).toFixed(6) : null,
      reconciliationDeltaWan,
      grossReconciliationDeltaWan,
      refundReconciliationDeltaWan,
      topCustomers: [],
    };
  }
  return {
    available: false,
    sourceKinds,
    orderCount: eligibleOrderCount,
    customerCount: eligibleCustomerCount,
    identifiedOrderCount: eligibleIdentifiedOrderCount,
    customerIdentityCoveragePercent,
    customerConcentrationAvailable: false,
    detailNetWan: eligibleOrderCount ? +eligibleDetailNetWan.toFixed(6) : null,
    canonicalNetWan: +canonicalNetWan.toFixed(6),
    reconciliationDeltaWan: eligibleOrderCount ? reconciliationDeltaWan : null,
    reason: canonicalUsesMonthly && crmOrderCount > 0 && !crmMonthlyProvenanceVerified
      ? '本月存在 CRM PaymentObj 明细，但 canonical 月汇总未证明来自同一 CRM PaymentObj 批次；即使金额偶合也不能分析大额订单或客户集中度。'
      : detailMode == null
      ? `本月权威回款来源为 ${sourceKinds.join('、') || '未知'}，没有同口径的订单级事实；不能分析大额订单或客户集中度。`
      : !refundProvenanceCompatible
      ? `本月 canonical 退款来源为 ${actualRefundSourceKinds.join('、') || '未知'}，不能归属到 CRM 客户；即使净额偶合也不能分析客户集中度。`
      : !componentsReconciled
      ? `fact_revenue_order 毛回款/退款与权威口径分别相差 ${grossReconciliationDeltaWan} / ${refundReconciliationDeltaWan} 万元，未通过分项对账，不能用于订单或客户结构分析。`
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
        is_enabled: row?.is_enabled == null ? null : Number(row.is_enabled) === 1,
        gross_wan: 0,
        refund_wan: 0,
        recovered_wan: 0,
        gross_exact_wan: 0,
        refund_exact_wan: 0,
        recovered_exact_wan: 0,
        cost_wan: null,
        cost_exact_wan: null,
        cost_data_complete: null,
        cost_missing_fields: [],
        target_wan: null,
        target_exact_wan: null,
      });
    }
    return merged.get(key);
  };

  revenueRows.forEach((row) => {
    Object.assign(ensure(row), {
      is_enabled: row.is_enabled == null ? null : Number(row.is_enabled) === 1,
      gross_wan: Number(row.gross_wan || 0),
      refund_wan: Number(row.refund_wan || 0),
      recovered_wan: Number(row.recovered_wan || 0),
      gross_exact_wan: row.gross_yuan_raw == null
        ? Number(row.gross_wan || 0)
        : Number(row.gross_yuan_raw) / 10000,
      refund_exact_wan: row.refund_yuan_raw == null
        ? Number(row.refund_wan || 0)
        : Number(row.refund_yuan_raw) / 10000,
      recovered_exact_wan: row.recovered_yuan_raw == null
        ? Number(row.recovered_wan || 0)
        : Number(row.recovered_yuan_raw) / 10000,
    });
  });
  targetRows.forEach((row) => {
    const target = ensure(row);
    target.target_wan = Number(row.target_wan || 0);
    target.target_exact_wan = row.target_yuan_raw == null
      ? Number(row.target_wan || 0)
      : Number(row.target_yuan_raw) / 10000;
  });
  costRows.forEach((row) => {
    const target = ensure(row);
    target.cost_wan = Number(row.cost_wan || 0);
    target.cost_exact_wan = row.cost_yuan_raw == null
      ? Number(row.cost_wan || 0)
      : Number(row.cost_yuan_raw) / 10000;
    const missingFields = [];
    if (Number(row.operations_missing_rows || 0) > 0) missingFields.push('运营成本');
    if (Number(row.labor_missing_rows || 0) > 0) missingFields.push('人力成本');
    target.cost_data_complete = missingFields.length === 0;
    target.cost_missing_fields = missingFields;
  });

  return [...merged.values()]
    .map((row) => {
      const efficiencyInterpretable = Number(row.cost_exact_wan) > 0
        && Number(row.recovered_exact_wan) > 0;
      const targetGapExactWan = row.target_exact_wan == null
        ? null
        : Math.max(row.target_exact_wan - row.recovered_exact_wan, 0);
      return {
        ...row,
        roi: efficiencyInterpretable
          ? +(row.recovered_exact_wan / row.cost_exact_wan).toFixed(2)
          : null,
        cost_ratio_percent: efficiencyInterpretable
          ? +((row.cost_exact_wan / row.recovered_exact_wan) * 100).toFixed(1)
          : null,
        net_reversal_risk: Number(row.recovered_exact_wan) < 0,
        completion_percent: row.target_exact_wan
          ? +((row.recovered_exact_wan / row.target_exact_wan) * 100).toFixed(1)
          : null,
        target_gap_exact_wan: targetGapExactWan,
        target_gap_wan: targetGapExactWan != null
          ? +targetGapExactWan.toFixed(6)
          : null,
      };
    })
    .sort((a, b) => b.recovered_exact_wan - a.recovered_exact_wan);
}

export function buildRevenueChannelEfficiency(
  channels = [],
  periodStatus = {},
  unassignedRevenueWan = 0,
) {
  const operatingChannels = channels.filter((row) => (
    row.channel !== '未归类'
    && (
      Number(row.recovered_exact_wan ?? row.recovered_wan ?? 0) !== 0
      || row.target_wan != null
      || row.cost_wan != null
    )
  ));
  const rated = operatingChannels.filter(
    (row) => row.roi != null && Number.isFinite(Number(row.roi)),
  );
  const byRoiDesc = [...rated].sort((a, b) => Number(b.roi) - Number(a.roi));
  const costIncompleteChannels = operatingChannels
    .filter((row) => row.cost_data_complete !== true)
    .map((row) => row.channel);
  const negativeNetChannels = operatingChannels
    .filter((row) => Number(row.recovered_exact_wan ?? row.recovered_wan) < 0)
    .map((row) => row.channel);
  const roiUnavailableChannels = operatingChannels
    .filter((row) => (
      row.cost_data_complete === true
      && row.roi == null
      && Number(row.recovered_exact_wan ?? row.recovered_wan) >= 0
    ))
    .map((row) => row.channel);
  const provisionalReasons = [
    ...(periodStatus.isPartialMonth ? ['报告月尚未结束'] : []),
    ...(periodStatus.dataLagDays > 0 ? [`回款滞后 ${periodStatus.dataLagDays} 天`] : []),
    ...(periodStatus.coverageKind === 'monthly_cutoff_unknown' ? ['月度汇总累计截止日未知'] : []),
    ...(Number(unassignedRevenueWan) !== 0
      ? [`${formatWanAmount(unassignedRevenueWan)} 万元回款尚未归类`]
      : []),
    ...(costIncompleteChannels.length
      ? [`${costIncompleteChannels.join('、')} 未维护完整成本`]
      : []),
    ...(negativeNetChannels.length
      ? [`${negativeNetChannels.join('、')} 净回款为负，存在退款/冲正倒挂；ROI 与费比不可解释，不参加效率排序`]
      : []),
    ...(roiUnavailableChannels.length
      ? [`${roiUnavailableChannels.join('、')} 的成本非正或净回款为 0，ROI 与费比不可解释`]
      : []),
  ];
  if (!operatingChannels.length && !rated.length) return null;

  const efficiencyProvisional = provisionalReasons.length > 0;
  const feeRatioText = (row) => row.cost_ratio_percent == null
    ? '费比不可算'
    : `费比 ${row.cost_ratio_percent}%`;
  const weakest = byRoiDesc.at(-1) || null;
  return {
    rankingDesc: byRoiDesc.map(
      (row, i) => `${i + 1}. ${row.channel}：ROI ${row.roi}，${feeRatioText(row)}，回款 ${row.recovered_wan}万`,
    ),
    best: byRoiDesc[0]?.channel || null,
    weakest: weakest?.channel || null,
    provisional: efficiencyProvisional || rated.length !== operatingChannels.length,
    provisionalReasons,
    weakestNote: weakest
      ? efficiencyProvisional
        ? `阶段性效率最低渠道＝${weakest.channel}（在当前可计算 ROI 的渠道中，ROI ${weakest.roi} 最低，${feeRatioText(weakest)}）。`
          + `${provisionalReasons.join('；')}，补齐并同口径重算后必须复核，当前不能据此直接调整预算。`
        : `效率最弱渠道＝${weakest.channel}（ROI ${weakest.roi} 全渠道最低，${feeRatioText(weakest)}）。此结论已由服务端算出，禁止改写。`
      : `当前没有可计算 ROI 的经营渠道；${provisionalReasons.join('；')}，补齐成本与净回款口径后再排名。`,
    uncostedChannels: operatingChannels
      .filter((row) => row.cost_data_complete !== true || Number(row.cost_wan) <= 0)
      .map((row) => row.channel),
    negativeNetChannels,
  };
}

/**
 * 基于当月每日回款做「近期日均 + 动量」预测，优于「累计÷时间进度」的线性外推。
 * 关键：自动剔除数据不完整的截止日（否则会得出假的“减速”），并给出达标所需日均。
 * @param {Array<{date:string, wan:number}>} daily 已按日期升序
 * @param {string} ym
 * @param {number|null} targetWan
 * @param {{ missingDates?: string[], dataLagDays?: number, analysisDate?: string, expectedDataDate?: string, canonicalMonthTotalWan?: number|null }} quality
 */
export function computeDailyForecast(
  daily,
  ym,
  targetWan,
  {
    missingDates = [],
    dataLagDays = 0,
    analysisDate = null,
    expectedDataDate = null,
    canonicalMonthTotalWan = null,
  } = {},
) {
  if (!Array.isArray(daily) || daily.length < 2) return null;
  const totalDays = daysInMonth(ym);
  const analysisMonth = String(analysisDate || '').slice(0, 7);
  const isCurrentMonth = analysisMonth === ym;
  const isPastMonth = Boolean(analysisMonth && analysisMonth > ym);
  const isFutureMonth = Boolean(analysisMonth && analysisMonth < ym);
  if (isFutureMonth) return null;

  const inferredD1 = isCurrentMonth && /^\d{4}-\d{2}-\d{2}$/.test(String(analysisDate || ''))
    ? addDays(analysisDate, -1)
    : null;
  const reportingCutoffDate = isCurrentMonth
    ? (
      /^\d{4}-\d{2}-\d{2}$/.test(String(expectedDataDate || ''))
        ? String(expectedDataDate)
        : inferredD1
    )
    : isPastMonth
    ? `${ym}-${String(totalDays).padStart(2, '0')}`
    : null;
  const paceRows = reportingCutoffDate
    ? daily.filter((row) => (
      String(row?.date || '').slice(0, 7) === ym
      && String(row.date).slice(0, 10) <= reportingCutoffDate
    ))
    : daily;
  if (paceRows.length < 2) return null;
  const relevantMissingDates = reportingCutoffDate
    ? missingDates.filter((date) => (
      String(date).slice(0, 7) === ym
      && String(date).slice(0, 10) <= reportingCutoffDate
    ))
    : missingDates;

  const vals = paceRows.map((d) => Number(d.wan) || 0);
  const sorted = [...vals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const last = paceRows[paceRows.length - 1];
  // 只有当前未闭月的 D-1 尾日才存在“同步批次尚未完成”的不确定性。
  // 历史闭月的真实低回款日必须保留，不能被启发式重新打开闭月状态。
  const lastIncomplete = isCurrentMonth
    && median > 0
    && Number(last.wan) < 0.4 * median;
  const completeRows = lastIncomplete ? paceRows.slice(0, -1) : paceRows;
  if (!completeRows.length) return null;

  const completeVals = completeRows.map((d) => Number(d.wan) || 0);
  const cumWan = vals.reduce((a, b) => a + b, 0);
  const canonicalTotal = canonicalMonthTotalWan == null
    ? null
    : Number(canonicalMonthTotalWan);
  const reconciliationDeltaWan = Number.isFinite(canonicalTotal)
    ? +(cumWan - canonicalTotal).toFixed(2)
    : null;
  const reconciliationMismatch = reconciliationDeltaWan != null
    && Math.abs(reconciliationDeltaWan) > 0.1;
  const completeAvg = completeVals.reduce((a, b) => a + b, 0) / completeVals.length;
  const k = Math.min(3, completeVals.length);
  const recent = completeVals.slice(-k);
  const earlier = completeVals.slice(-2 * k, -k);
  const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
  const earlierAvg = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : null;
  const hasPositiveMomentumBaseline = earlierAvg != null && earlierAvg > 0;
  const momentumPercent = hasPositiveMomentumBaseline
    ? +(((recentAvg - earlierAvg) / earlierAvg) * 100).toFixed(1)
    : null;
  const momentum = momentumPercent == null
    ? '不可判'
    : Math.abs(momentumPercent) < 5
    ? '平稳'
    : momentumPercent > 0
    ? '加速'
    : '减速';

  const asOfDay = Number(String(last.date).slice(8, 10)) || completeVals.length;
  const analysisDay = analysisMonth === ym
    ? Number(String(analysisDate).slice(8, 10))
    : analysisMonth > ym
    ? totalDays
    : asOfDay;
  // 达标判断面向「从明日起还能采取行动的完整自然日」，不能把今天或已入库截止日
  // 之后、但已经过去的日期重复算进分母。
  const remainingDays = Math.max(totalDays - analysisDay, 0);
  const requiredDaily = (targetWan != null && remainingDays)
    ? +((Math.max(targetWan - cumWan, 0) / remainingDays).toFixed(2))
    : null;
  // 至少需要「近 3 日 + 此前 3 日」两个独立窗口。只有 3 个完整日时没有基线，
  // 不能把 recent 自己当 earlier 并宣称“平稳”，也不能据此开放月底外推。
  if (completeVals.length < 6) return null;

  const isFinishedMonth = isPastMonth || asOfDay >= totalDays;
  const hasActionableFullDays = remainingDays > 0;
  const hasMissingDates = relevantMissingDates.length > 0;
  const hasStaleCoverage = Number(dataLagDays) > 0;
  // 当前 D-1 尾日显著偏低时先阻断节奏，并要求与上游源表/同步批次对账；
  // 系统没有独立“完整入库”字段，因此动作不能依赖不存在的状态标记。
  const decisionEligible = isCurrentMonth
    && !hasMissingDates
    && !hasStaleCoverage
    && !lastIncomplete
    && !reconciliationMismatch
    && hasPositiveMomentumBaseline
    && hasActionableFullDays;
  const observedDateCount = Math.max(paceRows.length - relevantMissingDates.length, 0);
  // 与 requiredDailyToHitTargetWan 采用完全相同的“从明日起完整自然日”边界，
  // 不再把今天额外预测一次，避免出现 onPace=false 但月底外推却超过目标。
  const projectionDays = remainingDays;
  const projConservative = isFinishedMonth || !hasActionableFullDays
    ? null
    : Math.round(cumWan + completeAvg * projectionDays);
  const projMomentum = isFinishedMonth || !hasActionableFullDays
    ? null
    : Math.round(cumWan + recentAvg * projectionDays);

  return {
    completeDays: decisionEligible ? completeVals.length : null,
    coverageThroughDate: last.date,
    observedDateCount,
    missingDateCount: relevantMissingDates.length,
    coveredCalendarDays: observedDateCount,
    missingDatesWithinCoverage: relevantMissingDates,
    dataLagDays: Number(dataLagDays) || 0,
    reconciliationDeltaWan,
    forecastEligible: decisionEligible,
    monthFinished: isFinishedMonth,
    actionableFullDays: remainingDays,
    excludedIncompleteAsOfDay: lastIncomplete ? last.date : null,
    dailyAvgCompleteWan: decisionEligible ? +completeAvg.toFixed(2) : null,
    recentDaysAvgWan: decisionEligible ? +recentAvg.toFixed(2) : null,
    momentum: decisionEligible ? momentum : '不可判',
    momentumPercent: decisionEligible ? momentumPercent : null,
    // 数据滞后时，这个数会把已经过去但尚未入库的日期误当成仍可行动时间。
    // 因此只在数据已追到 D-1 且覆盖区间无缺日时，才把它暴露为可用于达标判断的日均。
    requiredDailyToHitTargetWan: decisionEligible ? requiredDaily : null,
    onPace: decisionEligible && requiredDaily != null ? recentAvg >= requiredDaily : null,
    projectionRangeWan: isFinishedMonth || !decisionEligible
      ? null
      : [Math.min(projConservative, projMomentum), Math.max(projConservative, projMomentum)],
    method: reconciliationMismatch
      ? `日序列累计与权威月累计相差 ${reconciliationDeltaWan} 万元，可能存在仅退款渠道或日级分摊缺口；对账前不计算近期日均、动量、达标所需日均或月底外推。`
      : !hasPositiveMomentumBaseline
      ? '此前完整日窗口的净回款均值非正，环比动量百分比没有可解释方向；当前不计算动量、达标所需日均或月底外推。'
      : hasStaleCoverage
      ? `权威回款相对 D-1 滞后 ${dataLagDays} 天；最近已入库日期不能代表当前节奏，因此不计算近期日均、动量、达标所需日均或月底外推。`
      : hasMissingDates
      ? `数据覆盖区间内缺少 ${relevantMissingDates.join('、')} 的自然日记录，无法区分“当日零回款”与“数据缺失”，因此不计算近期日均、动量和月底外推。`
      : lastIncomplete
      ? `${last.date} 回款显著低于本月中位数，需核对上游源表金额与同步批次，当前无法区分真实低回款与未完成入库；因此不计算近期日均、动量、达标所需日均或月底外推。`
      : !hasActionableFullDays && !isFinishedMonth
      ? '今天已是月末且当日尚未结算，没有从明日起可行动的完整自然日；不计算达标所需日均或月底外推。'
      : isFinishedMonth
      ? '本月自然日已走完，不再外推；日均与动量用于回看节奏，不用于预测。'
      : '按当月完整日的日均与近 3 日动量外推（已剔除不完整的截止日，且不足“近 3 日 + 此前 3 日”两个窗口时不外推），比“累计÷时间进度”的线性外推更贴近真实节奏；仍为推理估计、非统计模型。',
  };
}

async function resolveMonth(connection, month, actualUpperBound = chinaToday()) {
  if (month && /^\d{4}-\d{2}$/.test(month)) return month;
  const rows = await queryRows(
    connection,
    'SELECT MAX(stat_date) AS max_d FROM v_revenue_gross_canonical WHERE stat_date < ?',
    [actualUpperBound],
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
    const today = chinaToday();
    const expectedDataDate = chinaReportingDate();
    const ym = await resolveMonth(connection, month, today);
    if (!ym) return null;

    const monthStart = `${ym}-01`;
    const monthEnd = nextMonthStart(ym);
    const includeCurrentEnabledChannels = ym >= today.slice(0, 7);
    // 所有带业务日的实际事实统一使用半开区间 [月初, min(月末, 北京今日))，
    // 即当前月最多包含 D-1，历史月包含完整自然月，未来月不包含任何实际。
    const actualUpperBound = monthEnd < today ? monthEnd : today;
    const actualRefundMonth = ym <= expectedDataDate.slice(0, 7) ? ym : null;
    const sourceRows = await queryRows(
      connection,
      `SELECT DISTINCT source_kind
         FROM v_revenue_gross_canonical
        WHERE stat_date >= ? AND stat_date < ?
        ORDER BY source_kind`,
      [monthStart, actualUpperBound],
    );
    const grossSourceKinds = sourceRows.map((row) => row.source_kind).filter(Boolean);
    const refundSourceRows = actualRefundMonth
      ? await queryRows(
        connection,
        `SELECT source_kind
           FROM v_revenue_refund_canonical
          WHERE year_month = ?
          GROUP BY source_kind
         HAVING SUM(ABS(refund_amount_yuan)) > 0
          ORDER BY source_kind`,
        [actualRefundMonth],
      )
      : [];
    const refundSourceKinds = refundSourceRows
      .map((row) => row.source_kind)
      .filter(Boolean);

    const [coverageRow] = await queryRows(
      connection,
      `SELECT MIN(stat_date) AS min_d, MAX(stat_date) AS max_d
         FROM v_revenue_gross_canonical
        WHERE stat_date < ?`,
      [today],
    );
    const [monthCoverageRow] = await queryRows(
      connection,
      `SELECT MIN(stat_date) AS min_d, MAX(stat_date) AS max_d
         FROM v_revenue_gross_canonical
        WHERE stat_date >= ? AND stat_date < ?`,
      [monthStart, actualUpperBound],
    );
    const revenueChannelRows = await queryRows(
      connection,
      `WITH gross AS (
         SELECT CASE
                  WHEN canonical.source_kind = 'order' AND orders.channel_id IS NULL THEN NULL
                  ELSE canonical.channel_id
                END AS channel_id,
                SUM(canonical.recovered_amount_yuan) AS gross_yuan
           FROM v_revenue_gross_canonical canonical
           LEFT JOIN fact_revenue_order orders
             ON canonical.source_kind = 'order' AND orders.order_id = canonical.source_id
          WHERE canonical.stat_date >= ? AND canonical.stat_date < ?
          GROUP BY CASE
                     WHEN canonical.source_kind = 'order' AND orders.channel_id IS NULL THEN NULL
                     ELSE canonical.channel_id
                   END
       ), canonical_refunds AS (
         SELECT channel_id, refund_amount_yuan, source_kind
           FROM v_revenue_refund_canonical
          WHERE year_month = ?
       ), explicit_order_refunds AS (
         SELECT orders.channel_id, SUM(orders.refund_amount_yuan) AS refund_yuan
           FROM fact_revenue_order orders
          WHERE orders.stat_date >= ? AND orders.stat_date < ?
            AND orders.channel_id IS NOT NULL
            AND EXISTS (
              SELECT 1
                FROM canonical_refunds canonical
               WHERE canonical.source_kind = 'order'
                 AND canonical.channel_id = orders.channel_id
            )
          GROUP BY orders.channel_id
       ), order_refund_balance AS (
         SELECT COALESCE(SUM(refund_amount_yuan), 0)
                  - COALESCE((SELECT SUM(refund_yuan) FROM explicit_order_refunds), 0)
                  AS refund_yuan
           FROM canonical_refunds
          WHERE source_kind = 'order'
       ), refund_parts AS (
         SELECT channel_id, SUM(refund_amount_yuan) AS refund_yuan
           FROM canonical_refunds
          WHERE source_kind <> 'order'
          GROUP BY channel_id
         UNION ALL
         SELECT channel_id, refund_yuan FROM explicit_order_refunds
         UNION ALL
         SELECT NULL AS channel_id, refund_yuan
           FROM order_refund_balance
          WHERE ABS(refund_yuan) > 0
       ), refunds AS (
         SELECT channel_id, SUM(refund_yuan) AS refund_yuan
           FROM refund_parts
          GROUP BY channel_id
       ), channel_keys AS (
          SELECT channel_id
           FROM dim_channel
          WHERE is_enabled = 1
            AND ? = 1
         UNION
         SELECT channel_id FROM gross
         UNION
         SELECT channel_id FROM refunds
       )
       SELECT channel_keys.channel_id,
              COALESCE(c.channel_key, '') AS channel_key,
              COALESCE(c.channel_name, '未归类') AS channel,
              c.is_enabled,
              COALESCE(gross.gross_yuan, 0) AS gross_yuan_raw,
              COALESCE(refunds.refund_yuan, 0) AS refund_yuan_raw,
              COALESCE(gross.gross_yuan, 0) - COALESCE(refunds.refund_yuan, 0) AS recovered_yuan_raw,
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
      [
        monthStart,
        actualUpperBound,
        actualRefundMonth,
        monthStart,
        actualUpperBound,
        includeCurrentEnabledChannels ? 1 : 0,
      ],
    );
    const hasRefundFacts = revenueChannelRows.some(
      (row) => Math.abs(Number(row.refund_yuan_raw || 0)) > 0,
    );
    // 退款视图只有 year_month、没有可核验的日发生日/累计截止日。只要本月存在退款，
    // 就追加月度来源标记：净累计仍是权威事实，但日节奏、动量和月底外推一律关闭。
    const sourceKinds = [
      ...grossSourceKinds,
      ...(hasRefundFacts ? ['refund_monthly'] : []),
    ];
    const periodStatus = deriveRevenueCoverage({
      month: ym,
      today,
      expectedDataDate,
      sourceKinds,
      minDate: monthCoverageRow?.min_d,
      maxDate: monthCoverageRow?.max_d,
    });

    const channelTargetRows = await queryRows(
      connection,
      `SELECT t.channel_id,
              COALESCE(c.channel_name, '未归类') AS channel,
              SUM(t.target_amount_yuan) AS target_yuan_raw,
              SUM(t.target_amount_yuan) / 10000 AS target_wan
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
              SUM(COALESCE(k.operations_amount_yuan, 0) + COALESCE(k.labor_amount_yuan, 0)) AS cost_yuan_raw,
              ROUND(SUM(COALESCE(k.operations_amount_yuan, 0) + COALESCE(k.labor_amount_yuan, 0)) / 10000, 1) AS cost_wan,
              SUM(CASE WHEN k.operations_amount_yuan IS NULL THEN 1 ELSE 0 END) AS operations_missing_rows,
              SUM(CASE WHEN k.labor_amount_yuan IS NULL THEN 1 ELSE 0 END) AS labor_missing_rows
         FROM biz_channel_cost_monthly k
         LEFT JOIN dim_channel c ON c.channel_id = k.channel_id
        WHERE k.year_month = ?
        GROUP BY k.channel_id, c.channel_name`,
      [ym],
    );
    const channels = mergeRevenueChannelFacts(revenueChannelRows, channelTargetRows, costRows);
    const unassignedRevenueWan = Number(
      channels.find((row) => row.channel === '未归类')?.recovered_exact_wan || 0,
    );

    const channelTargets = channels
      .filter((row) => row.target_wan != null)
      .map((row) => ({
        channel_id: row.channel_id,
        channel: row.channel,
        targetWan: row.target_wan,
        targetExactWan: row.target_exact_wan,
        recoveredWan: row.recovered_wan,
        recoveredExactWan: row.recovered_exact_wan,
        completionPercent: row.completion_percent,
        gapWan: row.target_gap_wan,
        gapExactWan: row.target_gap_exact_wan,
      }))
      .sort((a, b) => b.gapExactWan - a.gapExactWan);

    // 渠道效率排名在服务端算好再喂给模型；无成本整行也必须进入阶段性原因，
    // 不能先把 roi=null 的渠道排除、再错误宣称“全渠道最低”。
    const channelEfficiency = buildRevenueChannelEfficiency(
      channels,
      periodStatus,
      unassignedRevenueWan,
    );

    const grossTrendRows = await queryRows(
      connection,
      `SELECT stat_date, SUM(recovered_amount_yuan) AS gross_yuan
         FROM v_revenue_gross_canonical
        WHERE stat_date < ?
        GROUP BY stat_date
        ORDER BY stat_date`,
      [today],
    );
    const refundTrendRows = await queryRows(
      connection,
      `SELECT year_month AS ym, SUM(refund_amount_yuan) AS refund_yuan
         FROM v_revenue_refund_canonical
        WHERE year_month <= ?
        GROUP BY year_month
        ORDER BY year_month`,
      [expectedDataDate.slice(0, 7)],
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
      .filter((rowMonth) => rowMonth <= ym)
      .sort()
      .map((rowMonth) => {
        const recoveredExactWan = (
          (grossByMonth.get(rowMonth) || 0) - (refundsByMonth.get(rowMonth) || 0)
        ) / 10000;
        return {
          ym: rowMonth,
          recovered_wan: +recoveredExactWan.toFixed(1),
          recovered_exact_wan: recoveredExactWan,
        };
      });

    // 与首页一致：有效目标视图已处理父子组织覆盖，只汇总部门级目标。
    const [targetRow] = await queryRows(
      connection,
      `SELECT SUM(target_amount_yuan) / 10000 AS target_wan
         FROM v_target_monthly_effective
        WHERE staff_id IS NULL AND year_month = ?`,
      [ym],
    );

    const monthGrossExactWan = (grossByMonth.get(ym) || 0) / 10000;
    const monthRefundExactWan = (refundsByMonth.get(ym) || 0) / 10000;
    const monthTotalExactWan = monthGrossExactWan - monthRefundExactWan;
    const monthGrossWan = +monthGrossExactWan.toFixed(1);
    const monthRefundWan = +monthRefundExactWan.toFixed(1);
    const monthTotalWan = +monthTotalExactWan.toFixed(1);
    const assignedChannelTargetExactWan = channelTargets.reduce(
      (sum, row) => sum + Number(row.targetExactWan ?? row.targetWan ?? 0),
      0,
    );
    const totalTargetExactWan = targetRow?.target_wan != null
      ? Number(targetRow.target_wan)
      : null;
    const unallocatedTargetExactWan = totalTargetExactWan == null
      ? null
      : Math.max(totalTargetExactWan - assignedChannelTargetExactWan, 0);
    const canCompareMonth = sourceKinds.length > 0 && ym <= today.slice(0, 7);
    const {
      previousMonth,
      priorYearMonth,
      hasYearOverYear: hasYoY,
      previousMonthAvailable,
      previousMonthWan: prevWan,
      momAbsoluteChangeWan,
      momPercent,
      priorYearWan,
      yoyAbsoluteChangeWan,
      yoyPercent,
    } = computeRevenueTrendComparisons(
      trend,
      ym,
      canCompareMonth ? monthTotalExactWan : null,
    );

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
                SUM(
                  daily_gross.gross_yuan
                  - CASE
                      WHEN monthly_gross.gross_yuan <> 0
                      THEN COALESCE(refunds.refund_yuan, 0) * daily_gross.gross_yuan / monthly_gross.gross_yuan
                      ELSE 0
                    END
                ) / 10000 AS wan
           FROM daily_gross
           JOIN monthly_gross
             ON monthly_gross.channel_id = daily_gross.channel_id
             OR (monthly_gross.channel_id IS NULL AND daily_gross.channel_id IS NULL)
           LEFT JOIN refunds
             ON refunds.channel_id = daily_gross.channel_id
             OR (refunds.channel_id IS NULL AND daily_gross.channel_id IS NULL)
          GROUP BY daily_gross.stat_date
          ORDER BY daily_gross.stat_date`,
        [monthStart, actualUpperBound, actualRefundMonth],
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
        totalTargetExactWan,
        {
          missingDates: denseDailyRows.missingDates,
          dataLagDays: periodStatus.dataLagDays,
          analysisDate: today,
          expectedDataDate,
          canonicalMonthTotalWan: monthTotalExactWan,
        },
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
    const isFutureReportMonth = ym > today.slice(0, 7);
    const revenueFactsAvailable = !isFutureReportMonth
      && sourceKinds.length > 0
      && coverageKind !== 'unknown';

    const earliestYear = coverageRow?.min_d ? String(coverageRow.min_d).slice(0, 4) : null;

    const dataGaps = [];
    if (!hasYoY) {
      dataGaps.push(`库内缺少 ${priorYearMonth} 同口径净回款，无法做真实同比，也无法验证本月变化是否具有季节性；`
        + `${earliestYear ? `当前最早事实年份为 ${earliestYear} 年，但“跨年”不等于“同月可比”。` : ''}`
        + '大促节点只能作为面向未来的待验证背景，不能解释已经发生的环比。');
    }
    if (canCompareMonth && !previousMonthAvailable) {
      dataGaps.push(`库内缺少 ${previousMonth} 同口径净回款，无法计算 ${ym} 的自然月环比；不能拿更早月份冒充上月。`);
    } else if (canCompareMonth && prevWan <= 0) {
      dataGaps.push(
        `${previousMonth} 净回款为 ${formatWanAmount(prevWan)} 万元（非正基期），不能计算有方向意义的环比百分比；`
        + `${ym} 相比上月绝对变化 ${formatWanAmount(momAbsoluteChangeWan)} 万元。`,
      );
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
    } else if (
      totalTargetExactWan != null
      && Math.abs(assignedChannelTargetExactWan - totalTargetExactWan)
        > MONEY_COMPARISON_EPSILON_WAN
    ) {
      dataGaps.push(
        `${ym} 渠道目标合计 ${formatWanAmount(assignedChannelTargetExactWan)} 万元与部门级月目标 ${formatWanAmount(totalTargetExactWan)} 万元不一致，`
        + '补齐并对账前不能做全渠道缺口排序。',
      );
    }
    if (unassignedRevenueWan !== 0) {
      dataGaps.push(`${ym} 有 ${formatWanAmount(unassignedRevenueWan)} 万净回款尚未归属经营渠道；渠道表必须保留“未归类”行，不能用已归类渠道直接解释公司总额。`);
    }

    const [monthlyProvenance] = await queryRows(
      connection,
      `SELECT COUNT(*) AS total_rows,
              SUM(CASE
                WHEN source_workbook = 'CRM:纷享销客' AND source_sheet = 'PaymentObj'
                THEN 1 ELSE 0
              END) AS verified_crm_rows
         FROM fact_revenue_channel_monthly
        WHERE year_month = ? AND record_level = 'total'`,
      [ym],
    );
    const monthlyTotalRows = Number(monthlyProvenance?.total_rows || 0);
    const crmMonthlyProvenanceVerified = monthlyTotalRows > 0
      && Number(monthlyProvenance?.verified_crm_rows || 0) === monthlyTotalRows;

    const [orderTotals] = await queryRows(
      connection,
      `SELECT COUNT(*) AS order_count,
              COUNT(DISTINCT customer_id) AS customer_count,
              SUM(CASE
                WHEN customer_id IS NOT NULL
                THEN 1 ELSE 0
              END) AS identified_order_count,
              COALESCE(SUM(sales_amount_yuan), 0) AS gross_yuan,
              COALESCE(SUM(refund_amount_yuan), 0) AS refund_yuan,
              COALESCE(SUM(net_amount_yuan), 0) AS net_yuan,
              SUM(CASE WHEN source_row_hash LIKE 'crm:PaymentObj:%' THEN 1 ELSE 0 END) AS crm_order_count,
              COUNT(DISTINCT CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%'
                THEN customer_id
                ELSE NULL
              END) AS crm_customer_count,
              SUM(CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%'
                 AND customer_id IS NOT NULL
                THEN 1 ELSE 0
              END) AS crm_identified_order_count,
              COALESCE(SUM(CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%' THEN sales_amount_yuan
                ELSE 0
              END), 0) AS crm_gross_yuan,
              COALESCE(SUM(CASE
                WHEN source_row_hash LIKE 'crm:PaymentObj:%' THEN refund_amount_yuan
                ELSE 0
              END), 0) AS crm_refund_yuan,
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
      grossSourceKinds,
      refundSourceKinds,
      crmMonthlyProvenanceVerified,
      orderCount: Number(orderTotals?.order_count || 0),
      customerCount: Number(orderTotals?.customer_count || 0),
      identifiedOrderCount: Number(orderTotals?.identified_order_count || 0),
      detailGrossWan: Number(orderTotals?.gross_yuan || 0) / 10000,
      detailRefundWan: Number(orderTotals?.refund_yuan || 0) / 10000,
      detailNetWan: Number(orderTotals?.net_yuan || 0) / 10000,
      crmOrderCount: Number(orderTotals?.crm_order_count || 0),
      crmCustomerCount: Number(orderTotals?.crm_customer_count || 0),
      crmIdentifiedOrderCount: Number(orderTotals?.crm_identified_order_count || 0),
      crmDetailGrossWan: Number(orderTotals?.crm_gross_yuan || 0) / 10000,
      crmDetailRefundWan: Number(orderTotals?.crm_refund_yuan || 0) / 10000,
      crmDetailNetWan: Number(orderTotals?.crm_net_yuan || 0) / 10000,
      canonicalGrossWan: monthGrossExactWan,
      canonicalRefundWan: monthRefundExactWan,
      canonicalNetWan: canonicalNetWanForReconciliation,
    });
    if (orderSummary.available && orderSummary.customerConcentrationAvailable) {
      const crmOnly = orderSummary.detailMode === 'crm_payment';
      const topCustomers = await queryRows(
        connection,
        `WITH identified_orders AS (
           SELECT customer_id AS customer_key,
                  COALESCE(
                    NULLIF(BTRIM(customer_name), ''),
                    NULLIF(BTRIM(wechat_group_name), ''),
                    '客户ID ' || CAST(customer_id AS TEXT)
                  ) AS customer,
                  net_amount_yuan
             FROM fact_revenue_order
            WHERE stat_date >= ? AND stat_date < ?
              AND stat_date < ?
              ${crmOnly ? "AND source_row_hash LIKE 'crm:PaymentObj:%'" : ''}
         )
         SELECT MAX(customer) AS customer,
                SUM(net_amount_yuan) AS net_yuan_raw,
                ROUND(SUM(net_amount_yuan) / 10000, 1) AS net_wan
           FROM identified_orders
          WHERE customer_key IS NOT NULL
          GROUP BY customer_key
          ORDER BY net_yuan_raw DESC
          LIMIT 5`,
        [monthStart, monthEnd, today],
      );
      orderSummary = {
        ...orderSummary,
        topCustomers: topCustomers.map((row) => ({
          customer: row.customer,
          netWan: Number(row.net_wan || 0),
          netExactWan: Number(row.net_yuan_raw || 0) / 10000,
        })),
      };
    } else if (orderSummary.available && !orderSummary.customerConcentrationAvailable) {
      dataGaps.push(orderSummary.customerConcentrationReason);
    } else if (orderSummary.orderCount > 0) {
      dataGaps.push(orderSummary.reason);
    }

    const context = {
      source: 'ceo_dashboard.v_revenue_gross_canonical - ceo_dashboard.v_revenue_refund_canonical',
      metric: '净回款（毛回款减退款，单位：万元）',
      month: ym,
      analysisDate: today,
      asOfDate,
      expectedDataDate,
      isPartialMonth,
      calendarProgressPercent,
      dataCoveragePercent,
      dataLagDays,
      coverageKind,
      sourceKinds,
      revenueFactsAvailable,
      reportState: isFutureReportMonth
        ? 'not_started'
        : revenueFactsAvailable
        ? 'available'
        : 'facts_unavailable',
      // 兼容整体分析旧字段；它现在代表真实日历进度，不再代表数据覆盖。
      timeProgress: calendarProgressPercent,
      monthGrossWan: revenueFactsAvailable ? +monthGrossWan.toFixed(1) : null,
      monthRefundWan: revenueFactsAvailable ? +monthRefundWan.toFixed(1) : null,
      monthTotalWan: revenueFactsAvailable ? +monthTotalWan.toFixed(1) : null,
      monthGrossExactWan: revenueFactsAvailable ? monthGrossExactWan : null,
      monthRefundExactWan: revenueFactsAvailable ? monthRefundExactWan : null,
      monthTotalExactWan: revenueFactsAvailable ? monthTotalExactWan : null,
      monthTargetWan: totalTargetExactWan,
      monthTargetExactWan: totalTargetExactWan,
      completionPercent:
        revenueFactsAvailable && totalTargetExactWan
          ? +((monthTotalExactWan / totalTargetExactWan) * 100).toFixed(1)
          : null,
      previousMonth,
      priorYearMonth,
      momPercent,
      momAbsoluteChangeWan,
      momNote: !canCompareMonth
        ? null
        : isPartialMonth
        ? '环比分母为整月、分子为未完成月，属口径不对齐，仅供参考。'
        : prevWan != null && prevWan <= 0
        ? `上月净回款为 ${formatWanAmount(prevWan)} 万元（非正基期），不计算环比百分比；只保留绝对变化 ${formatWanAmount(momAbsoluteChangeWan)} 万元。`
        : null,
      priorYearWan,
      yoyAbsoluteChangeWan,
      yoyPercent,
      yoyNote: !canCompareMonth || !hasYoY
        ? null
        : isPartialMonth
        ? `同比基期 ${priorYearMonth} 为完整自然月、当前 ${ym} 尚未结束，口径不对齐，仅供参考。`
        : priorYearWan <= 0
        ? `${priorYearMonth} 净回款为 ${formatWanAmount(priorYearWan)} 万元（非正基期），不计算同比百分比；只保留绝对变化 ${formatWanAmount(yoyAbsoluteChangeWan)} 万元。`
        : null,
      dailyForecast,
      // “零补录压力情景”的分母只用「从明日起到月末的完整自然日」；
      // 滞后区间、覆盖内缺日、疑似未完整尾日与今日未结回款均暂按 0 计入。
      conservativeRequired: (() => {
        const remain = inCurrentMonth ? Math.max(totalDays - todayDay, 0) : 0;
        const targetWan = totalTargetExactWan;
        const hasKnownCutoff = coverageKind !== 'monthly_cutoff_unknown'
          && coverageKind !== 'unknown'
          && Boolean(asOfDate);
        if (
          !inCurrentMonth
          || !remain
          || targetWan == null
          || monthTotalExactWan >= targetWan
          || !hasKnownCutoff
        ) return null;
        const zeroAssumedScopes = [];
        if (dataLagDays > 0 && asOfDate && expectedDataDate) {
          zeroAssumedScopes.push(
            `${addDays(asOfDate, 1)} 至 ${expectedDataDate} 的滞后区间回款`,
          );
        }
        if (denseDailyRows.missingDates.length) {
          zeroAssumedScopes.push(`${denseDailyRows.missingDates.join('、')} 的缺失日回款`);
        }
        if (dailyForecast?.excludedIncompleteAsOfDay) {
          zeroAssumedScopes.push(
            `${dailyForecast.excludedIncompleteAsOfDay} 的疑似未完整回款`,
          );
        }
        zeroAssumedScopes.push(`${today} 今日未结回款`);
        return {
          情景: '零补录压力情景',
          剩余自然日: remain,
          口径: `从明日起剩余 ${remain} 个完整自然日`,
          未知已过天数: dataLagDays,
          今日回款是否计入: false,
          按零计入范围: [...new Set(zeroAssumedScopes)],
          所需日均万元: +((Math.max(targetWan - monthTotalExactWan, 0) / remain).toFixed(6)),
          说明: `分母只计算从明日起到月末的 ${remain} 个完整自然日；`
            + `分子暂将 ${[...new Set(zeroAssumedScopes)].join('、')} 按 0 计入。`
            + '这不是月底预测；只有在月目标不变且没有新增退款或冲正时，补录正向回款才会使该压力下降，任何补录后都必须重新计算。',
        };
      })(),
      channels,
      channelTargets,
      targetAllocation: {
        assignedChannelTargetWan: +assignedChannelTargetExactWan.toFixed(6),
        assignedChannelTargetExactWan,
        unallocatedTargetWan: unallocatedTargetExactWan == null
          ? null
          : +unallocatedTargetExactWan.toFixed(6),
        unallocatedTargetExactWan,
      },
      unassignedRevenue: {
        amountWan: revenueFactsAvailable ? +unassignedRevenueWan.toFixed(6) : null,
        sharePercent: revenueFactsAvailable && monthTotalExactWan
          ? +((unassignedRevenueWan / monthTotalExactWan) * 100).toFixed(1)
          : null,
      },
      channelEfficiency,
      orderSummary,
      trend,
      coverage: { earliest: coverageRow?.min_d || null, latest: asOfDate },
      hasYearOverYear: hasYoY,
      dataGaps,
    };
    return {
      ...context,
      decisionStatus: buildRevenueDecisionStatus(context),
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

export function assessRevenueTargetCoverage(revenue = {}) {
  const targetWan = revenue.monthTargetExactWan == null
    ? revenue.monthTargetWan == null
      ? null
      : Number(revenue.monthTargetWan)
    : Number(revenue.monthTargetExactWan);
  const targetAvailable = Number.isFinite(targetWan) && targetWan > 0;
  const channelTargets = Array.isArray(revenue.channelTargets) ? revenue.channelTargets : [];
  const assignedFromRows = channelTargets.reduce(
    (sum, row) => {
      const value = Number(row?.targetExactWan ?? row?.targetWan);
      return sum + (Number.isFinite(value) ? value : 0);
    },
    0,
  );
  const allocationValue = Number(
    revenue.targetAllocation?.assignedChannelTargetExactWan
      ?? revenue.targetAllocation?.assignedChannelTargetWan,
  );
  const hasAllocationMetadata = (
    revenue.targetAllocation?.assignedChannelTargetExactWan != null
      || revenue.targetAllocation?.assignedChannelTargetWan != null
  )
    && Number.isFinite(allocationValue);
  const assignedChannelTargetWan = hasAllocationMetadata ? allocationValue : assignedFromRows;
  const channelTargetsMissing = channelTargets.length === 0;
  const targetedChannelIds = new Set(
    channelTargets
      .map((row) => (row?.channel_id == null ? '' : String(row.channel_id)))
      .filter(Boolean),
  );
  const targetedChannelNames = new Set(
    channelTargets.map((row) => String(row?.channel || '')).filter(Boolean),
  );
  const channelsRequiringTargets = (Array.isArray(revenue.channels) ? revenue.channels : [])
    .filter((row) => (
      row?.channel
      && row.channel !== '未归类'
      && (
        row.is_enabled === true
        || Number(row.is_enabled) === 1
        || Number(row.recovered_exact_wan ?? row.recovered_wan ?? 0) !== 0
        || Number(row.gross_exact_wan ?? row.gross_wan ?? 0) !== 0
        || Number(row.refund_exact_wan ?? row.refund_wan ?? 0) !== 0
        || row.cost_wan != null
      )
    ));
  const untargetedChannelRows = channelsRequiringTargets.filter((row) => {
    const channelId = row.channel_id == null ? '' : String(row.channel_id);
    if (channelId && targetedChannelIds.size) return !targetedChannelIds.has(channelId);
    return !targetedChannelNames.has(String(row.channel));
  });
  const untargetedChannels = [...new Set(
    untargetedChannelRows.map((row) => String(row.channel)),
  )];
  const untargetedChannelIds = untargetedChannelRows
    .map((row) => (row.channel_id == null ? null : String(row.channel_id)))
    .filter(Boolean);
  const channelTargetMismatch = targetAvailable
    && hasAllocationMetadata
    && Math.abs(assignedChannelTargetWan - targetWan) > MONEY_COMPARISON_EPSILON_WAN;
  return {
    targetWan,
    targetAvailable,
    assignedChannelTargetWan,
    channelTargetsMissing,
    channelTargetMismatch,
    untargetedChannels,
    untargetedChannelIds,
    channelTargetIncomplete:
      channelTargetsMissing || channelTargetMismatch || untargetedChannels.length > 0,
  };
}

export function buildRevenueDecisionStatus(revenue) {
  if (!revenue) return null;
  const forecast = revenue.dailyForecast;
  const missingDates = forecast?.missingDatesWithinCoverage || [];
  const forecastReconciliationMismatch = forecast?.reconciliationDeltaWan != null
    && Math.abs(Number(forecast.reconciliationDeltaWan)) > 0.1;
  const rawSuspiciousAsOfDate = forecast?.excludedIncompleteAsOfDay || null;
  const sourceKinds = Array.isArray(revenue.sourceKinds) ? revenue.sourceKinds : null;
  const hasRevenueFacts = sourceKinds == null
    ? revenue.coverageKind !== 'unknown'
    : sourceKinds.length > 0 && revenue.coverageKind !== 'unknown';
  const cutoffUnknown = revenue.coverageKind === 'monthly_cutoff_unknown';
  const month = String(revenue.month || '');
  const analysisMonth = String(revenue.analysisDate || '').slice(0, 7);
  const isEndedMonth = Boolean(month && analysisMonth && month < analysisMonth);
  const isFutureMonth = Boolean(month && analysisMonth && month > analysisMonth);
  const suspiciousAsOfDate = !isEndedMonth && !isFutureMonth
    ? rawSuspiciousAsOfDate
    : null;
  const {
    targetWan,
    targetAvailable,
    channelTargetIncomplete,
    channelTargetsMissing,
    assignedChannelTargetWan,
    untargetedChannels,
  } = assessRevenueTargetCoverage(revenue);
  const totalWan = revenue.monthTotalExactWan == null
    ? revenue.monthTotalWan == null
      ? null
      : Number(revenue.monthTotalWan)
    : Number(revenue.monthTotalExactWan);
  const amountAvailable = hasRevenueFacts && Number.isFinite(totalWan);
  const targetAchieved = !isFutureMonth
    && targetAvailable
    && amountAvailable
    && totalWan >= targetWan;
  const historicalCoverageIncomplete = isEndedMonth && revenue.isPartialMonth === true;

  const blockers = [];
  if (isFutureMonth) {
    blockers.push('报告月尚未开始');
    if (hasRevenueFacts) blockers.push('检测到不应纳入分析的未来实际回款');
  } else if (!hasRevenueFacts) {
    blockers.push('无权威回款事实');
  }
  if (!targetAvailable) {
    blockers.push('月目标不可用');
  }
  if (!isFutureMonth && cutoffUnknown) {
    blockers.push('月度汇总累计截止日未知');
  }
  if (historicalCoverageIncomplete) {
    blockers.push(`历史回款只到 ${revenue.asOfDate || '未知截止日'}，未完整闭月`);
  }
  if (!isEndedMonth && revenue.dataLagDays > 0) {
    blockers.push(`数据滞后 ${revenue.dataLagDays} 天`);
  }
  if (!isFutureMonth && missingDates.length) {
    blockers.push(`${missingDates.join('、')} 缺记录`);
  }
  if (suspiciousAsOfDate) {
    blockers.push(`${suspiciousAsOfDate} 是否完整入库未知`);
  }
  if (!isFutureMonth && forecastReconciliationMismatch) {
    blockers.push(`日序列与权威月累计相差 ${forecast.reconciliationDeltaWan} 万元`);
  }
  if (
    !isEndedMonth
    && !isFutureMonth
    && hasRevenueFacts
    && !cutoffUnknown
    && revenue.coverageKind === 'daily'
    && !forecast
  ) {
    blockers.push('可确认完整自然日不足 6 个，无法形成“近 3 日 + 此前 3 日”两个窗口');
  }
  if (
    !isEndedMonth
    && !isFutureMonth
    && !targetAchieved
    && forecast
    && forecast.actionableFullDays === 0
  ) {
    blockers.push('今天已是月末且尚未结算，没有从明日起可行动的完整自然日');
  }

  const conservative = !targetAchieved ? revenue.conservativeRequired : null;
  let verdict = '暂不可判';
  if (isFutureMonth) {
    verdict = '暂不可判';
  } else if (targetAchieved) {
    verdict = '已达标';
  } else if (
    isEndedMonth
    && !historicalCoverageIncomplete
    && !missingDates.length
    && !suspiciousAsOfDate
    && targetAvailable
    && amountAvailable
  ) {
    verdict = '已结束未达标';
  } else if (!blockers.length && forecast?.onPace === true) {
    verdict = '按完整日节奏够速';
  } else if (!blockers.length && forecast?.onPace === false) {
    verdict = '按完整日节奏尚不足';
  }

  const periodLabel = month && month !== analysisMonth ? month : '本月';
  let conclusion;
  if (isFutureMonth) {
    conclusion = `${month || '报告月'}尚未开始，当前不生成达标结论`;
    if (!targetAvailable) conclusion += '；月目标尚未维护';
    if (hasRevenueFacts) conclusion += '；未来实际回款已从判断中排除并需核查来源';
  } else if (verdict === '已达标') {
    const surplusWan = totalWan - targetWan;
    conclusion = `${periodLabel}目标已完成：累计净回款 ${formatWanAmount(totalWan)} 万元，`
      + (
        Math.abs(surplusWan) <= MONEY_COMPARISON_EPSILON_WAN
          ? `恰好达到目标 ${formatWanAmount(targetWan)} 万元`
          : `目标 ${formatWanAmount(targetWan)} 万元，已超出 ${formatWanAmount(surplusWan)} 万元`
      );
    const remainingQualityBlockers = blockers.filter((item) => item !== '月目标不可用');
    if (remainingQualityBlockers.length) {
      conclusion += `；${remainingQualityBlockers.join('，')}，最终超额和渠道结构仍待更新`;
    }
  } else if (verdict === '已结束未达标') {
    const gapWan = targetWan - totalWan;
    conclusion = `${periodLabel}已结束未达标：累计净回款 ${formatWanAmount(totalWan)} 万元，`
      + `目标 ${formatWanAmount(targetWan)} 万元，差额 ${formatWanAmount(gapWan)} 万元`;
  } else {
    conclusion = `${periodLabel}达标${verdict === '暂不可判' ? '暂不可判' : `判断为“${verdict}”`}`;
    if (blockers.length) conclusion += `：${blockers.join('，')}`;
  }
  if (!isFutureMonth && conservative && verdict !== '已结束未达标') {
    const zeroScopeText = Array.isArray(conservative.按零计入范围)
      ? conservative.按零计入范围.join('、')
      : '未入库回款与今日未结回款';
    conclusion += `；零补录压力情景：暂将 ${zeroScopeText} 按 0 计入，`
      + `从明日起 ${conservative.剩余自然日} 个完整自然日需日均 ${conservative.所需日均万元} 万元；`
      + '这不是预测，且只有在月目标不变、无新增退款或冲正时，补录正向回款才会使该压力下降';
  }

  const gapChannel = !channelTargetIncomplete
    ? revenue.channelTargets?.find((row) => Number(row.gapExactWan ?? row.gapWan) > 0) || null
    : null;
  const weakestName = revenue.channelEfficiency?.weakest || null;
  const weakestRow = revenue.channels?.find((row) => row.channel === weakestName) || null;
  const weakestRoi = Number(weakestRow?.roi);
  const hasWeakestRoi = weakestRow != null && Number.isFinite(weakestRoi);
  const unassignedWan = Number(revenue.unassignedRevenue?.amountWan || 0);
  const provisionalChannel = Boolean(
    revenue.channelEfficiency?.provisional
    || revenue.dataLagDays > 0
    || unassignedWan !== 0
    || cutoffUnknown
    || channelTargetIncomplete,
  );
  const negativeNetRows = (Array.isArray(revenue.channels) ? revenue.channels : [])
    .filter((row) => (
      row?.channel !== '未归类'
      && Number(row?.recovered_exact_wan ?? row?.recovered_wan) < 0
    ));
  let primaryChannelSignal = null;
  if (!isFutureMonth && hasRevenueFacts && negativeNetRows.length) {
    primaryChannelSignal = `${negativeNetRows
      .map((row) => `${row.channel}净回款 ${formatWanAmount(row.recovered_exact_wan ?? row.recovered_wan)} 万元`)
      .join('、')}，出现退款/冲正倒挂；ROI 与费比不可解释`;
    conclusion += `；${primaryChannelSignal}`;
  }
  if (
    !isFutureMonth
    && hasRevenueFacts
    && gapChannel
    && hasWeakestRoi
    && gapChannel.channel === weakestName
  ) {
    let gapEfficiencySignal;
    if (provisionalChannel) {
      gapEfficiencySignal = `按当前已入库且已归类口径，${gapChannel.channel}暂为最大目标缺口 ${gapChannel.gapWan} 万元，`
        + `阶段性 ROI ${weakestRoi} 最低；补录并完成归属后复核`;
    } else {
      gapEfficiencySignal = `${gapChannel.channel}目标缺口 ${gapChannel.gapWan} 万元最大，ROI ${weakestRoi} 最低`;
    }
    if (!primaryChannelSignal) primaryChannelSignal = gapEfficiencySignal;
    conclusion += `；${gapEfficiencySignal}`;
  } else if (!isFutureMonth && hasRevenueFacts) {
    const signals = [];
    if (gapChannel) {
      signals.push(
        provisionalChannel
          ? `按当前已入库且已归类口径，${gapChannel.channel}暂为最大目标缺口 ${gapChannel.gapWan} 万元`
          : `${gapChannel.channel}当前目标缺口最大，为 ${gapChannel.gapWan} 万元`,
      );
    }
    if (hasWeakestRoi) {
      signals.push(
        `${weakestRow.channel}${provisionalChannel ? '阶段性' : ''} ROI 最低，为 ${weakestRoi}`,
      );
    }
    const gapEfficiencySignal = signals.join('；') || null;
    if (!primaryChannelSignal) primaryChannelSignal = gapEfficiencySignal;
    if (gapEfficiencySignal) {
      conclusion += `；${gapEfficiencySignal}${provisionalChannel ? '；补录并完成归属后复核' : ''}`;
    }
  }
  conclusion += '。';

  const deterministicDataGaps = [];
  if (isFutureMonth) {
    deterministicDataGaps.push(
      `${month} 尚未开始；当前只检查目标与计划准备情况，不把零回款当成漏数，也不生成达标或渠道缺口判断。`,
    );
    if (hasRevenueFacts) {
      deterministicDataGaps.push('检测到未来日期的实际回款行；这些记录已从 D-1 经营事实中排除，需核查导入日期与来源。');
    }
  } else if (!hasRevenueFacts) {
    deterministicDataGaps.push('当前报告月没有权威回款事实，累计额、完成率、渠道缺口和达标节奏均不可判断。');
  } else if (cutoffUnknown) {
    deterministicDataGaps.push(
      '当前仅有月度汇总，但未登记权威累计截止日及是否包含今日回款；不能判断数据滞后、近期节奏或月底展望。',
    );
  } else if (revenue.dataLagDays > 0 && revenue.asOfDate && revenue.expectedDataDate) {
    const missingText = missingDates.length
      ? `，且 ${missingDates.join('、')} 是零回款还是漏数尚未确认`
      : '';
    const suspiciousText = suspiciousAsOfDate
      ? `；另有 ${suspiciousAsOfDate} 回款显著低于中位数，需核对源表金额与同步批次`
      : '';
    deterministicDataGaps.push(
      `应更新至 ${revenue.expectedDataDate}，但库内仅到 ${revenue.asOfDate}，`
      + `${addDays(revenue.asOfDate, 1)} 至 ${revenue.expectedDataDate} 共 ${revenue.dataLagDays} 天金额未入库${missingText}`
      + `${suspiciousText}；近期日均、动量和月底预测均不可判。`,
    );
  } else if (missingDates.length) {
    const suspiciousText = suspiciousAsOfDate
      ? `；${suspiciousAsOfDate} 需核对源表金额与同步批次`
      : '';
    deterministicDataGaps.push(
      `${missingDates.join('、')} 是零回款还是漏数尚未确认${suspiciousText}；近期日均、动量和月底预测均不可判。`,
    );
  }
  if (forecastReconciliationMismatch) {
    deterministicDataGaps.push(
      `日序列累计与权威月累计相差 ${forecast.reconciliationDeltaWan} 万元，`
      + '可能存在仅退款渠道或日级分摊缺口；完成对账前，近期日均、动量、达标所需日均和月底预测均不可用。',
    );
  } else if (suspiciousAsOfDate && !(revenue.dataLagDays > 0 || missingDates.length)) {
    deterministicDataGaps.push(
      `${suspiciousAsOfDate} 回款显著低于本月中位数，需核对上游源表金额与同步批次；`
      + '在完成对账前不能继续判断动量或达标节奏。',
    );
  } else if (
    revenue.coverageKind === 'daily'
    && !forecast
    && !isEndedMonth
    && hasRevenueFacts
  ) {
    deterministicDataGaps.push(
      '可确认完整自然日不足 6 个，无法形成“近 3 日 + 此前 3 日”两个独立窗口；'
      + '近期日均、动量和月底预测暂不可用。',
    );
  }
  if (!isFutureMonth && hasRevenueFacts && negativeNetRows.length) {
    deterministicDataGaps.unshift(
      `${negativeNetRows.map((row) => row.channel).join('、')}净回款为负，存在退款/冲正倒挂；`
      + '需核对毛回款、退款、冲正原始流水与发生日，确认前 ROI 与费比均不可解释。',
    );
  }
  if (historicalCoverageIncomplete) {
    deterministicDataGaps.push(
      `${month} 的权威回款只到 ${revenue.asOfDate || '未知截止日'}，历史月未完整闭月，不能按现有累计额判定最终是否达标。`,
    );
  }
  if (!targetAvailable) {
    deterministicDataGaps.push(
      `${month || '报告月'} 的部门级月目标缺失或不可唯一汇总，完成率、目标差额和达标节奏均不可判断。`,
    );
  }
  if (channelTargetIncomplete) {
    deterministicDataGaps.push(
      channelTargetsMissing
        ? `${month || '报告月'} 未维护渠道目标，不能判断哪个渠道目标缺口最大。`
        : untargetedChannels.length
        ? `${month || '报告月'} 的 ${untargetedChannels.join('、')} 已启用或有经营事实但未维护渠道目标，不能做全渠道缺口排序。`
        : `${month || '报告月'} 渠道目标合计 ${formatWanAmount(assignedChannelTargetWan)} 万元与月目标 ${formatWanAmount(targetWan)} 万元不一致，不能做全渠道缺口排序。`,
    );
  }
  const structuralGaps = [];
  if (unassignedWan !== 0) {
    structuralGaps.push(`${formatWanAmount(unassignedWan)} 万元净回款尚未归属经营渠道`);
  }
  if (revenue.orderSummary?.available === false) {
    structuralGaps.push('没有与权威净回款同口径、可对账的订单明细，不能分析大额订单或客户集中度');
  } else if (revenue.orderSummary?.customerConcentrationAvailable === false) {
    structuralGaps.push(
      revenue.orderSummary.customerConcentrationReason
        || '订单客户身份覆盖不完整，不能分析客户集中度',
    );
  }
  if (revenue.momNote) {
    structuralGaps.push(`当前环比口径不可直接比较：${revenue.momNote}`);
  }
  if (revenue.hasYearOverYear === false) {
    structuralGaps.push('缺少上年同期同口径事实，不能验证季节性或真实同比');
  }
  if (structuralGaps.length) {
    deterministicDataGaps.push(
      `${structuralGaps.map((item) => item.replace(/[。；]+$/, '')).join('；')}。`,
    );
  }

  return {
    达标判断: verdict,
    确定性结论: conclusion,
    判断阻断项: blockers,
    最坏情景: conservative || null,
    首要渠道信号: primaryChannelSignal,
    确定性数据缺口: deterministicDataGaps,
    使用限制: '该结论由服务端依据权威事实生成；模型不得重算、改写渠道或把零补录压力情景称为预测。',
  };
}

export function buildRevenueRecommendedActions(revenue) {
  if (!revenue) return [];
  const actions = [];
  const forecast = revenue.dailyForecast;
  const missingDates = forecast?.missingDatesWithinCoverage || [];
  const sourceKinds = Array.isArray(revenue.sourceKinds) ? revenue.sourceKinds : null;
  const noRevenueFacts = sourceKinds != null
    ? sourceKinds.length === 0 || revenue.coverageKind === 'unknown'
    : revenue.coverageKind === 'unknown';
  const month = String(revenue.month || '');
  const analysisMonth = String(revenue.analysisDate || '').slice(0, 7);
  const isEndedMonth = Boolean(month && analysisMonth && month < analysisMonth);
  const isFutureMonth = Boolean(month && analysisMonth && month > analysisMonth);
  const suspiciousAsOfDate = !isEndedMonth && !isFutureMonth
    ? forecast?.excludedIncompleteAsOfDay || null
    : null;
  const hasLag = !isEndedMonth
    && !isFutureMonth
    && revenue.dataLagDays > 0
    && revenue.asOfDate
    && revenue.expectedDataDate;
  const cutoffUnknown = !isFutureMonth
    && revenue.coverageKind === 'monthly_cutoff_unknown';
  const {
    targetWan,
    targetAvailable,
    assignedChannelTargetWan,
    channelTargetsMissing,
    channelTargetMismatch,
    channelTargetIncomplete,
    untargetedChannels,
  } = assessRevenueTargetCoverage(revenue);
  const targetMissing = !targetAvailable;
  const unassignedWan = Number(revenue.unassignedRevenue?.amountWan || 0);

  if (isFutureMonth) {
    const scope = [];
    const acceptance = [];
    if (targetMissing) {
      scope.push(`维护 ${month} 部门级月目标`);
      acceptance.push('月目标可唯一汇总且大于 0');
    }
    if (channelTargetsMissing) {
      scope.push(`按经营渠道拆分 ${month} 月目标`);
      acceptance.push('每个经营渠道都有可对账目标');
    } else if (untargetedChannels.length) {
      scope.push(`补齐 ${untargetedChannels.join('、')} 的 ${month} 渠道目标`);
      acceptance.push('每个启用或有经营事实的渠道都有可对账目标');
    } else if (channelTargetMismatch) {
      scope.push(`校准渠道目标合计 ${formatWanAmount(assignedChannelTargetWan)} 万元与月目标 ${formatWanAmount(targetWan)} 万元`);
      acceptance.push('渠道目标合计与月目标一致');
    }
    if (!scope.length) {
      scope.push(`按已维护目标形成 ${month} 月渠道回款计划`);
      acceptance.push('计划逐渠道明确目标、责任人和计划回款日，且合计与月目标一致');
    }
    return [{
      priority: 1,
      text: `完成 ${month} 回款计划准备：${scope.join('；')}；`
        + `验收条件是${acceptance.join('、')}；时限为 ${month}-01 前。`,
    }];
  }

  const insufficientDailySample = revenue.coverageKind === 'daily'
    && !forecast
    && !isEndedMonth
    && !isFutureMonth;
  const hasDataGate = noRevenueFacts
    || targetMissing
    || channelTargetIncomplete
    || cutoffUnknown
    || hasLag
    || missingDates.length
    || suspiciousAsOfDate
    || insufficientDailySample
    || unassignedWan !== 0;
  if (hasDataGate) {
    const scope = [];
    const acceptance = [];
    if (noRevenueFacts) {
      scope.push(isEndedMonth ? `补齐 ${month} 的权威净回款事实` : '接入本报告月的权威净回款事实');
      acceptance.push('权威来源、金额口径和累计截止日均已登记');
    }
    if (targetMissing) {
      scope.push(`维护 ${month || '本报告月'} 部门级月目标`);
      acceptance.push('月目标可唯一汇总且大于 0');
    }
    if (channelTargetsMissing) {
      scope.push(`补齐 ${month || '本报告月'} 渠道目标拆分`);
      acceptance.push('每个经营渠道都有可对账目标');
    } else if (untargetedChannels.length) {
      scope.push(`补齐 ${untargetedChannels.join('、')} 的渠道目标`);
      acceptance.push('每个启用或有经营事实的渠道都有可对账目标');
    } else if (channelTargetMismatch) {
      scope.push(`校准渠道目标合计 ${formatWanAmount(assignedChannelTargetWan)} 万元与月目标 ${formatWanAmount(targetWan)} 万元`);
      acceptance.push('渠道目标合计与月目标一致');
    }
    if (cutoffUnknown) {
      scope.push('补充月度汇总的权威累计截止日，并标明是否包含今日未结回款');
      acceptance.push('累计截止日及覆盖范围可核验');
    }
    if (hasLag) {
      scope.push(`补齐 ${addDays(revenue.asOfDate, 1)} 至 ${revenue.expectedDataDate} 的净回款入库`);
      acceptance.push(`权威截止日推进到 ${revenue.expectedDataDate}`);
    }
    if (missingDates.length) {
      scope.push(`逐日确认 ${missingDates.join('、')} 是零回款还是漏数`);
      acceptance.push('每个缺失日期都有权威金额或零回款标记');
    }
    if (suspiciousAsOfDate) {
      scope.push(`核对 ${suspiciousAsOfDate} 的上游源表金额、退款分摊与同步批次`);
      acceptance.push(`${suspiciousAsOfDate} 金额与上游对账一致，或已完成补录并重算`);
    }
    if (insufficientDailySample) {
      scope.push('补足“此前 3 日 + 近 3 日”两组可确认完整的自然日样本');
      acceptance.push('可确认完整自然日不少于 6 个');
    }
    if (unassignedWan !== 0) {
      scope.push(`完成 ${formatWanAmount(unassignedWan)} 万元未归类回款的渠道归属`);
      acceptance.push('未归类金额完成渠道对账');
    }
    actions.push({
      priority: 1,
      text: `${isEndedMonth ? `完成 ${month} 历史复盘口径修复` : '完成本月回款分析解锁'}：${scope.join('；')}；`
        + `验收条件是${acceptance.join('、')}，并重新生成累计回款、渠道缺口与达标判断；`
        + `时限为${isEndedMonth ? '历史月复盘前' : '下一次自动分析前'}。`,
    });
  }

  const negativeNetRows = (Array.isArray(revenue.channels) ? revenue.channels : [])
    .filter((row) => (
      row?.channel !== '未归类'
      && Number(row?.recovered_exact_wan ?? row?.recovered_wan) < 0
    ));
  if (!noRevenueFacts && negativeNetRows.length) {
    const reversalFacts = negativeNetRows.map((row) => {
      const gross = Number(row.gross_exact_wan ?? row.gross_wan);
      const refund = Number(row.refund_exact_wan ?? row.refund_wan);
      const detail = Number.isFinite(gross) && Number.isFinite(refund)
        ? `（毛回款 ${formatWanAmount(gross)} 万元、退款 ${formatWanAmount(refund)} 万元）`
        : '';
      return `${row.channel}净回款 ${formatWanAmount(row.recovered_exact_wan ?? row.recovered_wan)} 万元${detail}`;
    }).join('、');
    actions.push({
      priority: 2,
      text: `优先核对退款/冲正倒挂：${reversalFacts}；`
        + '验收条件是毛回款、退款、冲正原始流水及发生日逐笔对账一致，重新生成净回款后该渠道 ROI 与费比才可参与排序；'
        + `时限为${isEndedMonth ? '本次历史月复盘完成前' : '下一次自动分析前'}。`,
    });
  }

  const gapChannel = revenue.channelTargets?.find(
    (row) => Number(row?.gapExactWan ?? row?.gapWan) > 0,
  ) || null;
  const weakestName = revenue.channelEfficiency?.weakest;
  const weakest = revenue.channels?.find((row) => row.channel === weakestName);
  const weakestRoi = Number(weakest?.roi);
  const weakestCostRatio = Number(weakest?.cost_ratio_percent);
  const hasEfficiencySignal = weakest != null && Number.isFinite(weakestRoi);
  const provisional = Boolean(
    revenue.channelEfficiency?.provisional
    || hasLag
    || cutoffUnknown
    || unassignedWan !== 0
    || channelTargetIncomplete,
  );
  const gate = hasDataGate || provisional
    ? '完成数据口径修复与同口径重算后'
    : isEndedMonth
    ? '历史月复盘时'
    : '立即';
  if (gapChannel) {
    const sameChannelDoubleSignal = hasEfficiencySignal && weakest.channel === gapChannel.channel;
    const qualityParts = [];
    if (sameChannelDoubleSignal) {
      qualityParts.push(
        provisional
          ? `阶段性 ROI ${weakestRoi} 在当前可比渠道中最低`
          : `ROI ${weakestRoi} 全渠道最低`,
      );
      if (Number.isFinite(weakestCostRatio)) {
        qualityParts.push(
          provisional
            ? `费比 ${weakestCostRatio}% 在当前可比渠道中最高`
            : `费比 ${weakestCostRatio}% 全渠道最高`,
        );
      }
    }
    const signalLabel = sameChannelDoubleSignal ? '回款缺口与效率双信号' : '回款缺口信号';
    const actionLead = hasDataGate || provisional
      ? `${gate}，若“${gapChannel.channel}”仍为最大目标缺口，再核验其${signalLabel}`
      : `${gate}核验“${gapChannel.channel}”的${signalLabel}`;
    if (isEndedMonth) {
      actions.push({
        priority: 2,
        text: `${actionLead}；历史净回款 ${gapChannel.recoveredWan} 万、`
          + `目标 ${gapChannel.targetWan} 万、最终差额 ${gapChannel.gapWan} 万`
          + `${qualityParts.length ? `，且${qualityParts.join('、')}` : ''}；`
          + '验收条件是形成历史差额归因表（客户、计划回款、实际回款、偏差原因、责任人），'
          + `${sameChannelDoubleSignal ? '并附同口径成本与回款来源清单' : '并标明事实来源'}；`
          + '时限为本次历史月复盘完成前。',
      });
    } else {
      actions.push({
        priority: 2,
        text: `${actionLead}；当前净回款 ${gapChannel.recoveredWan} 万、`
          + `目标 ${gapChannel.targetWan} 万、缺口 ${gapChannel.gapWan} 万`
          + `${qualityParts.length ? `，且${qualityParts.join('、')}` : ''}；`
          + '验收条件是形成可与该渠道目标缺口对账的待回款清单（客户、金额、预计回款日、责任人），'
          + `${sameChannelDoubleSignal ? '并附同口径成本与回款来源清单' : '并标明每笔状态与来源'}；`
          + '时限为下次渠道经营复盘前。',
      });
    }
  } else if (hasEfficiencySignal) {
    const ratioText = Number.isFinite(weakestCostRatio) ? `、费比 ${weakestCostRatio}%` : '';
    const actionLead = hasDataGate || provisional
      ? `${gate}，若“${weakest.channel}”仍为最低 ROI 渠道，再复核其阶段性效率信号`
      : `${gate}复核“${weakest.channel}”的效率信号`;
    actions.push({
      priority: 2,
      text: `${actionLead}；`
        + `${isEndedMonth ? '历史月' : '当前'} ROI ${weakestRoi}${ratioText}；`
        + `${isEndedMonth
          ? '验收条件是形成历史月渠道净回款与同口径成本对账表，并标明差异原因和事实来源；'
          : '验收条件是形成可对账的渠道回款来源与同口径成本清单，并逐项标明成本归属和回款截止日；'}`
        + `时限为${isEndedMonth ? '本次历史月复盘完成前' : '下次渠道经营复盘前'}。`
        + '当前上下文没有点击单价或转化率明细，不设置关停或改善阈值。',
    });
  } else if (
    forecast?.forecastEligible
    && forecast.recentDaysAvgWan != null
    && forecast.requiredDailyToHitTargetWan != null
  ) {
    actions.push({
      priority: 2,
      text: `按从明日起 ${forecast.actionableFullDays} 个完整自然日拆解回款计划；`
        + `近 3 个完整日日均 ${forecast.recentDaysAvgWan} 万元，达标所需日均 ${forecast.requiredDailyToHitTargetWan} 万元；`
        + '验收条件是形成逐日待回款清单（客户、金额、预计回款日、责任人）并与月目标差额对账；'
        + '时限为下一次自动分析前。',
    });
  }
  return actions.slice(0, 2);
}

const REVENUE_POLICY_JUDGMENTS = {
  'subsidy-2026-ndrc-1745': '该文件明确支持符合条件的家电 6 类；这只作为名称命中家电账号的后续需求线索，不用于解释本月环比或上调本月达标判断。',
  'subsidy-2026-mofcom-469': '该文件明确支持数码和智能产品 4 类；这只作为名称命中数码账号的后续需求线索，不用于解释本月环比或上调本月达标判断。',
  'gbt-47746-2026': '该推荐性国家标准只作为后续产品与采购需求线索，不是强制合规要求，也不用于解释本月已发生回款。',
};
const REVENUE_POLICY_CATEGORY_GROUPS = {
  'subsidy-2026-ndrc-1745': '家电6类',
  'subsidy-2026-mofcom-469': '数码智能4类',
};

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
    const analysisMonth = String(revenue.analysisDate || '').slice(0, 7);
    const evidenceDate = revenue.month < analysisMonth
      ? `${revenue.month}-${String(daysInMonth(revenue.month)).padStart(2, '0')}`
      : revenue.analysisDate || revenue.expectedDataDate || revenue.asOfDate;
    const categoryMix = await loadCustomerCategoryMix(connection, evidenceDate);
    const policies = activePolicies(
      evidenceDate ? new Date(`${evidenceDate}T00:00:00Z`) : new Date(),
    );
    const cues = buildForwardLookingCues(
      categoryMix,
      evidenceDate,
      policies,
    );
    const categoryCoverage = categoryMix?.coverage || null;
    const subsidyMatches = categoryMix?.当年补贴清单命中?.客户数 || 0;
    const categoryConstraint = (policyId) => {
      const group = REVENUE_POLICY_CATEGORY_GROUPS[policyId];
      if (!group) return '';
      const groupHits = categoryMix?.当年补贴清单命中?.分组?.[group] || null;
      const snapshotText = categoryMix?.snapshotDate
        ? `客户快照 ${categoryMix.snapshotDate}`
        : '客户快照日期未知';
      if (!groupHits?.客户数) {
        return `${snapshotText}：当前没有经服务端名称规则命中的${group}账号，不能把该政策直接映射为我方回款机会。`;
      }
      const representatives = groupHits.代表客户?.length
        ? `，代表客户：${groupHits.代表客户.join('、')}`
        : '';
      return `${snapshotText}：库内有 ${groupHits.客户数} 个账号仅据名称命中${group}商品词${representatives}；`
        + `名称可识别品类 ${categoryCoverage?.classifiedCustomers || 0}/${categoryCoverage?.totalCustomers || 0} 个账号`
        + `（${categoryCoverage?.customerCoveragePercent ?? 0}%），未经人工核对，`
        + '不能据此推算全公司客户占比或本月回款金额。';
    };
    const policyEvidence = [
      ...(policies?.生效中 || []),
      ...(policies?.即将生效 || []),
    ].slice(0, 3).map((policy) => ({
      id: policy.id,
      name: policy.名称,
      issuer: policy.发文机构,
      documentNo: policy.文号,
      publishedAt: policy.发布日期,
      effectiveAt: policy.生效日期,
      authority: policy.效力,
      url: policy.链接,
      verifiedAt: policy.核验日期,
      staleWarning: policy.陈旧提示,
      allowedClaims: policy.可引条款,
      forbiddenClaims: policy.禁止表述,
      categoryGroup: REVENUE_POLICY_CATEGORY_GROUPS[policy.id] || null,
      mappedCustomerCount: categoryMix?.当年补贴清单命中?.分组?.[
        REVENUE_POLICY_CATEGORY_GROUPS[policy.id]
      ]?.客户数 || 0,
      mappedRepresentativeCustomers: categoryMix?.当年补贴清单命中?.分组?.[
        REVENUE_POLICY_CATEGORY_GROUPS[policy.id]
      ]?.代表客户 || [],
      judgment: `${REVENUE_POLICY_JUDGMENTS[policy.id]
        || '该文件只作为后续需求线索，不用于解释本月环比或上调本月达标判断。'}`
        + categoryConstraint(policy.id)
        + `${policy.陈旧提示 ? ` ${policy.陈旧提示}` : ''}`,
    }));

    if (cues || policyEvidence.length) {
      forwardEvidence = {
        basis: categoryMix?.basis || '未取得可识别的客户品类结构。',
        snapshotDate: categoryMix?.snapshotDate || null,
        categoryCoverage,
        subsidySkuMatchCount: subsidyMatches,
        evidenceDate,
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
