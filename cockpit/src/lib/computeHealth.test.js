import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPUTE_HEALTH_CONFIG,
  COMPUTE_HEALTH_SCORE_VERSION,
  HEALTH_REASONS,
  RENEWAL_OPPORTUNITY_CONFIG,
  buildComputeHealth,
  buildFestivalCoefficients,
  buildMedianDailyByVersion,
  getFestivalCoefficient,
  getVersionGroup,
  isNoiseAccount,
  resolveBand,
  resolveDailyUsage,
  resolveExpectedDaily,
  resolveShortfallAtExpiry,
  resolveQuota,
  resolveDigestRatio,
  resolveFrozenAtExpiry,
  resolveDaysToExpiry,
  resolveDaysSinceExpiry,
  resolveRenewalOpportunity,
  resolveTenureDays,
  resolveTenureTier,
  isExpired,
  scoreTrial,
  scoreCustomerHealth,
  TRIAL_HEALTH_CONFIG,
} from './computeHealth.js';

const NOW = new Date('2026-07-27T00:00:00+08:00');
const JULY_COEFFICIENT = COMPUTE_HEALTH_CONFIG.festivalCoefficients[7];

function makeContext(overrides = {}) {
  return {
    now: NOW,
    festivalCoefficient: JULY_COEFFICIENT,
    medianDailyByVersion: {},
    // 消化率的观察窗天数由数据层按日表实际回填深度给出，测试里固定成满窗。
    digestWindowDays: 180,
    ...overrides,
  };
}

// 未来 N 天的日期，用于构造还剩多少合同期的夹具。
function isoDaysAhead(days) {
  return new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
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

test('健康分口径升级，正式客户的长期未使用原因使用新的可见名称', () => {
  assert.equal(COMPUTE_HEALTH_SCORE_VERSION, 2);
  assert.equal(HEALTH_REASONS.expired, '过期续约');
  assert.equal(HEALTH_REASONS.neverUsed, '正式版未启用');
  assert.equal(HEALTH_REASONS.deepDormant, '长期未使用');
  assert.equal(HEALTH_REASONS.churned, '超长期未使用');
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
    { accountType: '启航版', openedAt: daysAgo(365), usageTotal: 730000, usageDigest: 730000 },
    makeContext()
  );
  assert.equal(tenured.source, '上年用量与额度综合');
  assert.equal(Math.round(tenured.value), Math.round(Math.sqrt(730000 * 359939) / 365 * 0.55));

  // 未满一年 + 有统一套餐的版本：直接取套餐值，与他自己的余额/消耗无关——
  // 这样套餐被重置多少次都不会把期望累加上去。
  const packaged = resolveExpectedDaily(
    { accountType: '启航版', usageTotal: 80000, usageDigest: 80000, balance: 280000 },
    makeContext()
  );
  assert.equal(packaged.source, '套餐额度');
  assert.equal(Math.round(packaged.value), Math.round(359939 / 365 * 0.55));

  // 同一个启航版客户即使余额被重置到很高，期望也不变。
  const afterReset = resolveExpectedDaily(
    { accountType: '启航版', usageTotal: 1700000, usageDigest: 1700000, balance: 2600000 },
    makeContext()
  );
  assert.equal(Math.round(afterReset.value), Math.round(packaged.value));

  // 豪华版一客一议：按他自己拿到过的点数算。
  const custom = resolveExpectedDaily(
    { accountType: '定制尊享版', usageTotal: 4000000, usageDigest: 4000000, balance: 6000000 },
    makeContext()
  );
  assert.equal(custom.source, '定制额度');
  assert.equal(Math.round(custom.value), Math.round(10000000 / 365 * 0.55));

  // 企业版/旗舰版实测无单一额度，同样逐客户算。
  assert.equal(
    resolveExpectedDaily({ accountType: '旗舰版', usageTotal: 40000, usageDigest: 40000, balance: 82214 }, makeContext()).source,
    '定制额度'
  );

  // 两者都取不到时退到同版本活跃中位数（相对基准，不打折）。
  const median = resolveExpectedDaily(
    { accountType: '定制尊享版', usageTotal: 0, usageDigest: 0, balance: 0 },
    makeContext({ medianDailyByVersion: { 定制尊享版: 2000 } })
  );
  assert.equal(median.source, '同版中位数');
  assert.equal(median.value, 2000);

  // 什么都没有时明确标注无基准，不硬凑一个数。
  assert.deepEqual(
    resolveExpectedDaily({ accountType: '定制尊享版', usageTotal: 0, usageDigest: 0, balance: 0 }, makeContext()),
    { value: 0, source: '无基准' }
  );
});

test('满一年的综合口径：既不让躺平合法化，也不把小众企业按大套餐一刀切', () => {
  const context = makeContext();
  // 小众企业：启航版额度 36 万积分，上年只用了 2 万。
  const niche = resolveExpectedDaily(
    { accountType: '启航版', openedAt: daysAgo(365), usageTotal: 20000, usageDigest: 20000 },
    context
  );
  const pureUsage = 20000 / 365 * 0.55;
  const pureQuota = 359939 / 365 * 0.55;
  assert.ok(niche.value > pureUsage, '不能低到把躺平合法化');
  assert.ok(niche.value < pureQuota, '也不能高到按大套餐一刀切');
  // 几何平均的关键性质：差距越大越靠近实际用量。
  assert.ok(niche.value < pureUsage * 6, `期望不应超过实际用量的 6 倍，实际 ${niche.value / pureUsage}`);

  // 上年用量超过额度的客户，综合值高于额度——用得多就按多的算。
  const heavy = resolveExpectedDaily(
    { accountType: '启航版', openedAt: daysAgo(365), usageTotal: 3600000, usageDigest: 3600000 },
    context
  );
  assert.ok(heavy.value > pureQuota);
});

test('定制额度按累计口径推导，套餐重置不再需要修正项', () => {
  const context = makeContext();
  // 定制尊享版：当前余额 240 万 + 开户至今累计消耗 190 万 = 这辈子拿到过 430 万。
  // 旧口径是「余额 + 近365天消耗 − 近365天重置」，要靠充值流水去减掉重置增量，
  // 而业务明确说过那份流水「不是很准」。累计口径里重置只是「又发了一笔」，
  // 天然被 balance + usageTotal 正确计入，不需要任何修正项。
  const base = { accountType: '定制尊享版', balance: 2400000, usageTotal: 1900000, usageDigest: 1900000 };

  // 不满一年不放大：年数下限是 1，他买的那一单本来就按年计。
  const rookie = resolveQuota({ ...base, openedAt: daysAgo(180) }, context);
  assert.equal(Math.round(rookie.value), 4300000);
  assert.equal(rookie.usesPackage, false);

  // 满一年整：年数正好 1。
  const oneYear = resolveQuota({ ...base, openedAt: daysAgo(365) }, context);
  assert.equal(Math.round(oneYear.value), 4300000);

  // 满两年：同样的累计量摊到两年，年额度减半——否则老客户会被当成买了双倍。
  // 这里余额压得低，让年化值高于余额下限，单独把年化这一步测出来。
  const twoYears = resolveQuota(
    { accountType: '定制尊享版', balance: 1000000, usageTotal: 5000000, openedAt: daysAgo(730) },
    context,
  );
  assert.equal(Math.round(twoYears.value), 3000000, '(100万 + 500万) ÷ 2 年');

  // 但年化不会把额度压到低于当前余额——那会反过来低估一个刚充完钱、还没开始用的客户。
  // base 满两年时年化值是 215 万，低于他手上的 240 万，下限必须兜住。
  const floored = resolveQuota({ ...base, openedAt: daysAgo(730) }, context);
  assert.equal(Math.round(floored.value), 2400000, '年化 215 万低于余额 240 万，取余额');
});

test('有统一套餐的版本不受重置影响，因为分子是常量', () => {
  const context = makeContext();
  const withReset = resolveExpectedDaily(
    { accountType: '启航版', balance: 2600000, usageTotal: 1700000, usageDigest: 1700000,},
    context
  );
  assert.equal(withReset.source, '套餐额度');
  assert.equal(Math.round(withReset.value), Math.round(359939 / 365 * 0.55));
});

