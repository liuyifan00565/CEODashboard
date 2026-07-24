/*
 * 客户品类推测：只从算力快照的客户昵称（nick_name）做关键词识别，不新增库表也不新增字段。
 *
 * 为什么值得做：政策冲击（国补/以旧换新、平台补贴）是按品类落地的，只有知道客户大致做什么品类，
 * AI 才能把「家电国补延续」这类外部事实接到我们自己的客户上，而不是泛泛说一句行业受益。
 *
 * 为什么不做成字段：全量准确归类需要人工维护 3788 个客户，成本远高于收益；
 * 而经营建议只需要几个「一看就知道卖什么」的代表客户即可立住。因此这里刻意选择**高精度、低召回**：
 * 只认明确的品类词，认不出就留空，绝不猜。实测（2026-07-21 快照，3788 户）：
 *   覆盖 26.4% 客户 / 21.6% 算力消耗；消耗 Top25 中 24 条判定正确。
 */

// 顺序即优先级：越靠前的品类越先命中（如「361°服饰旗舰店」归服饰而非运动）。
const CATEGORY_RULES = [
  ['家电', /电器|家电|冰箱|洗衣机|空调|厨电|电视|热水器|油烟机|制冷|净水|电饭|微波|冷柜|小家电/],
  ['3C数码', /数码|手机|电脑|笔记本|平板|耳机|相机|镜头|3c|智能穿戴|键盘|显示器/],
  ['家居家装', /家居|家纺|布艺|床品|家具|沙发|窗帘|地板|卫浴|灯具|装饰|软装|收纳|厨具|餐具/],
  ['汽车汽配', /汽配|车品|汽车|轮胎|机油|摩托|电动车|车载|车饰/],
  ['母婴', /母婴|婴儿|奶粉|童装|纸尿裤|玩具|儿童|宝宝|孕/],
  ['服饰鞋包', /女装|男装|内衣|服饰|服装|鞋|箱包|羽绒|卫衣|裤|裙|袜|帽|皮具/],
  ['美妆个护', /美妆|化妆品|护肤|彩妆|个护|洗护|香水|面膜|美容/],
  ['食品生鲜', /食品|生鲜|零食|茶叶|酒|水果|大闸蟹|海鲜|特产|坚果|粮油|肉|蛋糕|烘焙/],
  ['图书文教', /图书|书店|文轩|新华|文具|书城|教辅|音像/],
  ['医药健康', /药品|药房|药业|医疗|保健|健康|器械|参茸|中药/],
  ['宠物', /宠物|猫粮|狗粮/],
  ['珠宝眼镜', /珠宝|眼镜|首饰|黄金|钻石|翡翠|手表|银饰/],
  // 「球」单字会把「大头星球」误判成运动户外，只认成词的球类。
  ['运动户外', /运动|户外|健身|骑行|钓鱼|渔具|球拍|球衣|篮球|足球|羽毛球|乒乓/],
  ['日用百货', /百货|日用|五金|工具|塑料|清洁|纸品|洗衣液/],
];

// 「历来对以旧换新敏感」的宽口径品类桶。注意它不等于当年的补贴清单——
// 实测把它当国补敞口用会严重高估：2026 清单只覆盖 10 户/114.1 万点，而这个桶是 284 户/785.9 万点，
// 其中家居家装桶近半点数来自「猫人家纺」这类家纺床品，两年国补都未覆盖。仅作背景量。
export const POLICY_SENSITIVE_CATEGORIES = ['家电', '家居家装', '汽车汽配', '3C数码'];

/*
 * 2026 年全国统一的以旧换新补贴清单——按商品 SKU 关键词匹配，不按品类桶。
 * 依据：发改环资〔2025〕1745号（2025-12-30）与商办流通函〔2025〕469号（2025-12-31）。
 * 家电 6 类限 1 级能效/水效、补 15% 且每件≤1500 元；数码智能 4 类限单价≤6000 元、补 15% 且每件≤500 元。
 * 库内没有能效与价格字段，所以这里只能判「商品类目像不像」，判不了「是否真正达标」——必须随结果一起说明。
 */
const SUBSIDY_SKU_RULES_2026 = [
  ['家电6类', /冰箱|洗衣机|电视|空调|热水器|电脑/],
  ['数码智能4类', /手机|平板|智能手表|手环|智能眼镜/],
];

