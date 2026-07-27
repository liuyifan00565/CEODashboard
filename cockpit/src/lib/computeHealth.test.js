import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPUTE_HEALTH_CONFIG,
  HEALTH_REASONS,
  buildComputeHealth,
  buildFestivalCoefficients,
  buildMedianDailyByVersion,
  getFestivalCoefficient,
  getVersionGroup,
  isNoiseAccount,
  resolveBand,
  resolveExpectedDaily,
  scoreTrialConversion,
  scoreCustomerHealth,
} from './computeHealth.js';

const NOW = new Date('2026-07-27T00:00:00+08:00');
const JULY_COEFFICIENT = COMPUTE_HEALTH_CONFIG.festivalCoefficients[7];

function makeContext(overrides = {}) {
  return {
    now: NOW,
    festivalCoefficient: JULY_COEFFICIENT,
    medianDailyByVersion: {},
    ...overrides,
  };
}

function daysAgo(days) {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

test('节日系数默认关闭：所有月份都是 1，不给期望乘无依据的系数', () => {
  // 曾按 618/双11 直觉配过大促系数，但落库日表反向否定了它
  // （2026-06 日均 387 万 < 2026-07 日均 571 万），数据不足以标定就先不配。
  Object.values(COMPUTE_HEALTH_CONFIG.festivalCoefficients).forEach((value) => {
    assert.equal(value, 1);
  });
  assert.equal(getFestivalCoefficient(new Date('2026-06-15T00:00:00+08:00')), 1);
  assert.equal(getFestivalCoefficient(new Date('2026-07-15T00:00:00+08:00')), 1);
});

test('节日系数机制仍可用：填回大促表会自动配平平峰月，全年和恒为 12', () => {
  const enabled = buildFestivalCoefficients({ 6: 1.6, 11: 1.6, 5: 1.2, 10: 1.2, 12: 1.2 });
  assert.equal(enabled[6], 1.6);
  assert.ok(enabled[7] < 1, '平峰月由反解得出，必然小于 1');

  [COMPUTE_HEALTH_CONFIG.festivalCoefficients, enabled].forEach((table) => {
    const yearTotal = Object.values(table).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(yearTotal - 12) < 1e-9, `全年系数和应为 12，实际 ${yearTotal}`);
  });
});

test('分群：免费版个人版不打分，试用版单列，其余为正式版', () => {
  assert.equal(getVersionGroup('免费版'), 'excluded');
  assert.equal(getVersionGroup('个人版'), 'excluded');
  assert.equal(getVersionGroup('试用版'), 'trial');
  assert.equal(getVersionGroup('启航版'), 'formal');
});

test('测试账号与已退客户识别为噪音', () => {
  assert.equal(isNoiseAccount('VOC测试'), true);
  assert.equal(isNoiseAccount('已退玺承福客ai-某某'), true);
  assert.equal(isNoiseAccount('codex配置'), true);
  assert.equal(isNoiseAccount('深圳某某科技有限公司'), false);
});

test('期望日均三级取值：客户自付优先于版本额度，再退到同版中位数', () => {
  const paid = resolveExpectedDaily(
    { accountType: '启航版', recharge: { total365: 3650000 } },
    makeContext()
  );
  assert.equal(paid.source, '客户自付');
  assert.equal(Math.round(paid.value), Math.round(3650000 / 365 * JULY_COEFFICIENT));

  const quota = resolveExpectedDaily({ accountType: '启航版' }, makeContext());
  assert.equal(quota.source, '版本额度');
  assert.equal(Math.round(quota.value), Math.round(1800000 / 365 * JULY_COEFFICIENT));

  const median = resolveExpectedDaily(
    { accountType: '定制尊享版' },
    makeContext({ medianDailyByVersion: { 定制尊享版: 2000 } })
  );
  assert.equal(median.source, '同版中位数');
  assert.equal(median.value, 2000 * JULY_COEFFICIENT);
});

