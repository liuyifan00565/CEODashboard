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
  resolveDailyUsage,
  resolveExpectedDaily,
  isExpired,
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

test('期望分满一年与未满一年两套算法，都打七折', () => {
  // 满一年：额度与上年实际用量取几何平均，两头都不偏。
  const tenured = resolveExpectedDaily(
    { accountType: '启航版', usage365d: 3650000, usagePriorYear: 1000 },
    makeContext()
  );
  assert.equal(tenured.source, '上年用量与额度综合');
  assert.equal(Math.round(tenured.value), Math.round(Math.sqrt(3650000 * 1799695) / 365 * 0.55));

  // 未满一年 + 有统一套餐的版本：直接取套餐值，与他自己的余额/消耗无关——
  // 这样套餐被重置多少次都不会把期望累加上去。
  const packaged = resolveExpectedDaily(
    { accountType: '启航版', usage365d: 400000, usagePriorYear: 0, balance: 1400000 },
    makeContext()
  );
  assert.equal(packaged.source, '套餐额度');
  assert.equal(Math.round(packaged.value), Math.round(1799695 / 365 * 0.55));

  // 同一个启航版客户即使余额被重置到很高，期望也不变。
  const afterReset = resolveExpectedDaily(
    { accountType: '启航版', usage365d: 8500000, usagePriorYear: 0, balance: 13000000 },
    makeContext()
  );
  assert.equal(Math.round(afterReset.value), Math.round(packaged.value));

  // 豪华版一客一议：按他自己拿到过的点数算。
  const custom = resolveExpectedDaily(
    { accountType: '定制尊享版', usage365d: 20000000, usagePriorYear: 0, balance: 30000000 },
    makeContext()
  );
  assert.equal(custom.source, '定制额度');
  assert.equal(Math.round(custom.value), Math.round(50000000 / 365 * 0.55));

  // 企业版/旗舰版实测无单一额度，同样逐客户算。
  assert.equal(
    resolveExpectedDaily({ accountType: '旗舰版', usage365d: 200000, usagePriorYear: 0, balance: 411070 }, makeContext()).source,
    '定制额度'
  );

  // 两者都取不到时退到同版本活跃中位数（相对基准，不打折）。
  const median = resolveExpectedDaily(
    { accountType: '定制尊享版', usage365d: 0, balance: 0 },
    makeContext({ medianDailyByVersion: { 定制尊享版: 2000 } })
  );
  assert.equal(median.source, '同版中位数');
  assert.equal(median.value, 2000);

  // 什么都没有时明确标注无基准，不硬凑一个数。
  assert.deepEqual(
    resolveExpectedDaily({ accountType: '定制尊享版', usage365d: 0, balance: 0 }, makeContext()),
    { value: 0, source: '无基准' }
  );
});

test('满一年的综合口径：既不让躺平合法化，也不把小众企业按大套餐一刀切', () => {
  const context = makeContext();
  // 小众企业：启航版额度 180 万，上年只用了 10 万。
  const niche = resolveExpectedDaily(
    { accountType: '启航版', usage365d: 100000, usagePriorYear: 1000 },
    context
  );
  const pureUsage = 100000 / 365 * 0.55;
  const pureQuota = 1799695 / 365 * 0.55;
  assert.ok(niche.value > pureUsage, '不能低到把躺平合法化');
  assert.ok(niche.value < pureQuota, '也不能高到按大套餐一刀切');
  // 几何平均的关键性质：差距越大越靠近实际用量。
  assert.ok(niche.value < pureUsage * 6, `期望不应超过实际用量的 6 倍，实际 ${niche.value / pureUsage}`);

  // 上年用量超过额度的客户，综合值高于额度——用得多就按多的算。
  const heavy = resolveExpectedDaily(
    { accountType: '启航版', usage365d: 18000000, usagePriorYear: 1000 },
    context
  );
  assert.ok(heavy.value > pureQuota);
});

