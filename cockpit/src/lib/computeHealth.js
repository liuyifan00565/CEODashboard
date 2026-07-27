// 更新时间: 2026-07-27 CST
// 更新内容: 新增客户算力健康分引擎——版本分级基准、五维加权打分与互斥归因。

// 沉睡门槛：既是「剥离出健康分分母」的界线，也是沉睡维度打分刻度的零分线。
// 两者必须同源——否则超过门槛的客户已被剥离，刻度上那段区间永远用不到，
// 活跃客户在该维度最差也只能扣到三分之二。
const DORMANCY_THRESHOLD_DAYS = 60;

// 流失线：沉睡超过这个天数即视为实质死亡，与「沉睡待召回」分开。
// 依据是余额中位数的断崖——180 天以内各桶还有 20–160 万，
// 180–270 / 270–365 / 365+ 三桶塌到 9,847 / 9,992 / 9,872 点并完全走平，
// 且 365 天以上近一年只有 4% 再充过值（其余各桶 33–75%）。
// 两段人均余额差 3.8 倍（71.8 万 vs 18.8 万），混在一格会把运营人力稀释掉。
const CHURN_THRESHOLD_DAYS = 180;

// 归因排行里「前 N 个客户覆盖多少金额」的 N，也是运营一次能拉的清单长度。
export const TOP_LIST_SIZE = 20;

/**
 * 大促月的期望上调系数；其余月份由「全年加权和 = 12」反解，保证年度总量守恒。
 *
 * 2026-07-27 起默认关闭（空表 → 反解后所有月份都是 1.0）。
 * 曾按 618/双11 的直觉设为 { 5: 1.2, 6: 1.6, 10: 1.2, 11: 1.6, 12: 1.2 }，
 * 但落库日表不支持这个假设：2026-06（618 大促月）日均 3,872,152 点，
 * 2026-07（平峰月）日均 5,711,633 点——7 月反而高 47%，
 * 而该配置预期 6 月应当是 7 月的 2.15 倍，方向正好相反。
 *
 * 只有两个月数据、且平台在持续新增客户，季节性与业务增长分不开，
 * 所以不是「反过来配」而是「先不配」——不给所有客户的期望乘一个没有依据的系数。
 * 等日表攒满一年能做同比后，用真实数据标定并填回本表即自动生效，
 * 平峰月会重新配平，年度总量仍然守恒。
 */
const PROMOTION_COEFFICIENTS = Object.freeze({});

export function buildFestivalCoefficients(promotions = PROMOTION_COEFFICIENTS) {
  const promotionMonths = Object.keys(promotions).map(Number);
  const promotionTotal = Object.values(promotions).reduce((sum, value) => sum + value, 0);
  const offPeak = (12 - promotionTotal) / (12 - promotionMonths.length);

  return Object.freeze(Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => index + 1)
      .map((month) => [month, promotions[month] ?? offPeak])
  ));
}