test('额度表只收录证据充分的版本，来源不明的额度不如没有', () => {
  // 企业版原记 200,000、旗舰版 500,000，但两者未动用账户的余额众数都是 10,000
  // （试用赠额量级），原值高估 20-50 倍，已从表中剔除。
  assert.equal(COMPUTE_HEALTH_CONFIG.versionQuotas.企业版, undefined);
  assert.equal(COMPUTE_HEALTH_CONFIG.versionQuotas.旗舰版, undefined);
  // 启航版 68 个未动用账户中 17 个余额在 178-180 万，证据充分，保留。
  assert.equal(COMPUTE_HEALTH_CONFIG.versionQuotas.启航版, 1800000);

  // 无可信额度的版本退到同版本活跃中位数，而不是套一个来源不明的数。
  const fallback = resolveExpectedDaily(
    { accountType: '企业版' },
    makeContext({ medianDailyByVersion: { 企业版: 194 } })
  );
  assert.equal(fallback.source, '同版中位数');
  assert.equal(fallback.value, 194 * JULY_COEFFICIENT);
});

test('版本额度是下限不是替代品：少充值的老客户不会被定出极低期望', () => {
  // 启航版客户一年只补了 10 万点（余额还厚），单看充值会把期望定成 274 点/天，
  // 达成率能算出上千倍的荒谬值。取版本额度兜底后回到该版本应有的水平。
  const thin = resolveExpectedDaily(
    { accountType: '启航版', recharge: { total365: 100000 } },
    makeContext()
  );
  assert.equal(Math.round(thin.value), Math.round(1800000 / 365 * JULY_COEFFICIENT));
  assert.equal(thin.source, '版本额度');

  // 充值超过版本额度的客户仍按自己实际买的算。
  const heavy = resolveExpectedDaily(
    { accountType: '启航版', recharge: { total365: 7300000 } },
    makeContext()
  );
  assert.equal(Math.round(heavy.value), Math.round(7300000 / 365 * JULY_COEFFICIENT));
  assert.equal(heavy.source, '客户自付');
});

test('版本等级不直接加分，只通过期望基准影响达成率', () => {
  const context = makeContext();
  const shared = { usage7d: 500 * 7, balance: 1000000, averageReplyRate: 70, lastUsedDate: daysAgo(1) };
  const enterprise = scoreCustomerHealth({ ...shared, accountType: '企业版', recharge: { total365: 200000 } }, context);
  const genesis = scoreCustomerHealth({ ...shared, accountType: '创世版', recharge: { total365: 13000000 } }, context);

  // 同样日均 500 点：企业版期望低所以达成，创世版期望高所以远远不够。
  assert.ok(enterprise.expectedDaily < genesis.expectedDaily);
  assert.ok(enterprise.score > genesis.score);
  assert.equal(enterprise.reason, HEALTH_REASONS.healthy);
  assert.equal(genesis.reason, HEALTH_REASONS.underUsed);
});

test('零消耗客户同时让出回复率与余额续航两个维度', () => {
  const result = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, balance: 1800000, averageReplyRate: 0, lastUsedDate: daysAgo(10) },
    makeContext()
  );
  const byKey = Object.fromEntries(result.dimensions.map((d) => [d.key, d.value]));
  assert.equal(byKey.reply, null, '零消耗时回复率是无数据不是效果差');
  // 「余额能撑很久」在零消耗客户身上是不用造成的假象，不能当健康算。
  assert.equal(byKey.balance, null);
  assert.ok(result.score >= 0 && result.score <= 100);
});

test('从未启用且无充值的客户得 0 分，不靠余额续航白拿分', () => {
  const result = scoreCustomerHealth(
    { accountType: '创世版', usage7d: 0, balance: 13000000, averageReplyRate: 85, lastUsedDate: null },
    makeContext({ medianDailyByVersion: { 创世版: 26000 } })
  );
  // 用量 0、从未使用、无充值；余额与回复率让出权重 → 三个 0 分维度，总分必须是 0。
  assert.equal(result.score, 0);
});