test('逐客户推导额度时扣掉套餐重置，避免把重置前的消耗算两遍', () => {
  const context = makeContext();
  // 定制尊享版客户：拿到 1300 万，用掉 850 万后套餐被重置回 1300 万，之后又用 100 万。
  // 当前余额 1200 万、近365天消耗 950 万，若直接相加会得出 2150 万。
  const base = { accountType: '定制尊享版', usagePriorYear: 0, balance: 12000000, usage365d: 9500000 };
  const inflated = resolveExpectedDaily(base, context);
  const corrected = resolveExpectedDaily({ ...base, resetPoints365d: 8500000 }, context);

  assert.equal(Math.round(inflated.value), Math.round(21500000 / 365 * 0.55));
  assert.equal(Math.round(corrected.value), Math.round(13000000 / 365 * 0.55));
  assert.ok(corrected.value < inflated.value * 0.62, '重置修正应显著压回虚高的期望');

  // 扣减不会把额度压到低于当前余额——那会反过来低估。
  const overCorrected = resolveExpectedDaily({ ...base, resetPoints365d: 99999999 }, context);
  assert.equal(Math.round(overCorrected.value), Math.round(12000000 / 365 * 0.55));
});

test('有统一套餐的版本不受重置影响，因为分子是常量', () => {
  const context = makeContext();
  const withReset = resolveExpectedDaily(
    { accountType: '启航版', usagePriorYear: 0, balance: 13000000, usage365d: 8500000, resetPoints365d: 8500000 },
    context
  );
  assert.equal(withReset.source, '套餐额度');
  assert.equal(Math.round(withReset.value), Math.round(1799695 / 365 * 0.55));
});

test('正在起量的客户单独归因，不和稳定在低位的混为一谈', () => {
  const context = makeContext();
  const base = {
    accountType: '启航版', usagePriorYear: 0, balance: 1799695, usage365d: 0,
    averageReplyRate: 80, lastUsedDate: daysAgo(1),
  };
  // 两者近7天日均相同、达成率都未及格，差别只在近30天的基数。
  const ramping = scoreCustomerHealth({ ...base, usage7d: 7 * 1000, usage30d: 30 * 400 }, context);
  const stuck = scoreCustomerHealth({ ...base, usage7d: 7 * 1000, usage30d: 30 * 1000 }, context);

  assert.equal(ramping.reason, HEALTH_REASONS.rampingUp);
  assert.match(ramping.action, /观察即可/);
  assert.match(ramping.detail, /较近30天已涨/);
  assert.equal(stuck.reason, HEALTH_REASONS.underUsed);
  assert.match(stuck.action, /推动场景扩用/);

  // 30 天窗口稳定但滞后：爬坡客户的日均会被前几周的低量拖住，
  // 分数反而低于已经稳定在同等水平的客户。这正是「爬坡中」归因存在的意义——
  // 分数看着更差，动作却完全相反（观察 vs 去推）。
  assert.ok(ramping.score < stuck.score);
});

test('实际日均取近30天，活跃不足30天的按实际天数，新客户不被稀释', () => {
  // 老客户：30 天里持续在用 → 分母 30。
  assert.deepEqual(resolveDailyUsage({ usage7d: 7000, usage30d: 30000 }), { value: 1000, days: 30 });
  // 只在最近 7 天用过（7-30 天区间无消耗）→ 分母 7，不被 30 稀释掉四分之三。
  assert.deepEqual(resolveDailyUsage({ usage7d: 7000, usage30d: 7000 }), { value: 1000, days: 7 });
  // 两种情况日均都是 1000——这正是「按实际天数」要达到的效果。
  assert.equal(resolveDailyUsage({ usage30d: 0 }).value, 0);
});

test('期望取额度日均的 55%，刚好用完套餐是 182% 达成', () => {
  const result = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 7 * Math.round(1799695 / 365),
    usage30d: 30 * Math.round(1799695 / 365),
    usage30d: 30 * Math.round(1799695 / 365),
    usage365d: 400000,
    usagePriorYear: 0,
    balance: 1400000,
    averageReplyRate: 80,
    lastUsedDate: daysAgo(1),
  }, makeContext());
  assert.ok(result.metrics.achievement > 1.78 && result.metrics.achievement < 1.85,
    `实际 ${result.metrics.achievement}`);
});

test('期望折扣与及格比例的乘积锁定在套餐日均的 38.5%', () => {
  const effective = COMPUTE_HEALTH_CONFIG.expectationDiscount * COMPUTE_HEALTH_CONFIG.qualifyRatio;
  assert.ok(Math.abs(effective - 0.385) < 1e-9,
    `两个数一起调时必须保住乘积，否则及格的绝对水平会漂，实际 ${effective}`);
});


