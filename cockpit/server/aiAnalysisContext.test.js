import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('./aiAnalysisContext.js', import.meta.url), 'utf8');
const {
  assessRevenueOrderDetail,
  assessRevenueTargetCoverage,
  buildRevenueChannelEfficiency,
  buildRevenueDecisionStatus,
  buildRevenueRecommendedActions,
  computeDailyForecast,
  computeRevenueTrendComparisons,
  deriveRevenueCoverage,
  mergeRevenueChannelFacts,
} = await import('./aiAnalysisContext.js');

test('keeps SQL identifiers in English', () => {
  // 曾经为了给模型去术语化而盲替换字符串，把 SQL 里的 sim_customer_revenue 也改成了中文，
  // 整个跨模块上下文静默返回 null——分析在「没有任何数据」的情况下照常输出，很难察觉。
  const sqlLike = source.match(/(FROM|JOIN|INTO|UPDATE)\s+\S+/g) || [];
  const chineseTable = sqlLike.filter((m) => /[一-龥]/.test(m));
  assert.deepEqual(chineseTable, [], `SQL 中出现中文表名：${chineseTable.join(', ')}`);
});

test('feeds the server-computed channel ranking instead of raw rows only', () => {
  assert.match(source, /channelEfficiency/);
  assert.match(source, /weakestNote/);
});

test('carries name-inferred categories and forward-looking cues into cross-module facts', () => {
  assert.match(source, /categoryMix: crossCategoryMix/);
  assert.match(source, /前瞻线索: buildForwardLookingCues/);
});

test('excludes zero-usage customers from the reply-rate correlation', () => {
  // 零用量客户按构造同时落进「低回复率」与「闲置」两侧，不排除就是循环论证：
  // 修正前该相关性报 1.81 倍，修正后是 0.91（即无关系）。
  const quality = source.slice(source.indexOf('const qualityRows'), source.indexOf('const productQuality'));
  assert.match(quality, /AND deduct_points > 0/);
  const dist = source.slice(source.indexOf('const [rrDist]'), source.indexOf('const qualityRows'));
  assert.match(dist, /AND deduct_points > 0/);
});

test('gives the reply rate an external reference so it is not an isolated number', () => {
  assert.match(source, /回复率行业参照: buildReplyRateReference/);
});

test('the whole-company view also gets categories, cues and the reply-rate reference', () => {
  // 整体分析是给 CEO 的全景，最该回答「下一步往哪使劲」；缺了这三块就只能复述现状。
  const slim = source.slice(source.indexOf('const crossModuleSlim'), source.indexOf('const crossModuleSlim') + 1400);
  assert.match(slim, /categoryMix: crossModule\.categoryMix/);
  assert.match(slim, /前瞻线索: crossModule\.前瞻线索/);
  assert.match(slim, /回复率行业参照: crossModule\.回复率行业参照/);
});

test('does not let a version without renewal data masquerade as the weakest', () => {
  // `(a.renewalRatePercent || 0)` 会把「本期无到期、续费率为 null」的版本当成 0% 排到最前，
  // 于是一个根本没有续费数据的版本被报成「续费最弱版本」。
  const block = source.slice(source.indexOf('const weakestRenewal'), source.indexOf('const weakestRenewal') + 320);
  assert.match(block, /filter\(\(v\) => v && v\.renewalRatePercent != null\)/);
  assert.doesNotMatch(block, /renewalRatePercent \|\| 0/);
});

test('injects only verified policy documents, never a live search', () => {
  assert.match(source, /政策登记簿: activePolicies\(\)/);
});