test('用量趋势进入打分：腰斩的客户分数必须掉下来', () => {
  const context = makeContext();
  const base = {
    accountType: '创世版',
    balance: 13000000,
    averageReplyRate: 78,
    lastUsedDate: daysAgo(1),
    recharge: { total365: 32000000, count: 3, lastRechargedAt: daysAgo(32) },
  };
  // 两者近 7 天用量相同、达成率都超 100%，唯一差别是近 30 天的对比基数。
  const steady = scoreCustomerHealth({ ...base, usage7d: 7 * 97500, usage30d: 30 * 95000 }, context);
  const collapsing = scoreCustomerHealth({ ...base, usage7d: 7 * 97500, usage30d: 30 * 260000 }, context);

  const trendOf = (result) => result.dimensions.find((d) => d.key === 'trend').value;
  assert.equal(trendOf(steady), 1);
  assert.ok(trendOf(collapsing) < 0.2, `腰斩客户的趋势得分应接近 0，实际 ${trendOf(collapsing)}`);
  assert.equal(collapsing.reason, HEALTH_REASONS.collapsing);
  assert.ok(steady.score - collapsing.score >= 12, `趋势权重应实际拉开差距，实际差 ${steady.score - collapsing.score}`);
});

test('近30天也无消耗时趋势无从比较，让出权重给沉睡维度表达', () => {
  const result = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, usage30d: 0, balance: 1800000, lastUsedDate: daysAgo(40) },
    makeContext()
  );
  assert.equal(result.dimensions.find((d) => d.key === 'trend').value, null);
});

test('归因优先级：刚充值未启用高于深度沉睡', () => {
  const context = makeContext();
  const paidNotStarted = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 0,
    balance: 1800000,
    lastUsedDate: null,
    recharge: { total365: 1800000, count: 1, lastRechargedAt: daysAgo(5) },
  }, context);
  assert.equal(paidNotStarted.reason, HEALTH_REASONS.paidNotStarted);
  assert.equal(paidNotStarted.owner, '销售');

  const deepDormant = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 0,
    balance: 60000,
    lastUsedDate: daysAgo(120),
    recharge: { total365: 0, count: 1, lastRechargedAt: daysAgo(400) },
  }, context);
  assert.equal(deepDormant.reason, HEALTH_REASONS.deepDormant);
  assert.equal(deepDormant.owner, '运营');

  // 两者都是低分，但归因和处置人完全不同——这是分数之外必须给出的信息。
  assert.ok(paidNotStarted.score < 50 && deepDormant.score < 50);
  assert.ok(paidNotStarted.score > deepDormant.score, '有付费行为的客户分数应高于纯僵尸');
});

test('从未使用过的客户单独归因，指向交付而非运营', () => {
  const result = scoreCustomerHealth(
    { accountType: '旗舰版', usage7d: 0, balance: 500000, lastUsedDate: null },
    makeContext()
  );
  assert.equal(result.neverUsed, true);
  assert.equal(result.dormantDays, null);
  assert.equal(result.reason, HEALTH_REASONS.neverUsed);
  assert.equal(result.owner, '售中');
});

test('断崖下滑：近7日均不足近30日均一半', () => {
  const result = scoreCustomerHealth({
    accountType: '卓越版',
    usage7d: 7000,          // 日均 1000
    usage30d: 30 * 6000,    // 日均 6000
    balance: 5000000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
    recharge: { total365: 5000000, count: 2, lastRechargedAt: daysAgo(30) },
  }, makeContext());
  assert.equal(result.reason, HEALTH_REASONS.collapsing);
});

test('分数分档边界', () => {
  assert.equal(resolveBand(88).key, 'healthy');
  assert.equal(resolveBand(75).key, 'healthy');
  assert.equal(resolveBand(74).key, 'fair');
  assert.equal(resolveBand(50).key, 'fair');
  assert.equal(resolveBand(49).key, 'warn');
  assert.equal(resolveBand(25).key, 'warn');
  assert.equal(resolveBand(24).key, 'critical');
  assert.equal(resolveBand(0).key, 'critical');
});