test('零消耗客户同时让出回复率与余额续航两个维度', () => {
  const result = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 1800000, averageReplyRate: 0, lastUsedDate: daysAgo(10) },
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
    { accountType: '创世版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 13000000, averageReplyRate: 85, lastUsedDate: null },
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
    usage365d: 32000000, usagePriorYear: 1,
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

test('归因优先级：从未启用高于沉睡，沉睡再按 180 天分待召回与流失', () => {
  const context = makeContext();
  const neverUsed = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 1800000, lastUsedDate: null },
    context
  );
  assert.equal(neverUsed.reason, HEALTH_REASONS.neverUsed);

  const dormant = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 60000, lastUsedDate: daysAgo(120) },
    context
  );
  assert.equal(dormant.reason, HEALTH_REASONS.deepDormant);
});


test('从未使用过的客户单独归因，指向交付而非运营', () => {
  const result = scoreCustomerHealth(
    { accountType: '旗舰版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 500000, lastUsedDate: null },
    makeContext()
  );
  assert.equal(result.neverUsed, true);
  assert.equal(result.dormantDays, null);
  assert.equal(result.reason, HEALTH_REASONS.neverUsed);
});

test('断崖下滑要求原本达标，基数太小的比值不算断崖', () => {
  // 基数太小：日均从 5 点掉到 1 点也是 80% 降幅，但他本来就没用起来。
  const tiny = scoreCustomerHealth({
    accountType: '卓越版', usage7d: 7 * 1, usage30d: 30 * 5,
    balance: 5000000, averageReplyRate: 75, lastUsedDate: daysAgo(1),
    usage365d: 5000000, usagePriorYear: 0,
  }, makeContext());
  assert.equal(tiny.reason, HEALTH_REASONS.underUsed, '基数太小应归用量不足而不是断崖');

  const result = scoreCustomerHealth({
    accountType: '卓越版',
    usage7d: 7000,          // 日均 1000
    usage30d: 30 * 6000,    // 日均 6000
    balance: 5000000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
    usage365d: 5000000, usagePriorYear: 1,
  }, makeContext());
  assert.equal(result.reason, HEALTH_REASONS.collapsing);
});

test('近30天整月零消耗单列归因，与「用量不足」的动作不同', () => {
  const result = scoreCustomerHealth({
    accountType: '启航版', usage7d: 0, usage30d: 0, balance: 1799695,
    lastUsedDate: daysAgo(45), usage365d: 500000, usagePriorYear: 0,
  }, makeContext());
  // 距最后使用 45 天，够不上 60 天沉睡线，但整月没动——推动扩用之前得先问清为什么停。
  assert.equal(result.reason, HEALTH_REASONS.recentlyStopped);
  assert.match(result.action, /先搞清为什么停了/);
  assert.match(result.detail, /近 30 天零消耗/);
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
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7 },
    { accountType: '启航版', usage7d: 700, usage30d: 30 * (700) / 7 },     // 日均 100
    { accountType: '启航版', usage7d: 2100, usage30d: 30 * (2100) / 7 },    // 日均 300
    { accountType: '启航版', usage7d: 3500, usage30d: 30 * (3500) / 7 },    // 日均 500
  ]);
  assert.equal(medians['启航版'], 300);
});