test('revenue facts use net revenue, effective targets, month-scoped coverage and real orders only', () => {
  const revenue = source.slice(
    source.indexOf('export async function buildRevenueDbContext'),
    source.indexOf('function buildRevenueRecommendedActions'),
  );
  assert.match(revenue, /FROM v_revenue_refund_canonical/);
  assert.match(revenue, /FROM v_target_monthly_effective/);
  assert.match(revenue, /monthCoverageRow/);
  assert.match(revenue, /channelTargets/);
  assert.match(revenue, /orderSummary/);
  assert.match(revenue, /FROM fact_revenue_order/);
  assert.match(revenue, /metric: '净回款/);
  assert.match(revenue, /denseDailyRows\.missingDates/);
  assert.match(revenue, /SELECT source_kind[\s\S]*FROM v_revenue_refund_canonical/);
  assert.match(revenue, /HAVING SUM\(ABS\(refund_amount_yuan\)\) > 0/);
  assert.match(revenue, /includeCurrentEnabledChannels = ym >= today\.slice\(0, 7\)/);
  assert.match(revenue, /WHERE is_enabled = 1\s+AND \? = 1/);
  assert.match(revenue, /gross_yuan_raw/);
  assert.match(revenue, /recovered_yuan_raw/);
  assert.match(revenue, /COUNT\(DISTINCT customer_id\) AS customer_count/);
  assert.match(revenue, /NULLIF\(BTRIM\(customer_name\), ''\)/);
  assert.match(revenue, /GROUP BY customer_key/);
  assert.match(revenue, /ORDER BY net_yuan_raw DESC/);
  assert.match(revenue, /source_workbook = 'CRM:纷享销客' AND source_sheet = 'PaymentObj'/);
  assert.match(revenue, /canonical\.source_kind = 'order' AND orders\.channel_id IS NULL THEN NULL/);
  assert.match(revenue, /order_refund_balance/);
  assert.match(revenue, /\.filter\(\(rowMonth\) => rowMonth <= ym\)/);
  assert.match(
    revenue,
    /SELECT channel_id\s+FROM dim_channel\s+WHERE is_enabled = 1\s+AND \? = 1\s+UNION\s+SELECT channel_id FROM gross/,
  );
  assert.match(source, /missingDatesWithinCoverage/);
});

test('database analysis SQL avoids MySQL-only constructs after the PostgreSQL migration', () => {
  assert.doesNotMatch(source, /DATE_FORMAT|DATE_ADD|DATE_SUB|GROUP_CONCAT/);
  assert.doesNotMatch(source, /<=>|`year_month`/);
  assert.doesNotMatch(source, /SUM\(\s*[A-Za-z0-9_.]+\s*(?:=|<=|>=|IS NOT NULL)/);
  assert.match(source, /SUM\(CASE WHEN deduct_points <= 10000 THEN 1 ELSE 0 END\)/);
  assert.doesNotMatch(source, /FROM sim_customer_revenue/);
});

test('revenue coverage fixtures do not treat monthly first-day placeholders as daily cutoffs', () => {
  const historicalMonthly = deriveRevenueCoverage({
    month: '2026-06',
    today: '2026-07-24',
    expectedDataDate: '2026-07-23',
    sourceKinds: ['company_monthly'],
    minDate: '2026-06-01',
    maxDate: '2026-06-01',
  });
  assert.deepEqual(historicalMonthly, {
    asOfDate: '2026-06-30',
    asOfDay: 30,
    isPartialMonth: false,
    calendarProgressPercent: 100,
    dataCoveragePercent: 100,
    dataLagDays: 0,
    dailyPaceAvailable: false,
    coverageKind: 'monthly_complete',
  });

  const currentMonthly = deriveRevenueCoverage({
    month: '2026-07',
    today: '2026-07-24',
    expectedDataDate: '2026-07-23',
    sourceKinds: ['company_monthly'],
    minDate: '2026-07-01',
    maxDate: '2026-07-01',
  });
  assert.equal(currentMonthly.asOfDate, null);
  assert.equal(currentMonthly.dataCoveragePercent, null);
  assert.equal(currentMonthly.dataLagDays, null);
  assert.equal(currentMonthly.dailyPaceAvailable, false);
  assert.equal(currentMonthly.coverageKind, 'monthly_cutoff_unknown');

  const currentDaily = deriveRevenueCoverage({
    month: '2026-07',
    today: '2026-07-24',
    expectedDataDate: '2026-07-23',
    sourceKinds: ['daily'],
    minDate: '2026-07-01',
    maxDate: '2026-07-12',
  });
  assert.equal(currentDaily.asOfDate, '2026-07-12');
  assert.equal(currentDaily.dataCoveragePercent, 38.7);
  assert.equal(currentDaily.dataLagDays, 11);
  assert.equal(currentDaily.dailyPaceAvailable, true);

  const currentDailyWithD0 = deriveRevenueCoverage({
    month: '2026-07',
    today: '2026-07-24',
    expectedDataDate: '2026-07-23',
    sourceKinds: ['daily'],
    minDate: '2026-07-01',
    maxDate: '2026-07-24',
  });
  assert.equal(currentDailyWithD0.asOfDate, '2026-07-23');
  assert.equal(currentDailyWithD0.dataLagDays, 0);

  const futureDaily = deriveRevenueCoverage({
    month: '2026-08',
    today: '2026-07-24',
    expectedDataDate: '2026-07-23',
    sourceKinds: ['daily'],
    minDate: '2026-08-01',
    maxDate: '2026-08-01',
  });
  assert.equal(futureDaily.asOfDate, null);
  assert.equal(futureDaily.dailyPaceAvailable, false);
  assert.equal(futureDaily.coverageKind, 'unknown');
});

test('order detail fixtures require authoritative order provenance or reconciled CRM payments', () => {
  const dailyWithIncidentalOrders = assessRevenueOrderDetail({
    sourceKinds: ['daily'],
    orderCount: 42,
    customerCount: 20,
    detailNetWan: 201.6,
    canonicalNetWan: 201.6,
  });
  assert.equal(dailyWithIncidentalOrders.available, false);

  const reconciledCrmMonth = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly'],
    crmMonthlyProvenanceVerified: true,
    orderCount: 15,
    customerCount: 10,
    detailNetWan: 155,
    crmOrderCount: 12,
    crmCustomerCount: 8,
    crmDetailNetWan: 150,
    canonicalNetWan: 150,
  });
  assert.equal(reconciledCrmMonth.available, true);
  assert.equal(reconciledCrmMonth.detailMode, 'crm_payment');
  assert.equal(reconciledCrmMonth.orderCount, 12);

  const unreconciledCrmMonth = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly'],
    crmMonthlyProvenanceVerified: true,
    crmOrderCount: 12,
    crmCustomerCount: 8,
    crmDetailNetWan: 145,
    canonicalNetWan: 150,
  });
  assert.equal(unreconciledCrmMonth.available, false);

  const canonicalOrders = assessRevenueOrderDetail({
    sourceKinds: ['order'],
    orderCount: 12,
    customerCount: 8,
    detailNetWan: 150,
    canonicalNetWan: 150,
  });
  assert.equal(canonicalOrders.available, true);
  assert.equal(canonicalOrders.detailMode, 'canonical_order');

  const canonicalOrdersWithOrderRefunds = assessRevenueOrderDetail({
    sourceKinds: ['order', 'refund_monthly'],
    grossSourceKinds: ['order'],
    refundSourceKinds: ['order'],
    orderCount: 12,
    customerCount: 8,
    identifiedOrderCount: 12,
    detailNetWan: 90,
    canonicalNetWan: 90,
  });
  assert.equal(canonicalOrdersWithOrderRefunds.available, true);
  assert.equal(canonicalOrdersWithOrderRefunds.detailMode, 'canonical_order');

  const unknownRefundProvenance = assessRevenueOrderDetail({
    sourceKinds: ['order', 'refund_monthly'],
    orderCount: 12,
    customerCount: 8,
    detailNetWan: 90,
    canonicalNetWan: 90,
  });
  assert.equal(unknownRefundProvenance.available, false);

  const unidentifiedCustomers = assessRevenueOrderDetail({
    sourceKinds: ['order'],
    orderCount: 10,
    customerCount: 0,
    identifiedOrderCount: 0,
    detailNetWan: 100,
    canonicalNetWan: 100,
  });
  assert.equal(unidentifiedCustomers.available, true);
  assert.equal(unidentifiedCustomers.customerConcentrationAvailable, false);
  assert.equal(unidentifiedCustomers.customerIdentityCoveragePercent, 0);
  assert.match(unidentifiedCustomers.customerConcentrationReason, /不能判断客户集中度/);

  const materiallyDifferentTotals = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly'],
    crmMonthlyProvenanceVerified: true,
    crmOrderCount: 10,
    crmCustomerCount: 10,
    crmIdentifiedOrderCount: 10,
    crmDetailNetWan: 100.101,
    canonicalNetWan: 100,
  });
  assert.equal(materiallyDifferentTotals.available, false);
  assert.equal(materiallyDifferentTotals.reconciliationDeltaWan, 0.101);

  const offsettingComponentMismatch = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly', 'refund_monthly'],
    grossSourceKinds: ['company_monthly'],
    refundSourceKinds: ['monthly'],
    crmMonthlyProvenanceVerified: true,
    crmOrderCount: 10,
    crmCustomerCount: 10,
    crmIdentifiedOrderCount: 10,
    crmDetailGrossWan: 100,
    crmDetailRefundWan: 0,
    crmDetailNetWan: 100,
    canonicalGrossWan: 110,
    canonicalRefundWan: 10,
    canonicalNetWan: 100,
  });
  assert.equal(offsettingComponentMismatch.available, false);
  assert.match(offsettingComponentMismatch.reason, /未通过分项对账/);

  const unattributableCostRefund = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly', 'refund_monthly'],
    grossSourceKinds: ['company_monthly'],
    refundSourceKinds: ['cost'],
    crmMonthlyProvenanceVerified: true,
    crmOrderCount: 10,
    crmCustomerCount: 10,
    crmIdentifiedOrderCount: 10,
    crmDetailGrossWan: 110,
    crmDetailRefundWan: 10,
    crmDetailNetWan: 100,
    canonicalGrossWan: 110,
    canonicalRefundWan: 10,
    canonicalNetWan: 100,
  });
  assert.equal(unattributableCostRefund.available, false);
  assert.match(unattributableCostRefund.reason, /不能归属到 CRM 客户/);

  const unverifiedMonthlyOrigin = assessRevenueOrderDetail({
    sourceKinds: ['company_monthly'],
    grossSourceKinds: ['company_monthly'],
    crmMonthlyProvenanceVerified: false,
    crmOrderCount: 10,
    crmCustomerCount: 10,
    crmIdentifiedOrderCount: 10,
    crmDetailNetWan: 100,
    canonicalNetWan: 100,
  });
  assert.equal(unverifiedMonthlyOrigin.available, false);
  assert.match(unverifiedMonthlyOrigin.reason, /未证明来自同一 CRM PaymentObj 批次/);
});