function matchSubsidySku(rawName) {
  const name = String(rawName || '').replace(/^玺承福客ai-/i, '');
  for (const [group, pattern] of SUBSIDY_SKU_RULES_2026) {
    if (pattern.test(name)) return group;
  }
  return null;
}

/**
 * 从客户昵称推测经营品类。认不出返回 null——宁可留空也不猜。
 * @param {string} rawName
 * @returns {string|null}
 */
export function classifyCustomerCategory(rawName) {
  const name = String(rawName || '').replace(/^玺承福客ai-/i, '');
  if (!name) return null;
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(name)) return category;
  }
  return null;
}

/**
 * 昵称形如「公司简称-店铺名-负责人」，取最能体现品类的那一段作为展示名，
 * 免得建议里出现「宁波塔塔」这种看不出卖什么的片段。
 * @param {string} rawName
 * @param {string} category
 */
export function displayNameFor(rawName, category) {
  const name = String(rawName || '').replace(/^玺承福客ai-/i, '').trim();
  const parts = name.split('-').map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return name;
  const rule = CATEGORY_RULES.find(([c]) => c === category);
  const matched = rule ? parts.find((p) => rule[1].test(p)) : null;
  return matched || parts[0];
}

/**
 * AI 回复率的实测分位数。活跃与全量分开算——两者差距很大（实测活跃中位数 72.0%，
 * 全量均值只有 54.4%），混用会把「客户闲置」误判成「产品答不好」。
 * @param {Array<{deduct_points:number|string, avg_ai_reply_rate:number|string|null}>} rows
 */
export function buildReplyRateStats(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const pct = (row) => (row.avg_ai_reply_rate == null ? null : Number(row.avg_ai_reply_rate) * 100);
  const all = rows.map(pct).filter((v) => v != null && Number.isFinite(v));
  const active = rows.filter((r) => Number(r.deduct_points || 0) > 0).map(pct)
    .filter((v) => v != null && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!active.length) return null;
  const mean = (arr) => +(arr.reduce((s, x) => s + x, 0) / arr.length).toFixed(1);
  const at = (p) => +active[Math.min(active.length - 1, Math.floor(active.length * p))].toFixed(1);
  return {
    activeSampleSize: active.length,
    activeMedianPercent: at(0.5),
    activeMeanPercent: mean(active),
    activeP25Percent: at(0.25),
    activeP75Percent: at(0.75),
    allMeanPercent: all.length ? mean(all) : null,
  };
}

/**
 * 汇总品类结构：给 AI 一份「哪些品类在消耗算力、各自的代表客户是谁」的可点名清单。
 * @param {Array<{nick_name:string, deduct_points:number|string, avg_ai_reply_rate:number|string}>} rows
 * 注意 deduct_points 是累计消耗（实测同一客户 07-19→07-21 由 149.4 万涨到 167.3 万），不是月消耗。
 * @param {string|null} snapshotDate
 */