// 权重与阈值集中在这里，调参不用改算法和界面。
export const COMPUTE_HEALTH_CONFIG = Object.freeze({
  // 六个维度的权重，合计 100；某维度无数据时按剩余权重归一化。
  // 「用得怎么样」拆成强度(usage)与趋势(trend)两项共 45——趋势是最早的流失信号，
  // 只进归因不进分数的话，用量腰斩的客户分数会纹丝不动。
  // 回复率只占 5：它多半是可修的配置问题，不代表客户要流失。
  weights: Object.freeze({ usage: 30, trend: 15, dormancy: 20, payment: 20, balance: 10, reply: 5 }),
  // 每个维度的「零分线 → 满分线」。
  scales: Object.freeze({
    usage: Object.freeze({ zero: 0.10, full: 1.0 }),      // 近7天日均 / 期望日均
    trend: Object.freeze({ zero: 0.3, full: 1.0 }),        // 近7日均 / 近30日均
    dormancy: Object.freeze({ zero: DORMANCY_THRESHOLD_DAYS, full: 3 }), // 距最后使用天数
    payment: Object.freeze({ zero: 180, full: 90 }),       // 距最近充值天数
    balance: Object.freeze({ zero: 7, full: 60 }),         // 余额可支撑天数
    reply: Object.freeze({ zero: 40, full: 80 }),          // AI 回复率
  }),
  // 复充次数对付费活跃度的折扣。
  paymentFrequencyFactors: Object.freeze({ single: 0.8, repeat: 0.9, loyal: 1 }),
  /**
   * 版本年度额度（点）。只收录**未动用账户余额众数有足够样本支撑**的版本——
   * 拿一个错的额度当分母，比没有额度更糟。
   *
   * 启航版：68 个未动用账户中 11 个余额为 1,800,000、6 个为 1,782,000，证据充分。
   *
   * 已剔除的版本与原因：
   * - 企业版（原记 200,000）：138 个未动用账户的余额众数是 **10,000**（59 个），
   *   是试用赠额量级而非套餐额度，原值高估约 20 倍。
   * - 旗舰版（原记 500,000）：141 个未动用账户众数同为 **10,000**（29 个），高估约 50 倍。
   *   两者合计 544 个客户此前被按错误标准判定，中位达成率只有 31%/32%——
   *   不是客户用得少，是及格线定高了几十倍。
   * - 卓越版 / 创世版 / 至尊版ultra：未动用账户仅 23 / 2 / 9 个，众数无统计意义。
   *
   * 拿到官方「版本 ↔ 价格 ↔ 积分额度 ↔ 服务期」表后应直接替换本表。
   */
  versionQuotas: Object.freeze({
    启航版: 1800000,
  }),
  // 归一化月度系数：全年加权和为 12，年度总量守恒，避免平峰期误判。
  festivalCoefficients: buildFestivalCoefficients(),
  // 免费版与个人版不打分：511 个客户里近 7 天有消耗的是 0 个，打出来的分只是噪音。
  excludedVersions: Object.freeze(['免费版', '个人版']),
  // 试用版走转化口径而不是健康分——见 scoreTrialConversion。
  trialVersion: '试用版',
  // 试用赠额：1,150 个未动用试用账户余额同为 10,000 点，证据很硬。
  trialGrantPoints: 10000,
  // 试用消耗进度的分档，判定「这个试用客户离转化有多近」。
  trialStages: Object.freeze([
    Object.freeze({ key: 'exhausted', label: '额度用尽', min: 1, owner: '销售', action: '试用额度已用完，立即推转化' }),
    Object.freeze({ key: 'engaged', label: '深度试用', min: 0.5, owner: '销售', action: '用掉过半，跟进转化意向' }),
    Object.freeze({ key: 'sampling', label: '浅尝', min: 0.01, owner: '客成', action: '刚开始用，推动场景落地' }),
    Object.freeze({ key: 'idle', label: '未启用', min: 0, owner: '售中', action: '给了额度没用，排查交付' }),
  ]),
  noisePattern: /测试|test|codex|demo|已退/i,               // 测试账号与已退客户
  qualifyRatio: 0.55,                                       // 及格线 = 期望日均的 55%
  recentPaymentDays: 30,                                    // 「已付费待启用」的充值时效
  // 超过这个天数没有算力消耗即判沉睡，并从健康分的分母中剥离：
  // 沉睡客户和活跃客户是两种状态，混在一个分母里会把活跃客户的健康度整体拉低，平均分就不能读了。
  // 但近 30 天有充值的客户不剥离——刚付钱的人按定义不是被放弃的人，
  // 否则最紧急的「已付费待启用」反而会消失在沉睡堆里。
  dormancyDeepDays: DORMANCY_THRESHOLD_DAYS,
  dormancyChurnedDays: CHURN_THRESHOLD_DAYS,
  trendCollapseRatio: 0.5,                                  // 近7日均 / 近30日均 低于此判断崖
  balanceRiskDays: 15,                                      // 余额告急门槛
  lowReplyRate: 60,
  // 最低档叫「危急」不叫「沉睡」：沉睡是「超过 60 天没动静」的独立状态，已单独剥离；
  // 这一档指的是仍在用但分数极低的活跃客户，两者不是一回事。
  bands: Object.freeze([
    Object.freeze({ key: 'healthy', label: '健康', min: 75 }),
    Object.freeze({ key: 'fair', label: '亚健康', min: 50 }),
    Object.freeze({ key: 'warn', label: '预警', min: 25 }),
    Object.freeze({ key: 'critical', label: '危急', min: 0 }),
  ]),
});

export const HEALTH_REASONS = Object.freeze({
  paidNotStarted: '已付费待启用',
  neverUsed: '从未启用',
  churned: '已流失',
  deepDormant: '沉睡待召回',
  collapsing: '断崖下滑',
  underUsed: '用量不足',
  balanceRisk: '余额告急',
  lowReply: '效果不佳',
  healthy: '健康',
});