test('同版本活跃中位数只统计有消耗客户', () => {
  const medians = buildMedianDailyByVersion([
    { accountType: '启航版', usage7d: 0 },
    { accountType: '启航版', usage7d: 700 },     // 日均 100
    { accountType: '启航版', usage7d: 2100 },    // 日均 300
    { accountType: '启航版', usage7d: 3500 },    // 日均 500
  ]);
  assert.equal(medians['启航版'], 300);
});

test('整批汇总：只有正式版进健康分，试用免费版单独计数', () => {
  const rows = [
    { owner: '甲公司', accountType: '启航版', usage7d: 7 * 4000, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), recharge: { total365: 1800000, count: 2, lastRechargedAt: daysAgo(40) } },
    { owner: '乙公司', accountType: '卓越版', usage7d: 0, balance: 5000000, lastUsedDate: daysAgo(120) },
    { owner: '丙公司', accountType: '试用版', usage7d: 0, balance: 10000, lastUsedDate: null },
    { owner: '丁公司', accountType: '免费版', usage7d: 0, balance: 2000, lastUsedDate: null },
    { owner: 'VOC测试', accountType: '创世版', usage7d: 0, balance: 13000000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.formalCount, 2, '正式版只有甲乙两家');
  assert.equal(result.trialCount, 1);
  assert.equal(result.excludedCount, 1);
  assert.equal(result.noiseCount, 1, '测试账号应被剔除且不计入任何分群');
  assert.equal(result.rows.length, 2);

  const bandCounts = Object.fromEntries(result.byBand.map((band) => [band.key, band.count]));
  assert.equal(bandCounts.healthy, 1);
  assert.equal(bandCounts.critical, 0, '沉睡客户已剥离出分档口径');

  // 「健康」不进归因排行——它不需要动作，健康客户数由分档条承担。
  const reasons = result.byReason.map((item) => item.reason);
  assert.equal(reasons.includes(HEALTH_REASONS.healthy), false);
  // 沉睡的乙公司走剥离段，不进归因排行。归因汇总带上处置人，界面不用再查一次映射表。
  const dormantSegment = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.deepDormant);
  assert.equal(dormantSegment.count, 1);
  assert.equal(dormantSegment.owner, '运营');
});

test('归因带具体量化细节，而不是只给一个笼统标签', () => {
  const context = makeContext();

  const underUsed = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 7 * 400,
    balance: 1800000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
  }, context);
  assert.equal(underUsed.reason, HEALTH_REASONS.underUsed);
  assert.match(underUsed.detail, /日均 400 点/);
  assert.match(underUsed.detail, /仅达期望 [\d,]+ 点的 \d+%/);

  const dormant = scoreCustomerHealth({
    accountType: '卓越版', usage7d: 0, balance: 5000000, lastUsedDate: daysAgo(120),
  }, context);
  assert.equal(dormant.detail, '已 120 天未使用，余额尚有 5,000,000 点');

  const paidNotStarted = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 0,
    balance: 1800000,
    lastUsedDate: null,
    recharge: { total365: 1800000, count: 1, lastRechargedAt: daysAgo(9) },
  }, context);
  assert.match(paidNotStarted.detail, /9 天前刚充值/);
  assert.match(paidNotStarted.detail, /1,800,000 点余额一次未用/);

  const lowReply = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 7 * 5000,
    balance: 1800000,
    averageReplyRate: 47,
    lastUsedDate: daysAgo(1),
    recharge: { total365: 1800000, count: 3, lastRechargedAt: daysAgo(10) },
  }, context);
  assert.equal(lowReply.reason, HEALTH_REASONS.lowReply);
  assert.equal(lowReply.detail, 'AI 回复率 47%');
});

test('归因分组用中位数概括，不被极端值带飞', () => {
  const rows = [
    { owner: '甲', accountType: '卓越版', usage7d: 0, balance: 5000, lastUsedDate: daysAgo(200) },
    { owner: '乙', accountType: '卓越版', usage7d: 0, balance: 4000, lastUsedDate: daysAgo(300) },
    { owner: '丙', accountType: '卓越版', usage7d: 0, balance: 3000, lastUsedDate: daysAgo(900) },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const group = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.churned);
  assert.equal(group.count, 3);
  // 均值会被 900 天那条拉到 467 天；中位数取 300 天，才是这组的典型情况。
  assert.match(group.detail, /中位已沉睡 300 天/);
});

