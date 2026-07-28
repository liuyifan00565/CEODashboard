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
  // 五个维度的权重，合计 100；某维度无数据时按剩余权重归一化。
  // 「用得怎么样」拆成强度(usage)与趋势(trend)两项共 55——趋势是最早的流失信号，
  // 只进归因不进分数的话，用量腰斩的客户分数会纹丝不动。
  // 回复率只占 5：它多半是可修的配置问题，不代表客户要流失。
  // 充值流水口径不准，付费活跃维度已整体移除，其 20 分摊回用量、趋势与余额三项。
  weights: Object.freeze({ usage: 35, trend: 20, dormancy: 25, balance: 15, reply: 5 }),
  // 每个维度的「零分线 → 满分线」。
  scales: Object.freeze({
    usage: Object.freeze({ zero: 0.10, full: 1.0 }),      // 近7天日均 / 期望日均
    trend: Object.freeze({ zero: 0.3, full: 1.0 }),        // 近7日均 / 近30日均
    dormancy: Object.freeze({ zero: DORMANCY_THRESHOLD_DAYS, full: 3 }), // 距最后使用天数
    balance: Object.freeze({ zero: 7, full: 60 }),         // 余额可支撑天数
    reply: Object.freeze({ zero: 40, full: 80 }),          // AI 回复率
  }),
  // 期望折扣：年度额度摊到每天后打 55%，作为「应该用到」的水位。
  // 与 qualifyRatio 相乘决定实际及格线：0.55 × 0.70 = 套餐日均的 38.5%。
  // 两个数一起调时要保住这个乘积，否则及格的绝对水平会跟着漂。
  expectationDiscount: 0.55,
  /**
   * 有统一套餐额度的版本，未满一年时分子直接取套餐值（业务 2026-07-28 确认）。
   * 用固定值的额外好处：**免疫套餐重置**——实测 260 个客户（占有充值记录客户 12.4%）
   * 的余额在两次充值之间不降反升，是套餐被重置而非新购；
   * 若按「余额 + 近365天消耗」累加，这些客户的期望会虚高（重置回 1300 万的创世版客户可虚高 65%）。
   */
  versionQuotas: Object.freeze({
    启航版: 1799695,
    卓越版: 5000000,
    创世版: 12995911,
  }),
  /**
   * 逐客户推导额度的版本，分子取「当前余额 + 近365天消耗」。两类：
   * 1. 豪华版一客一议，没有统一套餐（业务明确：定制尊享版面议）；
   * 2. 企业版与旗舰版实测没有单一额度——买了包的客户额度连续分布
   *    （P50 分别约 8 万与 61 万，众数 10,000 那批是「开了版本没买算力包」的账户），
   *    硬给一个固定值必然错，只能逐客户算。
   */
  perCustomerQuotaVersions: Object.freeze(['至尊版', '至尊版pro', '至尊版ultra', '定制尊享版', '企业版', '旗舰版']),
  // 归一化月度系数：全年加权和为 12，年度总量守恒。当前空表 → 全部为 1（未启用）。
  festivalCoefficients: buildFestivalCoefficients(),
  // 免费版与个人版不打分：511 个客户里近 7 天有消耗的是 0 个，打出来的分只是噪音。
  excludedVersions: Object.freeze(['免费版', '个人版']),
  // 试用版走转化口径而不是健康分——见 scoreTrialConversion。
  trialVersion: '试用版',
  /**
   * 试用赠额。**10,200 不是 10,000**：取 428 个真实零消耗账户（余额即赠额原值）
   * 的众数，10,200 有 148 个、10,000 只有 106 个。
   *
   * 此处曾写「1,150 个未动用试用账户余额同为 10,000 点，证据很硬」——该结论复现不了，
   * 当前快照里余额恰为 10,000 的试用账户只有 115 个。
   *
   * 这个常量只用于兜底：赠额优先按客户自己拿到过的点数还原。实测只有 71% 的账户
   * 落在 9,900–11,000，另有 10.6% 在 1.1万–3万、6.5% 在 3万–10万，硬套单一赠额本身就是错的。
   */
  trialGrantPoints: 10200,
  // 试用三档按**是否还在用**分，不按消耗进度分。
  // 旧的「额度用尽/已启用/未启用」有两个毛病：一是消耗量算错（见 scoreTrialConversion），
  // 二是「已启用」2,400 人里消耗从 1 点到 9,999 点都有、近30天还在用的只有 9.6%，
  // 等于把一个死池子叫成「已启用」。
  trialStages: Object.freeze([
    Object.freeze({ key: 'active', label: '还在用', action: '近 30 天有消耗，跟进转化意向' }),
    Object.freeze({ key: 'stopped', label: '用过就停了', action: '试过但没留住，批量触达问原因' }),
    Object.freeze({ key: 'idle', label: '从未启用', action: '给了额度一点没动，排查交付' }),
  ]),
  noisePattern: /测试|test|codex|demo|已退/i,               // 测试账号与已退客户
  // 退款/停用会写在运营备注里而不是客户名里——只查客户名会漏掉 5 个已退款客户共 1,234 万点，
  // 其中一家 457 万点正被算进「沉睡待召回」的可召回金额。
  opsRemarkNoisePattern: /已退|退款/i,
  // 及格线 = 期望日均的 70%；乘上 expectationDiscount 后等于套餐日均的 38.5%
  // （16800 元套餐 20 万积分约 211 点/天）。
  qualifyRatio: 0.70,
  // 超过这个天数没有算力消耗即判沉睡，并从健康分的分母中剥离：
  // 沉睡客户和活跃客户是两种状态，混在一个分母里会把活跃客户的健康度整体拉低，平均分就不能读了。
  dormancyDeepDays: DORMANCY_THRESHOLD_DAYS,
  dormancyChurnedDays: CHURN_THRESHOLD_DAYS,
  trendCollapseRatio: 0.5,                                  // 近7日均 / 近30日均 低于此判断崖
  // 近7日均 / 近30日均 高于此视为正在起量：达成率虽未及格，但方向是对的，
  // 不该和「稳定在低位」的客户混为一谈。实测用量不足的客户中位比值只有 103%
  // （稳定低位），真正爬坡的占 17%。
  trendRampRatio: 1.5,
  // 爬坡的绝对量下限：近7天日均至少要到期望的 20%，否则比值只是小基数噪音。
  // 实测近30天日均 0–50 点的客户里 26% 会出现「涨≥1.5 倍」，而 ≥5000 点的只有 4%，
  // 噪音发生率差 6~8 倍。加上这条后 98 人 → 56 人，剔出的 42 人合计 2.16 亿。
  rampMinAchievement: 0.20,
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
  expired: '过期待续约',
  neverUsed: '从未启用',
  churned: '已流失',
  deepDormant: '沉睡待召回',
  collapsing: '断崖下滑',
  recentlyStopped: '近期停用',
  rampingUp: '爬坡中',
  underUsed: '用量不足',
  balanceRisk: '余额告急',
  lowReply: '效果不佳',
  healthy: '健康',
});