// 归因的处置方向：分数说「多不健康」，归因说「找谁做什么」。
export const REASON_ACTIONS = Object.freeze({
  // timeCritical：有硬时间窗、且清单可穷尽的两类，排序时置顶。
  // 「余额告急」按定义余额就低，纯按金额排序会永远把它压到最后，
  // 但它是唯一会在几天内直接停摆的一类，压到最后就等于看不见。
  [HEALTH_REASONS.paidNotStarted]: { owner: '销售', action: '刚充值未启用，立即跟进开通', timeCritical: true },
  [HEALTH_REASONS.neverUsed]: { owner: '售中', action: '开户从未使用，排查交付与初始化' },
  [HEALTH_REASONS.churned]: { owner: '运营', action: '余额已见底，只做批量策略不投人力' },
  [HEALTH_REASONS.deepDormant]: { owner: '运营', action: '沉睡但余额尚存，重点召回' },
  [HEALTH_REASONS.collapsing]: { owner: '客成', action: '用量断崖，排查是否停用或换方案' },
  [HEALTH_REASONS.underUsed]: { owner: '客成', action: '低于本版本及格线，推动场景扩用' },
  [HEALTH_REASONS.balanceRisk]: { owner: '销售', action: '余额将尽，提醒充值', timeCritical: true },
  [HEALTH_REASONS.lowReply]: { owner: '客成', action: '回复率偏低，排查话术与配置' },
  [HEALTH_REASONS.healthy]: { owner: '', action: '保持观察' },
});

const DAY_MS = 24 * 60 * 60 * 1000;

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

// 线性映射：zero 处得 0 分，full 处得满分，两端截断。full 可以小于 zero（越小越好的维度）。
function linear(value, { zero, full }) {
  if (zero === full) return value >= full ? 1 : 0;
  return clamp01((value - zero) / (full - zero));
}

function daysBetween(from, to) {
  const start = from instanceof Date ? from : new Date(from);
  if (Number.isNaN(start.getTime())) return null;
  return (to.getTime() - start.getTime()) / DAY_MS;
}

export function isNoiseAccount(name, config = COMPUTE_HEALTH_CONFIG) {
  return config.noisePattern.test(String(name ?? ''));
}

export function getVersionGroup(accountType, config = COMPUTE_HEALTH_CONFIG) {
  const version = String(accountType ?? '');
  if (config.excludedVersions.includes(version)) return 'excluded';
  if (version === config.trialVersion) return 'trial';
  return 'formal';
}

export function getFestivalCoefficient(date, config = COMPUTE_HEALTH_CONFIG) {
  return config.festivalCoefficients[date.getMonth() + 1] ?? 1;
}

/**
 * 期望日均三级取值，有什么用什么：
 * 1. 客户自付——近 365 天算力充值总额 ÷ 365，最贴近该客户自己买了多少
 * 2. 版本额度——反推的套餐额度 ÷ 365
 * 3. 同版本活跃客户日均中位数——前两者都没有时兜底
 */
export function resolveExpectedDaily(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const coefficient = context.festivalCoefficient;
  const yearlyRecharge = num(row.recharge?.total365);
  const quota = num(config.versionQuotas[String(row.accountType ?? '')]);

  // 版本额度取「下限」而不是「替代品」：余额充足的老客户一年可能只补一点点，
  // 单看充值额会把期望定得极低，达成率算出 1804% 这种荒谬值（实测 P90）。
  // 取两者较大后 P90 回落到 133%，病态长尾消失。
  if (yearlyRecharge > 0 || quota > 0) {
    const basis = Math.max(yearlyRecharge, quota);
    return {
      value: basis / 365 * coefficient,
      source: basis === yearlyRecharge && yearlyRecharge > 0 ? '客户自付' : '版本额度',
    };
  }

  // 没有可信额度的版本，退到「同版本活跃客户日均中位数」——
  // 这是有数据支撑的现实水平，好过套一个来源不明的额度。
  const median = num(context.medianDailyByVersion?.[String(row.accountType ?? '')]);
  if (median > 0) {
    return { value: median * coefficient, source: '同版中位数' };
  }

  // 同版本也没有活跃样本时（例如定制尊享版这类逐客户不同的版本），
  // 退到该客户自身的年度可支配量：当前余额 + 年化消耗 = 期初余额 + 期内充值（恒等式）。
  const disposable = num(row.balance) + num(row.usage30d) / 30 * 365;
  return disposable > 0
    ? { value: disposable / 365 * coefficient, source: '自身规模' }
    : { value: 0, source: '无基准' };
}