test('归因排行按涉及余额排序，并给出前 20 个客户的金额覆盖率', () => {
  const rows = [
    // 效果不佳：人少但钱多。
    { owner: '大户甲', accountType: '创世版', usage7d: 7 * 40000, balance: 12000000, averageReplyRate: 45, lastUsedDate: daysAgo(1), recharge: { total365: 13000000, count: 3, lastRechargedAt: daysAgo(20) } },
    // 余额告急：人更多但钱少。
    ...Array.from({ length: 4 }, (_, index) => ({
      owner: `小户${index}`, accountType: '企业版', usage7d: 7 * 1000, balance: 5000,
      averageReplyRate: 85, lastUsedDate: daysAgo(1),
      recharge: { total365: 200000, count: 3, lastRechargedAt: daysAgo(20) },
    })),
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  // 「余额告急」按定义余额就低，纯金额排序会永远把它压到最后，所以有硬时间窗的先排。
  assert.equal(result.byReason[0].reason, HEALTH_REASONS.balanceRisk);
  assert.equal(result.byReason[0].timeCritical, true);
  // 其余按涉及余额降序。
  assert.equal(result.byReason[1].reason, HEALTH_REASONS.lowReply);
  assert.equal(result.byReason[1].count, 1);

  // 成员不足 20 个时前 20 覆盖全部金额。
  assert.equal(result.byReason[0].topShare, 1);
  assert.equal(result.byReason[1].topShare, 1);

  // 没有时间窗的归因不置顶。
  assert.equal(result.byReason[1].timeCritical, undefined);
});

test('归因分组超过 20 个成员时覆盖率反映头部集中度', () => {
  // 一个大户 + 30 个小户，全部落在「效果不佳」。
  const rows = [
    { owner: '巨户', accountType: '创世版', usage7d: 7 * 40000, balance: 90000000, averageReplyRate: 45, lastUsedDate: daysAgo(1), recharge: { total365: 13000000, count: 3, lastRechargedAt: daysAgo(20) } },
    // 余额要够撑 15 天以上，否则会被优先级更高的「余额告急」截走。
    ...Array.from({ length: 30 }, (_, index) => ({
      owner: `小户${index}`, accountType: '创世版', usage7d: 7 * 40000, balance: 1000000,
      averageReplyRate: 45, lastUsedDate: daysAgo(1),
      recharge: { total365: 13000000, count: 3, lastRechargedAt: daysAgo(20) },
    })),
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const group = result.byReason.find((item) => item.reason === HEALTH_REASONS.lowReply);
  assert.equal(group.count, 31);
  // 前 20 个 = 巨户 9000 万 + 19 个小户 1900 万，占总额 1.2 亿的 90.8%。
  assert.ok(group.topShare > 0.9 && group.topShare < 0.92, `实际 ${group.topShare}`);
});

test('沉睡与从未启用的客户剥离出健康分分母，但仍可查到', () => {
  const rows = [
    { owner: '活跃甲', accountType: '启航版', usage7d: 7 * 4000, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), recharge: { total365: 1800000, count: 2, lastRechargedAt: daysAgo(40) } },
    { owner: '沉睡乙', accountType: '启航版', usage7d: 0, balance: 1800000, lastUsedDate: daysAgo(80) },
    { owner: '沉睡丙', accountType: '卓越版', usage7d: 0, balance: 5000000, lastUsedDate: daysAgo(120) },
    { owner: '从未启用丁', accountType: '旗舰版', usage7d: 0, balance: 500000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.formalCount, 4);
  assert.equal(result.parkedCount, 3, '两个沉睡 + 一个从未启用被剥离');
  assert.equal(result.scoredCount, 1, '只有活跃客户进入健康分口径');
  // 平均分只看活跃客户；把沉睡的算进来会被拉到 20 分出头，读不出经营含义。
  assert.ok(result.averageScore >= 75, `活跃客户平均分应保持高位，实际 ${result.averageScore}`);

  // 分档与归因都不再包含被剥离的两类。
  assert.equal(result.byBand.reduce((sum, band) => sum + band.count, 0), 1);
  assert.equal(result.byReason.some((item) => item.reason === HEALTH_REASONS.deepDormant), false);
  assert.equal(result.byReason.some((item) => item.reason === HEALTH_REASONS.neverUsed), false);

  // 剥离不等于消失：单独成段，带数量、余额与处置人。
  const dormant = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.deepDormant);
  assert.equal(dormant.count, 2);
  assert.equal(dormant.balance, 6800000);
  assert.equal(dormant.owner, '运营');
  const neverUsed = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.neverUsed);
  assert.equal(neverUsed.count, 1);
  assert.equal(neverUsed.owner, '售中');

  // 明细表仍要查得到这些客户的分数与主因。
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows.find((row) => row.owner === '沉睡丙').health.reason, HEALTH_REASONS.deepDormant);
});