// 归因对应的动作。timeCritical 的一类有硬时间窗且清单可穷尽，排序时置顶——
// 「余额告急」按定义余额就低，纯按金额排序会永远把它压到最后，
// 但它是唯一会在几天内直接停摆的一类，压到最后就等于看不见。
export const REASON_ACTIONS = Object.freeze({
  [HEALTH_REASONS.expired]: { action: '合同到期、余额冻结，销售谈续约——未用完的额度就是筹码' },
  [HEALTH_REASONS.neverUsed]: { action: '开户从未使用，排查交付与初始化' },
  [HEALTH_REASONS.churned]: { action: '余额已见底，只做批量策略不投人力' },
  [HEALTH_REASONS.deepDormant]: { action: '沉睡但余额尚存，重点召回' },
  [HEALTH_REASONS.collapsing]: { action: '用量断崖，排查是否停用或换方案' },
  [HEALTH_REASONS.recentlyStopped]: { action: '整月没动静，先搞清为什么停了' },
  [HEALTH_REASONS.rampingUp]: { action: '正在起量，观察即可不必打扰' },
  [HEALTH_REASONS.underUsed]: { action: '低于应有水平，推动场景扩用' },
  [HEALTH_REASONS.balanceRisk]: { action: '余额将尽，提醒充值', timeCritical: true },
  [HEALTH_REASONS.lowReply]: { action: '回复率偏低，排查话术与配置' },
  [HEALTH_REASONS.healthy]: { action: '保持观察' },
});

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 实际日均消耗：以近 30 天为口径，**活跃不足 30 天的按实际天数**。
 *
 * 7 天窗口太抖，单周波动就能把达成率带偏。
 * 但新客户不能被 30 天分母稀释——只用了 5 天的客户，除以 30 会低估六分之五。
 *
 * 没有开通日期，用已有窗口定位：近 7 天消耗已等于近 30 天消耗，说明他只在最近
 * 7 天内产生过消耗，分母取 7。该口径同时覆盖「老客户最近才重新启用」的情况，
 * 量的正是「他现在用多快」。
 */