test('正在起量的客户单独归因，不和稳定在低位的混为一谈', () => {
  const context = makeContext();
  const base = {
    accountType: '启航版', balance: 359939, usageTotal: 0, usageDigest: 0,
    averageReplyRate: 80, lastUsedDate: daysAgo(1),
  };
  // 两者近7天日均相同、达成率都未及格，差别只在近30天的基数。
  const ramping = scoreCustomerHealth({ ...base, usageRecent: 7 * 200, usageWindow: 30 * 80 }, context);
  const stuck = scoreCustomerHealth({ ...base, usageRecent: 7 * 200, usageWindow: 30 * 200 }, context);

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
  assert.deepEqual(resolveDailyUsage({ usageRecent: 7000, usageWindow: 30000 }), { value: 1000, days: 30 });
  // 只在最近 7 天用过（7-30 天区间无消耗）→ 分母 7，不被 30 稀释掉四分之三。
  assert.deepEqual(resolveDailyUsage({ usageRecent: 7000, usageWindow: 7000 }), { value: 1000, days: 7 });
  // 两种情况日均都是 1000——这正是「按实际天数」要达到的效果。
  assert.equal(resolveDailyUsage({ usageWindow: 0 }).value, 0);
});

test('期望取额度日均的 55%，刚好用完套餐是 182% 达成', () => {
  const result = scoreCustomerHealth({
    accountType: '启航版',
    usageRecent: 7 * Math.round(359939 / 365),
    usageWindow: 30 * Math.round(359939 / 365),
    usageTotal: 80000, usageDigest: 80000,
    balance: 280000,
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


test('分数只剩两维：速率达成与额度消化，其余全部移出', () => {
  const result = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 0, balance: 360000, averageReplyRate: 0, lastUsedDate: daysAgo(10) },
    makeContext()
  );
  const keys = result.dimensions.map((d) => d.key).sort();
  assert.deepEqual(keys, ['digest', 'usage']);
  // 旧结构的 dormancy/balance/reply 共 45 分权重，抹平后对排序的贡献只有
  // 0.0006 / 0.0163 / 0.0092，且 85.9% 的客户靠它们开局白送 40 分。
  assert.equal(COMPUTE_HEALTH_CONFIG.weights.dormancy, undefined);
  assert.equal(COMPUTE_HEALTH_CONFIG.weights.balance, undefined);
  assert.equal(COMPUTE_HEALTH_CONFIG.weights.reply, undefined);
  assert.ok(result.score >= 0 && result.score <= 100);
});

test('余额续航不再加分：撑得久的客户不能因此拿高分', () => {
  const context = makeContext();
  // 同样的达成率与消化率，唯一差别是余额——余额多 10 倍不该改变健康分。
  const thin = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 7 * 180, usageWindow: 30 * 180, balance: 40000, usageTotal: 180000, usageDigest: 180000 },
    context
  );
  const fat = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 7 * 180, usageWindow: 30 * 180, balance: 400000, usageTotal: 180000, usageDigest: 180000 },
    context
  );
  assert.equal(thin.score, fat.score, '余额不进分数，只进到期冻结这根独立的轴');
  // 但到期冻结必须把两者分开——钱多且用不掉的才是要先做的。
  assert.ok(fat.frozen > thin.frozen);
});

test('额度消化是独立维度：这个月冲得猛不代表这一单买对了', () => {
  const context = makeContext();
  // 消化维要在册满 30 天才生效（见下一个测试）。
  const base = {
    accountType: '创世版', openedAt: daysAgo(400), balance: 2400000,
    usageRecent: 7 * 6000, usageWindow: 30 * 6000,
  };
  // 达成率相同，唯一差别是这一年总共用掉多少额度。
  const fastButOversold = scoreCustomerHealth({ ...base, usageTotal: 100000, usageDigest: 100000 }, context);
  const steady = scoreCustomerHealth({ ...base, usageTotal: 1600000, usageDigest: 1600000 }, context);
  const digestOf = (r) => r.dimensions.find((d) => d.key === 'digest').value;
  assert.ok(digestOf(fastButOversold) < 0.2, '一年只用掉 4% 额度，消化维必须低');
  assert.equal(digestOf(steady), 1, '一年用掉 62% 额度，超过 55% 满分线');
  assert.ok(steady.score - fastButOversold.score >= 20, '两维必须真的拉开差距');
});

test('未满一年的客户消化维弃权：刚买的人算力当然还没动', () => {
  const context = makeContext();
  // 新客户，全年消耗的绝大部分发生在最近 30 天，达成率 119%——健康的新客户。
  const rookie = {
    accountType: '定制尊享版', balance: 9397243, usageRecent: 141933, usageWindow: 537541,
    usageTotal: 605429, usageDigest: 605429, lastUsedDate: daysAgo(1),
  };
  const result = scoreCustomerHealth(rookie, context);
  assert.equal(
    result.dimensions.find((d) => d.key === 'digest').value, null,
    '不能把「他才买了一个月」算成「他没用」'
  );
  assert.ok(result.score >= 75, `健康的新客户应落在最好一档，实际 ${result.score}`);

  // 但弃权不会放走真正的问题客户——好坏的信息全在速率维里。
  // 蜀客集团同为新客户，达成率仅 12%，照样在最底档。
  const slowRookie = scoreCustomerHealth({
    accountType: '定制尊享版', balance: 25270622, usageRecent: 45880, usageWindow: 132722,
    usageTotal: 165388, usageDigest: 165388, lastUsedDate: daysAgo(1),
  }, context);
  assert.equal(slowRookie.band.key, 'stuck');

  // 到期冻结这根轴天生与客龄无关：按当前速度往前推，烧得慢的沉淀就是大。
  assert.ok(slowRookie.frozen > 2e7, '新客户身份不能掩盖 1 亿点烧不掉的事实');
});

test('正式版未启用且无充值的客户得 0 分，不靠余额续航白拿分', () => {
  const result = scoreCustomerHealth(
    { accountType: '创世版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 2600000, averageReplyRate: 85, lastUsedDate: null },
    makeContext({ medianDailyByVersion: { 创世版: 26000 } })
  );
  // 用量 0、从未使用、无充值；余额与回复率让出权重 → 三个 0 分维度，总分必须是 0。
  assert.equal(result.score, 0);
});

test('趋势降级为横切标记：断崖仍要被标出来，但不再稀释两个真维度', () => {
  const context = makeContext();
  const base = {
    accountType: '创世版',
    balance: 2600000,
    averageReplyRate: 78,
    lastUsedDate: daysAgo(1),
    usageTotal: 6400000, usageDigest: 6400000,
  };
  // 断崖判据现在读数据层算好的 dropRate / anomalyScore（近5日 vs 近20日）。
  const collapsing = scoreCustomerHealth({
    ...base, usageRecent: 7 * 19500, usageWindow: 30 * 52000,
    dailyShort: 19500, dailyAnomaly: 52000, dropRate: 0.625, anomalyScore: -2.6,
  }, context);
  assert.equal(collapsing.reason, HEALTH_REASONS.collapsing);
  assert.ok(
    collapsing.markers.some((m) => m.key === 'collapsing'),
    '断崖必须出现在横切标记里，否则等于从视野里消失'
  );
  assert.equal(collapsing.dimensions.find((d) => d.key === 'trend'), undefined, '趋势不再是打分维度');
});

test('余额告急是续费触发器不是风险：用得最狠的客户不该被打成问题', () => {
  const context = makeContext();
  // 达成率远超期望、余额快见底——这是马上要复购的客户。
  const burningFast = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 7 * 1600, usageWindow: 30 * 1600, balance: 16000, usageTotal: 340000, usageDigest: 340000, averageReplyRate: 80 },
    context
  );
  assert.notEqual(burningFast.reason, HEALTH_REASONS.balanceRisk, '不再作为归因');
  const renewal = burningFast.markers.find((m) => m.key === 'renewal');
  assert.ok(renewal && renewal.renewal === true, '应标成续费机会而不是风险');
  assert.ok(burningFast.score >= 75, `用得最狠的客户应落在最好一档，实际 ${burningFast.score}`);
});

test('归因优先级：正式版未启用优先，长期未使用再按 180 天细分', () => {
  const context = makeContext();
  const neverUsed = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 360000, lastUsedDate: null },
    context
  );
  assert.equal(neverUsed.reason, HEALTH_REASONS.neverUsed);

  const dormant = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 12000, lastUsedDate: daysAgo(120) },
    context
  );
  assert.equal(dormant.reason, HEALTH_REASONS.deepDormant);
});