test('近 30 天有充值的客户不被当成沉睡剥离', () => {
  const rows = [
    // 从未使用，但 9 天前刚充值：这是最紧急的一类，剥离掉就看不见了。
    { owner: '刚充值甲', accountType: '启航版', usage7d: 0, balance: 1800000, lastUsedDate: null, recharge: { total365: 1800000, count: 1, lastRechargedAt: daysAgo(9) } },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.parkedCount, 0);
  assert.equal(result.scoredCount, 1);
  assert.equal(result.byReason[0].reason, HEALTH_REASONS.paidNotStarted);
  assert.equal(result.byReason[0].owner, '销售');
});

test('沉睡打分刻度的零分线与剥离门槛同源，不留用不到的区间', () => {
  assert.equal(
    COMPUTE_HEALTH_CONFIG.scales.dormancy.zero,
    COMPUTE_HEALTH_CONFIG.dormancyDeepDays,
    '超过门槛的客户已被剥离，刻度零分线若更远，活跃客户在该维度永远扣不满'
  );
});

test('沉睡再按 180 天切成「待召回」与「已流失」，两者动作不同', () => {
  const context = makeContext();
  const recallable = scoreCustomerHealth(
    { accountType: '卓越版', usage7d: 0, balance: 2000000, lastUsedDate: daysAgo(120) },
    context
  );
  const churned = scoreCustomerHealth(
    { accountType: '卓越版', usage7d: 0, balance: 9800, lastUsedDate: daysAgo(300) },
    context
  );

  assert.equal(recallable.reason, HEALTH_REASONS.deepDormant);
  assert.match(recallable.action, /重点召回/);
  assert.equal(churned.reason, HEALTH_REASONS.churned);
  assert.match(churned.action, /不投人力/);
  // 两段都不进健康分分母，但在明细里必须能区分开——人均余额差 3.8 倍，动作完全不同。
  assert.equal(recallable.scoreable, false);
  assert.equal(churned.scoreable, false);
  assert.match(recallable.detail, /余额尚有/);
  assert.match(churned.detail, /余额仅剩/);
});

test('剥离段分三格：待召回、已流失、从未启用', () => {
  const rows = [
    { owner: '待召回甲', accountType: '卓越版', usage7d: 0, balance: 2000000, lastUsedDate: daysAgo(90) },
    { owner: '已流失乙', accountType: '卓越版', usage7d: 0, balance: 9800, lastUsedDate: daysAgo(300) },
    { owner: '已流失丙', accountType: '启航版', usage7d: 0, balance: 9900, lastUsedDate: daysAgo(400) },
    { owner: '从未启用丁', accountType: '旗舰版', usage7d: 0, balance: 500000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.parkedSegments.length, 3);
  assert.equal(result.parkedCount, 4);
  assert.equal(result.scoredCount, 0);
  const bySegment = Object.fromEntries(result.parkedSegments.map((item) => [item.reason, item]));
  assert.equal(bySegment[HEALTH_REASONS.deepDormant].count, 1);
  assert.equal(bySegment[HEALTH_REASONS.churned].count, 2);
  assert.equal(bySegment[HEALTH_REASONS.neverUsed].count, 1);
});

test('沉睡门槛为 60 天', () => {
  const context = makeContext();
  const justUnder = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, balance: 1800000, lastUsedDate: daysAgo(59) },
    context
  );
  const justOver = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, balance: 1800000, lastUsedDate: daysAgo(61) },
    context
  );
  assert.notEqual(justUnder.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justUnder.scoreable, true);
  assert.equal(justOver.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justOver.scoreable, false);
});