export function resolveDailyUsage(row) {
  const total = num(row.usage30d);
  if (total <= 0) return { value: 0, days: 30 };
  const days = num(row.usage7d) >= total ? 7 : 30;
  return { value: total / days, days };
}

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

/**
 * 测试号与已退款客户不进任何口径。
 *
 * 只查客户名会漏：退款通常写在运营备注里而不是改客户名。实测 5 个备注写着
 * 「已退款 / 已退款」的正式客户共 1,234 万点仍留在盘子里，其中一家 457 万点
 * 正被算进「沉睡待召回」的可召回金额——运营会去追一个已经退款的客户。
 */
export function isNoiseAccount(name, config = COMPUTE_HEALTH_CONFIG, opsRemark = '') {
  if (config.noisePattern.test(String(name ?? ''))) return true;
  return config.opsRemarkNoisePattern.test(String(opsRemark ?? ''));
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
 * 期望日均：算力是一次买一年的，所以满一年和未满一年要分开算。
 *
 * - **未满一年**（前一年窗口无消耗）：按额度算 `年度额度 ÷ 365 × 70%`，
 *   年度额度分两种取法——有统一套餐的版本直接取套餐值；
 *   豪华版（一客一议）与无单一额度的版本（企业版/旗舰版）取
 *   `当前余额 + 近365天消耗`，即他至今拿到过的全部点数。
 * - **满一年**：按实际算——`近365天消耗 ÷ 365 × 70%`，即拿他上一年真正用掉的量当标准。
 *
 * 期望取额度日均的 55%：满打满算用完套餐是 182% 达成。
 *
 * 额度表只收录业务确认过的三个版本；**不从数据反推额度当结论**——
 * 豪华版一客一议，即便推导值高度集中也可能只是若干客户恰好谈成同一额度。
 */
export function resolveExpectedDaily(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const coefficient = context.festivalCoefficient * config.expectationDiscount;
  const usedLastYear = num(row.usage365d);
  const version = String(row.accountType ?? '');
  const packageQuota = num(config.versionQuotas[version]);
  const usesPackage = packageQuota > 0 && !config.perCustomerQuotaVersions.includes(version);
  // 有统一套餐的版本用套餐值（常量，天然免疫套餐重置）；一客一议或无单一套餐值的
  // 版本用他自己拿到过的点数，并扣掉套餐重置增量——否则重置前消耗掉的部分和
  // 重置后补回的余额会被算两遍（用掉 850 万后重置回 1300 万的客户会虚高 65%）。
  const quota = usesPackage
    ? packageQuota
    : Math.max(num(row.balance), num(row.balance) + usedLastYear - num(row.resetPoints365d));

  if (num(row.usagePriorYear) > 0 && usedLastYear > 0) {
    /**
     * 满一年：额度与上年实际用量取**几何平均**，不是二选一。
     *
     * 只看上年用量会把躺平合法化——实测 102 个满一年活跃客户中 96 个（94%）
     * 上年只用掉额度的 23%（消耗中位 41.6 万 vs 额度中位 180 万），
     * 拿这个水平当今年标准会让他们的健康率虚高到 89%，而套餐客户只有 54%，
     * 期望日均中位数 919 点 vs 3,451 点——同为老客户，标准差 15 倍。
     *
     * 但只看额度又太狠：客户可能本身就是小众企业，用量天然小，
     * 买了大套餐用不完不代表不健康。
     *
     * 几何平均的性质正好落在中间且**差距越大越靠近实际用量**：
     * 上年用量只有额度 1/26 时，期望是实际的 5 倍而非 26 倍。
     * 实测中位期望 1,484 点、达标率 71%，介于纯上年（919 / 89%）与
     * 纯额度（3,451 / 45%）之间。
     * 算术加权也试过，30% 权重的整体效果相当，但对上述极端小众客户会要到 8.5 倍，过苛。
     */
    const basis = quota > 0 ? Math.sqrt(usedLastYear * quota) : usedLastYear;
    return { value: basis / 365 * coefficient, source: '上年用量与额度综合' };
  }

  if (quota > 0) {
    return { value: quota / 365 * coefficient, source: usesPackage ? '套餐额度' : '定制额度' };
  }

  // 两者都取不到时退到「同版本活跃客户日均中位数」——有数据支撑的现实水平，
  // 好过套一个来源不明的数。注意它是相对基准，不是应有水平。
  const median = num(context.medianDailyByVersion?.[String(row.accountType ?? '')]);
  return median > 0
    ? { value: median * context.festivalCoefficient, source: '同版中位数' }
    : { value: 0, source: '无基准' };
}

/**
 * 试用版走转化口径，不走健康分。
 *
 * 试用客户的问题不是「用得够不够」而是「离转化有多近」，衡量的是**额度消耗进度**
 * 而不是日均达成率——后者需要知道试用期多长，而那个数据我们没有；
 * 消耗进度只需要赠额与当前余额，绕开了这个未知数。
 *
 * 权益 = max(标准赠额, 当前余额 + 近365天消耗)——后者是他至今拿到过的全部点数。
 */
export function scoreTrialConversion(row, config = COMPUTE_HEALTH_CONFIG) {
  const balance = num(row.balance);
  // 消耗必须读消耗字段。此处曾写 `consumed = max(10000, balance + usage365d) - balance`，
  // 即「余额离 1 万差多少」——完全不看客户到底用了没有。
  // 后果：余额 5,200、四个窗口全零的客户被算成「已用 4,800 / 已启用 48%」，
  // 428 个真实零消耗账户里 122 个（28.5%）被显示成用过，其中 16 个还被标成
  // 「额度用尽·最强转化信号」，等于把最该排查交付的人送进转化清单。
  //
  // 注意 usage（deduct_points）是**本月至今**不是累计，只能用 365 天 + 前一年两个窗口。
  const consumed = num(row.usage365d) + num(row.usagePriorYear);
  const granted = Math.max(config.trialGrantPoints, balance + consumed);
  const progress = granted > 0 ? Math.min(1, consumed / granted) : 0;
  // 分档看「是否还在用」，不看进度条：近30天有消耗才算活的。
  const stageKey = num(row.usage30d) > 0 ? 'active' : (consumed > 0 ? 'stopped' : 'idle');
  const stage = config.trialStages.find((item) => item.key === stageKey) ?? config.trialStages.at(-1);

  return {
    progress,
    score: Math.round(progress * 100),
    stage,
    ...stage,
    granted,
    consumed,
    detail: consumed <= 0
      ? `${points(granted)}试用额度一点没动`
      : `已用 ${points(consumed)} / ${points(granted)}（${Math.round(progress * 100)}%）`,
  };
}

/**
 * 本窗口有消耗即视为未沉睡；没有最后使用日期**且历史上也没用过**才是开户从未使用。
 *
 * 「lastUsedDate 为空」不等于「从未启用」：该字段只在近 7 天无消耗时才被填，
 * 而数据源最早只能追到 538 天前，更早停用的客户会落回 null。实测 4 个客户
 * 近一年实际消耗 4,201–337,386 点却被打上「从未启用·开户至今零消耗，排查交付」——
 * 他们是老客户停了，动作应该是「搞清为什么停」，与排查交付完全相反。
 */
function resolveDormancy(row, context) {
  if (num(row.usage7d) > 0) return { days: 0, neverUsed: false };
  const days = row.lastUsedDate ? daysBetween(row.lastUsedDate, context.now) : null;
  if (days !== null) return { days, neverUsed: false };
  // 没有日期但有历史消耗：确定停用了，只是停多久已不可考——按流失线处理，不算从未启用。
  const everUsed = num(row.usage365d) > 0 || num(row.usagePriorYear) > 0;
  if (everUsed) return { days: Infinity, neverUsed: false, unknownSince: true };
  return { days: Infinity, neverUsed: true };
}

/**
 * 合同是否已过期。过期客户的余额是**冻结的**（业务确认：续费后恢复），他们消耗不了，
 * 所以「用得够不够」对他们没有意义——不打分，单独成段交给销售谈续约。
 */
export function isExpired(row, context) {
  if (!row.serviceExpiresAt) return false;
  const days = daysBetween(row.serviceExpiresAt, context.now);
  return days !== null && days > 0;
}

function scoreDimensions(row, context, expected, dormancy, config) {
  const { scales } = config;
  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const daily = resolveDailyUsage(row).value;
  const balance = num(row.balance);

  return [
    {
      key: 'usage',
      value: expected.value > 0 ? linear(daily / expected.value, scales.usage) : null,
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
      // 零消耗客户「余额能撑很久」是不用造成的假象，不是健康。
      // 这一维只在有消耗时才成立，否则判为无数据让出权重——
      // 否则从未启用的客户会靠这一项白拿满分。
      key: 'balance',
      value: daily > 0 ? linear(balance / daily, scales.balance) : null,
    },
    {
      // 零消耗时回复率恒为 0，那是「无数据」不是「效果差」，交给权重归一化处理。
      key: 'reply',
      value: daily > 0 ? linear(num(row.averageReplyRate), scales.reply) : null,
    },
  ];
}

function resolveReason(row, context, expected, dormancy, config) {
  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const daily = resolveDailyUsage(row).value;
  const balance = num(row.balance);
  const replyRate = num(row.averageReplyRate);
  // 过期排在最前：合同到期解释了下面所有的沉睡/流失/零消耗状态。
  // 实测「已流失」194 人里 187 人（96%）其实是过期——把他们归成「流失」
  // 并挂上「只做批量策略不投人力」，等于让销售放掉最好的续约线索。
  if (isExpired(row, context)) return HEALTH_REASONS.expired;
  if (dormancy.neverUsed) return HEALTH_REASONS.neverUsed;
  if (dormancy.days > config.dormancyChurnedDays) return HEALTH_REASONS.churned;
  if (dormancy.days > config.dormancyDeepDays) return HEALTH_REASONS.deepDormant;
  // 近 30 天完全没动，但还够不上 60 天沉睡线——技术上属于用量不足，
  // 但动作完全不同：用量不足是推动扩用，整月零消耗是先搞清为什么停了。
  if (daily30 !== null && daily30 <= 0) return HEALTH_REASONS.recentlyStopped;

  // 断崖下滑必须「原本达标」才算数：基数太小的客户比值毫无意义，
  // 日均从 5 点掉到 1 点也是 80% 降幅。实测未加此前提时，100 个断崖里
  // 有 42 个近30天日均本就不足 100 点，纯属噪音。
  const wasQualified = expected.value > 0 && daily30 >= expected.value * config.qualifyRatio;
  if (wasQualified && daily30 > 0 && daily7 / daily30 < config.trendCollapseRatio) {
    return HEALTH_REASONS.collapsing;
  }
  if (expected.value > 0 && daily < expected.value * config.qualifyRatio) {
    // 正在起量的客户方向是对的，不能和稳定在低位的客户同样归因。
    // **必须有绝对量下限**：小基数客户的比值毫无意义——实测近30天日均 0–50 点的
    // 客户里 26% 会出现「涨≥1.5 倍」，而日均 ≥5000 点的只有 4%，噪音发生率差 6~8 倍。
    // 不加下限时 98 个「爬坡中」里 42 个（2.16 亿）近7天日均不到期望的 20%，
    // 其中 10 人握 4,830 万、近30天日均只有 7 点——从 7 涨到 40 也是 +471%，
    // 却被贴上「观察即可不必打扰」。
    const rampFloor = expected.value * config.rampMinAchievement;
    if (daily30 !== null && daily30 > 0 && daily7 / daily30 >= config.trendRampRatio && daily7 >= rampFloor) {
      return HEALTH_REASONS.rampingUp;
    }
    return HEALTH_REASONS.underUsed;
  }
  if (daily > 0 && balance / daily < config.balanceRiskDays) return HEALTH_REASONS.balanceRisk;
  if (daily > 0 && replyRate > 0 && replyRate < config.lowReplyRate) return HEALTH_REASONS.lowReply;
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
  const { achievement, dormantDays, trendRatio, balanceDays, replyRate, expectedDaily, dailyUsage, balance } = metrics;

  switch (reason) {
    case HEALTH_REASONS.expired:
      return `合同已到期，${points(balance)}余额冻结待续约`;
    case HEALTH_REASONS.neverUsed:
      return `开户至今从未使用，${points(balance)}余额未动`;
    case HEALTH_REASONS.churned:
      return `已 ${Math.round(dormantDays)} 天未使用，余额仅剩 ${points(balance)}`;
    case HEALTH_REASONS.deepDormant:
      return `已 ${Math.round(dormantDays)} 天未使用，余额尚有 ${points(balance)}`;
    case HEALTH_REASONS.collapsing:
      return `日均 ${points(dailyUsage)}，较近 30 天 ${ratioPct(1 - trendRatio)} 降幅`;
    case HEALTH_REASONS.recentlyStopped:
      return `近 30 天零消耗，${points(balance)}余额未动`;
    case HEALTH_REASONS.rampingUp:
      return `日均 ${points(dailyUsage)}，较近30天已涨 ${ratioPct(trendRatio - 1)}，达期望 ${ratioPct(achievement)}`;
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
 *
 * **中位在前、平均在后**，两个一起看才知道这组是否被极端值拉偏；
 * 两者相差不到 5% 时只写中位，避免几乎一样的数字挤占版面。
 *
 * 不能只给平均：达成率这类比值里，期望基准很小而实际用量很大的客户能到几千倍，
 * 早期版本的「健康」组就被算出过「达期望的 47594%」这种废话。
 */
function resolveGroupDetail(reason, members) {
  if (!members.length) return '';
  const valuesOf = (pick) => members
    .map((row) => pick(row.health.metrics))
    .filter((value) => Number.isFinite(value));
  const pair = (format, pick) => {
    const values = valuesOf(pick);
    if (!values.length) return format(0);
    const sorted = [...values].sort((left, right) => left - right);
    const median = sorted[Math.floor(sorted.length / 2)];
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    if (Math.abs(mean - median) <= Math.abs(median) * 0.05) return `中位 ${format(median)}`;
    return `中位 ${format(median)} · 平均 ${format(mean)}`;
  };
  const totalBalance = members.reduce((sum, row) => sum + num(row.balance), 0);
  const days = (value) => `${Math.round(value)} 天`;
  const percent = (value) => `${Math.round(value)}%`;

  switch (reason) {
    case HEALTH_REASONS.expired:
      return `合计 ${points(totalBalance)}余额冻结，续费即恢复`;
    case HEALTH_REASONS.neverUsed:
      return `合计 ${points(totalBalance)}余额从未动用`;
    case HEALTH_REASONS.churned:
      return `已沉睡 ${pair(days, (m) => m.dormantDays)}，余额 ${pair(points, (m) => m.balance)}`;
    case HEALTH_REASONS.deepDormant:
      return `已沉睡 ${pair(days, (m) => m.dormantDays)}，余额 ${pair(points, (m) => m.balance)}`;
    case HEALTH_REASONS.collapsing:
      return `降幅 ${pair((value) => ratioPct(1 - value), (m) => m.trendRatio)}`;
    case HEALTH_REASONS.recentlyStopped:
      return `合计 ${points(totalBalance)}余额，整月未动`;
    case HEALTH_REASONS.rampingUp:
      return `较近30天涨 ${pair((value) => ratioPct(value - 1), (m) => m.trendRatio)}，达期望 ${pair(ratioPct, (m) => m.achievement)}`;
    case HEALTH_REASONS.underUsed:
      return `只达期望的 ${pair(ratioPct, (m) => m.achievement)}`;
    case HEALTH_REASONS.balanceRisk:
      return `余额仅够 ${pair(days, (m) => m.balanceDays)}`;
    case HEALTH_REASONS.lowReply:
      return `回复率 ${pair(percent, (m) => m.replyRate)}`;
    default:
      return '';
  }
}

/**
 * 给单个客户打分。
 * row: { accountType, usage7d, usage30d, balance, averageReplyRate, lastUsedDate,
 *        usage365d, usagePriorYear }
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
    HEALTH_REASONS.expired,
    HEALTH_REASONS.deepDormant,
    HEALTH_REASONS.churned,
    HEALTH_REASONS.neverUsed,
  ].includes(reason);

  const daily7 = num(row.usage7d) / 7;
  const daily30 = row.usage30d == null ? null : num(row.usage30d) / 30;
  const { value: daily, days: dailyWindowDays } = resolveDailyUsage(row);
  const metrics = {
    dailyUsage: daily,
    dailyWindowDays,
    expectedDaily: expected.value,
    achievement: expected.value > 0 ? daily / expected.value : 0,
    dormantDays: dormancy.neverUsed ? null : dormancy.days,
    trendRatio: daily30 > 0 ? daily7 / daily30 : null,
    balanceDays: daily > 0 ? num(row.balance) / daily : null,
    balance: num(row.balance),
    replyRate: num(row.averageReplyRate),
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
    dailyUsage: Math.round(daily),
    dailyWindowDays,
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
    const daily = resolveDailyUsage(row).value;
    if (daily <= 0) return;
    const version = String(row.accountType ?? '');
    grouped.set(version, [...(grouped.get(version) ?? []), daily]);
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
  const cleanRows = rows.filter((row) => !isNoiseAccount(row.owner ?? row.nickName, config, row.opsRemark));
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
      reason: HEALTH_REASONS.expired,
      label: '过期待续约',
      note: '合同到期，余额冻结，续费即恢复',
    },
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
    const balance = members.reduce((sum, row) => sum + num(row.balance), 0);
    const top = [...members].sort((a, b) => num(b.balance) - num(a.balance))[0];
    return {
      ...segment,
      ...REASON_ACTIONS[segment.reason],
      count: members.length,
      balance,
      // 单一客户主导时必须点名：「从未启用」里珠海市连盛一家就占 6 成，
      // 不写出来会让人以为这是一批人的普遍问题。
      topShare: balance > 0 && top ? num(top.balance) / balance : 0,
      topOwner: top ? String(top.owner ?? '') : '',
      detail: resolveGroupDetail(segment.reason, members),
    };
  })
    // 按金额降序，不按硬编码顺序。此前三档是字面量数组从不排序，
    // 顺序恰好等于金额降序纯属巧合——版面最大的整数挂在钱第二少的一档上。
    .sort((a, b) => b.balance - a.balance);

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