test('从未使用过的客户单独归因，指向交付而非运营', () => {
  const result = scoreCustomerHealth(
    { accountType: '旗舰版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 100000, lastUsedDate: null },
    makeContext()
  );
  assert.equal(result.neverUsed, true);
  assert.equal(result.dormantDays, null);
  assert.equal(result.reason, HEALTH_REASONS.neverUsed);
});

test('断崖下滑要求原本达标，基数太小的比值不算断崖', () => {
  // 基数太小：日均从 5 点掉到 1 点也是 80% 降幅，但他本来就没用起来。
  // 故意给一个很负的标准分：即使这次下跌在统计上确实异常，
  // 体量门槛仍要把他挡在断崖之外——他的问题是几乎没在用，不是突然停了。
  const tiny = scoreCustomerHealth({
    accountType: '卓越版', usageRecent: 7 * 1, usageWindow: 30 * 5,
    balance: 1000000, averageReplyRate: 75, lastUsedDate: daysAgo(1),
    usageTotal: 1000000, usageDigest: 1000000,
    dailyShort: 1, dailyAnomaly: 5, dropRate: 0.8, anomalyScore: -3.2,
  }, makeContext());
  assert.equal(tiny.reason, HEALTH_REASONS.underUsed, '基数太小应归用量不足而不是断崖');

  const result = scoreCustomerHealth({
    accountType: '卓越版',
    usageRecent: 1400,          // 日均 1000
    usageWindow: 30 * 1200,    // 日均 6000
    balance: 1000000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
    usageTotal: 1000000, usageDigest: 1000000,
    dailyShort: 1000, dailyAnomaly: 6000, dropRate: 0.833, anomalyScore: -2.4,
  }, makeContext());
  assert.equal(result.reason, HEALTH_REASONS.collapsing);
});

test('近30天整月零消耗单列归因，与「用量不足」的动作不同', () => {
  const result = scoreCustomerHealth({
    accountType: '启航版', usageRecent: 0, usageWindow: 0, balance: 359939,
    lastUsedDate: daysAgo(45), usageTotal: 100000, usageDigest: 100000,
  }, makeContext());
  // 距最后使用 45 天，够不上 60 天沉睡线，但整月没动——推动扩用之前得先问清为什么停。
  assert.equal(result.reason, HEALTH_REASONS.recentlyStopped);
  assert.match(result.action, /先搞清为什么停了/);
  assert.match(result.detail, /近 30 天零消耗/);
});

test('分数分档边界', () => {
  assert.equal(resolveBand(88).key, 'digesting');
  assert.equal(resolveBand(75).key, 'digesting');
  assert.equal(resolveBand(74).key, 'slow');
  assert.equal(resolveBand(45).key, 'slow');
  assert.equal(resolveBand(44).key, 'settling');
  assert.equal(resolveBand(20).key, 'settling');
  assert.equal(resolveBand(19).key, 'stuck');
  assert.equal(resolveBand(0).key, 'stuck');
});

test('档名只用一套词汇、天然有序，不用问就懂', () => {
  // 前一版叫「在消化 / 消化偏慢 / 算力在沉淀 / 算力基本不动」，业务直接问
  // 「这四个都是什么意思」——后两个都像「没在动」，分不出差别。
  assert.deepEqual(
    COMPUTE_HEALTH_CONFIG.bands.map((band) => band.label),
    ['消耗达标', '消耗偏慢', '消耗很少', '几乎没消耗']
  );
  // 档位描述行为（消耗速度），不描述结果（到期会冻结多少）——
  // 实测冻结率并不随档单调（25% / 69% / 53% / 95%），拿结果当档名会说错话。
  COMPUTE_HEALTH_CONFIG.bands.forEach((band) => {
    assert.match(band.label, /消耗/);
  });
});

test('到期冻结：按现在的速度，到合同到期还有多少点用不掉', () => {
  const context = makeContext();
  // 余额 180 万，日均 1,000 点，合同还剩 300 天 → 能烧掉 30 万，冻结 150 万。
  // 到期时未用完的余额会被冻结（续费后恢复），这不是假想量。
  const row = {
    balance: 360000, usageRecent: 7 * 200, usageWindow: 30 * 200,
    serviceExpiresAt: new Date(NOW.getTime() + 300 * 86400000).toISOString().slice(0, 10),
  };
  // 到期日只有日期、now 带时区，天数取整到天；断言两者的关系而不是硬编码天数。
  const days = resolveDaysToExpiry(row, context);
  assert.ok(Math.abs(days - 300) <= 1, `剩余天数应约等于 300，实际 ${days}`);
  assert.equal(resolveFrozenAtExpiry(row, context), 360000 - 200 * days);

  // 停用的客户日均为 0 → 整笔余额都会冻结。
  assert.equal(
    resolveFrozenAtExpiry({ ...row, usageRecent: 0, usageWindow: 0 }, context),
    360000
  );

  // 烧得比余额还快的不出负数。
  assert.equal(resolveFrozenAtExpiry({ ...row, usageRecent: 7 * 10000, usageWindow: 30 * 10000 }, context), 0);

  // 已过期的剩余天数为 0，整笔冻结——他们现在就用不了了。
  const expired = { ...row, serviceExpiresAt: '2026-01-01' };
  assert.equal(resolveDaysToExpiry(expired, context), 0);
  assert.equal(resolveFrozenAtExpiry(expired, context), 360000);

  // 没有到期日时退回 365 天老口径，不让接口故障导致整列失效。
  const noExpiry = { ...row, serviceExpiresAt: null };
  assert.equal(resolveDaysToExpiry(noExpiry, context), null);
  assert.equal(resolveFrozenAtExpiry(noExpiry, context), Math.max(0, 360000 - 200 * 365));
});

test('同版本活跃中位数只统计有消耗客户', () => {
  const medians = buildMedianDailyByVersion([
    { accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7 },
    { accountType: '启航版', usageRecent: 700, usageWindow: 30 * (700) / 7 },     // 日均 100
    { accountType: '启航版', usageRecent: 2100, usageWindow: 30 * (2100) / 7 },    // 日均 300
    { accountType: '启航版', usageRecent: 3500, usageWindow: 30 * (3500) / 7 },    // 日均 500
  ]);
  assert.equal(medians['启航版'], 300);
});

test('整批汇总：合同有效且已启用的正式版进健康分，试用免费版单独计数', () => {
  const rows = [
    { owner: '甲公司', accountType: '启航版', usageRecent: 7 * 800, usageWindow: 30 * (7 * 800) / 7, balance: 360000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usageTotal: 360000, usageDigest: 360000,},
    { owner: '乙公司', accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 1000000, lastUsedDate: daysAgo(120) },
    { owner: '丙公司', accountType: '试用版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 2000, lastUsedDate: null },
    { owner: '丁公司', accountType: '免费版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 400, lastUsedDate: null },
    { owner: 'VOC测试', accountType: '创世版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 2600000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.formalCount, 2, '正式版只有甲乙两家');
  assert.equal(result.trialCount, 1);
  assert.equal(result.excludedCount, 1);
  assert.equal(result.noiseCount, 1, '测试账号应被剔除且不计入任何分群');
  assert.equal(result.rows.length, 2);

  const bandCounts = Object.fromEntries(result.byBand.map((band) => [band.key, band.count]));
  assert.equal(bandCounts.digesting, 1);
  assert.equal(bandCounts.stuck, 1, '合同有效的长期未使用客户仍属于正式客户健康分');
  // 每一档都必须同时给出人数与金额——只有人数没有金额的档下不了决定。
  result.byBand.forEach((band) => {
    assert.equal(typeof band.balance, 'number', `${band.label} 缺金额`);
    assert.equal(typeof band.frozen, 'number', `${band.label} 缺沉淀`);
  });
  // 交叉表只放健康分客户。过期续约与正式版未启用由另一张卡承载——
  // 此前两处画同一批人（433 家 1.79 亿一分不差），重复源必然漂移。
  assert.equal(result.crossTable.length, COMPUTE_HEALTH_CONFIG.bands.length);
  assert.equal(result.crossTable.some((row) => row.key === 'parked'), false);
  const crossCount = result.crossTable.reduce((sum, row) => sum + row.count, 0);
  assert.equal(crossCount, result.scoredCount, '交叉表合计应等于可评分人数');

  // 「健康」不进归因排行——它不需要动作，健康客户数由分档条承担。
  const reasons = result.byReason.map((item) => item.reason);
  assert.equal(reasons.includes(HEALTH_REASONS.healthy), false);
  // 长期未使用的乙公司仍在正式客户健康归因中，不进入转化续约卡。
  const dormantReason = result.byReason.find((item) => item.reason === HEALTH_REASONS.deepDormant);
  assert.equal(dormantReason.count, 1);
  assert.equal(result.activeFormalRows.length, 2);
  assert.equal(result.expiredRows.length, 0);
  assert.equal(result.formalNeverUsedRows.length, 0);
});

test('归因带具体量化细节，而不是只给一个笼统标签', () => {
  const context = makeContext();

  const underUsed = scoreCustomerHealth({
    accountType: '启航版',
    usageRecent: 7 * 80, usageWindow: 30 * (7 * 80) / 7,
    balance: 360000,
    averageReplyRate: 75,
    lastUsedDate: daysAgo(1),
  }, context);
  assert.equal(underUsed.reason, HEALTH_REASONS.underUsed);
  assert.match(underUsed.detail, /日均 80 点/);
  assert.match(underUsed.detail, /仅达期望 [\d,]+ 点的 \d+%/);

  const dormant = scoreCustomerHealth({
    accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 1000000, lastUsedDate: daysAgo(120),
  }, context);
  assert.equal(dormant.detail, '已 120 天未使用，余额尚有 1,000,000 点');

  // 低回复率改为横切标记：它与达成率秩相关只有 0.067，是独立的一根轴，
  // 但排在归因优先级最末时，显示出来的那批人中位达成率 122%、中位健康分 95——
  // 在「问题排行」上展示全盘最健康的客户。
  const lowReply = scoreCustomerHealth({
    accountType: '启航版',
    usageRecent: 7 * 1000,
    usageWindow: 30 * 1000,
    balance: 360000,
    averageReplyRate: 47,
    lastUsedDate: daysAgo(1),
    usageTotal: 360000, usageDigest: 360000,
  }, context);
  assert.notEqual(lowReply.reason, HEALTH_REASONS.lowReply, '不再作为归因');
  assert.ok(lowReply.markers.some((m) => m.key === 'lowReply' && /47%/.test(m.label)));
});

test('归因分组同时给中位与平均，差距大时两个都显示', () => {
  const rows = [
    { owner: '甲', accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 1000, lastUsedDate: daysAgo(200) },
    { owner: '乙', accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 800, lastUsedDate: daysAgo(300) },
    { owner: '丙', accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 600, lastUsedDate: daysAgo(900) },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const group = result.byReason.find((item) => item.reason === HEALTH_REASONS.churned);
  assert.equal(group.count, 3);
  // 中位 300 天是这组的典型情况；平均被 900 天那条拉到 467 天。
  // 两个都给出来，才看得出这组是被极端值拉偏的。
  assert.match(group.detail, /中位 300 天/);
  assert.match(group.detail, /平均 467 天/);
});

test('归因排行一律按涉及余额排序，不再有置顶特权', () => {
  const rows = [
    // 用量不足：钱多。
    { owner: '大户甲', accountType: '创世版', usageRecent: 7 * 80, usageWindow: 30 * 80, balance: 2400000, averageReplyRate: 85, lastUsedDate: daysAgo(1), usageTotal: 100000, usageDigest: 100000,},
    // 整月停用：钱少。
    ...Array.from({ length: 4 }, (_, index) => ({
      owner: `小户${index}`, accountType: '企业版', usageRecent: 0, usageWindow: 0, balance: 1000,
      averageReplyRate: 85, lastUsedDate: daysAgo(40),
      usageTotal: 40000, usageDigest: 40000,
    })),
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  // 此前「有硬时间窗的先排」把只占 0.1% 金额的「余额告急」顶到第一行，
  // 下面压着 9.97 亿的用量不足——排序 hack 制造的紧迫感和钱的分布完全脱节。
  assert.equal(result.byReason[0].reason, HEALTH_REASONS.underUsed);
  assert.ok(result.byReason[0].balance > result.byReason[1].balance);
  assert.equal(result.byReason[0].topShare, 1, '成员不足 20 个时前 20 覆盖全部金额');
});

test('归因分组超过 20 个成员时覆盖率反映头部集中度', () => {
  const rows = [
    { owner: '巨户', accountType: '创世版', usageRecent: 7 * 80, usageWindow: 30 * 80, balance: 18000000, averageReplyRate: 85, lastUsedDate: daysAgo(1), usageTotal: 100000, usageDigest: 100000,},
    ...Array.from({ length: 30 }, (_, index) => ({
      owner: `小户${index}`, accountType: '创世版', usageRecent: 7 * 80, usageWindow: 30 * 80, balance: 200000,
      averageReplyRate: 85, lastUsedDate: daysAgo(1),
      usageTotal: 100000, usageDigest: 100000,
    })),
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const group = result.byReason.find((item) => item.reason === HEALTH_REASONS.underUsed);
  assert.equal(group.count, 31);
  // 前 20 个 = 巨户 9000 万 + 19 个小户 1900 万，占总额 1.2 亿的 90.8%。
  assert.ok(group.topShare > 0.9 && group.topShare < 0.92, `实际 ${group.topShare}`);
});

test('长期未使用留在正式客户健康分，只有正式版未启用被剥离', () => {
  const rows = [
    { owner: '活跃甲', accountType: '启航版', usageRecent: 7 * 800, usageWindow: 30 * (7 * 800) / 7, balance: 360000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usageTotal: 360000, usageDigest: 360000,},
    { owner: '沉睡乙', accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 360000, lastUsedDate: daysAgo(80) },
    { owner: '沉睡丙', accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 1000000, lastUsedDate: daysAgo(120) },
    { owner: '从未启用丁', accountType: '旗舰版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 100000, lastUsedDate: null },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.formalCount, 4);
  assert.equal(result.parkedCount, 1, '只有正式版未启用从健康分剥离');
  assert.equal(result.scoredCount, 3, '合同有效且曾使用过的客户全部进入健康分');
  assert.deepEqual(result.activeFormalRows.map((row) => row.owner), ['活跃甲', '沉睡乙', '沉睡丙']);
  assert.deepEqual(result.formalNeverUsedRows.map((row) => row.owner), ['从未启用丁']);

  // 长期未使用进入健康分档与行动归因；正式版未启用不进入。
  assert.equal(result.byBand.reduce((sum, band) => sum + band.count, 0), 3);
  assert.equal(result.byReason.some((item) => item.reason === HEALTH_REASONS.deepDormant), true);
  assert.equal(result.byReason.some((item) => item.reason === HEALTH_REASONS.neverUsed), false);

  // 正式版未启用进入转化续约汇总，不与健康分重复。
  const neverUsed = result.parkedSegments.find((item) => item.reason === HEALTH_REASONS.neverUsed);
  assert.equal(neverUsed.count, 1);
  assert.equal(result.formalNeverUsedCount, 1);
  assert.equal(result.formalNeverUsedBalance, 100000);

  // 明细表仍要查得到这些客户的分数与主因。
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows.find((row) => row.owner === '沉睡丙').health.reason, HEALTH_REASONS.deepDormant);
});

test('长期未使用只当行动归因，不再占分数权重', () => {
  // 旧结构给沉睡 25 分权重（第二高），实测抹平后对分数排序的贡献只有 0.0006——
  // 现在长期未使用客户仍进入健康分，但天数继续只决定行动原因，不重复占分数权重。
  assert.equal(COMPUTE_HEALTH_CONFIG.weights.dormancy, undefined);
  assert.equal(
    COMPUTE_HEALTH_CONFIG.markerScales.dormancy.zero,
    COMPUTE_HEALTH_CONFIG.dormancyDeepDays,
    '判定刻度仍与剥离门槛同源'
  );
});

test('正式版未启用优先于过期续约，即使合同已过期也不重复归类', () => {
  const rows = [
    {
      owner: '未启用且过期', accountType: '卓越版', serviceExpiresAt: isoDaysAhead(-30),
      usageRecent: 0, usageWindow: 0, usageTotal: 0, usageDigest: 0, balance: 100000, lastUsedDate: null,
    },
    {
      owner: '使用过且过期', accountType: '卓越版', serviceExpiresAt: isoDaysAhead(-30),
      usageRecent: 0, usageWindow: 0, usageTotal: 50000, usageDigest: 50000, balance: 400000, lastUsedDate: daysAgo(60),
    },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  assert.deepEqual(result.formalNeverUsedRows.map((row) => row.owner), ['未启用且过期']);
  assert.deepEqual(result.expiredRows.map((row) => row.owner), ['使用过且过期']);
  assert.equal(result.formalNeverUsedRows[0].health.renewalOpportunity, null);
  assert.ok(result.expiredRows[0].health.renewalOpportunity);
});

test('缺失到期日不误判过期，仍按是否曾使用划分正式客户与待激活客户', () => {
  const rows = [
    {
      owner: '已使用但无到期日', accountType: '卓越版', serviceExpiresAt: null,
      usageRecent: 700, usageWindow: 3000, usageTotal: 50000, balance: 400000, lastUsedDate: daysAgo(1),
    },
    {
      owner: '未使用且无到期日', accountType: '卓越版', serviceExpiresAt: null,
      usageRecent: 0, usageWindow: 0, usageTotal: 0, balance: 100000, lastUsedDate: null,
    },
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.deepEqual(result.activeFormalRows.map((row) => row.owner), ['已使用但无到期日']);
  assert.deepEqual(result.formalNeverUsedRows.map((row) => row.owner), ['未使用且无到期日']);
  assert.equal(result.expiredRows.length, 0);
});

test('长期未使用再按 180 天切成长期与超长期，两者都留在正式客户健康分', () => {
  const context = makeContext();
  const recallable = scoreCustomerHealth(
    { accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 400000, lastUsedDate: daysAgo(120) },
    context
  );
  const churned = scoreCustomerHealth(
    { accountType: '卓越版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 1960, lastUsedDate: daysAgo(300) },
    context
  );

  assert.equal(recallable.reason, HEALTH_REASONS.deepDormant);
  assert.match(recallable.action, /重点召回/);
  assert.equal(churned.reason, HEALTH_REASONS.churned);
  assert.match(churned.action, /不优先投入/);
  // 合同仍有效，所以两类都在健康分分母；原因仍可区分以指导不同动作。
  assert.equal(recallable.scoreable, true);
  assert.equal(churned.scoreable, true);
  assert.match(recallable.detail, /余额尚有/);
  assert.match(churned.detail, /余额仅剩/);
});

test('正式、过期续约、正式版未启用、试用版四组互斥且完整', () => {
  const rows = [
    { owner: '长期甲', accountType: '卓越版', serviceExpiresAt: isoDaysAhead(90), usageRecent: 0, usageWindow: 0, usageTotal: 1000, balance: 400000, lastUsedDate: daysAgo(90) },
    { owner: '超长期乙', accountType: '卓越版', serviceExpiresAt: isoDaysAhead(90), usageRecent: 0, usageWindow: 0, usageTotal: 1000, balance: 1960, lastUsedDate: daysAgo(300) },
    { owner: '过期丙', accountType: '启航版', serviceExpiresAt: isoDaysAhead(-10), usageRecent: 0, usageWindow: 0, usageTotal: 1000, balance: 1980, lastUsedDate: daysAgo(40) },
    { owner: '未启用丁', accountType: '旗舰版', serviceExpiresAt: isoDaysAhead(-10), usageRecent: 0, usageWindow: 0, usageTotal: 0, balance: 100000, lastUsedDate: null },
    trialRow({ owner: '试用戊' }),
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.deepEqual(result.activeFormalRows.map((row) => row.owner), ['长期甲', '超长期乙']);
  assert.deepEqual(result.expiredRows.map((row) => row.owner), ['过期丙']);
  assert.deepEqual(result.formalNeverUsedRows.map((row) => row.owner), ['未启用丁']);
  assert.deepEqual(result.trialRows.map((row) => row.owner), ['试用戊']);
  assert.equal(result.scoredCount, 2);
  assert.equal(result.parkedCount, 2);
  const allOwners = [
    ...result.activeFormalRows,
    ...result.expiredRows,
    ...result.formalNeverUsedRows,
    ...result.trialRows,
  ].map((row) => row.owner);
  assert.equal(new Set(allOwners).size, rows.length);
});

test('长期未使用门槛为 60 天，但跨过门槛仍可评分', () => {
  const context = makeContext();
  const justUnder = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 360000, lastUsedDate: daysAgo(59) },
    context
  );
  const justOver = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 30 * (0) / 7, balance: 360000, lastUsedDate: daysAgo(61) },
    context
  );
  assert.notEqual(justUnder.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justUnder.scoreable, true);
  assert.equal(justOver.reason, HEALTH_REASONS.deepDormant);
  assert.equal(justOver.scoreable, true);
});

// 在试试用夹具：默认开通 40 天、还剩 30 天到期，两个窗口的行为由调用方给。
function trialRow(overrides = {}) {
  return {
    owner: '试用甲',
    accountType: '试用版',
    balance: 1000,
    usageTotal: 1000,
    openedAt: daysAgo(40).slice(0, 10),
    serviceExpiresAt: isoDaysAhead(30),
    activeDaysShort: 0,
    usageShort: 0,
    usagePrevShort: 0,
    ...overrides,
  };
}

const trialTier = (overrides) => scoreTrial(trialRow(overrides), makeContext(), TRIAL_HEALTH_CONFIG);

test('试用判档只看活跃天数与两周用量对比，不看额度也不看消耗进度', () => {
  // 同样烧掉 90% 赠额的两个账号，一个这周天天在用、一个早就停了，
  // 必须判成完全不同的档——旧的 scoreTrialConversion 用「已用 ÷ 赠额」画进度条，
  // 这两个人会拿到同一个 90 分。
  const stillUsing = trialTier({
    balance: 100, usageTotal: 900, activeDaysShort: 6, usageShort: 300, usagePrevShort: 200,
  });
  const longGone = trialTier({
    balance: 100, usageTotal: 900, activeDaysShort: 0, usageShort: 0, usagePrevShort: 0,
  });
  assert.equal(stillUsing.tier.key, 'growing');
  assert.equal(longGone.tier.key, 'longStopped');

  // 反过来只烧掉 5% 但天天在用的，是合格试用——绝对用量不参与判档。
  const smallButActive = trialTier({
    balance: 1900, usageTotal: 100, activeDaysShort: 7, usageShort: 40, usagePrevShort: 38,
  });
  assert.equal(smallButActive.tier.key, 'steady');
  assert.equal(smallButActive.qualified, true);
});

test('「这周停了」与「早就不用了」必须分开：只差上周用没用过', () => {
  // 实测近 7 日零消耗的 430 个在试账号里，420 个上周也是零。
  // 合成一档就把真正这周才断的 10 个人埋掉，而那 10 个是唯一救得回来的。
  const justStopped = trialTier({ activeDaysShort: 0, usageShort: 0, usagePrevShort: 260 });
  const longStopped = trialTier({ activeDaysShort: 0, usageShort: 0, usagePrevShort: 0 });
  assert.equal(justStopped.tier.key, 'justStopped');
  assert.equal(longStopped.tier.key, 'longStopped');
  assert.notEqual(justStopped.action, longStopped.action);
});

test('已过期与开通不满 7 天的不判档，也不进合格率分母', () => {
  // 过期账号的「近 7 日零消耗」是号被关掉，不是客户不想用。
  // 实测在试 561 个、已过期 2,479 个，不剥离的话七档里 82% 是被关掉的号。
  const expired = trialTier({ serviceExpiresAt: isoDaysAhead(-1), activeDaysShort: 0 });
  assert.equal(expired.tier, null);
  assert.equal(expired.state.key, 'expired');
  assert.equal(expired.judged, false);

  // 开通第 3 天，窗口没走完，活跃天数天然到不了 4 天——先判档会打成「断续在用」。
  const fresh = trialTier({ openedAt: daysAgo(3).slice(0, 10), activeDaysShort: 3, usageShort: 90 });
  assert.equal(fresh.state.key, 'observing');
  assert.equal(fresh.judged, false);

  // 到期日在未来但已用满观察期的，正常判档。
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 100, usagePrevShort: 100 }).judged, true);
});

test('上周零、这周有量是「涨」不是除零，两周都零到不了趋势判定', () => {
  // prev = 0 时写成比值会得到 Infinity、写成 0/0 会被判成「平」，
  // 而「上周一点没用、这周用起来了」是能找到的最强起量信号。
  const rampedUp = trialTier({ activeDaysShort: 5, usageShort: 320, usagePrevShort: 0 });
  assert.equal(rampedUp.tier.key, 'growing');

  // 两周都零的账号在活跃天数那一步就被判成停用，走不到这里。
  assert.equal(trialTier({ activeDaysShort: 0, usageShort: 0, usagePrevShort: 0 }).tier.key, 'longStopped');
});

test('涨跌各留 20% 死区，用两个 7 日窗口的总量比而不是逐日递增', () => {
  // 实测近 60 天开通的 263 个试用里，严格一天比一天多的只有 8 个（3.0%）——
  // 那不是趋势是噪声，所以用窗口总量比把单日波动平掉。
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 121, usagePrevShort: 100 }).tier.key, 'growing');
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 119, usagePrevShort: 100 }).tier.key, 'steady');
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 81, usagePrevShort: 100 }).tier.key, 'steady');
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 79, usagePrevShort: 100 }).tier.key, 'shrinking');
});