test('revenue channel facts retain target-only channels as zero-revenue gaps', () => {
  const rows = mergeRevenueChannelFacts(
    [{ channel_id: '1', channel: '线上', gross_wan: 80, refund_wan: 10, recovered_wan: 70 }],
    [
      { channel_id: '1', channel: '线上', target_wan: 100 },
      { channel_id: '2', channel: '代理', target_wan: 60 },
    ],
    [{ channel_id: '1', channel: '线上', cost_wan: 35 }],
  );
  assert.deepEqual(
    rows.map((row) => ({
      channel: row.channel,
      recovered: row.recovered_wan,
      target: row.target_wan,
      gap: row.target_gap_wan,
    })),
    [
      { channel: '线上', recovered: 70, target: 100, gap: 30 },
      { channel: '代理', recovered: 0, target: 60, gap: 60 },
    ],
  );
});

test('revenue decisions retain exact yuan amounts across display rounding boundaries', () => {
  const [channel] = mergeRevenueChannelFacts(
    [{
      channel_id: '1',
      channel: '线上',
      gross_yuan_raw: 999600,
      refund_yuan_raw: 0,
      recovered_yuan_raw: 999600,
      gross_wan: 100,
      refund_wan: 0,
      recovered_wan: 100,
    }],
    [{
      channel_id: '1',
      channel: '线上',
      target_yuan_raw: 1000000,
      target_wan: 100,
    }],
  );
  assert.equal(channel.recovered_exact_wan, 99.96);
  assert.ok(Math.abs(channel.target_gap_exact_wan - 0.04) < 1e-9);
  assert.equal(channel.target_gap_wan, 0.04);

  const status = buildRevenueDecisionStatus({
    month: '2026-06',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_complete',
    isPartialMonth: false,
    dataLagDays: 0,
    monthTotalWan: 100,
    monthTotalExactWan: 99.96,
    monthTargetWan: 100,
    monthTargetExactWan: 100,
    targetAllocation: {
      assignedChannelTargetWan: 100,
      assignedChannelTargetExactWan: 100,
    },
    channelTargets: [{
      channel_id: '1',
      channel: '线上',
      recoveredWan: 100,
      recoveredExactWan: 99.96,
      targetWan: 100,
      targetExactWan: 100,
      gapWan: 0.04,
      gapExactWan: 0.04,
    }],
    channels: [channel],
    orderSummary: { available: true, customerConcentrationAvailable: true },
    hasYearOverYear: true,
  });
  assert.equal(status.达标判断, '已结束未达标');
  assert.match(status.确定性结论, /累计净回款 99\.96 万元/);
  assert.match(status.确定性结论, /差额 0\.04 万元/);
});