/**
 * 试用版走转化口径，不走健康分。
 *
 * 试用客户的问题不是「用得够不够」而是「离转化有多近」，衡量的是**额度消耗进度**
 * 而不是日均达成率——后者需要知道试用期多长，而那个数据我们没有；
 * 消耗进度只需要赠额与当前余额，绕开了这个未知数。
 *
 * 权益 = max(标准赠额, 充值总额 + 当前余额)：充过值的试用客户权益更大，不能只按赠额算。
 */
export function scoreTrialConversion(row, config = COMPUTE_HEALTH_CONFIG) {
  const balance = num(row.balance);
  const granted = Math.max(config.trialGrantPoints, num(row.recharge?.total365) + balance);
  const consumed = Math.max(0, granted - balance);
  const progress = granted > 0 ? Math.min(1, consumed / granted) : 0;
  const stage = config.trialStages.find((item) => progress >= item.min) ?? config.trialStages.at(-1);

  return {
    progress,
    score: Math.round(progress * 100),
    stage,
    ...stage,
    granted,
    consumed,
    detail: balance <= 0
      ? `${points(granted)}试用额度已用尽`
      : `已用 ${points(consumed)} / ${points(granted)}（${Math.round(progress * 100)}%）`,
  };
}

// 本窗口有消耗即视为未沉睡；没有最后使用日期则是开户从未使用。
function resolveDormancy(row, context) {
  if (num(row.usage7d) > 0) return { days: 0, neverUsed: false };
  const days = row.lastUsedDate ? daysBetween(row.lastUsedDate, context.now) : null;
  if (days === null) return { days: Infinity, neverUsed: true };
  return { days, neverUsed: false };
}

function scoreDimensions(row, context, expected, dormancy, config) {
  const { scales, paymentFrequencyFactors } = config;
  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const balance = num(row.balance);
  const recharge = row.recharge ?? null;
  const rechargeAgeDays = recharge?.lastRechargedAt
    ? daysBetween(recharge.lastRechargedAt, context.now)
    : null;
  const rechargeCount = num(recharge?.count);
  const frequencyFactor = rechargeCount >= 3
    ? paymentFrequencyFactors.loyal
    : rechargeCount === 2 ? paymentFrequencyFactors.repeat : paymentFrequencyFactors.single;

  return [
    {
      key: 'usage',
      value: expected.value > 0 ? linear(daily7 / expected.value, scales.usage) : null,
    },
    {
      // 近 30 天也没有消耗时无从比较，交给沉睡维度表达；
      // 近7天归零但近30天有量的恰好是断崖下滑，比值 0 得 0 分，必须计入。
      key: 'trend',
      value: daily30 > 0 ? linear(daily7 / daily30, scales.trend) : null,
    },
    {
      key: 'dormancy',
      value: dormancy.days === Infinity ? 0 : linear(dormancy.days, scales.dormancy),
    },
    {
      key: 'payment',
      value: rechargeAgeDays === null ? 0 : linear(rechargeAgeDays, scales.payment) * frequencyFactor,
    },
    {
      // 零消耗客户「余额能撑很久」是不用造成的假象，不是健康。
      // 这一维只在有消耗时才成立，否则判为无数据让出权重——
      // 否则从未启用的客户会靠这一项白拿满分。
      key: 'balance',
      value: daily7 > 0 ? linear(balance / daily7, scales.balance) : null,
    },
    {
      // 零消耗时回复率恒为 0，那是「无数据」不是「效果差」，交给权重归一化处理。
      key: 'reply',
      value: daily7 > 0 ? linear(num(row.averageReplyRate), scales.reply) : null,
    },
  ];
}

