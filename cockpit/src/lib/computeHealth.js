// 更新时间: 2026-07-27 CST
// 更新内容: 新增客户算力健康分引擎——版本分级基准、五维加权打分与互斥归因。

// 长期未使用门槛：决定正式客户的行动原因；不再把合同有效客户剥离出健康分。
// markerScales 仍保留同一刻度，供历史解释与横切标记使用。
const DORMANCY_THRESHOLD_DAYS = 60;

// 超长期未使用线：超过这个天数切换为低成本触达，与「长期未使用」动作分开。
// 依据是余额中位数的断崖——180 天以内各桶还有 20–160 万，
// 180–270 / 270–365 / 365+ 三桶塌到 9,847 / 9,992 / 9,872 点并完全走平，
// 且 365 天以上近一年只有 4% 再充过值（其余各桶 33–75%）。
// 两段人均余额差 3.8 倍（71.8 万 vs 18.8 万），混在一格会把运营人力稀释掉。
const CHURN_THRESHOLD_DAYS = 180;

// 归因排行里「前 N 个客户覆盖多少算力」的 N，也是运营一次能拉的清单长度。
export const TOP_LIST_SIZE = 20;

// 每日健康分快照只允许同算法版本互比。任何会改变分数结果的公式、阈值或分母口径
// 调整都必须提升此版本；否则页面会把两套算法的差异误报成经营变化。
export const COMPUTE_HEALTH_SCORE_VERSION = 2;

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

/**
 * 试用版的判档规则。**这里刻意不出现额度、期望日均、达成率、消化率。**
 *
 * 正式版问的是「买的算力烧不烧得掉」，所以必须有额度当分母；
 * 试用版问的是另一件事——**他到底在不在用，用量是在涨还是在缩**。
 * 试用赠额只有两千点上下（P50 2,080 / P90 8,001），烧掉多少不构成商业事实；
 * 「这周还打不打开」才构成。所以试用只看两个观察量，都是行为，都没有分母：
 *
 *   1. 近 7 日有几天在用（activeDaysShort，0–7）
 *   2. 近 7 日总用量 vs 前 7 日总用量（usageShort / usagePrevShort）
 *
 * 曾经的 scoreTrialConversion 用「已用 ÷ 赠额」画进度条，问题是它把
 * 「三个月前烧掉一半、此后再没打开过」和「这周天天在烧」判成同一档——
 * 进度条量的是历史累计，而试用要的是当下行为。
 */
export const TRIAL_HEALTH_CONFIG = Object.freeze({
  // 观察窗与对比窗都是 7 天，必须等长且不重叠，否则比值没有意义。
  windowDays: 7,
  /**
   * 开通不满 7 天的不判档：窗口没走完，近 7 日活跃天数天然到不了 7 天，
   * 直接判会把「昨天刚开的号」和「开了三个月不用的号」放进同一档。
   */
  observationDays: 7,
  /**
   * 「在用」的活跃天数下限。取 4 天而不是 7 天：
   * 实测试用账号周一至周三各约 320 个活跃、周六 246 / 周日 254（掉 20–23%），
   * 任意 7 天窗口必含两个周末，卡「每天都有」等于系统性惩罚正常作息的客户。
   * 实测卡 7 天只剩 47 人，放到 4 天是 83 人。
   */
  activeDaysQualified: 4,
  /**
   * 涨跌各留 20% 的死区。**不用「逐日严格递增」**——实测近 60 天开通的
   * 263 个试用里严格一天比一天多的只有 8 个（3.0%），那不是趋势是噪声；
   * 用两个 7 日窗口的总量比，把单日波动平掉。
   */
  trendUpRatio: 1.2,
  trendDownRatio: 0.8,
  /**
   * 七档从好到坏，判定从上往下、命中即止。
   * tone 只有三种：good 合格 / watch 有救 / bad 凉了，用来给版面分色。
   *
   * 「这周停了」与「早就不用了」必须分开：实测近 7 日零消耗的 430 个在试账号里，
   * 420 个上周也是零——他们不是刚掉队，是早就死了。真正这周才停的只有 10 个，
   * 合成一档就把这 10 个唯一救得回来的人埋在 430 里。
   */
  tiers: Object.freeze([
    Object.freeze({ key: 'growing', label: '在用且在涨', tone: 'good', action: '用量还在往上走，跟进转正意向' }),
    Object.freeze({ key: 'steady', label: '稳定在用', tone: 'good', action: '用起来了，正常推进' }),
    Object.freeze({ key: 'shrinking', label: '在用但在缩', tone: 'watch', action: '还在用但量在掉，问一句是不是遇到问题' }),
    Object.freeze({ key: 'intermittent', label: '断续在用', tone: 'watch', action: '一周只打开几天，没形成习惯，推场景' }),
    Object.freeze({ key: 'justStopped', label: '这周停了', tone: 'bad', action: '上周还在用，这周断了——今天就问' }),
    Object.freeze({ key: 'longStopped', label: '早就不用了', tone: 'bad', action: '停了两周以上，批量触达不投人力' }),
    Object.freeze({ key: 'neverUsed', label: '从未用过', tone: 'bad', action: '开通至今一次没用，排查交付与初始化' }),
  ]),
  /**
   * 不判档的两个状态，不进七档也不进合格率分母。
   * expired 必须单列：试用期一过账号就关了，「近 7 日零消耗」是机械必然而不是行为，
   * 混进来会凭空造出一批「不健康」——实测在试 561 个，已过期 2,479 个，
   * 不剥离的话七档里 82% 是被关掉的号。
   */
  states: Object.freeze([
    Object.freeze({ key: 'observing', label: '观察中', tone: 'none', action: '开通不满 7 天，窗口没走完' }),
    Object.freeze({ key: 'expired', label: '已过期', tone: 'none', action: '试用期已结束，只做转化复盘' }),
  ]),
  /**
   * 排序用的数，**不是健康度的定义**——档位本身才是结论。
   * 明细表要能排序，所以给一个最直白的映射：活跃天数 × 10 + 趋势加减分，
   * 满分正好 100（7 天 × 10 + 涨 30）。不要给它编刻度解释，也不要拿它算平均分。
   */
  sortScore: Object.freeze({ perActiveDay: 10, growing: 30, steady: 0, shrinking: -20 }),
});

/**
 * 已过期正式客户的续签机会排序。
 *
 * 这不是经历史续约样本校准过的概率，而是把「当前客户健康」与
 * 「合同刚过期多久」各占一半合成的经营优先级。过期越久，时效分在
 * 180 天内线性降到 0；超过 180 天不再继续扣分。
 */
export const RENEWAL_OPPORTUNITY_CONFIG = Object.freeze({
  recencyWindowDays: 180,
  healthWeight: 0.5,
  recencyWeight: 0.5,
  tiers: Object.freeze([
    Object.freeze({ key: 'high', label: '高', tone: 'good', action: '优先续签', min: 75, max: 100 }),
    Object.freeze({ key: 'medium', label: '中', tone: 'watch', action: '重点争取', min: 45, max: 74 }),
    Object.freeze({ key: 'low', label: '低', tone: 'watch', action: '批量确认', min: 20, max: 44 }),
    Object.freeze({ key: 'veryLow', label: '极低', tone: 'bad', action: '低成本触达', min: 0, max: 19 }),
  ]),
});