test('a channel with no cost row makes ROI ranking provisional instead of disappearing', () => {
  const channels = mergeRevenueChannelFacts(
    [
      { channel_id: '1', channel: 'A', recovered_wan: 100 },
      { channel_id: '2', channel: 'B', recovered_wan: 100 },
    ],
    [],
    [{
      channel_id: '1',
      channel: 'A',
      cost_wan: 50,
      operations_missing_rows: 0,
      labor_missing_rows: 0,
    }],
  );
  const efficiency = buildRevenueChannelEfficiency(
    channels,
    { isPartialMonth: false, dataLagDays: 0, coverageKind: 'monthly_complete' },
    0,
  );
  assert.equal(efficiency.provisional, true);
  assert.equal(efficiency.weakest, 'A');
  assert.deepEqual(efficiency.uncostedChannels, ['B']);
  assert.match(efficiency.provisionalReasons.join('；'), /B 未维护完整成本/);
  assert.match(efficiency.weakestNote, /当前可计算 ROI 的渠道中/);
  assert.doesNotMatch(efficiency.weakestNote, /ROI 2 全渠道最低/);
});

test('a zero-net cost-only channel stays visible but cannot enter the ROI ranking', () => {
  const channels = mergeRevenueChannelFacts(
    [{ channel_id: '1', channel: 'A', recovered_wan: 100 }],
    [],
    [
      {
        channel_id: '1',
        channel: 'A',
        cost_wan: 50,
        operations_missing_rows: 0,
        labor_missing_rows: 0,
      },
      {
        channel_id: '2',
        channel: 'B',
        cost_wan: 20,
        operations_missing_rows: 0,
        labor_missing_rows: 0,
      },
    ],
  );
  const efficiency = buildRevenueChannelEfficiency(
    channels,
    { isPartialMonth: false, dataLagDays: 0, coverageKind: 'monthly_complete' },
    0,
  );
  assert.equal(channels.find((row) => row.channel === 'B').roi, null);
  assert.equal(channels.find((row) => row.channel === 'B').cost_ratio_percent, null);
  assert.equal(efficiency.provisional, true);
  assert.equal(efficiency.weakest, 'A');
  assert.deepEqual(efficiency.rankingDesc, [
    '1. A：ROI 2，费比 50%，回款 100万',
  ]);
  assert.deepEqual(efficiency.uncostedChannels, []);
  assert.match(efficiency.provisionalReasons.join('；'), /B 的成本非正或净回款为 0，ROI 与费比不可解释/);
});

test('a negative-net channel is excluded from efficiency ranking with a reversal risk', () => {
  const channels = mergeRevenueChannelFacts(
    [
      { channel_id: '1', channel: 'A', recovered_wan: 100 },
      {
        channel_id: '2',
        channel: '退款倒挂渠道',
        gross_wan: 10,
        refund_wan: 30,
        recovered_wan: -20,
      },
    ],
    [],
    [
      {
        channel_id: '1',
        channel: 'A',
        cost_wan: 50,
        operations_missing_rows: 0,
        labor_missing_rows: 0,
      },
      {
        channel_id: '2',
        channel: '退款倒挂渠道',
        cost_wan: 10,
        operations_missing_rows: 0,
        labor_missing_rows: 0,
      },
    ],
  );
  const negative = channels.find((row) => row.channel === '退款倒挂渠道');
  assert.equal(negative.roi, null);
  assert.equal(negative.cost_ratio_percent, null);
  assert.equal(negative.net_reversal_risk, true);

  const efficiency = buildRevenueChannelEfficiency(
    channels,
    { isPartialMonth: false, dataLagDays: 0, coverageKind: 'monthly_complete' },
    0,
  );
  assert.deepEqual(efficiency.rankingDesc, [
    '1. A：ROI 2，费比 50%，回款 100万',
  ]);
  assert.deepEqual(efficiency.negativeNetChannels, ['退款倒挂渠道']);
  assert.deepEqual(efficiency.uncostedChannels, []);
  assert.match(
    efficiency.provisionalReasons.join('；'),
    /退款倒挂渠道 净回款为负，存在退款\/冲正倒挂；ROI 与费比不可解释，不参加效率排序/,
  );
  assert.doesNotMatch(efficiency.rankingDesc.join('；'), /退款倒挂渠道|ROI -2/);

  const revenue = {
    month: '2026-06',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_complete',
    isPartialMonth: false,
    dataLagDays: 0,
    monthTotalWan: 80,
    monthTargetWan: 200,
    targetAllocation: { assignedChannelTargetWan: 200 },
    channelTargets: [
      { channel_id: '1', channel: 'A', recoveredWan: 100, targetWan: 100, gapWan: 0 },
      {
        channel_id: '2',
        channel: '退款倒挂渠道',
        recoveredWan: -20,
        targetWan: 100,
        gapWan: 120,
      },
    ],
    channels,
    channelEfficiency: efficiency,
    orderSummary: { available: true },
    hasYearOverYear: true,
  };
  const status = buildRevenueDecisionStatus(revenue);
  assert.match(status.确定性结论, /退款倒挂渠道净回款 -20\.0 万元.*退款\/冲正倒挂/);
  assert.match(status.首要渠道信号, /退款倒挂渠道净回款 -20\.0 万元/);
  assert.match(status.确定性数据缺口[0], /毛回款、退款、冲正原始流水与发生日/);
  const actions = buildRevenueRecommendedActions(revenue);
  assert.match(actions[0].text, /优先核对退款\/冲正倒挂/);
  assert.match(actions[0].text, /重新生成净回款后该渠道 ROI 与费比才可参与排序/);
});