function resolveReason(row, context, expected, dormancy, config) {
  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const balance = num(row.balance);
  const replyRate = num(row.averageReplyRate);
  const rechargeAgeDays = row.recharge?.lastRechargedAt
    ? daysBetween(row.recharge.lastRechargedAt, context.now)
    : null;

  if (rechargeAgeDays !== null && rechargeAgeDays <= config.recentPaymentDays && daily7 <= 0) {
    return HEALTH_REASONS.paidNotStarted;
  }
  if (dormancy.neverUsed) return HEALTH_REASONS.neverUsed;
  if (dormancy.days > config.dormancyChurnedDays) return HEALTH_REASONS.churned;
  if (dormancy.days > config.dormancyDeepDays) return HEALTH_REASONS.deepDormant;
  if (daily30 !== null && daily30 > 0 && daily7 / daily30 < config.trendCollapseRatio) {
    return HEALTH_REASONS.collapsing;
  }
  if (expected.value > 0 && daily7 < expected.value * config.qualifyRatio) {
    return HEALTH_REASONS.underUsed;
  }
  if (daily7 > 0 && balance / daily7 < config.balanceRiskDays) return HEALTH_REASONS.balanceRisk;
  if (daily7 > 0 && replyRate > 0 && replyRate < config.lowReplyRate) return HEALTH_REASONS.lowReply;
  return HEALTH_REASONS.healthy;
}

export function resolveBand(score, config = COMPUTE_HEALTH_CONFIG) {
  return config.bands.find((band) => score >= band.min) ?? config.bands.at(-1);
}

function points(value) {
  return `${Math.round(num(value)).toLocaleString('zh-CN')} 点`;
}

function ratioPct(value) {
  return `${Math.round(num(value) * 100)}%`;
}

// 单客户归因细节：光说「用量不足」等于没说，要带上到底差多少。
function resolveDetail(reason, metrics) {
  const { achievement, dormantDays, trendRatio, balanceDays, replyRate, rechargeAgeDays, expectedDaily, dailyUsage, balance } = metrics;

  switch (reason) {
    case HEALTH_REASONS.paidNotStarted:
      return `${Math.round(rechargeAgeDays)} 天前刚充值，${points(balance)}余额一次未用`;
    case HEALTH_REASONS.neverUsed:
      return `开户至今从未使用，${points(balance)}余额未动`;
    case HEALTH_REASONS.churned:
      return `已 ${Math.round(dormantDays)} 天未使用，余额仅剩 ${points(balance)}`;
    case HEALTH_REASONS.deepDormant:
      return `已 ${Math.round(dormantDays)} 天未使用，余额尚有 ${points(balance)}`;
    case HEALTH_REASONS.collapsing:
      return `日均 ${points(dailyUsage)}，较近 30 天 ${ratioPct(1 - trendRatio)} 降幅`;
    case HEALTH_REASONS.underUsed:
      return `日均 ${points(dailyUsage)}，仅达期望 ${points(expectedDaily)}的 ${ratioPct(achievement)}`;
    case HEALTH_REASONS.balanceRisk:
      return `按当前速率余额仅够 ${Math.round(balanceDays)} 天`;
    case HEALTH_REASONS.lowReply:
      return `AI 回复率 ${Math.round(replyRate)}%`;
    default:
      return `日均 ${points(dailyUsage)}，达期望 ${points(expectedDaily)}的 ${ratioPct(achievement)}`;
  }
}

/**
 * 归因分组的一句话概括，口径与该组的判定条件对应。
 * 一律取中位数而不是算术平均：达成率这类比值会被极端值带飞——
 * 期望基准很小而实际用量很大的客户能到几千倍，均值会算出「达期望的 47594%」这种废话。
 */
function resolveGroupDetail(reason, members) {
  if (!members.length) return '';
  const median = (pick) => {
    const values = members
      .map((row) => pick(row.health.metrics))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    if (!values.length) return null;
    return values[Math.floor(values.length / 2)];
  };
  const totalBalance = members.reduce((sum, row) => sum + num(row.balance), 0);

  switch (reason) {
    case HEALTH_REASONS.paidNotStarted:
      return `中位充值后 ${Math.round(median((m) => m.rechargeAgeDays) ?? 0)} 天仍未启用`;
    case HEALTH_REASONS.neverUsed:
      return `合计 ${points(totalBalance)}余额从未动用`;
    case HEALTH_REASONS.churned:
      return `中位已沉睡 ${Math.round(median((m) => m.dormantDays) ?? 0)} 天，余额中位仅 ${points(median((m) => m.balance) ?? 0)}`;
    case HEALTH_REASONS.deepDormant:
      return `中位已沉睡 ${Math.round(median((m) => m.dormantDays) ?? 0)} 天，余额中位 ${points(median((m) => m.balance) ?? 0)}`;
    case HEALTH_REASONS.collapsing:
      return `中位降幅 ${ratioPct(1 - (median((m) => m.trendRatio) ?? 0))}`;
    case HEALTH_REASONS.underUsed:
      return `中位只达期望的 ${ratioPct(median((m) => m.achievement) ?? 0)}`;
    case HEALTH_REASONS.balanceRisk:
      return `中位仅够 ${Math.round(median((m) => m.balanceDays) ?? 0)} 天`;
    case HEALTH_REASONS.lowReply:
      return `中位回复率 ${Math.round(median((m) => m.replyRate) ?? 0)}%`;
    default:
      return '';
  }
}