export function buildCategoryMix(rows, snapshotDate = null) {
  if (!Array.isArray(rows) || !rows.length) return null;

  const buckets = new Map();
  let classifiedCount = 0;
  let classifiedPoints = 0;
  let totalPoints = 0;

  rows.forEach((row) => {
    const points = Number(row.deduct_points || 0);
    totalPoints += points;
    const category = classifyCustomerCategory(row.nick_name);
    if (!category) return;
    classifiedCount += 1;
    classifiedPoints += points;
    if (!buckets.has(category)) buckets.set(category, []);
    buckets.get(category).push({
      name: displayNameFor(row.nick_name, category),
      points,
      replyRate: row.avg_ai_reply_rate == null ? null : Number(row.avg_ai_reply_rate),
    });
  });

  if (!buckets.size) return null;

  const categories = [...buckets.entries()]
    .map(([category, list]) => {
      const points = list.reduce((sum, x) => sum + x.points, 0);
      // 回复率只统计有用量的客户：零用量客户没产生足够会话，把它们平均进来
      // 衡量的是「客户闲置程度」而不是「产品应答能力」，会得出「该品类产品质量差」的伪结论。
      const rated = list.filter((x) => x.replyRate != null && x.points > 0);
      return {
        category,
        customers: list.length,
        activeCustomers: rated.length,
        cumulativeDeductWan: +(points / 10000).toFixed(1),
        shareOfClassifiedPercent: classifiedPoints ? +((points / classifiedPoints) * 100).toFixed(1) : null,
        activeAvgReplyRatePercent: rated.length
          ? +((rated.reduce((s, x) => s + x.replyRate, 0) / rated.length) * 100).toFixed(1)
          : null,
        // 只给消耗最高的三个，作为建议里可以直接点名的例子。
        representatives: [...list].sort((a, b) => b.points - a.points).slice(0, 3).map((x) => x.name),
      };
    })
    .sort((a, b) => b.cumulativeDeductWan - a.cumulativeDeductWan);

  const sensitive = categories.filter((c) => POLICY_SENSITIVE_CATEGORIES.includes(c.category));

  // 当年补贴清单的窄口径：按商品 SKU 关键词逐户匹配，与上面的宽口径品类桶分开呈现。
  const skuHits = [];
  rows.forEach((row) => {
    const group = matchSubsidySku(row.nick_name);
    if (!group) return;
    skuHits.push({ group, name: displayNameFor(row.nick_name, ''), points: Number(row.deduct_points || 0) });
  });
  const subsidyGroups = Object.fromEntries(
    [...new Set(skuHits.map((item) => item.group))].map((group) => {
      const hits = skuHits.filter((item) => item.group === group);
      return [group, {
        客户数: hits.length,
        累计消耗万点: +(hits.reduce((sum, item) => sum + item.points, 0) / 10000).toFixed(1),
        代表客户: [...hits].sort((a, b) => b.points - a.points).slice(0, 3).map((item) => item.name),
      }];
    }),
  );

  return {
    basis: '品类为「据客户名称关键词推测」，不是库内字段，也未经人工核对；只用于举例与方向判断，不可当作精确的客户分群统计。',
    snapshotDate,
    coverage: {
      classifiedCustomers: classifiedCount,
      totalCustomers: rows.length,
      customerCoveragePercent: +((classifiedCount / rows.length) * 100).toFixed(1),
      pointsCoveragePercent: totalPoints ? +((classifiedPoints / totalPoints) * 100).toFixed(1) : null,
      note: '未识别的多为手机号、BPO/代运营账号或纯人名，不代表这些客户没有品类，只代表名称看不出来。谈占比时必须说明这是「已识别部分」的占比。',
    },
    categories,
    当年补贴清单命中: skuHits.length
      ? {
          口径: '按 2026 年全国统一以旧换新清单的商品关键词逐户匹配（家电6类：冰箱/洗衣机/电视/空调/热水器/电脑；数码智能4类：手机/平板/智能手表/手环/智能眼镜）。',
          客户数: skuHits.length,
          累计消耗万点: +(skuHits.reduce((s, x) => s + x.points, 0) / 10000).toFixed(1),
          代表客户: [...skuHits].sort((a, b) => b.points - a.points).slice(0, 3).map((x) => x.name),
          分组: subsidyGroups,
          未能判定: '政策还要求 1 级能效/水效与单价上限，库内没有能效与价格字段，因此只能判「商品类目像不像」，判不了这些客户是否真正符合补贴条件。',
        }
      : null,
    历来补贴敏感品类: sensitive.length
      ? {
          categories: sensitive.map((c) => c.category),
          customers: sensitive.reduce((s, c) => s + c.customers, 0),
          cumulativeDeductWan: +sensitive.reduce((s, c) => s + c.cumulativeDeductWan, 0).toFixed(1),
          why: '这几个品类历来是以旧换新政策的常见战场，可作背景量。',
          严禁误用: '这不是当年的补贴敞口——当年清单请看「当年补贴清单命中」。实测本桶远大于当年清单命中数（284 户 vs 10 户），'
            + '其中家居家装桶近半点数来自家纺床品（如猫人家纺旗舰店），汽车汽配对应的是整车报废/置换而非汽配车品，两者都不在家电6类/数码4类之内。'
            + '禁止用本桶的户数或点数去谈「15%/1500 元」条款下的敞口，也禁止据此调配续费保卫资源。',
        }
      : null,
  };
}