test('revenue card gets slim forward evidence and deterministic actions without cross-module fields', () => {
  const enhanced = source.slice(
    source.indexOf('export async function buildRevenueAnalysisContext'),
    source.indexOf('/**\n * 渠道盈利质量'),
  );
  assert.match(enhanced, /forwardEvidence/);
  assert.match(enhanced, /recommendedActions/);
  assert.match(enhanced, /upcomingCues/);
  assert.match(enhanced, /policyEvidence/);
  assert.doesNotMatch(enhanced, /renewal|productQuality|computeChurnSignal|replyRate/);
});

test('stale or missing daily coverage cannot expose a second actionable required-daily figure', () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan: index === 10 ? 0 : 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 431.2, {
    missingDates: ['2026-07-11'],
    dataLagDays: 11,
    asOfDate: '2026-07-12',
    expectedDataDate: '2026-07-23',
  });
  assert.equal(forecast.forecastEligible, false);
  assert.equal(forecast.requiredDailyToHitTargetWan, null);
  assert.equal(forecast.recentDaysAvgWan, null);
  assert.equal(forecast.momentum, '不可判');
  assert.equal(forecast.projectionRangeWan, null);
  assert.equal(forecast.coverageThroughDate, '2026-07-12');
  assert.equal(forecast.observedDateCount, 11);
  assert.equal(forecast.missingDateCount, 1);
});

test('revenue decision status combines data blockers with the channel gap and provisional ROI signal', () => {
  const status = buildRevenueDecisionStatus({
    dataLagDays: 11,
    monthTargetWan: 431.2,
    conservativeRequired: {
      情景: '零补录压力情景',
      剩余自然日: 7,
      所需日均万元: 32.8,
      按零计入范围: [
        '2026-07-13 至 2026-07-23 的滞后区间回款',
        '2026-07-11 的缺失日回款',
        '2026-07-24 今日未结回款',
      ],
    },
    dailyForecast: { missingDatesWithinCoverage: ['2026-07-11'], onPace: null },
    channelTargets: [{ channel: '线上', gapWan: 89.3 }],
    channelEfficiency: { weakest: '线上', provisional: true },
    channels: [{ channel: '线上', roi: 2.34, cost_ratio_percent: 42.8 }],
  });
  assert.equal(status.达标判断, '暂不可判');
  assert.match(status.确定性结论, /滞后 11 天/);
  assert.match(status.确定性结论, /2026-07-11/);
  assert.match(status.确定性结论, /从明日起 7 个完整自然日需日均 32\.8 万元/);
  assert.match(status.确定性结论, /零补录压力情景/);
  assert.match(status.确定性结论, /2026-07-13 至 2026-07-23/);
  assert.match(status.确定性结论, /2026-07-11 的缺失日回款/);
  assert.match(status.确定性结论, /月目标不变、无新增退款或冲正/);
  assert.match(status.确定性结论, /线上暂为最大目标缺口 89\.3 万元，阶段性 ROI 2\.34 最低/);
  assert.match(status.确定性结论, /补录并完成归属后复核/);
  assert.match(status.确定性数据缺口[0], /近期日均、动量和月底预测均不可判/);
});

test('revenue actions use one analysis-unlock action and one conditional business action', () => {
  const actions = buildRevenueRecommendedActions({
    dataLagDays: 11,
    asOfDate: '2026-07-12',
    expectedDataDate: '2026-07-23',
    conservativeRequired: { 剩余自然日: 7, 所需日均万元: 32.8 },
    dailyForecast: { missingDatesWithinCoverage: ['2026-07-11'], recentDaysAvgWan: null },
    unassignedRevenue: { amountWan: 8.5 },
    channelTargets: [{
      channel: '线上',
      recoveredWan: 73.1,
      targetWan: 162.4,
      gapWan: 89.3,
    }],
    channelEfficiency: { weakest: '线上', provisional: true },
    channels: [{ channel: '线上', roi: 2.34, cost_ratio_percent: 42.8 }],
  });
  assert.equal(actions.length, 2);
  assert.match(actions[0].text, /完成本月回款分析解锁/);
  assert.match(actions[0].text, /2026-07-13 至 2026-07-23/);
  assert.match(actions[0].text, /2026-07-11/);
  assert.match(actions[0].text, /8\.5 万元未归类回款/);
  assert.match(actions[1].text, /若“线上”仍为最大目标缺口，再核验其回款缺口与效率双信号/);
  assert.match(actions[1].text, /待回款清单（客户、金额、预计回款日、责任人）/);
  assert.doesNotMatch(actions[1].text, /缺口小于/);
});