test('整批汇总：只有正式版进健康分，试用免费版单独计数', () => {
  const rows = [
    { owner: '甲公司', accountType: '启航版', usage7d: 7 * 4000, usage30d: 30 * (7 * 4000) / 7, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usage365d: 1800000, usagePriorYear: 1 },
    { owner: '乙公司', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 5000000, lastUsedDate: daysAgo(120) },
    { owner: '丙公司', accountType: '试用版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 10000, lastUsedDate: null },
    { owner: '丁公司', accountType: '免费版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 2000, lastUsedDate: null },
    { owner: 'VOC测试', accountType: '创世版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 13000000, lastUsedDate: null },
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
});

test('归因带具体量化细节，而不是只给一个笼统标签', () => {
  const context = makeContext();

  const underUsed = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 7 * 400, usage30d: 30 * (7 * 400) / 7,
    balance: 1800000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
  }, context);
  assert.equal(underUsed.reason, HEALTH_REASONS.underUsed);
  assert.match(underUsed.detail, /日均 400 点/);
  assert.match(underUsed.detail, /仅达期望 [\d,]+ 点的 \d+%/);

  const dormant = scoreCustomerHealth({
    accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 5000000, lastUsedDate: daysAgo(120),
  }, context);
  assert.equal(dormant.detail, '已 120 天未使用，余额尚有 5,000,000 点');

  const lowReply = scoreCustomerHealth({
    accountType: '启航版',
    usage7d: 7 * 5000,
    usage30d: 30 * 5000,
    balance: 1800000,
    averageReplyRate: 47,
    lastUsedDate: daysAgo(1),
    recharge: { total365: 1800000, count: 3, lastRechargedAt: daysAgo(10) },
  }, context);
  assert.equal(lowReply.reason, HEALTH_REASONS.lowReply);
  assert.equal(lowReply.detail, 'AI 回复率 47%');
});

test('归因分组同时给中位与平均，差距大时两个都显示', () => {
  const rows = [
    { owner: '甲', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 5000, lastUsedDate: daysAgo(200) },
    { owner: '乙', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 4000, lastUsedDate: daysAgo(300) },
    { owner: '丙', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 3000, lastUsedDate: daysAgo(900) },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const group = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.churned);
  assert.equal(group.count, 3);
  // 中位 300 天是这组的典型情况；平均被 900 天那条拉到 467 天。
  // 两个都给出来，才看得出这组是被极端值拉偏的。
  assert.match(group.detail, /中位 300 天/);
  assert.match(group.detail, /平均 467 天/);
});

test('归因排行按涉及余额排序，并给出前 20 个客户的金额覆盖率', () => {
  const rows = [
    // 效果不佳：人少但钱多。
    { owner: '大户甲', accountType: '创世版', usage7d: 7 * 40000, usage30d: 30 * (7 * 40000) / 7, balance: 12000000, averageReplyRate: 45, lastUsedDate: daysAgo(1), usage365d: 13000000, usagePriorYear: 1 },
    // 余额告急：人更多但钱少。
    ...Array.from({ length: 4 }, (_, index) => ({
      owner: `小户${index}`, accountType: '企业版', usage7d: 7 * 1000, usage30d: 30 * 1000, balance: 5000,
      averageReplyRate: 85, lastUsedDate: daysAgo(1),
      usage365d: 200000, usagePriorYear: 1,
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
    { owner: '巨户', accountType: '创世版', usage7d: 7 * 40000, usage30d: 30 * (7 * 40000) / 7, balance: 90000000, averageReplyRate: 45, lastUsedDate: daysAgo(1), usage365d: 13000000, usagePriorYear: 1 },
    // 余额要够撑 15 天以上，否则会被优先级更高的「余额告急」截走。
    ...Array.from({ length: 30 }, (_, index) => ({
      owner: `小户${index}`, accountType: '创世版', usage7d: 7 * 40000, usage30d: 30 * 40000, balance: 1000000,
      averageReplyRate: 45, lastUsedDate: daysAgo(1),
      usage365d: 13000000, usagePriorYear: 1,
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
    { owner: '活跃甲', accountType: '启航版', usage7d: 7 * 4000, usage30d: 30 * (7 * 4000) / 7, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usage365d: 1800000, usagePriorYear: 1 },
    { owner: '沉睡乙', accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 1800000, lastUsedDate: daysAgo(80) },
    { owner: '沉睡丙', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 5000000, lastUsedDate: daysAgo(120) },
    { owner: '从未启用丁', accountType: '旗舰版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 500000, lastUsedDate: null },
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
  const neverUsed = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.neverUsed);
  assert.equal(neverUsed.count, 1);

  // 明细表仍要查得到这些客户的分数与主因。
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows.find((row) => row.owner === '沉睡丙').health.reason, HEALTH_REASONS.deepDormant);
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
    { accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 2000000, lastUsedDate: daysAgo(120) },
    context
  );
  const churned = scoreCustomerHealth(
    { accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 9800, lastUsedDate: daysAgo(300) },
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

test('剥离段分四格：过期待续约、待召回、已流失、从未启用', () => {
  const rows = [
    { owner: '待召回甲', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 2000000, lastUsedDate: daysAgo(90) },
    { owner: '已流失乙', accountType: '卓越版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 9800, lastUsedDate: daysAgo(300) },
    { owner: '已流失丙', accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 9900, lastUsedDate: daysAgo(400) },
    { owner: '从未启用丁', accountType: '旗舰版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 500000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.parkedSegments.length, 4);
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
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 1800000, lastUsedDate: daysAgo(59) },
    context
  );
  const justOver = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 0, usage30d: 30 * (0) / 7, balance: 1800000, lastUsedDate: daysAgo(61) },
    context
  );
  assert.notEqual(justUnder.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justUnder.scoreable, true);
  assert.equal(justOver.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justOver.scoreable, false);
});

test('试用版消耗必须读消耗字段，不能拿余额倒推', () => {
  // 修掉的真 bug：旧式「consumed = max(10000, 余额 + 近365天消耗) - 余额」
  // 根本不看消耗，只看「余额离 1 万差多少」。余额 5,200 且从没用过的客户
  // 会被算成「已用 4,800 / 已启用 48%」。实测 428 个真实零消耗账户里
  // 122 个（28.5%）被显示成用过，其中 16 个还被标成「额度用尽·最强转化信号」。
  const neverTouched = scoreTrialConversion({ balance: 5200, usage365d: 0, usagePriorYear: 0, usage30d: 0 });
  assert.equal(neverTouched.consumed, 0);
  assert.equal(neverTouched.stage.key, 'idle');
  assert.match(neverTouched.detail, /一点没动/);

  // 分档看「是否还在用」，不看进度条。
  assert.equal(scoreTrialConversion({ balance: 3000, usage365d: 7200, usage30d: 500 }).stage.key, 'active');
  assert.equal(scoreTrialConversion({ balance: 3000, usage365d: 7200, usage30d: 0 }).stage.key, 'stopped');
});

test('试用赠额取实测众数 10,200，不是拍脑袋的 10,000', () => {
  // 旧注释称「1,150 个未动用试用账户余额同为 10,000 点，证据很硬」——复现不了：
  // 当前快照余额恰为 10,000 的只有 115 个，而 10,200 有 148 个。
  assert.equal(COMPUTE_HEALTH_CONFIG.trialGrantPoints, 10200);
});

test('已退款客户按运营备注剔除，不只看客户名', () => {
  // 退款通常写在备注里而不是改客户名。实测 5 个备注写着「已退款」的正式客户
  // 共 1,234 万点仍留在盘子里，其中一家 457 万点被算进「沉睡待召回」的可召回金额。
  const rows = [
    { owner: '正常甲', accountType: '启航版', usage7d: 7 * 4000, usage30d: 30 * 4000, balance: 1800000, lastUsedDate: daysAgo(1), usage365d: 1800000 },
    { owner: '某某公司', accountType: '卓越版', usage7d: 0, usage30d: 0, balance: 4573128, lastUsedDate: daysAgo(82), opsRemark: '已退款 / 已退款' },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  assert.equal(result.formalCount, 1);
  assert.equal(result.noiseCount, 1);
  assert.equal(result.parkedCount, 0, '已退款的钱不该出现在可召回金额里');
});

test('lastUsedDate 为空但有历史消耗的，是停用不是从未启用', () => {
  // 该字段只在近 7 天无消耗时才被填，数据源最早只追到 538 天前，更早停用的会落回 null。
  // 实测 4 个近一年消耗 4,201–337,386 点的客户被打上「从未启用·排查交付」，
  // 而正确动作是「搞清为什么停了」——两者完全相反。
  const stoppedLongAgo = scoreCustomerHealth(
    { accountType: '旗舰版', usage7d: 0, usage30d: 0, balance: 1036372, lastUsedDate: null, usage365d: 220255, usagePriorYear: 150933 },
    makeContext()
  );
  assert.equal(stoppedLongAgo.neverUsed, false);
  assert.notEqual(stoppedLongAgo.reason, HEALTH_REASONS.neverUsed);

  const trulyNever = scoreCustomerHealth(
    { accountType: '旗舰版', usage7d: 0, usage30d: 0, balance: 500000, lastUsedDate: null, usage365d: 0, usagePriorYear: 0 },
    makeContext()
  );
  assert.equal(trulyNever.reason, HEALTH_REASONS.neverUsed);
});

test('爬坡中必须有绝对量下限，小基数的比值不算爬坡', () => {
  const context = makeContext();
  // 近30天日均 7 点涨到 40 点也是 +471%，但绝对量微不足道。
  const noise = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 7 * 40, usage30d: 30 * 7, balance: 1799695, lastUsedDate: daysAgo(1) },
    context
  );
  assert.equal(noise.reason, HEALTH_REASONS.underUsed, '基数太小不能算爬坡');

  // 期望日均约 2,712 点，近7天日均 1,200 点已过 20% 线。
  const real = scoreCustomerHealth(
    { accountType: '启航版', usage7d: 7 * 1200, usage30d: 30 * 400, balance: 1799695, lastUsedDate: daysAgo(1) },
    context
  );
  assert.equal(real.reason, HEALTH_REASONS.rampingUp);
});

test('过期客户单独成段，不打分——他们消耗不了，用得够不够没有意义', () => {
  const context = makeContext();
  const expired = {
    accountType: '卓越版', serviceExpiresAt: '2026-03-31', balance: 2000000,
    usage7d: 0, usage30d: 0, lastUsedDate: daysAgo(120),
  };
  assert.equal(isExpired(expired, context), true);

  const result = scoreCustomerHealth(expired, context);
  // 过期排在归因优先级最前：合同到期解释了下面所有的沉睡/流失/零消耗状态。
  assert.equal(result.reason, HEALTH_REASONS.expired);
  assert.equal(result.scoreable, false);
  assert.match(result.action, /销售谈续约/);
  assert.match(result.detail, /余额冻结待续约/);

  // 未过期的同样条件客户仍走沉睡口径。
  assert.equal(
    scoreCustomerHealth({ ...expired, serviceExpiresAt: '2027-03-31' }, context).reason,
    HEALTH_REASONS.deepDormant
  );
  assert.equal(isExpired({ serviceExpiresAt: null }, context), false);
});

test('过期与流失分开：把过期算成流失等于让销售放掉续约线索', () => {
  const rows = [
    { owner: '过期大户', accountType: '卓越版', serviceExpiresAt: '2026-05-31', balance: 5000000, usage7d: 0, usage30d: 0, lastUsedDate: daysAgo(300) },
    { owner: '真流失', accountType: '启航版', serviceExpiresAt: '2027-06-30', balance: 9800, usage7d: 0, usage30d: 0, lastUsedDate: daysAgo(300) },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const bySegment = Object.fromEntries(result.parkedSegments.map((item) => [item.reason, item]));
  assert.equal(bySegment[HEALTH_REASONS.expired].count, 1);
  assert.equal(bySegment[HEALTH_REASONS.expired].balance, 5000000);
  assert.equal(bySegment[HEALTH_REASONS.churned].count, 1);
  // 两段动作相反：一个是销售去谈，一个是别投人力。
  assert.match(bySegment[HEALTH_REASONS.expired].action, /续约/);
  assert.match(bySegment[HEALTH_REASONS.churned].action, /不投人力/);
});

test('停放区按金额排序并点名单一大户，不按硬编码顺序', () => {
  const rows = [
    { owner: '沉睡大户', accountType: '卓越版', usage7d: 0, usage30d: 0, balance: 9000000, lastUsedDate: daysAgo(90) },
    ...Array.from({ length: 5 }, (_, index) => ({
      owner: `流失${index}`, accountType: '旗舰版', usage7d: 0, usage30d: 0, balance: 9900, lastUsedDate: daysAgo(300),
    })),
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  assert.equal(result.parkedSegments[0].reason, HEALTH_REASONS.deepDormant, '钱最多的排第一');
  assert.equal(result.parkedSegments[0].topShare, 1);
  assert.equal(result.parkedSegments[0].topOwner, '沉睡大户');
});

test('整批汇总输出试用版活跃分布，覆盖此前被整群排除的人群', () => {
  const rows = [
    { owner: '正式甲', accountType: '启航版', usage7d: 7 * 4000, usage30d: 30 * (7 * 4000) / 7, balance: 1800000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usage365d: 1800000, usagePriorYear: 1 },
    { owner: '试用乙', accountType: '试用版', balance: 200, usage365d: 10000, usage30d: 300 },
    { owner: '试用丙', accountType: '试用版', balance: 10200, usage365d: 0, usage30d: 0 },
    { owner: '试用丁', accountType: '试用版', balance: 4000, usage365d: 6200, usage30d: 0 },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.trialRows.length, 3);
  const byStage = Object.fromEntries(result.trialStages.map((s) => [s.key, s.count]));
  assert.equal(byStage.active, 1);
  assert.equal(byStage.idle, 1);
  assert.equal(byStage.stopped, 1);
  // 试用版不进健康分的分档与均值。
  assert.equal(result.byBand.reduce((sum, b) => sum + b.count, 0), 1);
});

test('权重合计为 100，配置改动不会静默失衡', () => {
  const total = Object.values(COMPUTE_HEALTH_CONFIG.weights).reduce((sum, value) => sum + value, 0);
  assert.equal(total, 100);
});