test('活跃门槛是 4 天不是 7 天，周末不该把正常作息的客户判成不合格', () => {
  // 实测试用账号周一至周三各约 320 个活跃、周六 246 / 周日 254（掉 20–23%），
  // 任意 7 天窗口必含两个周末；卡「每天都有」只剩 47 人，放到 4 天是 83 人。
  assert.equal(TRIAL_HEALTH_CONFIG.activeDaysQualified, 4);
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 100, usagePrevShort: 100 }).tier.key, 'steady');
  assert.equal(trialTier({ activeDaysShort: 3, usageShort: 100, usagePrevShort: 100 }).tier.key, 'intermittent');
});

test('排序分只是排序键：最好一档满分 100，不判档的没有分', () => {
  // 档位本身才是结论，这个数只给明细表排序用，不参与任何平均分。
  assert.equal(trialTier({ activeDaysShort: 7, usageShort: 300, usagePrevShort: 100 }).sortScore, 100);
  assert.equal(trialTier({ activeDaysShort: 5, usageShort: 60, usagePrevShort: 100 }).sortScore, 30);
  assert.equal(trialTier({ serviceExpiresAt: isoDaysAhead(-1) }).sortScore, null);
});

test('整批汇总输出试用七档与两个不判档状态，合格率分母只算判过档的', () => {
  const rows = [
    { owner: '正式甲', accountType: '启航版', usageRecent: 7 * 800, usageWindow: 30 * (7 * 800) / 7, balance: 360000, averageReplyRate: 82, lastUsedDate: daysAgo(1), usageTotal: 360000, usageDigest: 360000 },
    trialRow({ owner: '试用乙', activeDaysShort: 6, usageShort: 300, usagePrevShort: 200 }),
    trialRow({ owner: '试用丙', usageTotal: 0, balance: 2040 }),
    trialRow({ owner: '试用丁', activeDaysShort: 0, usagePrevShort: 180 }),
    trialRow({ owner: '试用戊', serviceExpiresAt: isoDaysAhead(-5) }),
  ];
  const result = buildComputeHealth(rows, { now: NOW });

  assert.equal(result.trialRows.length, 4);
  const byTier = Object.fromEntries(result.trialTiers.map((tier) => [tier.key, tier.count]));
  assert.equal(byTier.growing, 1);
  assert.equal(byTier.neverUsed, 1);
  assert.equal(byTier.justStopped, 1);
  const byState = Object.fromEntries(result.trialStates.map((state) => [state.key, state.count]));
  assert.equal(byState.expired, 1);

  // 已过期的那个不进分母：3 个判过档，1 个合格。
  assert.equal(result.trialJudgedCount, 3);
  assert.equal(result.trialQualifiedCount, 1);
  assert.equal(Math.round(result.trialQualifiedRate * 100), 33);
  // 试用版不进健康分的分档与均值。
  assert.equal(result.byBand.reduce((sum, band) => sum + band.count, 0), 1);
});