/**
 * 给单个客户打分。
 * row: { accountType, usage7d, usage30d, balance, averageReplyRate, lastUsedDate,
 *        recharge: { total365, count, lastRechargedAt } }
 * context: { now, festivalCoefficient, medianDailyByVersion }
 */
export function scoreCustomerHealth(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const expected = resolveExpectedDaily(row, context, config);
  const dormancy = resolveDormancy(row, context);
  const dimensions = scoreDimensions(row, context, expected, dormancy, config);
  const scored = dimensions.filter((dimension) => dimension.value !== null);
  const totalWeight = scored.reduce((sum, dimension) => sum + config.weights[dimension.key], 0);
  const weighted = scored.reduce((sum, dimension) => sum + dimension.value * config.weights[dimension.key], 0);
  const score = totalWeight > 0 ? Math.round(weighted / totalWeight * 100) : 0;
  const reason = resolveReason(row, context, expected, dormancy, config);

  // 沉睡、流失与从未启用的客户仍然打分（明细表要能查到），但不进健康分的分布与均值口径。
  const scoreable = ![
    HEALTH_REASONS.deepDormant,
    HEALTH_REASONS.churned,
    HEALTH_REASONS.neverUsed,
  ].includes(reason);

  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const metrics = {
    dailyUsage: daily7,
    expectedDaily: expected.value,
    achievement: expected.value > 0 ? daily7 / expected.value : 0,
    dormantDays: dormancy.neverUsed ? null : dormancy.days,
    trendRatio: daily30 > 0 ? daily7 / daily30 : null,
    balanceDays: daily7 > 0 ? num(row.balance) / daily7 : null,
    balance: num(row.balance),
    replyRate: num(row.averageReplyRate),
    rechargeAgeDays: row.recharge?.lastRechargedAt
      ? daysBetween(row.recharge.lastRechargedAt, context.now)
      : null,
  };

  return {
    score,
    band: resolveBand(score, config),
    reason,
    scoreable,
    ...REASON_ACTIONS[reason],
    detail: resolveDetail(reason, metrics),
    expectedDaily: Math.round(expected.value),
    baselineSource: expected.source,
    dailyUsage: Math.round(daily7),
    dormantDays: dormancy.neverUsed ? null : Math.round(dormancy.days),
    neverUsed: dormancy.neverUsed,
    metrics,
    dimensions: dimensions.map((dimension) => ({
      key: dimension.key,
      weight: config.weights[dimension.key],
      value: dimension.value,
    })),
  };
}

// 同版本活跃客户日均中位数，作为无充值也无额度时的兜底基准。
export function buildMedianDailyByVersion(rows) {
  const grouped = new Map();
  rows.forEach((row) => {
    if (num(row.usage7d) <= 0) return;
    const version = String(row.accountType ?? '');
    grouped.set(version, [...(grouped.get(version) ?? []), num(row.usage7d) / 7]);
  });

  return Object.fromEntries([...grouped.entries()].map(([version, values]) => {
    const sorted = values.sort((a, b) => a - b);
    return [version, sorted[Math.floor(sorted.length / 2)]];
  }));
}

/**
 * 对整批客户打分并汇总分布，供算力页直接渲染。
 * 只有正式版进入健康分；试用版和免费版单独计数。
 */
