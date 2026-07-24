import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('./aiAnalysisContext.js', import.meta.url), 'utf8');
const {
  assessRevenueOrderDetail,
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

test('does not encode July as a proven post-618 decline', () => {
  assert.doesNotMatch(source, /618 后自然回落（淡季）/);
  assert.match(source, /不能由日历直接推断/);
});