test('同版本也没有活跃样本时，退到该客户自身的年度可支配量', () => {
  // 定制尊享版逐客户不同，若该版本当期没有活跃客户可参照，
  // 用「当前余额 + 年化消耗」（恒等于期初余额 + 期内充值）兜底。
  const big = resolveExpectedDaily(
    { accountType: '定制尊享版', balance: 90000000, usage30d: 30 * 100000 },
    makeContext()
  );
  assert.equal(big.source, '自身规模');
  assert.equal(Math.round(big.value), Math.round((90000000 + 100000 * 365) / 365 * JULY_COEFFICIENT));

  const small = resolveExpectedDaily(
    { accountType: '定制尊享版', balance: 100000, usage30d: 30 * 500 },
    makeContext()
  );
  assert.equal(small.source, '自身规模');
  assert.ok(small.value < big.value / 100, '规模悬殊的两个客户不该拿到同一个期望');

  // 什么都没有的客户明确标注无基准，不硬凑一个数。
  assert.deepEqual(
    resolveExpectedDaily({ accountType: '定制尊享版', balance: 0, usage30d: 0 }, makeContext()),
    { value: 0, source: '无基准' }
  );
});

test('试用版走转化口径：按额度消耗进度分档，不需要知道试用期多长', () => {
  const exhausted = scoreTrialConversion({ balance: 0 });
  assert.equal(exhausted.stage.key, 'exhausted');
  assert.equal(exhausted.owner, '销售');
  assert.match(exhausted.detail, /已用尽/);

  const engaged = scoreTrialConversion({ balance: 3000 });
  assert.equal(engaged.stage.key, 'engaged');
  assert.equal(engaged.score, 70);

  const sampling = scoreTrialConversion({ balance: 9500 });
  assert.equal(sampling.stage.key, 'sampling');

  const idle = scoreTrialConversion({ balance: 10000 });
  assert.equal(idle.stage.key, 'idle');
  assert.equal(idle.owner, '售中');
  assert.equal(idle.score, 0);
});

test('充过值的试用客户按更大的权益算进度，不只按标准赠额', () => {
  // 赠额 1 万 + 充值 9 万，余额还剩 5 万 → 权益 10 万、已用 5 万。
  const result = scoreTrialConversion({ balance: 50000, recharge: { total365: 90000 } });
  assert.equal(result.granted, 140000);
  assert.equal(result.consumed, 90000);
  assert.equal(result.stage.key, 'engaged');
});

test('整批汇总输出试用版转化分布，覆盖此前被整群排除的人群', () => {
  const rows = [
    { owner: '正式甲', accountType: '启航版', usage7d: 7 * 4000, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), recharge: { total365: 1800000, count: 2, lastRechargedAt: daysAgo(40) } },
    { owner: '试用乙', accountType: '试用版', balance: 0 },
    { owner: '试用丙', accountType: '试用版', balance: 10000 },
    { owner: '试用丁', accountType: '试用版', balance: 4000 },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.trialRows.length, 3);
  const byStage = Object.fromEntries(result.trialStages.map((s) => [s.key, s.count]));
  assert.equal(byStage.exhausted, 1);
  assert.equal(byStage.idle, 1);
  assert.equal(byStage.engaged, 1);
  // 试用版不进健康分的分档与均值。
  assert.equal(result.byBand.reduce((sum, b) => sum + b.count, 0), 1);
});

test('权重合计为 100，配置改动不会静默失衡', () => {
  const total = Object.values(COMPUTE_HEALTH_CONFIG.weights).reduce((sum, value) => sum + value, 0);
  assert.equal(total, 100);
});