export function buildComputeHealth(rows, { now = new Date() } = {}, config = COMPUTE_HEALTH_CONFIG) {
  const cleanRows = rows.filter((row) => !isNoiseAccount(row.owner ?? row.nickName, config));
  const formalRows = cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'formal');
  const context = {
    now,
    festivalCoefficient: getFestivalCoefficient(now, config),
    medianDailyByVersion: buildMedianDailyByVersion(formalRows),
  };
  const scored = formalRows.map((row) => ({ ...row, health: scoreCustomerHealth(row, context, config) }));
  // 沉睡与从未启用的客户先剥离出去，剩下的活跃客户才是健康分要描述的对象。
  const activeRows = scored.filter((row) => row.health.scoreable);
  const parkedRows = scored.filter((row) => !row.health.scoreable);

  const byBand = config.bands.map((band) => {
    const members = activeRows.filter((row) => row.health.band.key === band.key);
    return {
      ...band,
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
      averageScore: members.length
        ? Math.round(members.reduce((sum, row) => sum + row.health.score, 0) / members.length)
        : 0,
    };
  });

  const reasonMap = new Map();
  activeRows
    // 「健康」不进归因排行：它不需要任何动作，占一行纯属浪费；
    // 而且分档条里已有「健康」一档，两个同名不同义的数字（无短板 vs 分数≥75）放在一起只会看混。
    .filter((row) => row.health.reason !== HEALTH_REASONS.healthy)
    .forEach((row) => {
      reasonMap.set(row.health.reason, [...(reasonMap.get(row.health.reason) ?? []), row]);
    });
  const byReason = [...reasonMap.entries()]
    .map(([reason, members]) => {
      const balance = members.reduce((sum, row) => sum + num(row.balance), 0);
      // 按余额降序取前 20 个能覆盖这条归因多少钱——直接回答「运营清单要拉多长」。
      const topBalance = [...members]
        .sort((a, b) => num(b.balance) - num(a.balance))
        .slice(0, TOP_LIST_SIZE)
        .reduce((sum, row) => sum + num(row.balance), 0);
      return {
        reason,
        ...REASON_ACTIONS[reason],
        detail: resolveGroupDetail(reason, members),
        count: members.length,
        balance,
        topShare: balance > 0 ? topBalance / balance : 1,
        averageScore: Math.round(members.reduce((sum, row) => sum + row.health.score, 0) / members.length),
      };
    })
    // 有硬时间窗的先排（几天内就会停摆或错过跟进窗口），其余按涉及余额降序——
    // 先看钱最多的，不是人最多的。
    .sort((a, b) => Number(Boolean(b.timeCritical)) - Number(Boolean(a.timeCritical)) || b.balance - a.balance);

  // 被剥离的两类各自成一段，仍然可点击下钻——剥离是不进分母，不是从视野里消失。
  const parkedSegments = [
    {
      reason: HEALTH_REASONS.deepDormant,
      label: '沉睡待召回',
      note: `${config.dormancyDeepDays}–${config.dormancyChurnedDays} 天无消耗，余额还在`,
    },
    {
      reason: HEALTH_REASONS.churned,
      label: '已流失',
      note: `超过 ${config.dormancyChurnedDays} 天无消耗，余额见底`,
    },
    { reason: HEALTH_REASONS.neverUsed, label: '从未启用', note: '开户至今零消耗' },
  ].map((segment) => {
    const members = parkedRows.filter((row) => row.health.reason === segment.reason);
    return {
      ...segment,
      ...REASON_ACTIONS[segment.reason],
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
      detail: resolveGroupDetail(segment.reason, members),
    };
  });

  // 试用版单独出转化分布：3000 个客户占全体 59%，整群排除等于看不见大半个盘子。
  const trialRows = cleanRows
    .filter((row) => getVersionGroup(row.accountType, config) === 'trial')
    .map((row) => ({ ...row, trial: scoreTrialConversion(row, config) }));
  const trialStages = config.trialStages.map((stage) => {
    const members = trialRows.filter((row) => row.trial.stage.key === stage.key);
    return {
      ...stage,
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
    };
  });

  return {
    rows: scored,
    byBand,
    byReason,
    parkedSegments,
    trialRows,
    trialStages,
    formalCount: formalRows.length,
    scoredCount: activeRows.length,
    parkedCount: parkedRows.length,
    trialCount: cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'trial').length,
    excludedCount: cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'excluded').length,
    noiseCount: rows.length - cleanRows.length,
    averageScore: activeRows.length
      ? Math.round(activeRows.reduce((sum, row) => sum + row.health.score, 0) / activeRows.length)
      : 0,
    dormancyThresholdDays: config.dormancyDeepDays,
    churnThresholdDays: config.dormancyChurnedDays,
    festivalCoefficient: context.festivalCoefficient,
  };
}
