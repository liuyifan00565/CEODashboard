/*
 * 行业参照基准。
 *
 * 存在理由：AI 回复率是我们最核心的产品指标，但它单独摆在 CEO 面前是个「孤立数字」——
 * 看到 31.3% 无法判断是产品有硬伤还是这行业本来就这样，而这两个结论指向完全相反的投钱方向
 * （砸产研 vs 抓销售执行）。补上外部参照，因果方向才立得住。
 *
 * 维护方式：人工维护的常量，不走实时联网。原因有二——
 * 1) 行业基准是季度级慢变量，实时查纯属浪费 41–82s 的首字延迟；
 * 2) 让模型自己去搜是编造重灾区（本项目已有前科：它编过一份不存在的商务部报告）。
 * 这里写死的每一条都必须有真实出处与检索日期，过期由 stalenessNote 提醒人工复核。
 */

// 检索日期。超过 180 天应重新核实——基准会变，但不会一周一变。
const CHECKED_ON = '2026-07-23';
const STALE_AFTER_DAYS = 180;

const BENCHMARKS = [
  {
    metric: 'AI 客服独立接待率（行业多数水平）',
    value: '20%–30%',
    source: '简小智 AI 客服（厂商博客）',
    url: 'https://jianxiaozhi.chat/post/7.html',
    reliability: '中',
    caveat: '来源为厂商内容营销文章，非第三方研究机构统计，只能作方向性参照，不可当作精确对标。',
  },
  {
    metric: 'AI 客服独立接待率（商家期望水平）',
    value: '60%–70%',
    source: '简小智 AI 客服（厂商博客）',
    url: 'https://jianxiaozhi.chat/post/7.html',
    reliability: '中',
    caveat: '同上，为厂商转述的商家预期，非抽样调查结果。',
  },
  {
    metric: '福客 AI 对外宣称的独立接待率',
    value: '70%–80%',
    source: '公开报道中对福客 AI 的描述',
    url: 'https://jianxiaozhi.chat/post/7.html',
    reliability: '中',
    caveat: '这是我方对外宣称口径，不是第三方核实结果；用于对照「宣称 vs 实测」是否一致，不能当作行业基准。',
  },
  {
    metric: '指标定义参考',
    value: '独立接待率是智能客服的北极星指标，转人工率为其反向指标',
    source: '人人都是产品经理《智能客服机器人的衡量指标体系》',
    url: 'https://www.woshipm.com/ai/4206200.html',
    reliability: '中',
    caveat: '用于确认指标口径，不含具体基准数值。',
  },
];

// 最关键的一条风险提示：口径未必对齐。
const METRIC_ALIGNMENT_WARNING =
  '重要口径风险：外部基准说的是「独立接待率」（会话是否无需转人工即被解决），而我方库内字段是「AI 回复率」（avg_ai_reply_rate），两者是否同一口径尚未确认。'
  + '若我方口径实为「AI 回复消息占比」，则与外部数字不可直接比较。因此只能做方向性参照（数量级是否接近），'
  + '不得直接相减得出「领先/落后多少个百分点」，也不得据此断言产品优劣。使用时必须显式说明这一口径风险。';

function daysSince(dateStr, asOf) {
  const a = new Date(`${dateStr}T00:00:00Z`);
  const b = new Date(`${asOf}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * 把行业基准与我方实测拼成可直接引用的参照块。
 * @param {{activeMedianPercent:number|null, activeMeanPercent:number|null, allMeanPercent:number|null, activeSampleSize:number|null}} ours
 * @param {string|null} asOfDate 用于陈旧检测；缺省时不做陈旧判断
 */
export function buildReplyRateReference(ours, asOfDate = null) {
  if (!ours || ours.activeMedianPercent == null) return null;
  const age = asOfDate ? daysSince(CHECKED_ON, asOfDate) : null;

  return {
    说明: '为「AI 回复率」这个孤立指标提供外部参照，用于判断我方水平在行业中的大致位置。基准为人工维护的常量，非本次联网结果。',
    检索日期: CHECKED_ON,
    陈旧提示: age != null && age > STALE_AFTER_DAYS
      ? `基准已过去约 ${age} 天，超过 ${STALE_AFTER_DAYS} 天的复核周期，引用时应说明可能已过时。`
      : null,
    口径风险: METRIC_ALIGNMENT_WARNING,
    外部基准: BENCHMARKS.map((b) => `${b.metric}：${b.value}（来源：${b.source}，${b.url}；可靠度${b.reliability}。${b.caveat}）`),
    我方实测: {
      活跃客户中位数: ours.activeMedianPercent,
      活跃客户均值: ours.activeMeanPercent,
      全量均值: ours.allMeanPercent,
      活跃样本量: ours.activeSampleSize,
      口径说明: '「活跃」指本期有算力消耗的客户。全量均值包含零用量客户，会被闲置客户显著拉低——'
        + '零用量客户没有产生足够会话，其回复率不反映产品应答能力。谈产品质量必须用活跃口径，谈整体经营可用全量口径，但两者不可混用。',
    },
    用法: '先用活跃口径的中位数与外部基准比数量级（如我方活跃中位数远高于行业多数水平，说明产品应答能力不是短板，闲置的根因更可能在销售/客成执行或客户场景不匹配）；'
      + '再检查我方实测与对外宣称是否一致。任何比较都必须带上口径风险说明，且只给方向判断，不给精确差值。',
  };
}
