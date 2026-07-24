/*
 * 电商节奏日历 + 品类前瞻线索。
 *
 * 设计取舍：大促日历年年如此，是稳定的常识性日历，不需要联网——因此也就没有编造风险。
 * 把它硬编码成事实喂给模型，远比下一条「请联网查大促」的指令可靠：
 * 实测表明规则一多就被稀释（SYSTEM_PROMPT 已 20+ 条），但放进【数据库权威事实】里的结构化字段会被稳定引用。
 *
 * 这里只写「什么时候有什么节点、通常哪些品类先热」，不写任何成交额、增速等需要核实的数字。
 */

// 顺序无关，取用时按距今天数排序。dayOfYear 用「月-日」近似，预售期取行业惯例的起点。
const NODES = [
  { name: '开学季', window: '8月下旬至9月初', startMd: '08-20', categories: ['图书文教', '3C数码', '服饰鞋包'], note: '教材教辅与文具集中采购，图书类商家咨询与售后问询显著前置。' },
  { name: '818（暑期大促）', window: '8月上中旬', startMd: '08-08', categories: ['家电', '3C数码'], note: '以家电数码为主的年中第二波，规模小于618。' },
  { name: '99划算节', window: '9月上旬', startMd: '09-05', categories: ['食品生鲜', '日用百货', '美妆个护'], note: '快消与日用为主，客单低、咨询量高。' },
  { name: '双11', window: '10月下旬预售、11月1—11日正式期', startMd: '10-20', categories: ['家电', '家居家装', '服饰鞋包', '美妆个护', '3C数码'], note: '全年咨询峰值，预售期即开始爬坡，客服压力通常在预售首日与11月1日、11日出现三个尖峰。' },
  { name: '双12/年货节前置', window: '12月上旬', startMd: '12-05', categories: ['食品生鲜', '日用百货', '家居家装'], note: '规模弱于双11，但年货类目开始启动。' },
  { name: '年货节', window: '1月（春节前 3—4 周）', startMd: '01-05', categories: ['食品生鲜', '家电', '家居家装'], note: '春节前集中备货，节中客服值班缺口是商家高频痛点。' },
  { name: '38女王节', window: '3月上旬', startMd: '03-01', categories: ['美妆个护', '服饰鞋包', '珠宝眼镜'], note: '女性向类目为主的上半年第一波。' },
  { name: '618', window: '5月下旬预售、6月1—18日正式期', startMd: '05-20', categories: ['家电', '3C数码', '家居家装', '美妆个护'], note: '上半年咨询峰值，节奏与双11 类似。' },
];

// 以旧换新/国补历来覆盖的主要品类。只写「覆盖范围」这类稳定事实，不写补贴比例与金额——那些必须联网核实。
const SUBSIDY_PRONE = {
  categories: ['家电', '家居家装', '汽车汽配', '3C数码'],
  note: '以旧换新与国补历来主要覆盖家电、家居、汽车与部分数码品类。具体的品类清单、补贴比例、资金规模与起止时间每年调整，必须联网核实当年公告后才能引用；未经核实时只能谈方向，不得写出任何比例或金额。',
};

function mdToDate(year, md) {
  const [m, d] = md.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1, d));
}

/**
 * 找出距离 asOfDate 最近的若干个大促节点（含跨年）。
 * @param {string} asOfDate YYYY-MM-DD
 * @param {number} limit
 */
export function upcomingNodes(asOfDate, limit = 3) {
  const today = new Date(`${asOfDate}T00:00:00Z`);
  if (Number.isNaN(today.getTime())) return [];
  const year = today.getUTCFullYear();
  return NODES
    .flatMap((node) => [year, year + 1].map((y) => {
      const start = mdToDate(y, node.startMd);
      return { ...node, daysAway: Math.round((start - today) / 86400000) };
    }))
    .filter((n) => n.daysAway >= 0)
    .sort((a, b) => a.daysAway - b.daysAway)
    .slice(0, limit)
    .map(({ name, window: win, categories, note, daysAway }) => ({ name, window: win, daysAway, categories, note }));
}

/**
 * 把「临近大促 × 我们的品类结构 × 代表客户」拼成可直接引用的前瞻线索。
 * 每条线索都自带代表客户与用量，模型只需引用，不需要自己组装——事实会被用，规则会被忽略。
 * @param {object|null} categoryMix buildCategoryMix 的产物
 * @param {string} asOfDate
 * @param {object|null} policies activePolicies() 的产物
 */