test('已退款客户按运营备注剔除，不只看客户名', () => {
  // 退款通常写在备注里而不是改客户名。实测 5 个备注写着「已退款」的正式客户
  // 共 1,234 万点仍留在盘子里，其中一家 457 万点曾被算进长期未使用客户的可召回金额。
  const rows = [
    { owner: '正常甲', accountType: '启航版', usageRecent: 7 * 800, usageWindow: 30 * 800, balance: 360000, lastUsedDate: daysAgo(1), usageTotal: 360000, usageDigest: 360000 },
    { owner: '某某公司', accountType: '卓越版', usageRecent: 0, usageWindow: 0, balance: 914626, lastUsedDate: daysAgo(82), opsRemark: '已退款 / 已退款' },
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
    { accountType: '旗舰版', usageRecent: 0, usageWindow: 0, balance: 207274, lastUsedDate: null, usageTotal: 44051, usageDigest: 44051,},
    makeContext()
  );
  assert.equal(stoppedLongAgo.neverUsed, false);
  assert.notEqual(stoppedLongAgo.reason, HEALTH_REASONS.neverUsed);

  const totalLagged = scoreCustomerHealth(
    {
      accountType: '旗舰版', usageRecent: 0, usageWindow: 1200, balance: 207274,
      lastUsedDate: null, usageTotal: 0, usageDigest: 0,
    },
    makeContext()
  );
  assert.equal(totalLagged.neverUsed, false, '任一使用窗口有记录就不能归为未启用');

  // 真正从未用过的仍然判从未启用。
  const trulyNever = scoreCustomerHealth(
    { accountType: '旗舰版', usageRecent: 0, usageWindow: 0, balance: 100000, lastUsedDate: null, usageTotal: 0, usageDigest: 0,},
    makeContext()
  );
  assert.equal(trulyNever.reason, HEALTH_REASONS.neverUsed);
});