// 权重与阈值集中在这里，调参不用改算法和界面。
export const COMPUTE_HEALTH_CONFIG = Object.freeze({
  /**
   * 两个维度，等权 50/50。这一分只回答一件事：**客户预付的这笔算力，
   * 正在被烧掉还是躺在账上。**
   *
   * 从五维砍到两维是实测的结果，不是简化偏好。旧结构 dormancy(25)+balance(15)+reply(5)
   * 共 45 分权重，抹平后对分数排序的贡献分别只有 0.0006 / 0.0163 / 0.0092——
   * 85.9% 的客户开局白送 40 分，1120 人里 1026 人 dormancy 恒等满分。
   * 纯 usage 单维就能复现旧五维分 ρ=0.9182，即另外 45 分只值 0.0249。
   *
   * 两维各自的消融贡献是 0.12 与 0.11（门槛 0.03），互相秩相关 0.62（红线 0.85）：
   * 一个量 30 天速率，一个量 365 天存量，不是同一件事。
   * 达成率 ≥100% 但消化率 <20% 的有 75 人握 3.04 亿——只看速率会整批漏掉。
   *
   * 被砍掉的三维没有消失，只是改了身份：未使用天数改为**行动归因**，
   * 回复率与断崖下滑降级为**横切标记**，余额续航改成**销售触发器**。
   * 它们本来就不该占分数权重——尤其 balance，旧刻度「余额撑得越久分越高」
   * 与业务命题完全相反（续航↔达成率秩相关 −0.912），等于给沉淀发奖。
   */
  /**
   * 兜底权重：**仅当客龄档没给出该维度的权重时才用**（正常路径永远走 tenureWeightTiers）。
   * 实测把它改成 {usage:1, digest:99} 全部 1512 个客户零变动——所以别在这里调参，
   * 要调去改下面的 tenureWeightTiers。留着它是为了 weightOf 的空值兜底不至于是 undefined。
   */
  weights: Object.freeze({ usage: 50, digest: 50 }),
  /**
   * **权重按客龄分段**（业务 2026-07-28 定：把半年和一年的权重分开）。
   *
   * 折算分母修的是**偏差**，分段权重修的是**可靠性**——这是两件事，都要做：
   * 一个在册 40 天的客户，消化率折算后没有系统性偏低（偏差已修），
   * 但它背后只有 40 天样本，方差远大于一年的老客户。
   * 同权等于把一个噪音大的估计和一个稳的估计平均，是统计上的错误。
   *
   * 越新的客户越依赖「这个月烧得够不够快」（速率），
   * 越老的客户才谈得上「这一年的额度用掉了几成」（消化）。
   * 一年以上两维等权综合看，与业务口径一致。
   *
   * 客龄取 openedAt；取不到时按 usagePriorYear>0 粗判老/新。
   */
  tenureWeightTiers: Object.freeze([
    Object.freeze({ key: 'veteran', label: '满一年', minDays: 365, weights: Object.freeze({ usage: 50, digest: 50 }) }),
    Object.freeze({ key: 'mid', label: '半年到一年', minDays: 180, weights: Object.freeze({ usage: 65, digest: 35 }) }),
    Object.freeze({ key: 'rookie', label: '半年以内', minDays: 0, weights: Object.freeze({ usage: 80, digest: 20 }) }),
  ]),
  // 每个维度的「零分线 → 满分线」。
  scales: Object.freeze({
    // 近30天日均 / 期望日均。零分线 0.10 不动：实测 [0,0.05) 与 [0.05,0.10) 两段
    // 沉淀率同为 93~99%、复购率置信区间重叠，0.05 处没有断点；沉淀率要过 0.10 才开始真的下行。
    // 满分线 1.00 是结构锚点不是拟合值——达成率 ≥1.0 的 378 人到期冻结精确为 0。
    usage: Object.freeze({ zero: 0.10, full: 1.0 }),
    // 近365天消耗 / 年度额度。零分线 0.02 是全刻度最大的一跳：
    // [0,0.02) 的 166 人沉淀率 90%、复购率 10.2%，紧邻的 [0.02,0.05) 沉淀率立刻塌到 59%。
    // 满分线 0.55 = expectationDiscount，与 usage 满分线同源：
    // 「按公司定的期望水位连续烧满一年」正好是额度的 55%。
    digest: Object.freeze({ zero: 0.02, full: 0.55 }),
  }),
  // 断崖下滑与回复率虽不进分数，判定仍需刻度——它们是横切标记的阈值。
  markerScales: Object.freeze({
    trend: Object.freeze({ zero: 0.3, full: 1.0 }),        // 近7日均 / 近30日均
    dormancy: Object.freeze({ zero: DORMANCY_THRESHOLD_DAYS, full: 3 }), // 距最后使用天数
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
  // 单位是**积分**。业务 2026-07-28 给的是底层计费单位（启航 1,799,695 / 卓越 5,000,000
  // / 创世 12,995,911），2026-07-29 全链路折算为积分后同步除以 5。
  // 佐证：折算后卓越版恰好 1,000,000 积分，比 5,000,000 更像一个套餐的自然定价；
  // 且实测启航版「余额 + 近365天消耗」中位数与折算前的额度比值恰为 1.00。
  versionQuotas: Object.freeze({
    启航版: 359939,
    卓越版: 1000000,
    创世版: 2599182,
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
  // 试用版不走健康分，走 TRIAL_HEALTH_CONFIG 的七档行为判定——见 scoreTrial。
  trialVersion: '试用版',
  trial: TRIAL_HEALTH_CONFIG,
  renewal: RENEWAL_OPPORTUNITY_CONFIG,
  noisePattern: /测试|test|codex|demo|已退/i,               // 测试账号与已退客户
  // 退款/停用会写在运营备注里而不是客户名里——只查客户名会漏掉 5 个已退款客户共 1,234 万点，
  // 其中一家 457 万点曾被算进长期未使用客户的可召回算力。
  opsRemarkNoisePattern: /已退|退款/i,
  // 及格线 = 期望日均的 70%；乘上 expectationDiscount 后等于套餐日均的 38.5%
  // （16800 元套餐 20 万积分约 211 点/天）。
  qualifyRatio: 0.70,
  // 超过这个天数没有算力消耗即判长期未使用；合同仍有效时继续进入健康分，
  // 因为他们仍是正在服务的正式客户，只是行动原因不同。
  dormancyDeepDays: DORMANCY_THRESHOLD_DAYS,
  dormancyChurnedDays: CHURN_THRESHOLD_DAYS,
  /**
   * 断崖下滑的两条线。取代了原来的 trendCollapseRatio: 0.5（近7日均/近30日均 < 0.5）——
   * 那条线没有任何实测断点支撑，纯粹是拍的，且用「原本达标」当噪音过滤，
   * 拿「客户量大不大」代替了「这次下跌正不正常」。
   *
   * collapseZScore：均值标准分的入选线。后台那张「积分消耗异常客户」用的是 −1，
   * 实测在我们数据上（7/30 窗口）单这一条就命中 375 人，降幅 2% 也进榜——那不是工作清单。
   * 实测 z 分位：P1 −3.61 / P5 −2.91 / P10 −2.38 / P25 −1.21 / 中位 0.01。
   *
   * collapseMinDropRate：最低降幅，也是这两条里**真正卡人的那条**。
   *
   * 三个独立视角标定后一致的结论：z 在 −1 到 −2.5 之间基本空转（实测命中
   * 37/35/34 家，收紧一整档只赶走 3 个人），把名单压住的是降幅门槛与体量门槛。
   * 而 z 与降幅在数学上并不独立——恒等式 z = −√7 × 降幅 ÷ 变异系数，
   * 控制住降幅后 z 只剩「给变异系数设上限」这一个作用。
   *
   * 所以按**稳定性优先**取值：降幅守 0.30，它有实测断点——放宽到 0.25 时
   * 「只上榜 1 天」的单日噪音比例从 7% 跳到 20% 并开始出现闪烁；
   * z 放到 −1.5（低风险区间里靠松端取值，只多 1 家，换来对最大一笔断崖
   * 提前一天报警）。不要给 −1.5 编统计学解释，它就是空转区里的一个工程取值。
   */
  // 短窗天数，与 server/computeHealthDb.js 的 HEALTH_WINDOWS.short 必须一致。
  // 「余额撑不过短窗」这条判据要用它，两处各写一个字面量迟早对不上。
  // 到期缺口的观察地平线。见 resolveShortfallAtExpiry 的注释。
  shortfallHorizonDays: 365,
  collapseShortWindowDays: 7,
  collapseZScore: -1.5,
  collapseMinDropRate: 0.30,
  // 近7日均 / 近30日均 高于此视为正在起量：达成率虽未及格，但方向是对的，
  // 不该和「稳定在低位」的客户混为一谈。实测用量不足的客户中位比值只有 103%
  // （稳定低位），真正爬坡的占 17%。
  trendRampRatio: 1.5,
  // 爬坡的绝对量下限：近7天日均至少要到期望的 20%，否则比值只是小基数噪音。
  // 加上这条后 98 人 → 56 人，剔出的 42 人合计 2.16 亿。
  rampMinAchievement: 0.20,
  // 余额续航门槛。从 15 天放宽到 30 天：这不是风险指标而是**销售触发器**——
  // 命中的客户达成率中位 283%、是用得最狠快把额度用完的一批，在预付费生意里这是续费管道。
  // 15 天只圈住 13 人 163 万点，30 天圈住 36 人 620 万点。
  balanceRiskDays: 30,
  // 回复率门槛从 60 收到 55：回复率 <55 的 89 人复购率 7.9%，全体基线 20.0%。
  // 它与达成率秩相关只有 0.067，抓的确实是另一类问题，所以保留为标记而不是分数维度。
  lowReplyRate: 55,
  /**
   * 四档只用一套词汇「消耗」，天然有序，读的人不用问是什么意思。
   *
   * 前一版叫「在消化 / 消化偏慢 / 算力在沉淀 / 算力基本不动」，业务看了直接问
   * 「这四个都是什么意思」——后两个都像「没在动」，分不出差别，说明名字没起好。
   *
   * 档位描述的是**行为**（消耗速度对不对得上期望），不是结果预测：
   * 到期会冻结多少点是另一根轴（resolveFrozenAtExpiry），两者分开呈现，
   * 不拿分档去暗示金额结果。各档中位达成率实测 151% / 62% / 34% / 9%。
   */
  /**
   * 四档的名字直接说事实，不用医学隐喻。
   *
   * 旧的「健康/亚健康/预警/危急」有两个问题：一是「亚健康」听着像小毛病，
   * 实际那一档中位达成率只有 18%；二是三条线全部拍脑袋——实测 75 恰好切在
   * 分数分布最密的平台上（1.50x 平均密度），是最差的一刀。
   *
   * 75/45/20 的依据曾写「沉淀率单调 18/61/75/91」——**换成到期冻结口径后已经不成立**：
   * 按金额加权实测是 25% / 69% / 54% / 95%，中间两档反了；按逐户取中位是 15/73/87/96
   * （单调，但与原注释的数字全对不上）。原注释既没说清是金额加权还是逐户中位，
   * 又是在旧的「假想一年」口径下算的。
   *
   * 所以现在这三条线**只有可解释性，没有断点依据**：75 = 达成率接近期望，
   * 45/20 是把中间段三等分的工程取值。不要再拿「沉淀率单调」给它们背书。
   *
   * 曾把「四档复购率单调 32.6/19.9/15.4/12.0」当成外部校验写进文档，**该结论已撤回**：
   * 那个单调本身是客龄污染的产物——老客户消化维高→档次高，而老客户同时也有更多时间
   * 已经复购过，两头都被客龄驱动，是循环论证。给消化维加客龄门槛后只剩最高档还能分离
   * （29.8% vs 全体基线 20.1%），中间三档挤在 11–14% 分不开。
   *
   * 所以中间三档之间的先后顺序目前只有沉淀率支持，没有独立结果变量佐证；
   * 且 resetPoints365d 读的是业务明确说过「不是很准」的算力充值流水，只能当提示。
   */
  bands: Object.freeze([
    Object.freeze({ key: 'digesting', label: '消耗达标', min: 75 }),
    Object.freeze({ key: 'slow', label: '消耗偏慢', min: 45 }),
    Object.freeze({ key: 'settling', label: '消耗很少', min: 20 }),
    Object.freeze({ key: 'stuck', label: '几乎没消耗', min: 0 }),
  ]),
  /**
   * 交叉表列的金额分档，**按算力余额切，不按到期冻结切**。
   * 切点取自实测集中度，不是等距：少数人握大头，长尾人数多但金额小。
   *
   * 为什么是余额：
   * 1. **按冻结切会让最大的一笔钱消失在最小的格子里**——XNDSFK-主账号余额 1.73 亿
   *    是全场最大，但他在正常烧，冻结为 0，会落进「<100万」那一格；
   *    VCJ+傲尔 1,613 万同理。这张表因此答不了「我的钱在谁手里」。
   * 2. **合计要能和 KPI 对上**：按余额切的全表合计 28.39 亿 = 正式版总盘，
   *    与「可用算力池」对得上；按冻结切合计 17.27 亿，对不上任何一个 KPI。
   * 3. **行已经在表达「烧得快不快」了**，列再用冻结量等于同一件事说两遍；
   *    换成余额，行×列才是两个独立维度。实测「消耗达标 × ≥1000万」
   *    按冻结切只有 1 人 1,264 万，按余额切是 13 人 2.39 亿——
   *    这批达标的大客户此前完全看不见。
   *
   * 到期冻结没有消失，它仍是分档条、「先做谁」与明细表排序键的口径，
   * 在交叉表里降为单元格的悬停信息。
   */
  // 单位是**积分**。折算前的档位（1000万/300万/100万底层单位）同步除以 5。
  amountTiers: Object.freeze([
    Object.freeze({ key: 'huge', label: '≥200万', min: 2e6 }),
    Object.freeze({ key: 'large', label: '60–200万', min: 6e5 }),
    Object.freeze({ key: 'medium', label: '20–60万', min: 2e5 }),
    Object.freeze({ key: 'small', label: '<20万', min: 0 }),
  ]),
  // 在册不足这个天数的客户不计消化维——样本太短，比值不稳。
  digestMinTenureDays: 30,
  // 「先做谁」那一格的门槛：分数低于此且沉淀高于此的客户构成运营清单。
  // 实测 61 人握全体到期冻结的 32.0%（1.10 亿点），一张 A4 打得完。
  focusScoreBelow: 45,
  // 单位是积分（折算前 300 万底层单位）。
  focusFrozenAtLeast: 6e5,
});

export const HEALTH_REASONS = Object.freeze({
  expired: '过期续约',
  neverUsed: '正式版未启用',
  churned: '超长期未使用',
  deepDormant: '长期未使用',
  collapsing: '断崖下滑',
  recentlyStopped: '近期停用',
  rampingUp: '爬坡中',
  underUsed: '用量不足',
  // 判据是「按崩塌前的速率撑不过短窗那 7 天」，命中的既有余额已经为 0 的、
  // 也有还剩几天的——名字说「即将」而不是「已」，对两种都成立。
  balanceExhausted: '余额即将耗尽',
  balanceRisk: '余额告急',
  lowReply: '效果不佳',
  healthy: '健康',
});

// 归因对应的动作。「余额即将耗尽」有硬时间窗，但**不再置顶**——归因排行一律按
// 涉及余额排序（见 byReason 的构造与 computeHealth.test.js 的排序测试）；
// 它的可见性由归因表该行的展示保证：冻结为 0 时页面显示「—」并注明看客户数。
export const REASON_ACTIONS = Object.freeze({
  [HEALTH_REASONS.expired]: { action: '合同到期、余额冻结，销售谈续约——未用完的额度就是筹码' },
  [HEALTH_REASONS.neverUsed]: { action: '正式版开户后从未使用，排查交付与初始化' },
  [HEALTH_REASONS.churned]: { action: '超长期未使用，低成本触达、不优先投入' },
  [HEALTH_REASONS.deepDormant]: { action: '长期未使用，重点召回' },
  [HEALTH_REASONS.balanceExhausted]: { action: '积分快烧光了，催充值而不是问为什么停' },
  [HEALTH_REASONS.collapsing]: { action: '用量断崖，排查是否停用或换方案' },
  [HEALTH_REASONS.recentlyStopped]: { action: '整月没动静，先搞清为什么停了' },
  [HEALTH_REASONS.rampingUp]: { action: '正在起量，观察即可不必打扰' },
  [HEALTH_REASONS.underUsed]: { action: '低于应有水平，推动场景扩用' },
  // 下面两条 resolveReason 已不再返回（余额告急改为续费触发器标记、
  // 效果不佳改为横切标记），保留仅为让历史快照里的旧归因值仍能查到文案，
  // 新代码不要再往 resolveReason 里加回这两个分支。
  [HEALTH_REASONS.balanceRisk]: { action: '余额将尽，提醒充值' },
  [HEALTH_REASONS.lowReply]: { action: '回复率偏低，排查话术与配置' },
  [HEALTH_REASONS.healthy]: { action: '保持观察' },
});

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_TIME_ZONE = 'Asia/Shanghai';
const BEIJING_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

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
  const total = num(row.usageWindow);
  if (total <= 0) return { value: 0, days: 30 };
  const days = num(row.usageRecent) >= total ? 7 : 30;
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

// 合同到期按北京时间的日历日判断，不拿带时分的毫秒差取整。
// 页面锚点是当天 23:59:59；若直接 Math.round(daysBetween)，当天到期会被算成 1 天。
function beijingCalendarDay(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const serial = Date.UTC(year, month - 1, day) / DAY_MS;
    return Number.isFinite(serial) ? serial : null;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(
    BEIJING_DATE_FORMATTER.formatToParts(date)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value: part }) => [type, Number(part)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS;
}

export function resolveDaysSinceExpiry(row, context) {
  if (!row.serviceExpiresAt) return null;
  const expiryDay = beijingCalendarDay(row.serviceExpiresAt);
  const anchorDay = beijingCalendarDay(context.now);
  if (expiryDay === null || anchorDay === null) return null;
  return anchorDay - expiryDay;
}

/**
 * 测试号与已退款客户不进任何口径。
 *
 * 只查客户名会漏：退款通常写在运营备注里而不是改客户名。实测 5 个备注写着
 * 「已退款 / 已退款」的正式客户共 1,234 万点仍留在盘子里，其中一家 457 万点
 * 曾被算进长期未使用客户的可召回算力——运营会去追一个已经退款的客户。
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
/**
 * 客户的年度额度。速率维（期望日均）与消化维（消化率）共用这一个分母，
 * 两维必须同源——否则同一个客户会因为两套额度口径得出互相矛盾的分数。
 *
 * 有统一套餐的版本用套餐值（常量，天然免疫套餐重置）；一客一议或无单一套餐值的
 * 版本用他自己拿到过的点数，并扣掉套餐重置增量——否则重置前消耗掉的部分和
 * 重置后补回的余额会被算两遍（用掉 850 万后重置回 1300 万的客户会虚高 65%）。
 *
 * 套餐版走常量还有一个关键好处：**客户续费时分数不塌**。
 * 用当前余额当分母的方案（周转率、消化率变体）在客户充值当天分数会暴跌——
 * 实测模拟全体各充回一整个额度，余额分母方案平均掉 20.4 分，
 * 而套餐版客户在本方案里掉 0.00 分（额度是常量，与余额无关）。
 */
export function resolveQuota(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const version = String(row.accountType ?? '');
  const packageQuota = num(config.versionQuotas[version]);
  const usesPackage = packageQuota > 0 && !config.perCustomerQuotaVersions.includes(version);
  if (usesPackage) return { value: packageQuota, usesPackage: true };

  /**
   * 一客一议的版本：额度 = **他这辈子拿到过多少点数**，按客龄年化。
   *
   * `balance + usageTotal` 就是开户至今累计发放量（还剩的 + 已烧的），
   * 再除以客龄年数得到年额度。分母取 max(客龄, 1年)，
   * 不满一年的不放大——他买的那一单本来就是按年计的。
   *
   * 这个口径顺手消掉了套餐重置的双算问题：旧写法是
   * `balance + 近365天消耗 − 近365天重置`，要靠充值流水去减重置增量，
   * 而业务明确说过那份流水「不是很准」。累计口径里重置只是「又发了一笔」，
   * 天然被 usageTotal + balance 正确计入，不需要任何修正项。
   */
  const tenureDays = resolveTenureDays(row, context);
  const years = Math.max((tenureDays ?? 365) / 365, 1);
  const granted = num(row.balance) + num(row.usageTotal);
  return { value: Math.max(num(row.balance), granted / years), usesPackage: false };
}

export function resolveExpectedDaily(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const coefficient = context.festivalCoefficient * config.expectationDiscount;
  // 「上年实际用量」在新结构里没有直接来源（日表最早只到 2026-01-30）。
  // 用累计消耗按客龄年化代替：满一年的客户，这就是他真实的年消耗速率。
  const tenureDays = resolveTenureDays(row, context);
  const usedLastYear = tenureDays && tenureDays > 0
    ? num(row.usageTotal) * 365 / Math.max(tenureDays, 365)
    : 0;
  const { value: quota, usesPackage } = resolveQuota(row, context, config);

  // 满一年的闸门改看真实开通日。旧写法看 usagePriorYear>0，那只是个
  // 秩相关 0.768 的粗代理；实测 openedAt 覆盖 5750/5750 = 100%，用不着代理。
  if (tenureDays !== null && tenureDays >= 365 && usedLastYear > 0) {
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
 * 近 7 日 vs 前 7 日的用量走向。**注意 prev = 0 时不是「除零」而是「从无到有」。**
 *
 * 上周一点没用、这周用起来了，这是能找到的最强的起量信号，必须判成「涨」；
 * 写成比值会得到 Infinity，写成 0/0 又会被判成「平」，所以这里显式分支。
 * 反过来两周都是零的情况到不了这里——activeDays 为 0 已经先一步被判成停用。
 */
function resolveTrendDirection(recent, previous, config) {
  if (previous <= 0) return recent > 0 ? 'growing' : 'steady';
  const ratio = recent / previous;
  if (ratio > config.trendUpRatio) return 'growing';
  if (ratio < config.trendDownRatio) return 'shrinking';
  return 'steady';
}

/**
 * 试用版判档：**只看在不在用、用量在涨还是在缩**，不看额度、不看达成率。
 *
 * 判定从上往下、命中即止：
 *   已过期 → 观察中 → 从未用过 → 停用（这周停 / 早就停）→ 断续 → 涨 / 平 / 缩
 *
 * 顺序不能换。「已过期」必须第一个判——试用期一过账号就关了，
 * 它的近 7 日零消耗是账号被关掉，不是客户不想用，放到后面会被判成「早就不用了」，
 * 于是 2,479 个已关的号涌进七档，把 561 个真在试的人淹掉。
 * 「观察中」必须排在停用判定之前——开通不满 7 天的账号窗口没走完，
 * 活跃天数天然到不了 4 天，先判档会把「昨天刚开的号」打成「断续在用」。
 */
export function scoreTrial(row, context, config = TRIAL_HEALTH_CONFIG) {
  const tierOf = (key) => config.tiers.find((item) => item.key === key);
  const stateOf = (key) => config.states.find((item) => item.key === key);

  const activeDays = num(row.activeDaysShort);
  const recent = num(row.usageShort);
  const previous = num(row.usagePrevShort);
  const consumed = num(row.usageTotal);

  // 不能复用 resolveDaysToExpiry：它 Math.max(0, …) 之后过期与今天到期都是 0，
  // 而「已过期」正是这里第一个要判的状态，必须保住负号。
  const elapsedSinceExpiry = row.serviceExpiresAt ? daysBetween(row.serviceExpiresAt, context.now) : null;
  const daysToExpiry = elapsedSinceExpiry === null ? null : -elapsedSinceExpiry;
  const daysOpened = row.openedAt ? daysBetween(row.openedAt, context.now) : null;

  const resolve = () => {
    if (daysToExpiry !== null && daysToExpiry < 0) return { state: stateOf('expired') };
    if (daysOpened !== null && daysOpened < config.observationDays) return { state: stateOf('observing') };
    if (consumed <= 0) return { tier: tierOf('neverUsed') };
    // 活跃天数为 0 的分两类，只差一个「上周用没用过」，但动作完全相反：
    // 这周才停的还救得回来（今天就问），早就停的只做批量触达。
    if (activeDays <= 0) return { tier: tierOf(previous > 0 ? 'justStopped' : 'longStopped') };
    if (activeDays < config.activeDaysQualified) return { tier: tierOf('intermittent') };
    return { tier: tierOf(resolveTrendDirection(recent, previous, config)) };
  };

  const { tier, state } = resolve();
  const trend = tier && ['growing', 'steady', 'shrinking'].includes(tier.key) ? tier.key : null;
  const { perActiveDay, ...trendBonus } = config.sortScore;

  return {
    ...(tier ?? state),
    tier: tier ?? null,
    state: state ?? null,
    // 判档了才算合格率：观察中与已过期两个状态不进分母。
    judged: Boolean(tier),
    qualified: tier?.tone === 'good',
    activeDays,
    recent,
    previous,
    consumed,
    daysToExpiry: daysToExpiry === null ? null : Math.floor(daysToExpiry),
    // 排序用，不是健康度的定义。见 TRIAL_HEALTH_CONFIG.sortScore。
    sortScore: tier
      ? Math.max(0, Math.min(100, activeDays * perActiveDay + (trendBonus[trend] ?? 0)))
      : null,
    detail: tier
      ? `近 7 日 ${activeDays} 天在用，用量 ${points(recent)}（上一周 ${points(previous)}）`
      : state?.action ?? '',
  };
}

/**
 * 本窗口有消耗即视为未沉睡；没有最后使用日期**且历史上也没用过**才是开户从未使用。
 *
 * 「lastUsedDate 为空」不等于「正式版未启用」：该字段只在近 7 天无消耗时才被填，
 * 而数据源最早只能追到 538 天前，更早停用的客户会落回 null。实测 4 个客户
 * 近一年实际消耗 4,201–337,386 点却被打上「正式版未启用·排查交付」——
 * 他们是老客户停了，动作应该是「搞清为什么停」，与排查交付完全相反。
 */
function resolveDormancy(row, context) {
  if (num(row.usageRecent) > 0) return { days: 0, neverUsed: false };
  const days = row.lastUsedDate ? daysBetween(row.lastUsedDate, context.now) : null;
  if (days !== null) return { days, neverUsed: false };
  // 没有日期但任一历史窗口有消耗：确定使用过，只是停多久已不可考——按超长期线处理，
  // 不能因为总量字段缺失或滞后，就误挂到「正式版未启用」。
  const everUsed = [
    row.usageTotal,
    row.usageDigest,
    row.usageWindow,
    row.usageRecent,
    row.usage,
    row.usageShort,
    row.usagePrevShort,
  ].some((value) => num(value) > 0);
  if (everUsed) return { days: Infinity, neverUsed: false, unknownSince: true };
  return { days: Infinity, neverUsed: true };
}

/**
 * 两个维度，都以年度额度为分母，但一个量速率、一个量存量：
 *
 * - **速率达成**：他现在烧得够不够快（近30天日均 ÷ 期望日均）。
 *   低分的动作是推场景落地、加渠道账号——把这个月的速度做起来。
 * - **额度消化**：他买的这一年额度用掉了几成（近365天消耗 ÷ 年度额度）。
 *   低分的动作是二选一：把量做起来，或者下次续费按实际用量缩规模。
 *
 * 两者不可互相替代：达成率 ≥100% 但消化率 <20% 的有 75 人握 3.04 亿——
 * 这个月冲得很猛，但这一单本来就买大了，只看速率会整批漏掉。
 * 反过来消化率高但速率塌了的，是刚出问题的老客户。
 */
function scoreDimensions(row, context, expected, config) {
  const { scales } = config;
  const daily = resolveDailyUsage(row).value;
  const digestRatio = resolveDigestRatio(row, context, config);

  return [
    {
      key: 'usage',
      value: expected.value > 0 ? linear(daily / expected.value, scales.usage) : null,
    },
    {
      /**
       * 消化率的分母**按客户实际在册天数折算**，不是一律用整年额度。
       *
       * 刚买的客户近 365 天消耗天然就小，除以整年额度必然低分——不折算的话
       * 新客户和「买大了用不掉」的老客户在这一维上长得一模一样。
       * 实测未加折算时，未满一年的 992 人里消化维与客龄代理的秩相关高达 0.443，
       * 而满一年的 125 人只有 −0.049：**对 89% 的客户，这一维大半在量「入职多久」。**
       *
       * 折算与 0.55 满分线自洽：一个在册 30 天、按期望水位消耗的客户，
       * 分母是「额度 × 30/365」，消化率恰好落在 0.55 满分点——与老客户同一把尺子。
       */
      key: 'digest',
      value: digestRatio === null ? null : linear(digestRatio, scales.digest),
    },
  ];
}

/**
 * 客户落在哪个客龄档——决定两维的权重配比。
 *
 * 没有开通日时退回 usagePriorYear>0 的粗判：有前一年消耗即视为满一年，
 * 否则按最新一档处理。该代理与真实客龄秩相关只有 0.768，只是接口故障时的兜底。
 */
export function resolveTenureTier(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const days = resolveTenureDays(row, context);
  if (days === null) {
    // openedAt 实测 100% 覆盖，这条兜底正常走不到；真走到了就按最保守的档处理。
    const veteran = false;
    return config.tenureWeightTiers.find((tier) => (veteran ? tier.key === 'veteran' : tier.key === 'rookie'))
      ?? config.tenureWeightTiers.at(-1);
  }
  return config.tenureWeightTiers.find((tier) => days >= tier.minDays) ?? config.tenureWeightTiers.at(-1);
}

/**
 * 消化率：近 365 天消耗 ÷ 按在册天数折算后的额度。
 *
 * 返回 null 表示这个客户还没攒够历史，这一维应当**弃权而不是给 0 分**——
 * 「他才买了一个月」不等于「他没用」。
 */
export function resolveDigestRatio(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const quota = resolveQuota(row, context, config).value;
  if (quota <= 0) return null;

  const tenureDays = resolveTenureDays(row, context);
  // 没有开通日就弃权。旧写法退回 usagePriorYear>0 的粗代理，
  // 但实测 openedAt 覆盖 100%，这条路走不到；真走到了，
  // 给一个秩相关 0.768 的代理值不如老实说「这一维算不了」。
  if (tenureDays === null) return null;
  // 在册不足 30 天仍然弃权：样本太短，一周波动就能把比值甩到两端。
  if (tenureDays < config.digestMinTenureDays) return null;

  /**
   * 分子改用**日表实测的近 180 天消耗**，不再是「近 365 天消耗」。
   *
   * 365 天窗口在新结构里取不到（日表最早 2026-01-30），而实测全库开户时间
   * 最早 2024-08-13、无一账号满两年、75% 不满一年——180 天已经能覆盖
   * 绝大多数客户的完整生命周期，且它是真实测量而不是按累计值摊出来的平均。
   *
   * 分母按「这 180 天里他在册了几天」折算，与分子同窗口。
   * 观察窗天数由数据层按实际回填深度给出（context.digestWindowDays），
   * 不写死 180——生产库回填不足时写死会放大分母，凭空压低所有人的消化率。
   */
  const windowDays = Math.max(num(context.digestWindowDays) || 0, 1);
  const observedDays = Math.min(windowDays, tenureDays);
  const effectiveQuota = quota * observedDays / 365;
  return effectiveQuota > 0 ? num(row.usageDigest) / effectiveQuota : null;
}

// 在册天数。openedAt 来自客户管理列表 get-list 的 created_at，是唯一的真实客龄来源。
export function resolveTenureDays(row, context) {
  if (!row.openedAt) return null;
  const days = daysBetween(row.openedAt, context.now);
  return days === null || days < 0 ? null : days;
}

/**
 * 合同是否已过期。过期客户的余额是**冻结的**（续费后恢复），他们消耗不了，
 * 所以「用得够不够」对他们没有意义——不打分，单独成段交给销售谈续约。
 */
export function isExpired(row, context) {
  const days = resolveDaysSinceExpiry(row, context);
  return days !== null && days >= 0;
}

export function resolveRenewalOpportunity(
  healthScore,
  daysSinceExpiry,
  config = RENEWAL_OPPORTUNITY_CONFIG,
) {
  const recencyScore = clamp01(1 - num(daysSinceExpiry) / config.recencyWindowDays) * 100;
  const score = Math.round(
    num(healthScore) * config.healthWeight + recencyScore * config.recencyWeight
  );
  const tier = config.tiers.find((item) => score >= item.min) ?? config.tiers.at(-1);
  return { score, recencyScore, tier };
}

/**
 * 到期冻结：**按他现在的速度，到合同到期那天还有多少点用不掉。**
 *
 * ```
 * 到期冻结 = max(0, 余额 − 当前日均 × 剩余合同天数)
 * ```
 *
 * 这不是假想量——按业务规则，合同到期时未用完的余额就是会被冻结（续费后恢复）。
 * 上一版用的是「假想一年后烧不掉多少」，那个 365 天是拍的；
 * 现在 `service_expires_at` 到手，horizon 换成真实剩余合同期。
 *
 * 单位是**算力点数**，不是钱。库里没有价格表，定制尊享版一客一议面议，
 * 任何「点 → 元」换算都只能拿单一套餐当锚点，会系统性偏错。
 *
 * 只用当前日均一个速率，不再取「当前速率与上年均速的较大者」：
 * 对已经停用的客户，上年均速会凭空造出一段不会发生的未来消耗；
 * 而对淡季客户，只用当前速率会高估冻结量——那是保守方向，且达成率就在旁边，人能看出来。
 *
 * 取不到到期日时退回 365 天（老口径），不让接口故障导致整列失效。
 */
export function resolveFrozenAtExpiry(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const daily = resolveDailyUsage(row).value;
  const days = resolveDaysToExpiry(row, context);
  const horizon = days === null ? 365 : Math.max(0, days);
  return Math.max(0, num(row.balance) - daily * horizon);
}

/**
 * **到期缺口**：按当前速度烧到合同到期，还差多少点。
 *
 * 这是 resolveFrozenAtExpiry 的另一侧。那个函数最后有个 `Math.max(0, …)`，
 * 把「会提前烧完」这一半整个抹掉了——算出来立刻丢。
 * 两侧其实是同一根轴的两端，各自对应一个完全不同的动作：
 *   剩太多 → 买多了、会作废 → 客成推动扩用
 *   会烧完 → 追加充值的空间   → 销售谈加购
 * 实测（2026-07-29，1,075 个在消耗且有到期日的可评分客户）：
 * 会提前烧完 221 家、缺口合计 1.56 亿点；到期还剩很多 854 家、冻结 3.08 亿点。
 */
export function resolveShortfallAtExpiry(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const daily = resolveDailyUsage(row).value;
  const days = resolveDaysToExpiry(row, context);
  if (days === null || daily <= 0) return 0;
  /**
   * 地平线上限一年。合同再长也只按一年看——实测有账号到期日写到
   * 2031-12-31（剩余合同 1,980 天），按它算出来是「提前 1690 天烧完、
   * 缺口 650 万点」。算术没错，但拿一个五年后的到期日去谈加购毫无意义，
   * 而且那批长约账号本身还在待确认（疑似内部/演示号）。
   * 冻结那一侧没有这个问题：它的方向是「剩太多」，合同越长剩得越少，
   * 长约会自然把冻结压到 0，不需要额外夹。
   */
  const horizon = Math.min(Math.max(0, days), config.shortfallHorizonDays);
  return Math.max(0, daily * horizon - num(row.balance));
}

// 按当前速度余额还能撑几天。日均为 0 时无意义，返回 null。
export function resolveRunwayDays(row) {
  const daily = resolveDailyUsage(row).value;
  if (daily <= 0) return null;
  return num(row.balance) / daily;
}

/**
 * 距合同到期还有多少天；已过期为 0，没有到期日为 null。
 *
 * **取整到天**：到期日只有日期没有时分，而 now 带时区，直接相减会带出零点几天的
 * 尾数（实测 300 天算成 299.33），冻结量跟着抖。到期这件事按天算就够了。
 */
export function resolveDaysToExpiry(row, context) {
  if (!row.serviceExpiresAt) return null;
  const days = daysBetween(row.serviceExpiresAt, context.now);
  return days === null ? null : Math.max(0, Math.round(-days));
}

export function resolveAmountTier(amount, config = COMPUTE_HEALTH_CONFIG) {
  return config.amountTiers.find((tier) => amount >= tier.min) ?? config.amountTiers.at(-1);
}

function resolveReason(row, context, expected, dormancy, config) {
  const daily7 = num(row.usageRecent) / 7;
  const daily30 = row.usageWindow == null ? null : num(row.usageWindow) / 30;
  const daily = resolveDailyUsage(row).value;
  // 无使用记录优先于过期：正式版从未完成初始化，即使合同已经到期，
  // 动作也应是排查交付而不是按老客户续约，且不能在两段重复出现。
  if (dormancy.neverUsed) return HEALTH_REASONS.neverUsed;
  // 对真正使用过的客户，合同到期解释了下面所有的长期未使用/零消耗状态。
  // 旧口径的「流失」194 人里 187 人（96%）其实是过期——若把他们留在低优先级
  // 并挂上「只做批量策略不投人力」，就等于让销售放掉最好的续约线索。
  if (isExpired(row, context)) return HEALTH_REASONS.expired;
  if (dormancy.days > config.dormancyChurnedDays) return HEALTH_REASONS.churned;
  if (dormancy.days > config.dormancyDeepDays) return HEALTH_REASONS.deepDormant;
  // 近 30 天完全没动，但还够不上 60 天沉睡线——技术上属于用量不足，
  // 但动作完全不同：用量不足是推动扩用，整月零消耗是先搞清为什么停了。
  if (daily30 !== null && daily30 <= 0) return HEALTH_REASONS.recentlyStopped;

  // 断崖下滑：**近 7 日均值相对近 30 日均值的下跌，是否超出这个客户自己的正常波动**。
  //
  // 旧判据是「近7日均 ÷ 近30日均 < 0.5，且原本达标」。它有两个毛病：
  // 一是 50% 这条线没有任何实测断点支撑，是拍的；二是「原本达标」在拿
  // 「这客户量大不大」代替「这次下跌正不正常」——一个消耗极稳的客户跌 15%
  // 是真事故，一个天天忽高忽低的客户跌 60% 只是周二。
  //
  // 新判据用均值标准分（anomalyScore，见 server/computeHealthDb.js）：
  //   z = (近7日均 − 近30日均) / (该客户 30 日消耗标准差 / √7)
  // 分母是这个客户**自己的**波动，所以「异常」对每个客户各自校准。
  // 这个思路取自后台「积分消耗异常客户」页——那是他们那套里最值得抄的东西。
  // 窗口用 7/30 而不是他们的 5/20：与模型其他部分同口径（沉睡线、用量维都按 7/30 走），
  // 且标准差的样本从 20 个变 30 个，σ 估得更稳。
  //
  // 阈值取 −2 而不是后台的 −1：正态下 |z|≥2 大约 2.3% 才会自然出现，
  // 而 z=−1 每 6 个就有 1 个，后台因此报出 200+ 人、降 8% 也进榜，
  // 对着一张两百人的表没法排优先级。
  //
  // **「原本达标」这条前提保留，但它的职责变了。**
  // 旧模型里它兼着噪音过滤（挡住「日均 5 点掉到 1 点也算 80% 降幅」），
  // 那份工作现在由标准分接管——σ 是客户自己的波动，天然按客户校准。
  // 它留下来只回答另一个问题：**这客户值不值得打这通电话**。
  // 实测不加此条时 61 个断崖里有 27 个（44%）近30日日均不到 200 点，
  // 其中「玺承福客ai-李智卓越版对接群」日均 84、余额 94.9 万，按这个速率能烧 31 年——
  // 他的问题是几乎没在用，不是突然停了，挂「排查是否停用」是错的动作。
  // 这批人落到下面的「用量不足」才是对的归属。
  const anomalyZ = row.anomalyScore == null ? null : num(row.anomalyScore);
  const dropRate = row.dropRate == null ? null : num(row.dropRate);
  const wasQualified = expected.value > 0 && daily30 !== null && daily30 >= expected.value * config.qualifyRatio;

  /**
   * **余额即将耗尽排在断崖之前：烧完是断崖的原因，不是并列现象。**
   *
   * 判据不是「余额低」——余额低但还在猛用是续费机会不是问题，那条已经是
   * renewal 标记（见下方 markers，以及 config.balanceRiskDays 的注释）。
   * 这里问的是一件更窄的事：**按崩塌前的速率，余额撑不撑得过短窗那 7 天**。
   * 撑不过，说明观察到的下跌至少一部分是「没积分了」的机械结果。
   *
   * 实测断崖名单里有 7 家余额已烧到 7 天以内（其中 5 家余额为 0），
   * 挂着「排查是否停用或换方案」——客成打过去会很尴尬，正确动作是催充值。
   *
   * 阈值用 dailyAnomaly × 短窗天数，不用一个拍出来的天数：
   * 它直接回答「这段观察期他有没有可能维持原速率」。
   * 对照：余额 16,000、日均 1,600 的客户能撑 10 天 > 7 天，不命中，
   * 仍然是「健康 + 续费机会」——这正是单测钉住的那个行为。
   */
  const priorDaily = num(row.dailyAnomaly);
  const shortWindowNeed = priorDaily * config.collapseShortWindowDays;
  if (
    priorDaily > 0
    && num(row.balance) < shortWindowNeed
    && dropRate !== null && dropRate >= config.collapseMinDropRate
  ) {
    return HEALTH_REASONS.balanceExhausted;
  }

  if (
    wasQualified
    && anomalyZ !== null && anomalyZ <= config.collapseZScore
    && dropRate !== null && dropRate >= config.collapseMinDropRate
  ) {
    return HEALTH_REASONS.collapsing;
  }
  if (expected.value > 0 && daily < expected.value * config.qualifyRatio) {
    // 正在起量的客户方向是对的，不能和稳定在低位的客户同样归因。
    // **但必须有绝对量下限**：小基数客户的比值毫无意义——实测近30天日均 0–50 点的
    // 客户里 26% 会出现「涨≥1.5 倍」，而日均 ≥5000 点的只有 4%，噪音发生率差 6~8 倍。
    // 不加下限时 98 个「爬坡中」里 42 个（2.16 亿）近7天日均不到期望的 20%，
    // 其中 10 人握 4,830 万、近30天日均只有 7 点——从 7 涨到 40 也是 +471%，
    // 却被贴上「观察即可不必打扰」，是这套模型里最贵的一个错误。
    const rampFloor = expected.value * config.rampMinAchievement;
    if (daily30 !== null && daily30 > 0 && daily7 / daily30 >= config.trendRampRatio && daily7 >= rampFloor) {
      return HEALTH_REASONS.rampingUp;
    }
    return HEALTH_REASONS.underUsed;
  }
  // 余额告急与低回复率不再是归因。
  // 余额告急命中的客户达成率中位 283%——是用得最狠、快把额度用完的一批，
  // 在预付费生意里这是续费管道不是风险，硬塞进「问题排行」还被置顶（占 0.1% 的算力排第一行）纯属误导。
  // 低回复率与达成率秩相关只有 0.067，是独立的一根轴，但排在优先级最末导致
  // 显示出来的 63 人中位达成率 122%、中位健康分 95——在问题排行上展示全盘最健康的一批人。
  // 两者都改为横切标记，见 scoreCustomerHealth 的 markers。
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
// 沉睡天数可能是 Infinity：有历史消耗但 lastUsedDate 为空的客户（数据源最早只追到
// 538 天前，更早停用的会落回 null），resolveDormancy 给的是 { days: Infinity }。
// 直接 Math.round 会把英文 Infinity 渲染到页面上——实测 2 个正式客户（合计 324 万点）
// 的明细行显示「已 Infinity 天未使用」。停多久不可考，就直说不可考。
function formatDormantDays(days) {
  return Number.isFinite(days) ? `${Math.round(days)} 天` : '超过一年半';
}

function resolveDetail(reason, metrics) {
  const {
    achievement, dormantDays, trendRatio, balanceDays, replyRate, expectedDaily, dailyUsage, balance,
    dailyShort, dailyAnomaly, dropRate, anomalyScore,
  } = metrics;

  switch (reason) {
    case HEALTH_REASONS.expired:
      return `合同已到期，${points(balance)}余额冻结待续约`;
    case HEALTH_REASONS.neverUsed:
      return `开户至今从未使用，${points(balance)}余额未动`;
    case HEALTH_REASONS.churned:
      return `已 ${formatDormantDays(dormantDays)}未使用，余额仅剩 ${points(balance)}`;
    case HEALTH_REASONS.deepDormant:
      return `已 ${formatDormantDays(dormantDays)}未使用，余额尚有 ${points(balance)}`;
    case HEALTH_REASONS.balanceExhausted:
      return `积分快烧光了（余额 ${points(balance)}，按崩塌前 ${points(dailyAnomaly)}/天 撑不到一周），近 7 日日均掉到 ${points(dailyShort)}`;
    case HEALTH_REASONS.collapsing:
      // 旧文案是 `日均 ${dailyUsage}，较近 30 天 ${1-trendRatio} 降幅`——dailyUsage 就是
      // 被当分母的那个近30日日均，等于把分子分母印成同一个数：某客户显示
      // 「日均 16,396 点，较近 30 天 100% 降幅」，而它近 7 日日均其实是 0。
      return `近 7 日日均 ${points(dailyShort)}，较近 30 日的 ${points(dailyAnomaly)}跌 ${ratioPct(dropRate)}（超出自身波动 ${Math.abs(anomalyScore).toFixed(1)} 倍标准差）`;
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
    case HEALTH_REASONS.balanceExhausted:
      return `合计 ${points(totalBalance)}余额已见底，按原速率撑不过一周`;
    case HEALTH_REASONS.collapsing:
      return `降幅 ${pair(ratioPct, (m) => m.dropRate)}`;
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
 * row: { accountType, balance, averageReplyRate, lastUsedDate, openedAt, serviceExpiresAt,
 *        usageRecent(近7日), usageWindow(近30日), usageDigest(近180日), usageTotal(开户至今累计),
 *        dailyShort/dailyAnomaly/dropRate/anomalyScore(近7日 vs 近30日，见 server/computeHealthDb.js) }
 * context: { now, festivalCoefficient, medianDailyByVersion }
 */
export function scoreCustomerHealth(row, context, config = COMPUTE_HEALTH_CONFIG) {
  const expected = resolveExpectedDaily(row, context, config);
  const dormancy = resolveDormancy(row, context);
  const dimensions = scoreDimensions(row, context, expected, config);
  const scored = dimensions.filter((dimension) => dimension.value !== null);
  const tenureTier = resolveTenureTier(row, context, config);
  const weightOf = (key) => tenureTier.weights[key] ?? config.weights[key];
  const totalWeight = scored.reduce((sum, dimension) => sum + weightOf(dimension.key), 0);
  const weighted = scored.reduce((sum, dimension) => sum + dimension.value * weightOf(dimension.key), 0);
  const score = totalWeight > 0 ? Math.round(weighted / totalWeight * 100) : 0;
  const reason = resolveReason(row, context, expected, dormancy, config);

  // 只有「过期续约」与「正式版未启用」不进健康分。
  // 合同仍有效的长期/超长期未使用客户仍是正在服务的正式客户，必须留在健康分口径里。
  const scoreable = ![
    HEALTH_REASONS.expired,
    HEALTH_REASONS.neverUsed,
  ].includes(reason);

  const daily7 = num(row.usageRecent) / 7;
  const daily30 = row.usageWindow == null ? null : num(row.usageWindow) / 30;
  const { value: daily, days: dailyWindowDays } = resolveDailyUsage(row);
  const quota = resolveQuota(row, context, config).value;
  const balanceDays = daily > 0 ? num(row.balance) / daily : null;
  const replyRate = num(row.averageReplyRate);
  const frozen = resolveFrozenAtExpiry(row, context, config);
  const metrics = {
    dailyUsage: daily,
    dailyWindowDays,
    expectedDaily: expected.value,
    achievement: expected.value > 0 ? daily / expected.value : 0,
    quota,
    digestRatio: resolveDigestRatio(row, context, config),
    tenureDays: resolveTenureDays(row, context),
    dormantDays: dormancy.neverUsed ? null : dormancy.days,
    trendRatio: daily30 > 0 ? daily7 / daily30 : null,
    // 断崖判据的四个量。dropRate / anomalyScore 由数据层算好
    // （见 server/computeHealthDb.js），这里原样带出来供文案与明细表使用。
    dailyShort: num(row.dailyShort),
    dailyAnomaly: num(row.dailyAnomaly),
    // 到期缺口与跑道天数。缺口是 frozen 的另一侧（会提前烧完差多少点），
    // 跑道是「按当前速度余额还能撑几天」，两者一起决定这是催充值还是推扩用。
    shortfall: resolveShortfallAtExpiry(row, context, config),
    runwayDays: resolveRunwayDays(row),
    dropRate: row.dropRate == null ? null : num(row.dropRate),
    anomalyScore: row.anomalyScore == null ? null : num(row.anomalyScore),
    balanceDays,
    balance: num(row.balance),
    frozen,
    replyRate,
  };

  // 横切标记：不进分数，但要在明细里能看见、能筛。
  // 它们都是「另一根轴上的事」——断崖是时间轴上的突变，低回复是效果轴，
  // 余额告急是销售触发器。混进分数只会稀释两个真正有区分度的维度。
  const markers = [];
  if (reason === HEALTH_REASONS.collapsing) markers.push({ key: 'collapsing', label: '断崖下滑' });
  if (daily > 0 && replyRate > 0 && replyRate < config.lowReplyRate) {
    markers.push({ key: 'lowReply', label: `回复率 ${Math.round(replyRate)}%` });
  }
  /**
   * 续费触发器。原来只看「余额还够撑几天 < 30」，不跟合同期比——
   * 于是合同还剩 300 天、按当前速度只够烧 40 天的那批（实测 84 家、缺口 1.14 亿点）
   * 完全看不见，而他们恰恰是最该现在就谈加购的人。
   * 现在两种情况都标，且把紧迫度写进标签：
   *   余额撑不过 30 天         → 「余额剩 N 天」
   *   会在合同到期前提前烧完   → 「提前 N 天烧完」
   */
  const shortfall = resolveShortfallAtExpiry(row, context, config);
  const daysToExpiry = resolveDaysToExpiry(row, context);
  if (balanceDays !== null && balanceDays < config.balanceRiskDays) {
    markers.push({ key: 'renewal', label: `余额剩 ${Math.round(balanceDays)} 天`, renewal: true });
  } else if (shortfall > 0 && balanceDays !== null && daysToExpiry !== null) {
    markers.push({
      key: 'renewal',
      // 天数同样夹在地平线内，否则会印出「提前 1690 天烧完」这种读不出意义的数。
      label: `提前 ${Math.round(Math.min(daysToExpiry, config.shortfallHorizonDays) - balanceDays)} 天烧完`,
      renewal: true,
    });
  }

  const rawDaysSinceExpiry = resolveDaysSinceExpiry(row, context);
  const daysSinceExpiry = reason === HEALTH_REASONS.expired && rawDaysSinceExpiry !== null
    ? Math.max(0, rawDaysSinceExpiry)
    : null;
  const renewalOpportunity = daysSinceExpiry === null
    ? null
    : resolveRenewalOpportunity(score, daysSinceExpiry, config.renewal);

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
    // 不可考的沉睡天数给 null，不给 Infinity——前端拿到 Infinity 会直接印出来。
    dormantDays: dormancy.neverUsed || !Number.isFinite(dormancy.days)
      ? null
      : Math.round(dormancy.days),
    neverUsed: dormancy.neverUsed,
    frozen,
    amountTier: resolveAmountTier(num(row.balance), config),
    daysToExpiry: resolveDaysToExpiry(row, context),
    daysSinceExpiry,
    renewalOpportunity,
    markers,
    metrics,
    tenureTier,
    tenureDays: metrics.tenureDays === null ? null : Math.round(metrics.tenureDays),
    dimensions: dimensions.map((dimension) => ({
      key: dimension.key,
      weight: weightOf(dimension.key),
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
export function buildComputeHealth(
  rows,
  // digestWindowDays 必须在这里显式接住并透传。它曾被漏掉：签名只解构 now，
  // 调用方（ComputeHealthPanel）传的值静默丢失，resolveDigestRatio 里
  // `Math.max(num(context.digestWindowDays) || 0, 1)` 退到 1，
  // 观察窗塌成 1 天、分母塌成 quota/365，消化维被顶满——
  // 而页面照常渲染、不报任何错。这正是本文件反复警告的那类静默失败。
  { now = new Date(), digestWindowDays = null } = {},
  config = COMPUTE_HEALTH_CONFIG,
) {
  const cleanRows = rows.filter((row) => !isNoiseAccount(row.owner ?? row.nickName, config, row.opsRemark));
  const formalRows = cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'formal');
  const context = {
    now,
    digestWindowDays,
    festivalCoefficient: getFestivalCoefficient(now, config),
    medianDailyByVersion: buildMedianDailyByVersion(formalRows),
  };
  const scored = formalRows.map((row) => ({ ...row, health: scoreCustomerHealth(row, context, config) }));
  // 四组互斥：合同有效且已启用的正式客户、过期续约、正式版未启用、试用版。
  // 正式版未启用优先级高于过期，因此即使合同已到期也只会落进 formalNeverUsedRows。
  const formalNeverUsedRows = scored.filter((row) => row.health.reason === HEALTH_REASONS.neverUsed);
  const expiredRows = scored.filter((row) => row.health.reason === HEALTH_REASONS.expired);
  const activeFormalRows = scored.filter((row) => row.health.scoreable);
  const activeRows = activeFormalRows;
  const parkedRows = [...expiredRows, ...formalNeverUsedRows];
  const activeFrozen = activeRows.reduce((sum, row) => sum + row.health.frozen, 0);

  const totalFrozen = activeFrozen
    + parkedRows.reduce((sum, row) => sum + num(row.balance), 0);

  // 每一档都必须同时给出「多少人」和「多少算力」。只有人数没有算力的档是没用的——
  // 旧版面最大的字给了人数，而停放区最大的一笔算力（9,240 万点）在版面上任何地方都不出现。
  const byBand = config.bands.map((band) => {
    const members = activeRows.filter((row) => row.health.band.key === band.key);
    const balance = members.reduce((sum, row) => sum + num(row.balance), 0);
    const frozen = members.reduce((sum, row) => sum + row.health.frozen, 0);
    return {
      ...band,
      count: members.length,
      balance,
      frozen,
      frozenShare: activeFrozen > 0 ? frozen / activeFrozen : 0,
      frozenRate: balance > 0 ? frozen / balance : 0,
      averageScore: members.length
        ? Math.round(members.reduce((sum, row) => sum + row.health.score, 0) / members.length)
        : 0,
    };
  });

  // 分档 × 到期冻结的交叉表：**分数选人群，到期冻结决定先做谁。**
  /**
   * 交叉表**只放可评分客户**，不带过期续约或正式版未启用状态行。
   *
   * 这些客户会在独立的转化续约卡展示；交叉表再画一次会重复且容易口径漂移。
   */
  const crossTable = config.bands.map((band) => {
    const members = activeRows.filter((row) => row.health.band.key === band.key);
    // 按余额分格：余额是不需要任何公式的原始事实，合计能与 KPI 对上，
    // 且与「行 = 消耗快慢」构成两个独立维度。到期冻结随格附带，供悬停查看。
    return {
      ...band,
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
      frozen: members.reduce((sum, row) => sum + row.health.frozen, 0),
      cells: config.amountTiers.map((tier) => {
        const hit = members.filter((row) => resolveAmountTier(num(row.balance), config).key === tier.key);
        return {
          ...tier,
          count: hit.length,
          balance: hit.reduce((sum, row) => sum + num(row.balance), 0),
          frozen: hit.reduce((sum, row) => sum + row.health.frozen, 0),
        };
      }),
    };
  });

  // 「先做谁」= 分数低且沉淀高的那一格，直接给出清单而不是让人自己交叉筛。
  const focusRows = activeRows
    .filter((row) => row.health.score < config.focusScoreBelow && row.health.frozen >= config.focusFrozenAtLeast)
    // 排序把到期日并进权重：同样冻结 1000 万，30 天后到期的比 2 年后到期的先做。
    // 权重取 frozen / max(剩余天数, 30)——30 天是下限，避免已到期的除数趋零炸掉排序。
    .sort((a, b) => {
      const urgency = (row) => row.health.frozen / Math.max(row.health.daysToExpiry ?? 365, 30);
      return urgency(b) - urgency(a);
    });
  // 「先做谁」的紧迫性来自**时间**不是金额：预付费到期冻结这件事，
  // 到期日才是唯一的紧迫性来源。实测这 63 人到期日中位 265 天，
  // 180 天内到期的只占这一组冻结额的 12.8%——不点破的话，「先」字是假的。
  const focusNearRows = focusRows.filter((row) => (row.health.daysToExpiry ?? Infinity) <= 180);
  const focus = {
    nearCount: focusNearRows.length,
    nearFrozen: focusNearRows.reduce((sum, row) => sum + row.health.frozen, 0),
    count: focusRows.length,
    balance: focusRows.reduce((sum, row) => sum + num(row.balance), 0),
    frozen: focusRows.reduce((sum, row) => sum + row.health.frozen, 0),
    share: activeFrozen > 0 ? focusRows.reduce((sum, row) => sum + row.health.frozen, 0) / activeFrozen : 0,
    rows: focusRows,
  };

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
      // 金额口径统一到**到期冻结**：分档条、先做谁、交叉表都在说冻结，
      // 归因排行却用余额，同屏三套金额会让人分不清哪个是"要救的钱"。
      const frozen = members.reduce((sum, row) => sum + row.health.frozen, 0);
      // 按余额降序取前 20 个能覆盖这条归因多少算力——直接回答「运营清单要拉多长」。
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
        frozen,
        topShare: balance > 0 ? topBalance / balance : 1,
        averageScore: Math.round(members.reduce((sum, row) => sum + row.health.score, 0) / members.length),
      };
    })
    // 一律按涉及余额降序。此前「有硬时间窗的先排」把「余额告急」顶到第一行，
    // 而那一档只占排行总余额的 0.1%（163 万），下面压着 9.97 亿的用量不足——
    // 排序 hack 制造的紧迫感和算力的分布完全脱节。余额告急现已改为续费触发器标记。
    .sort((a, b) => b.balance - a.balance);

  // 只有过期续约与正式版未启用从健康分剥离。合同有效的长期未使用客户
  // 留在正式客户健康分中，作为可行动的健康归因。
  const parkedSegments = [
    {
      reason: HEALTH_REASONS.expired,
      label: '过期续约',
      note: '合同到期，余额冻结，续费即恢复',
    },
    { reason: HEALTH_REASONS.neverUsed, label: '正式版未启用', note: '正式版开户至今零消耗' },
  ].map((segment) => {
    const members = parkedRows.filter((row) => row.health.reason === segment.reason);
    const balance = members.reduce((sum, row) => sum + num(row.balance), 0);
    const top = [...members].sort((a, b) => num(b.balance) - num(a.balance))[0];
    return {
      ...segment,
      ...REASON_ACTIONS[segment.reason],
      count: members.length,
      balance,
      // 单一客户主导时必须点名：正式版未启用余额可能由一家大户主导，
      // 不写出来会让人以为这是一批 78 家的普遍问题。
      topShare: balance > 0 && top ? num(top.balance) / balance : 0,
      topOwner: top ? String(top.owner ?? '') : '',
      detail: resolveGroupDetail(segment.reason, members),
    };
  })
    // 保持按算力降序，避免人数最多但余额很小的状态抢占首位。
    .sort((a, b) => b.balance - a.balance);

  // 试用版单独出行为分档：3000 个账号占全体 59%，整群排除等于看不见大半个盘子。
  const trialRows = cleanRows
    .filter((row) => getVersionGroup(row.accountType, config) === 'trial')
    .map((row) => ({ ...row, trial: scoreTrial(row, context, config.trial) }));
  const countTrial = (predicate) => {
    const members = trialRows.filter(predicate);
    return {
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
      consumed: members.reduce((sum, row) => sum + num(row.trial.consumed), 0),
    };
  };
  const trialTiers = config.trial.tiers.map((tier) => ({
    ...tier,
    ...countTrial((row) => row.trial.tier?.key === tier.key),
  }));
  const trialStates = config.trial.states.map((state) => ({
    ...state,
    ...countTrial((row) => row.trial.state?.key === state.key),
  }));
  // 合格率的分母只有判过档的账号——观察中（窗口没走完）与已过期（号已关）
  // 两个状态不进分母。把它们算进去，合格率会被一批「还没轮到判」的账号稀释。
  const trialJudgedCount = trialRows.filter((row) => row.trial.judged).length;
  const trialQualifiedCount = trialRows.filter((row) => row.trial.qualified).length;

  const allBalance = scored.reduce((sum, row) => sum + num(row.balance), 0);
  const expiredBalance = expiredRows.reduce((sum, row) => sum + num(row.balance), 0);
  const formalNeverUsedBalance = formalNeverUsedRows.reduce((sum, row) => sum + num(row.balance), 0);
  const renewalTiers = config.renewal.tiers.map((tier) => {
    const members = expiredRows.filter((row) => row.health.renewalOpportunity?.tier.key === tier.key);
    return {
      ...tier,
      count: members.length,
      balance: members.reduce((sum, row) => sum + num(row.balance), 0),
    };
  });

  return {
    rows: scored,
    activeFormalRows,
    expiredRows,
    formalNeverUsedRows,
    byBand,
    crossTable,
    focus,
    byReason,
    parkedSegments,
    trialRows,
    renewalTiers,
    expiredCount: expiredRows.length,
    expiredBalance,
    formalNeverUsedCount: formalNeverUsedRows.length,
    formalNeverUsedBalance,
    trialTiers,
    trialStates,
    trialJudgedCount,
    trialQualifiedCount,
    trialQualifiedRate: trialJudgedCount > 0 ? trialQualifiedCount / trialJudgedCount : 0,
    formalCount: formalRows.length,
    scoredCount: activeRows.length,
    parkedCount: parkedRows.length,
    totalFrozen,
    totalBalance: allBalance,
    focusScoreBelow: config.focusScoreBelow,
    focusFrozenAtLeast: config.focusFrozenAtLeast,
    /**
     * 给 CEO 的第二个数字：**按算力加权的健康分** = Σ(分数 × 余额) ÷ Σ余额。
     *
     * 与「人数平均分」同人群（只算可评分客户），两个一起看才说得清
     * 「按人头还行、按算力不行」——实测人数平均 55 分、算力加权 50 分，
     * 因为余额 100–500 万那 681 人（占 14.48 亿）中位分只有 44。
     *
     * 此处曾写成 `100 × (1 − totalFrozen / allBalance)`，那**根本不是加权分**，
     * 与任何客户的 score 无关，只是冻结率的补数——而冻结率就印在它下面两行
     * （39 = 100 − 60.8），同一个数在同屏被当成两条独立证据摆了两次。
     * 冻结率有它自己的位置（hero 说明里的「用不掉、会被冻结」），不该占主数字。
     */
    powerWeightedScore: (() => {
      const weight = activeRows.reduce((sum, row) => sum + num(row.balance), 0);
      if (weight <= 0) return 0;
      return Math.round(
        activeRows.reduce((sum, row) => sum + row.health.score * num(row.balance), 0) / weight
      );
    })(),
    trialCount: cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'trial').length,
    excludedCount: cleanRows.filter((row) => getVersionGroup(row.accountType, config) === 'excluded').length,
    // 合同时长中位数（年）。算力是一次买一年的，「池子要几年烧完」只有和它比才有意义：
    // 实测池子要 1.49 年、合同中位 1.07 年——到期时平均还有三成没用掉。
    medianContractYears: (() => {
      const spans = activeFormalRows
        .filter((row) => row.openedAt && row.serviceExpiresAt)
        .map((row) => (new Date(row.serviceExpiresAt) - new Date(row.openedAt)) / DAY_MS)
        .filter((days) => days > 0)
        .sort((left, right) => left - right);
      return spans.length ? spans[Math.floor(spans.length / 2)] / 365 : 0;
    })(),
    noiseCount: rows.length - cleanRows.length,
    // 被剔除账号（测试号 / 客户名或运营备注含已退款）持有的算力。
    // 实测 82 个账号握 1.78 亿点，比试用版 + 免费版加起来还多 5 倍——
    // 这么大一笔从口径里无声扣掉，页面上必须给出量级，否则就是个看不见的黑洞。
    // 但**只给数字不给下钻**：其中 62 个「已退」近30天消耗全为 0，是没有任何动作
    // 可做的死账，给它开一个可点击面板只会往决策页里塞噪音。
    noiseBalance: rows.reduce((sum, row) => (
      isNoiseAccount(row.owner ?? row.nickName, config, row.opsRemark) ? sum + num(row.balance) : sum
    ), 0),
    averageScore: activeRows.length
      ? Math.round(activeRows.reduce((sum, row) => sum + row.health.score, 0) / activeRows.length)
      : 0,
    dormancyThresholdDays: config.dormancyDeepDays,
    churnThresholdDays: config.dormancyChurnedDays,
    festivalCoefficient: context.festivalCoefficient,
  };
}