export function buildForwardLookingCues(categoryMix, asOfDate, policies = null) {
  const nodes = upcomingNodes(asOfDate, 3);
  if (!nodes.length) return null;

  const byCategory = new Map((categoryMix?.categories || []).map((c) => [c.category, c]));
  const cues = [];

  nodes.forEach((node) => {
    const mine = node.categories.map((c) => byCategory.get(c)).filter(Boolean);
    if (!mine.length) {
      cues.push(`${node.name}（${node.window}，还有约 ${node.daysAway} 天）：${node.note} 我方已识别品类中暂无明显对应客户群。`);
      return;
    }
    const parts = mine
      .sort((a, b) => b.cumulativeDeductWan - a.cumulativeDeductWan)
      .slice(0, 2)
      .map((c) => `${c.category}（${c.customers} 户、累计消耗 ${c.cumulativeDeductWan} 万点，代表客户 ${c.representatives.slice(0, 2).join('、')}）`);
    cues.push(`${node.name}（${node.window}，还有约 ${node.daysAway} 天）：${node.note} 我方对应客户群为 ${parts.join('，')}——这批客户的咨询量与算力消耗通常在节点前开始爬坡，是提前扩容与增购的沟通窗口。`);
  });

  const subsidyMine = SUBSIDY_PRONE.categories.map((c) => byCategory.get(c)).filter(Boolean);
  const hit = categoryMix?.当年补贴清单命中 || null;
  const subsidy = {
    ...SUBSIDY_PRONE,
    当年清单命中: hit
      ? `按当年清单逐户匹配，我方命中 ${hit.客户数} 户（累计消耗 ${hit.累计消耗万点} 万点），代表客户如 ${(hit.代表客户 || []).join('、')}。这才是可以拿去谈补贴条款的口径。`
      : '当年清单未落库或无命中，不谈具体敞口。',
    宽口径背景量: subsidyMine.length
      ? `历来对补贴敏感的品类里，已识别客户共 ${subsidyMine.reduce((s, c) => s + c.customers, 0)} 户（累计消耗 ${subsidyMine.reduce((s, c) => s + c.cumulativeDeductWan, 0).toFixed(1)} 万点）。`
        + '这是背景量，不是补贴敞口——实测它比当年清单命中大一个数量级（284 户 vs 10 户），'
        + '因为家居家装桶近半点数来自家纺床品、汽车汽配对应的是整车报废置换而非汽配。禁止拿这个数字去谈补贴条款。'
      : null,
  };

  // 政策同样预拼成可直接引用的句子。实测：把政策登记簿单独摆着 + 下一条规则要求引用，模型不会用；
  // 只有拼进这块「线索」里，它才会稳定采用——事实会被用，规则会被忽略。
  // 线索必须短到可以整句抄进结论里。实测教训：把全部条款与禁令塞进每条线索后，
  // 整块过长，模型连带把【前瞻提示】整段丢掉（3/3 掉到 0/3）。详细条款留在「政策登记簿」里备查。
  const policyCues = [];
  (policies?.生效中 || []).forEach((p) => {
    policyCues.push(`${p.名称}（${p.文号}，${p.发布日期}）已于 ${p.生效日期} 生效——${p.可引条款[0]}`);
  });
  (policies?.即将生效 || []).forEach((p) => {
    policyCues.push(
      `${p.名称}（${p.文号}，${p.发布日期}）将于 ${p.生效日期} 实施，还有约 ${p.距生效天数} 天；`
      + `它是${p.效力.split('——')[0]}，引用时必须点明这一效力。`,
    );
  });

  return {
    说明: '以下为可直接引用的前瞻线索。大促日历是年年稳定的常识性安排，不需要联网；政策条款均已逐字核对并落库，直接引用即可，同样不需要联网。品类为据客户名称推测，非库内字段。',
    临近节点: cues,
    政策线索: policyCues.length ? policyCues : null,
    补贴敏感品类: subsidy,
    用法: '在给 CEO 的建议里，用这些线索写出对未来的方向判断并点名代表客户；若有「政策线索」，须引用其中的文号与发布日期，并遵守每条自带的硬约束（例如「开学季临近，图书文教类客户咨询通常走高，而这正是我们消耗最大的品类」）；不要复述节点定义本身。若联网核实到了当年的具体政策公告，可补充其品类范围与时间；核实不到就只谈方向，不写任何比例与金额。',
  };
}