test('爬坡中必须有绝对量下限，小基数的比值不算爬坡', () => {
  const context = makeContext();
  // 近30天日均 7 点涨到 40 点也是 +471%，但绝对量微不足道。
  // 实测不加下限时 98 个「爬坡中」里 42 个（2.16 亿）近7天日均不到期望的 20%。
  const noise = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 7 * 40, usageWindow: 30 * 7, balance: 359939, lastUsedDate: daysAgo(1) },
    context
  );
  assert.equal(noise.reason, HEALTH_REASONS.underUsed, '基数太小不能算爬坡');

  // 绝对量够的才算真爬坡：期望日均约 2,712 点，近7天日均 1,200 点已过 20% 线。
  const real = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 7 * 240, usageWindow: 30 * 80, balance: 359939, lastUsedDate: daysAgo(1) },
    context
  );
  assert.equal(real.reason, HEALTH_REASONS.rampingUp);
});

test('先做谁：分数低且沉淀高的那一格直接给出清单', () => {
  const rows = [
    // 分数低、沉淀高——要先做的。
    { owner: '大沉淀', accountType: '创世版', usageRecent: 7 * 80, usageWindow: 30 * 80, balance: 2400000, lastUsedDate: daysAgo(1), usageTotal: 40000, usageDigest: 40000 },
    // 分数低但沉淀小——不值得投人力。
    { owner: '小沉淀', accountType: '企业版', usageRecent: 7 * 10, usageWindow: 30 * 10, balance: 10000, lastUsedDate: daysAgo(1), usageTotal: 600, usageDigest: 600 },
    // 分数高——不进清单。
    { owner: '健康户', accountType: '启航版', usageRecent: 7 * 800, usageWindow: 30 * 800, balance: 60000, lastUsedDate: daysAgo(1), usageTotal: 280000, usageDigest: 280000 },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  assert.equal(result.focus.count, 1);
  assert.equal(result.focus.rows[0].owner, '大沉淀');
  // 清单按到期冻结降序——分数排不出存量。
  assert.ok(result.focus.frozen > 0);
});

test('消化率分母按在册天数折算，新客户不再被当成「买大了用不掉」', () => {
  const context = makeContext();
  // 启航版额度 1,799,695。在册 30 天、按期望水位（额度×0.55/365/天）消耗的客户，
  // 一个月用掉约 81,300 点——折算后消化率恰好落在 0.55 满分点，与老客户同一把尺子。
  const monthOld = {
    accountType: '启航版', openedAt: daysAgo(30), balance: 340000,
    usageDigest: Math.round(359939 * 0.55 / 365 * 30),
  };
  const ratio = resolveDigestRatio(monthOld, context);
  assert.ok(Math.abs(ratio - 0.55) < 0.01, `折算后应约等于 0.55，实际 ${ratio}`);

  // 不折算的话同一个客户只有 0.045——会被判成几乎没消化。
  const unprorated = monthOld.usageDigest / 359939;
  assert.ok(unprorated < 0.05);

  // 在册超过观察窗之后，分母就是「观察窗那 180 天」对应的额度，不再随客龄继续放大。
  const yearOld = { ...monthOld, openedAt: daysAgo(400), usageTotal: 180000, usageDigest: 180000 };
  const windowQuota = 359939 * 180 / 365;
  assert.ok(Math.abs(resolveDigestRatio(yearOld, context) - 180000 / windowQuota) < 1e-9);
});

test('在册不足 30 天弃权；取不到开通日时整维弃权，不再给粗代理', () => {
  const context = makeContext();
  const base = { accountType: '启航版', balance: 340000, usageTotal: 10000, usageDigest: 10000 };
  // 样本太短，一周波动就能把比值甩到两端。
  assert.equal(resolveDigestRatio({ ...base, openedAt: daysAgo(10) }, context), null);
  assert.ok(resolveDigestRatio({ ...base, openedAt: daysAgo(31) }, context) > 0);

  // 取不到开通日时整维弃权。旧写法退回 usagePriorYear>0 的粗代理（秩相关只有 0.768），
  // 但实测 openedAt 覆盖 5750/5750 = 100%，这条路走不到；真走到了，
  // 给一个不可靠的代理值不如老实说「这一维算不了」，让权重重新归一化。
  assert.equal(resolveDigestRatio({ ...base }, context), null);

  assert.equal(resolveTenureDays({ openedAt: null }, context), null);
  assert.equal(Math.round(resolveTenureDays({ openedAt: daysAgo(90) }, context)), 90);
});

test('过期天数按北京时间日历日计算：当天为 0，昨天为 1', () => {
  const context = makeContext({ now: new Date('2026-07-27T23:59:59+08:00') });
  assert.equal(resolveDaysSinceExpiry({ serviceExpiresAt: '2026-07-27' }, context), 0);
  assert.equal(resolveDaysSinceExpiry({ serviceExpiresAt: '2026-07-26' }, context), 1);
  assert.equal(resolveDaysSinceExpiry({ serviceExpiresAt: '2026-07-28' }, context), -1);
  // UTC 时间落到北京时间 7 月 27 日，仍应与锚点算同一天。
  assert.equal(resolveDaysSinceExpiry({ serviceExpiresAt: '2026-07-26T16:30:00Z' }, context), 0);
  assert.equal(isExpired({ serviceExpiresAt: '2026-07-27' }, context), true);
  assert.equal(isExpired({ serviceExpiresAt: '2026-07-28' }, context), false);
});

test('续签机会只在最终分数取整，按 75/45/20 分为高、中、低、极低', () => {
  const continuous = resolveRenewalOpportunity(50, 2);
  assert.ok(Math.abs(continuous.recencyScore - 100 * (1 - 2 / 180)) < 1e-9);
  assert.equal(continuous.score, 74, '不能先把时效分取整，否则该边界会误算成 75');

  assert.equal(resolveRenewalOpportunity(50, 0).tier.key, 'high');
  assert.equal(resolveRenewalOpportunity(90, 180).tier.key, 'medium');
  assert.equal(resolveRenewalOpportunity(40, 180).tier.key, 'low');
  assert.equal(resolveRenewalOpportunity(38, 180).tier.key, 'veryLow');
  assert.deepEqual(
    RENEWAL_OPPORTUNITY_CONFIG.tiers.map(({ key, label, action, min, max }) => ({ key, label, action, min, max })),
    [
      { key: 'high', label: '高', action: '优先续签', min: 75, max: 100 },
      { key: 'medium', label: '中', action: '重点争取', min: 45, max: 74 },
      { key: 'low', label: '低', action: '批量确认', min: 20, max: 44 },
      { key: 'veryLow', label: '极低', action: '低成本触达', min: 0, max: 19 },
    ]
  );
});

test('续签机会随健康分提高而不降、随过期时间增加而不升，180 天后时效分归零', () => {
  assert.ok(resolveRenewalOpportunity(80, 30).score > resolveRenewalOpportunity(40, 30).score);
  assert.ok(resolveRenewalOpportunity(60, 30).score > resolveRenewalOpportunity(60, 120).score);
  assert.equal(resolveRenewalOpportunity(60, 180).recencyScore, 0);
  assert.equal(resolveRenewalOpportunity(60, 365).recencyScore, 0);
});

test('过期客户单独成段，不打分——他们消耗不了，「用得够不够」没有意义', () => {
  const context = makeContext();
  const expired = {
    accountType: '卓越版', serviceExpiresAt: '2026-03-31', balance: 400000,
    usageRecent: 0, usageWindow: 0, lastUsedDate: daysAgo(120),
  };
  assert.equal(isExpired(expired, context), true);

  const result = scoreCustomerHealth(expired, context);
  // 对已经使用过的客户，合同到期解释了下面所有的长期未使用/零消耗状态。
  assert.equal(result.reason, HEALTH_REASONS.expired);
  assert.equal(result.scoreable, false);
  assert.match(result.action, /销售谈续约/);
  assert.match(result.detail, /余额冻结待续约/);
  assert.equal(result.daysSinceExpiry, 118);
  assert.equal(result.renewalOpportunity.score, Math.round(
    (result.score + 100 * (1 - result.daysSinceExpiry / 180)) / 2
  ));
  assert.ok(result.renewalOpportunity.tier.action);

  // 未过期的同样条件客户仍走长期未使用口径。
  const alive = scoreCustomerHealth({ ...expired, serviceExpiresAt: '2027-03-31' }, context);
  assert.equal(alive.reason, HEALTH_REASONS.deepDormant);

  // 没有到期日时不能误判成过期。
  assert.equal(isExpired({ serviceExpiresAt: null }, context), false);
});

test('过期续约与合同有效的超长期未使用分开，分别进入续约与健康汇总', () => {
  const rows = [
    // 过期大户：余额冻结、续费即恢复，是最强的续约筹码。
    { owner: '过期大户', accountType: '卓越版', serviceExpiresAt: '2026-05-31', balance: 1000000, usageRecent: 0, usageWindow: 0, lastUsedDate: daysAgo(300) },
    // 超长期未使用：合同还在有效期内，人却不用了。
    { owner: '超长期未使用', accountType: '启航版', serviceExpiresAt: '2027-06-30', balance: 1960, usageRecent: 0, usageWindow: 0, lastUsedDate: daysAgo(300) },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  const bySegment = Object.fromEntries(result.parkedSegments.map((item) => [item.reason, item]));
  assert.equal(bySegment[HEALTH_REASONS.expired].count, 1);
  assert.equal(bySegment[HEALTH_REASONS.expired].balance, 1000000);
  const dormantReason = result.byReason.find((item) => item.reason === HEALTH_REASONS.churned);
  assert.equal(dormantReason.count, 1);
  // 两段动作相反：一个是销售去谈，一个留在健康卡低成本触达。
  assert.match(bySegment[HEALTH_REASONS.expired].action, /续约/);
  assert.match(dormantReason.action, /不优先投入/);
  assert.equal(result.expiredCount, 1);
  assert.equal(result.expiredBalance, 1000000);
  assert.equal(result.renewalTiers.length, 4);
  assert.equal(result.renewalTiers.reduce((sum, tier) => sum + tier.count, 0), result.expiredCount);
  assert.equal(result.renewalTiers.reduce((sum, tier) => sum + tier.balance, 0), result.expiredBalance);
  assert.deepEqual(
    result.renewalTiers.map(({ key, action }) => ({ key, action })),
    [
      { key: 'high', action: '优先续签' },
      { key: 'medium', action: '重点争取' },
      { key: 'low', action: '批量确认' },
      { key: 'veryLow', action: '低成本触达' },
    ]
  );
  assert.ok(
    Math.abs(result.byBand.reduce((sum, band) => sum + band.frozenShare, 0) - 1) < 1e-9,
    '健康分档的冻结占比只以合同有效、已启用正式客户为分母'
  );
});

test('分档下钻只排除过期续约与未启用，长期未使用仍在健康分', () => {
  const rows = [
    { owner: '活跃', accountType: '启航版', usageRecent: 7 * 80, usageWindow: 30 * 80, balance: 359939, lastUsedDate: daysAgo(1), serviceExpiresAt: '2027-06-30' },
    { owner: '已过期', accountType: '启航版', usageRecent: 0, usageWindow: 0, balance: 359939, lastUsedDate: daysAgo(1), serviceExpiresAt: '2026-01-01' },
    { owner: '已沉睡', accountType: '启航版', usageRecent: 0, usageWindow: 0, balance: 359939, lastUsedDate: daysAgo(120), serviceExpiresAt: '2027-06-30' },
  ];
  const result = buildComputeHealth(rows, { now: NOW });
  // 过期客户照样有 band（用于计算续签机会），但不进 byBand；长期未使用仍进入。
  const parked = result.rows.filter((row) => !row.health.scoreable);
  assert.equal(parked.length, 1);
  parked.forEach((row) => assert.ok(row.health.band, '过期客户仍应有 band，供续签机会计算'));

  // 页面的分档下钻必须同时判 scoreable，否则 chip 上的数字与表格行数对不上。
  const bandCount = result.byBand.reduce((sum, band) => sum + band.count, 0);
  const naive = result.rows.filter((row) => row.health.band).length;
  assert.equal(bandCount, 2, 'byBand 统计合同有效且已启用的正式客户');
  assert.equal(naive, 3, '不判 scoreable 会多筛出 1 个过期客户');
});

test('未使用天数不可考时给 null，不能把 Infinity 渲染到页面上', () => {
  // 数据源最早只追到 538 天前，更早停用的客户 lastUsedDate 为空，
  // resolveDormancy 给的是 { days: Infinity }——直接 Math.round 会印出英文 Infinity。
  const result = scoreCustomerHealth(
    { accountType: '启航版', usageRecent: 0, usageWindow: 0, balance: 359912, lastUsedDate: null, usageTotal: 100000, usageDigest: 100000 },
    makeContext()
  );
  assert.equal(result.dormantDays, null);
  assert.doesNotMatch(result.detail, /Infinity/);
  assert.match(result.detail, /超过一年半/);
});

test('权重按客龄分段：越新越看速率，满一年才两维等权', () => {
  const context = makeContext();
  const tierOf = (days) => resolveTenureTier({ openedAt: daysAgo(days) }, context);

  assert.equal(tierOf(30).key, 'rookie');
  assert.deepEqual({ ...tierOf(30).weights }, { usage: 80, digest: 20 });
  assert.equal(tierOf(200).key, 'mid');
  assert.deepEqual({ ...tierOf(200).weights }, { usage: 65, digest: 35 });
  assert.equal(tierOf(400).key, 'veteran');
  assert.deepEqual({ ...tierOf(400).weights }, { usage: 50, digest: 50 });

  // 取不到开通日时统一落最保守的一档（速率占 80%），不再按 usagePriorYear 猜老/新。
  assert.equal(resolveTenureTier({}, context).key, 'rookie');
});

test('折算修偏差、分段权重修可靠性——两件事都要做', () => {
  const context = makeContext();
  // 同样达成 119%、同样消化率偏低的客户，只差客龄。
  const base = {
    accountType: '定制尊享版', balance: 9397243, usageRecent: 141933, usageWindow: 537541,
    usageTotal: 605429, usageDigest: 605429, lastUsedDate: daysAgo(1), serviceExpiresAt: '2027-12-31',
  };
  const rookie = scoreCustomerHealth({ ...base, openedAt: daysAgo(40) }, context);

  // 新客户：速率维占 80%，消化维只占 20%——他那 40 天的历史样本方差太大，
  // 就算折算后没有系统性偏低，也不该和一年的老客户同权。
  assert.equal(rookie.tenureTier.key, 'rookie');
  assert.equal(rookie.dimensions.find((d) => d.key === 'usage').weight, 80);
  assert.equal(rookie.dimensions.find((d) => d.key === 'digest').weight, 20);
  assert.ok(rookie.score >= 75, `健康的新客户应落在最好一档，实际 ${rookie.score}`);

  // 但降权不会放走真正的问题客户——好坏的信息全在速率维里。
  // 蜀客集团同为新客户，达成率只有 12%。
  const slowRookie = scoreCustomerHealth({
    accountType: '定制尊享版', openedAt: daysAgo(40), balance: 25270622,
    usageRecent: 45880, usageWindow: 132722, usageTotal: 165388, usageDigest: 165388,
    lastUsedDate: daysAgo(1), serviceExpiresAt: '2027-12-31',
  }, context);
  assert.equal(slowRookie.band.key, 'stuck');
  assert.ok(slowRookie.frozen > 2e7, '新客户身份不能掩盖 1 亿点烧不掉的事实');
});

test('每个客龄档的权重都合计为 100，配置改动不会静默失衡', () => {
  const total = Object.values(COMPUTE_HEALTH_CONFIG.weights).reduce((sum, value) => sum + value, 0);
  assert.equal(total, 100);
  COMPUTE_HEALTH_CONFIG.tenureWeightTiers.forEach((tier) => {
    const tierTotal = Object.values(tier.weights).reduce((sum, value) => sum + value, 0);
    assert.equal(tierTotal, 100, `${tier.label} 权重合计应为 100`);
  });
  // 档位按 minDays 降序排列，resolveTenureTier 靠这个顺序取第一个命中项。
  const mins = COMPUTE_HEALTH_CONFIG.tenureWeightTiers.map((tier) => tier.minDays);
  assert.deepEqual(mins, [...mins].sort((a, b) => b - a));
});

test('余额即将耗尽排在断崖之前——烧完是断崖的原因，不是并列现象', () => {
  const context = makeContext();
  // 崩塌前日均 5 万，余额只剩 20 万——按原速率撑不过 4 天，
  // 观察到的「跌」至少一部分是没积分了的机械结果，不该叫断崖。
  const burnedOut = scoreCustomerHealth({
    accountType: '创世版', openedAt: daysAgo(200), serviceExpiresAt: '2027-06-30',
    balance: 200000, usageRecent: 7 * 15000, usageWindow: 30 * 50000,
    usageTotal: 9000000, usageDigest: 9000000, lastUsedDate: daysAgo(1),
    dailyShort: 15000, dailyAnomaly: 50000, dropRate: 0.70, anomalyScore: -3.2,
  }, context);
  assert.equal(burnedOut.reason, HEALTH_REASONS.balanceExhausted);
  assert.match(burnedOut.detail, /积分快烧光了/);
  // 动作必须是催充值，不是「排查是否停用」——客成照后者打过去会很尴尬。
  assert.match(burnedOut.action, /催充值/);

  // 同样的跌幅与标准分，但余额撑得过短窗 → 仍然是断崖，动作也不一样。
  const trueCollapse = scoreCustomerHealth({
    accountType: '创世版', openedAt: daysAgo(200), serviceExpiresAt: '2027-06-30',
    balance: 5000000, usageRecent: 7 * 15000, usageWindow: 30 * 50000,
    usageTotal: 9000000, usageDigest: 9000000, lastUsedDate: daysAgo(1),
    dailyShort: 15000, dailyAnomaly: 50000, dropRate: 0.70, anomalyScore: -3.2,
  }, context);
  assert.equal(trueCollapse.reason, HEALTH_REASONS.collapsing);
});

test('到期缺口是冻结的另一侧，且地平线夹在一年内', () => {
  const context = makeContext();
  // 日均 1000、余额 10 万、合同还剩 300 天 → 要烧 30 万，缺口 20 万。
  const short = {
    accountType: '卓越版', balance: 100000, serviceExpiresAt: null,
    usageRecent: 7 * 1000, usageWindow: 30 * 1000,
  };
  const withExpiry = { ...short, serviceExpiresAt: isoDaysAhead(300) };
  // 期望值用引擎自己算出的剩余天数推，不写死：resolveDaysToExpiry 会把「今天」算掉，
  // 写死 300 天会因为这一天的差异挂在一个与被测逻辑无关的地方。
  const daysLeft = resolveDaysToExpiry(withExpiry, context);
  assert.equal(Math.round(resolveShortfallAtExpiry(withExpiry, context)), daysLeft * 1000 - 100000);
  // 同一个客户「剩太多」那一侧必须是 0——两侧不可能同时成立。
  assert.equal(resolveFrozenAtExpiry(withExpiry, context), 0);

  // 合同长到 2031 年也只按一年算：否则会印出「提前 1690 天烧完」这种读不出意义的数。
  const longContract = { ...short, serviceExpiresAt: isoDaysAhead(1980) };
  assert.equal(Math.round(resolveShortfallAtExpiry(longContract, context)), 365 * 1000 - 100000);

  // 没有到期日或没在消耗时缺口为 0，不猜。
  assert.equal(resolveShortfallAtExpiry(short, context), 0);
  assert.equal(resolveShortfallAtExpiry({ ...withExpiry, usageRecent: 0, usageWindow: 0 }, context), 0);
});