test('revenue forward countdown uses the analysis date instead of the category snapshot date', () => {
  const enhanced = source.slice(
    source.indexOf('export async function buildRevenueAnalysisContext'),
    source.indexOf('/**\n * 渠道盈利质量'),
  );
  assert.match(enhanced, /revenue\.analysisDate \|\| revenue\.expectedDataDate/);
  assert.doesNotMatch(enhanced, /categoryMix\?\.snapshotDate \|\| revenue\.expectedDataDate/);
  assert.match(enhanced, /const evidenceDate = revenue\.month < analysisMonth/);
  assert.match(enhanced, /activePolicies\(\s*evidenceDate \? new Date/);
});

test('fresh D-1 pace and the deterministic worst-case use the same actionable full days', () => {
  const rows = Array.from({ length: 23 }, (_, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan: 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 305, {
    analysisDate: '2026-07-24',
    dataLagDays: 0,
  });
  assert.equal(forecast.actionableFullDays, 7);
  assert.equal(forecast.requiredDailyToHitTargetWan, 10.71);
  assert.equal(forecast.recentDaysAvgWan, 10);
  assert.equal(forecast.onPace, false);
  assert.deepEqual(forecast.projectionRangeWan, [300, 300]);
});

test('daily momentum needs two independent three-day windows', () => {
  const threeDays = [10, 20, 30].map((wan, index) => ({
    date: `2026-07-0${index + 1}`,
    wan,
  }));
  assert.equal(computeDailyForecast(threeDays, '2026-07', 300, {
    analysisDate: '2026-07-24',
  }), null);

  const zeroBaseline = [0, 0, 0, 10, 10, 10].map((wan, index) => ({
    date: `2026-07-0${index + 1}`,
    wan,
  }));
  const forecast = computeDailyForecast(zeroBaseline, '2026-07', 300, {
    analysisDate: '2026-07-24',
  });
  assert.equal(forecast.forecastEligible, false);
  assert.equal(forecast.momentum, '不可判');
  assert.equal(forecast.momentumPercent, null);
  assert.equal(forecast.projectionRangeWan, null);
  assert.match(forecast.method, /净回款均值非正/);
});

test('daily momentum compares adjacent three-day windows instead of all earlier days', () => {
  const values = [
    ...Array.from({ length: 14 }, () => 100),
    50, 50, 50,
    60, 60, 60,
  ];
  const rows = values.map((wan, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 3000, {
    analysisDate: '2026-07-24',
  });
  assert.equal(forecast.momentum, '加速');
  assert.equal(forecast.momentumPercent, 20);
});

test('daily forecast fails closed when the daily series does not reconcile to the monthly total', () => {
  const rows = Array.from({ length: 23 }, (_, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan: 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 300, {
    analysisDate: '2026-07-24',
    canonicalMonthTotalWan: 180,
  });
  assert.equal(forecast.reconciliationDeltaWan, 50);
  assert.equal(forecast.forecastEligible, false);
  assert.equal(forecast.requiredDailyToHitTargetWan, null);
  assert.equal(forecast.projectionRangeWan, null);
  assert.match(forecast.method, /仅退款渠道或日级分摊缺口/);
});

test('trend comparisons require the exact prior month and exact prior-year month', () => {
  const sparse = computeRevenueTrendComparisons([
    { ym: '2025-12', recovered_wan: 100 },
    { ym: '2026-05', recovered_wan: 200 },
    { ym: '2026-07', recovered_wan: 300 },
  ], '2026-07', 300);
  assert.equal(sparse.previousMonthAvailable, false);
  assert.equal(sparse.momPercent, null);
  assert.equal(sparse.hasYearOverYear, false);

  const comparable = computeRevenueTrendComparisons([
    { ym: '2025-07', recovered_wan: 180 },
    { ym: '2026-06', recovered_wan: -10 },
  ], '2026-07', 10);
  assert.equal(comparable.previousMonthAvailable, true);
  assert.equal(comparable.hasYearOverYear, true);
  assert.equal(comparable.momPercent, null);
  assert.equal(comparable.momAbsoluteChangeWan, 20);
  assert.equal(comparable.priorYearWan, 180);
  assert.equal(comparable.yoyPercent, -94.4);
  assert.equal(comparable.yoyAbsoluteChangeWan, -170);

  const smallExactBase = computeRevenueTrendComparisons([
    { ym: '2025-07', recovered_wan: 0, recovered_exact_wan: 0.04 },
    { ym: '2026-06', recovered_wan: 0, recovered_exact_wan: 0.04 },
  ], '2026-07', 0.08);
  assert.equal(smallExactBase.momPercent, 100);
  assert.equal(smallExactBase.yoyPercent, 100);
  assert.equal(smallExactBase.priorYearWan, 0.04);
});

test('D0 rows are excluded from pace even when their amount is not suspiciously low', () => {
  const rows = Array.from({ length: 24 }, (_, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan: index === 23 ? 8 : 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 310, {
    analysisDate: '2026-07-24',
    expectedDataDate: '2026-07-23',
    dataLagDays: 0,
  });
  assert.equal(forecast.coverageThroughDate, '2026-07-23');
  assert.equal(forecast.completeDays, 23);
  assert.equal(forecast.recentDaysAvgWan, 10);
  assert.equal(forecast.momentum, '平稳');
  assert.equal(forecast.excludedIncompleteAsOfDay, null);
});

test('a suspiciously low last day blocks pace instead of being silently discarded', () => {
  const rows = Array.from({ length: 23 }, (_, index) => ({
    date: `2026-07-${String(index + 1).padStart(2, '0')}`,
    wan: index === 22 ? 1 : 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-07', 305, {
    analysisDate: '2026-07-24',
    dataLagDays: 0,
  });
  assert.equal(forecast.excludedIncompleteAsOfDay, '2026-07-23');
  assert.equal(forecast.forecastEligible, false);
  assert.equal(forecast.recentDaysAvgWan, null);
  assert.equal(forecast.onPace, null);
  assert.match(forecast.method, /无法区分真实低回款与未完成入库/);
});

test('a genuinely low final day cannot reopen a closed historical month', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    date: `2026-06-${String(index + 1).padStart(2, '0')}`,
    wan: index === 29 ? 1 : 10,
  }));
  const forecast = computeDailyForecast(rows, '2026-06', 400, {
    analysisDate: '2026-07-24',
    expectedDataDate: '2026-07-23',
    dataLagDays: 0,
  });
  assert.equal(forecast.excludedIncompleteAsOfDay, null);
  assert.equal(forecast.monthFinished, true);
  const status = buildRevenueDecisionStatus({
    month: '2026-06',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    isPartialMonth: false,
    dataLagDays: 0,
    monthTotalWan: 291,
    monthTargetWan: 400,
    dailyForecast: forecast,
    channels: [],
    channelTargets: [],
  });
  assert.equal(status.达标判断, '已结束未达标');
  assert.doesNotMatch(status.确定性结论, /是否完整入库未知/);
});

test('revenue decision state machine handles achieved, closed, and unknown-cutoff months', () => {
  const achieved = buildRevenueDecisionStatus({
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    isPartialMonth: true,
    dataLagDays: 11,
    monthTotalWan: 450,
    monthTargetWan: 431.2,
    dailyForecast: { missingDatesWithinCoverage: [] },
    channels: [],
    channelTargets: [],
  });
  assert.equal(achieved.达标判断, '已达标');
  assert.match(achieved.确定性结论, /目标已完成/);
  assert.doesNotMatch(achieved.确定性结论, /需日均 0/);

  const closedMiss = buildRevenueDecisionStatus({
    month: '2026-06',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_complete',
    isPartialMonth: false,
    dataLagDays: 0,
    monthTotalWan: 350,
    monthTargetWan: 400,
    channels: [],
    channelTargets: [],
  });
  assert.equal(closedMiss.达标判断, '已结束未达标');
  assert.match(closedMiss.确定性结论, /2026-06已结束未达标/);
  assert.match(closedMiss.确定性结论, /差额 50\.0 万元/);

  const cutoffUnknown = buildRevenueDecisionStatus({
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_cutoff_unknown',
    isPartialMonth: true,
    dataLagDays: null,
    monthTotalWan: 201.6,
    monthTargetWan: 431.2,
    channels: [],
    channelTargets: [],
  });
  assert.equal(cutoffUnknown.达标判断, '暂不可判');
  assert.match(cutoffUnknown.确定性结论, /月度汇总累计截止日未知/);
  assert.match(cutoffUnknown.确定性数据缺口[0], /未登记权威累计截止日/);
});

test('refund-only months retain the authoritative negative net amount', () => {
  const status = buildRevenueDecisionStatus({
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['refund_monthly'],
    coverageKind: 'monthly_cutoff_unknown',
    isPartialMonth: true,
    monthTotalWan: -50,
    monthTargetWan: 100,
    channels: [{ channel: '线上', recovered_wan: -50 }],
    channelTargets: [],
  });
  assert.equal(status.达标判断, '暂不可判');
  assert.match(status.确定性结论, /月度汇总累计截止日未知/);
  assert.doesNotMatch(status.确定性数据缺口.join(' '), /没有权威回款事实/);
});

test('future months never become achieved and only produce plan-preparation actions', () => {
  const future = {
    month: '2026-08',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    monthTotalWan: 450,
    monthTargetWan: null,
    channels: [],
    channelTargets: [],
  };
  const status = buildRevenueDecisionStatus(future);
  assert.equal(status.达标判断, '暂不可判');
  assert.match(status.确定性结论, /2026-08尚未开始/);
  assert.doesNotMatch(status.确定性结论, /目标已完成/);

  const actions = buildRevenueRecommendedActions(future);
  assert.equal(actions.length, 1);
  assert.match(actions[0].text, /2026-08 回款计划准备/);
  assert.match(actions[0].text, /维护 2026-08 部门级月目标/);
  assert.match(actions[0].text, /按经营渠道拆分 2026-08 月目标/);
  assert.doesNotMatch(actions[0].text, /接入.*权威净回款事实|待回款清单/);
});

test('missing total or channel targets create explicit data gates and repair actions', () => {
  const missing = {
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    dataLagDays: 0,
    monthTotalWan: 200,
    monthTargetWan: null,
    dailyForecast: { missingDatesWithinCoverage: [], onPace: null },
    targetAllocation: { assignedChannelTargetWan: 0 },
    channelTargets: [],
    channels: [],
  };
  const targetState = assessRevenueTargetCoverage(missing);
  assert.equal(targetState.targetAvailable, false);
  assert.equal(targetState.channelTargetsMissing, true);

  const status = buildRevenueDecisionStatus(missing);
  assert.match(status.确定性结论, /月目标不可用/);
  assert.match(status.确定性数据缺口.join(' '), /月目标缺失/);
  assert.match(status.确定性数据缺口.join(' '), /未维护渠道目标/);

  const actions = buildRevenueRecommendedActions(missing);
  assert.match(actions[0].text, /维护 2026-07 部门级月目标/);
  assert.match(actions[0].text, /补齐 2026-07 渠道目标拆分/);
});

test('channel-target allocation mismatch blocks full-channel gap ranking', () => {
  const revenue = {
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    dataLagDays: 0,
    monthTotalWan: 200,
    monthTargetWan: 400,
    dailyForecast: { missingDatesWithinCoverage: [], onPace: null },
    targetAllocation: { assignedChannelTargetWan: 300 },
    channelTargets: [{
      channel: '线上',
      recoveredWan: 100,
      targetWan: 300,
      gapWan: 200,
    }],
    channels: [],
  };
  const status = buildRevenueDecisionStatus(revenue);
  assert.equal(status.首要渠道信号, null);
  assert.match(status.确定性数据缺口.join(' '), /渠道目标合计 300\.0 万元与月目标 400\.0 万元不一致/);
  const actions = buildRevenueRecommendedActions(revenue);
  assert.match(actions[0].text, /校准渠道目标合计 300\.0 万元与月目标 400\.0 万元/);
  assert.match(actions[1].text, /若“线上”仍为最大目标缺口/);
});

test('sub-tenth-wan target allocation mismatches are not rounded away', () => {
  const coverage = assessRevenueTargetCoverage({
    monthTargetWan: 100,
    monthTargetExactWan: 100,
    targetAllocation: {
      assignedChannelTargetWan: 100,
      assignedChannelTargetExactWan: 99.96,
    },
    channelTargets: [{
      channel_id: '1',
      channel: '线上',
      targetWan: 100,
      targetExactWan: 99.96,
    }],
    channels: [{
      channel_id: '1',
      channel: '线上',
      recovered_wan: 99.96,
    }],
  });
  assert.equal(coverage.channelTargetMismatch, true);
  assert.equal(coverage.channelTargetIncomplete, true);
});

test('every operating channel needs a target even when allocated totals happen to match', () => {
  const revenue = {
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_cutoff_unknown',
    monthTotalWan: 100,
    monthTargetWan: 100,
    targetAllocation: { assignedChannelTargetWan: 100 },
    channelTargets: [{
      channel: 'A',
      recoveredWan: 60,
      targetWan: 100,
      gapWan: 40,
    }],
    channels: [
      { channel: 'A', recovered_wan: 60, target_wan: 100 },
      { channel: 'B', recovered_wan: 40, target_wan: null },
    ],
  };
  const coverage = assessRevenueTargetCoverage(revenue);
  assert.deepEqual(coverage.untargetedChannels, ['B']);
  assert.equal(coverage.channelTargetIncomplete, true);
  const status = buildRevenueDecisionStatus(revenue);
  assert.equal(status.首要渠道信号, null);
  assert.match(status.确定性数据缺口.join(' '), /B 已启用或有经营事实但未维护渠道目标/);
  const actions = buildRevenueRecommendedActions(revenue);
  assert.match(actions[0].text, /补齐 B 的渠道目标/);
});

test('target coverage uses channel IDs and includes enabled zero-activity channels', () => {
  const coverage = assessRevenueTargetCoverage({
    monthTargetWan: 100,
    targetAllocation: { assignedChannelTargetWan: 100 },
    channelTargets: [{
      channel_id: '1',
      channel: '同名渠道',
      targetWan: 100,
    }],
    channels: [
      {
        channel_id: '1',
        channel: '同名渠道',
        is_enabled: true,
        recovered_wan: 100,
        cost_wan: null,
      },
      {
        channel_id: '2',
        channel: '同名渠道',
        is_enabled: true,
        recovered_wan: 0,
        gross_wan: 0,
        refund_wan: 0,
        cost_wan: null,
      },
    ],
  });
  assert.deepEqual(coverage.untargetedChannelIds, ['2']);
  assert.deepEqual(coverage.untargetedChannels, ['同名渠道']);
  assert.equal(coverage.channelTargetIncomplete, true);
});

test('low current tail-day repair action uses source reconciliation, not a nonexistent completeness flag', () => {
  const actions = buildRevenueRecommendedActions({
    month: '2026-07',
    analysisDate: '2026-07-24',
    sourceKinds: ['daily'],
    coverageKind: 'daily',
    dataLagDays: 0,
    asOfDate: '2026-07-23',
    expectedDataDate: '2026-07-23',
    monthTargetWan: 400,
    dailyForecast: {
      missingDatesWithinCoverage: [],
      excludedIncompleteAsOfDay: '2026-07-23',
    },
    targetAllocation: { assignedChannelTargetWan: 400 },
    channelTargets: [{ channel: '线上', targetWan: 400, gapWan: 200 }],
    channels: [],
  });
  assert.match(actions[0].text, /核对 2026-07-23 的上游源表金额、退款分摊与同步批次/);
  assert.match(actions[0].text, /金额与上游对账一致，或已完成补录并重算/);
  assert.doesNotMatch(actions[0].text, /完整入库.*标记|具有“完整入库”状态/);
});

test('closed-month actions produce a retrospective variance table, not a current receivables list', () => {
  const actions = buildRevenueRecommendedActions({
    month: '2026-06',
    analysisDate: '2026-07-24',
    sourceKinds: ['company_monthly'],
    coverageKind: 'monthly_complete',
    dataLagDays: 0,
    monthTargetWan: 100,
    targetAllocation: { assignedChannelTargetWan: 100 },
    channelTargets: [{
      channel: '线上',
      recoveredWan: 80,
      targetWan: 100,
      gapWan: 20,
    }],
    channelEfficiency: { weakest: '线上', provisional: false },
    channels: [{
      channel: '线上',
      roi: 2,
      cost_ratio_percent: 50,
    }],
  });
  assert.match(actions[0].text, /历史差额归因表/);
  assert.doesNotMatch(actions[0].text, /待回款清单|预计回款日/);
});

test('revenue actions do not invent a double signal or null fee ratio', () => {
  const actions = buildRevenueRecommendedActions({
    month: '2026-07',
    analysisDate: '2026-07-24',
    coverageKind: 'daily',
    dataLagDays: 0,
    monthTargetWan: 100,
    dailyForecast: {
      missingDatesWithinCoverage: [],
      forecastEligible: true,
      recentDaysAvgWan: 10,
      requiredDailyToHitTargetWan: 11,
      actionableFullDays: 7,
    },
    unassignedRevenue: { amountWan: 0 },
    channelTargets: [{
      channel: '线上',
      recoveredWan: 70,
      targetWan: 100,
      gapWan: 30,
    }],
    channelEfficiency: { weakest: '代理', provisional: false },
    channels: [
      { channel: '线上', roi: 2.5, cost_ratio_percent: 40 },
      { channel: '代理', roi: 2.1, cost_ratio_percent: null },
    ],
  });
  assert.equal(actions.length, 1);
  assert.match(actions[0].text, /“线上”的回款缺口信号/);
  assert.doesNotMatch(actions[0].text, /效率双信号|null%/);
});

test('does not encode July as a proven post-618 decline', () => {
  assert.doesNotMatch(source, /618 后自然回落（淡季）/);
  assert.match(source, /不能由日历直接推断/);
});
