// 更新时间: 2026-08-03 CST
// 更新内容: 客户转化与续约改为三列 KPI 总览与可下钻分段条；分段详情使用自定义轻量悬浮层。
// 更新时间: 2026-08-03 CST
// 更新内容: 恢复日度算力用量趋势的六项构成明细，并将柱体悬浮态从纯白改回主题紫。
// 更新时间: 2026-07-31 CST
// 更新内容: 客户派生 KPI 等全量客户同步完成后一次展示，避免部分数据逐页跳动。
// 更新时间: 2026-07-31 CST
// 更新内容: 日度积分用量趋势恢复为固定15天窗口、总量柱、哑金柱顶折线与逐日数值标签。
// 更新时间: 2026-07-31 CST
// 更新内容: 积分用量趋势改为全部消耗柱 + 同值柱顶趋势线，悬停恢复主对话与五个增值功能明细。
// 更新时间: 2026-07-31 CST
// 更新内容: 将正式客户健康与试用转化、过期续约、正式版待激活拆为两张独立卡片，并补齐互斥下钻。
// 更新时间: 2026-07-31 00:10:00 CST
// 更新内容: 删除「经营判断」卡（含它独有的四个分群筛选入口与判定阶梯）；
//           日度趋势改为主对话消耗柱 + 增值功能合计折线（双纵轴）。
// 更新时间: 2026-07-30 23:20:00 CST
// 更新内容: 健康分卡改为「分隔线分区」——拆掉子块的内层边框与底色，标题与内容并成一行，
//           标题补 20px 中间档数字，归因表收到内容宽，试用色点改左缘竖条并分三组。
// 更新时间: 2026-07-30 22:10:00 CST
// 更新内容: 停放段与试用版各占一整行（撤销并列两列）；试用七档改为可点下钻，与分档条同一套交互；
//           明细表试用行的风险标签与建议动作改用七档结论，不再一律兜底「健康使用 · 保持观察」。
// 更新时间: 2026-07-30 20:30:00 CST
// 更新内容: 健康分卡第二轮打磨——归因表字号/对齐修复、先做谁并入 hero 网格、停放与试用并两列、
//           图例金额标注冻结口径、余额即将耗尽行冻结列改「—」、读屏改内容命名、键盘焦点统一、
//           分档中间两档换主题登记色、趋势图轴名裁切与滑条亮色修复。
// 更新时间: 2026-07-30 00:00:00 CST
// 更新内容: 删除经营判断眉标；四个金额 KPI 主数字改为逐位打印；日度趋势由六段堆叠柱改为一条总量曲线；
//           健康分卡的交叉表默认折叠、子块统一玻璃壳、删除两维度方法论小字。
// 更新时间: 2026-07-20 10:40:00 CST
// 更新内容: 算力同步失败时显示真实接口错误并停止渲染示例指标。
// 更新时间: 2026-07-16 23:48:00 CST
// 更新内容: 经营判断小卡使用图标和选中态表达可筛选，不再显示点击提示文案。
// 更新时间: 2026-07-16 20:58:00 CST
// 更新内容: 修复经营判断零用量计数引用已移除的 distribution 参数导致算力页崩溃。
// 更新时间: 2026-07-16 20:42:00 CST
// 更新内容: 算力页高低用量、零用量和低余额经营判断排除免费版、个人版和试用版。
// 更新时间: 2026-07-16 18:55:00 CST
// 更新内容: 算力页高低用量和低余额按全部版本统计，两个趋势滑动条固定15天窗口仅支持左右查看。
import { useMemo, useRef, useState } from 'react';

import AppIcon from './AppIcon';
import EChart from './EChart';
import {
  getComputeCustomerRows,
  getComputeHealthComparison,
  getComputeHealthIntegrity,
  getComputeResourceHealth,
  getComputeOverview,
  getComputeUsageDistribution,
  getComputeUsageTrend,
  getComputeVersionConsumption,
} from '../data/mock';
import {
  COMPUTE_HEALTH_CONFIG, buildComputeHealth, isNoiseAccount, resolveAmountTier,
} from '../lib/computeHealth';
import { formatComputeHealthComparison } from '../lib/computeHealthComparison';
import { CATEGORICAL, useThemeTokens } from '../lib/theme';
import './ComputeUsagePage.css';

// overview 那一组随「经营判断」卡一起删了——它是那张卡唯一的搜索命中目标。
const SEARCH_KEYWORDS = {
  // 「算力」保留为搜索词：业务口径已改叫积分，但过渡期两个词都要能搜到这一页。
  trend: ['积分', '算力', '趋势', '年', '月', '日', '日期', '主对话', '增值功能', '容量', '供需', '利用率', '峰值'],
  version: ['版本', '试用版', '企业版', '旗舰版', '卓越版', '创世版', '启航版', '版本效率'],
  distribution: ['分布', '用量', '客户占比', '高消耗', '零用量', '激活'],
  // 词表跟着卡上的可见文字走：旧分档名「亚健康/预警」已改为消耗达标系，
  // 搜到旧词会高亮整卡却找不到字，像搜索坏了；新词搜不到又像没收录。
  healthScore: ['健康分', '健康', '消耗达标', '消耗偏慢', '消耗很少', '几乎没消耗', '沉睡', '断崖', '爬坡', '先做谁', '冻结', '分档', '余额即将耗尽', '充值'],
  conversionRenewal: ['客户转化与续约', '试用转化', '试用版', '过期续约', '续签机会', '正式版待激活', '正式版未启用'],
  health: ['构成', 'OCR', 'VOC', '视频', '拦截', '对话测试', '组件消耗'],
  customer: ['客户', '排行', '手机号', '负责人', '平均回复率', '风险', '建议动作', '低余额', '低用量', '高消耗'],
};

const DIM_TREND_LABELS = {
  day: '日度',
  month: '月度',
  year: '年度',
};
const DEFAULT_VISIBLE_TREND_DAYS = 15;
const CUSTOMER_SORT_FIELDS = [
  // 与健康分同窗口（近30天）。主窗口改成滚动 30 天后 usage 与 usage30d 应当相等，
  // 但仍以 usage30d 为准：它由客户级滚动窗口直接算出，不受主窗口口径变动影响。
  { key: 'usage', label: '近30天用量', getValue: (row) => row.usageWindow ?? row.usage },
  { key: 'balance', label: '积分余额', getValue: (row) => row.balance },
  { key: 'reply', label: '平均回复率', getValue: (row) => row.averageReplyRate },
  { key: 'health', label: '健康分', getValue: (row) => (row.health ? row.health.score : null) },
  // 到期冻结是「先做谁」的排序键：分数量的是速率，冻结量的是存量，速率排不出存量。
  // 实测按分数升序取前 20 只覆盖 5.1% 的冻结量，按冻结量取前 20 覆盖 26.5%。
  { key: 'frozen', label: '到期冻结', getValue: (row) => (row.health ? row.health.frozen : null) },
  // 剩余合同是这一版唯一的新信息，必须能排——按它排出来的头部就是最急的续约名单。
  { key: 'expiry', label: '剩余合同', getValue: (row) => (row.health ? row.health.daysToExpiry : null) },
];
const CUSTOMER_SORT_DIRECTIONS = { asc: '升序', desc: '降序' };
const CUSTOMER_COLUMN_FILTER_ALL = 'all';
const JUDGEMENT_EXCLUDED_ACCOUNT_TYPES = ['免费版', '个人版', '试用版'];
const CUSTOMER_COLUMN_FILTERS = [
  { key: 'accountType', label: '账号类型' },
  { key: 'salesOwner', label: '销售负责人' },
  { key: 'successOwner', label: '客成负责人' },
];
const CUSTOMER_PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 200, 500];
// 首屏「新增/消耗」的统计窗口，与同步脚本 buildComputeSyncWindow 保持同一个数。
// 只在接口没回 consumedWindowDays 时兜底，正常路径以落库窗口反算的天数为准。
const TRAILING_WINDOW_DAYS = 30;
const DEFAULT_CUSTOMER_PAGE_SIZE = 20;
// 平涂系列色：品牌紫/青/品红/琥珀 + 低透明中性槽位 + 浅紫/蓝/中性灰（固定顺序，取自 lib/theme.js 统一分类色板）
const COMPUTE_RING_COLORS = [
  CATEGORICAL.violet,
  CATEGORICAL.cyan,
  CATEGORICAL.magenta,
  CATEGORICAL.amber,
  CATEGORICAL.slateFaint,
  CATEGORICAL.violetSoft,
  CATEGORICAL.blue,
  CATEGORICAL.slate,
];
const COMPUTE_PIE_LABEL_SLOTS = {
  '试用版': { side: 'right', y: -82, align: 'left' },
  '企业版': { side: 'right', y: -42, align: 'left' },
  '旗舰版': { side: 'right', y: -2, align: 'left' },
  '免费版': { side: 'right', y: 38, align: 'left' },
  '卓越版': { side: 'right', y: 86, align: 'left' },
  /* 算力用量分布 — 6 个切片全部定义 slot，避免小扇区引导线与标签脱节 */
  '算力用量=0':           { y: -88, align: 'left' },
  '算力用量>10000':       { y: -96, align: 'left' },
  '0<算力用量<=100':      { y: -60, align: 'left' },
  '100<算力用量<=1000':   { y: -24, align: 'left' },
  '1000<算力用量<=5000':  { y: 12,  align: 'left' },
  '5000<算力用量<=10000': { y: 48,  align: 'left' },
};
const COMPUTE_STACKED_PIE_LABELS = new Set([
  '卓越版',
  '100<算力用量<=1000',
  '1000<算力用量<=5000',
  '5000<算力用量<=10000',
]);
// 低回复率阈值**从引擎取**，不要在页面另写一个。
// 曾经页面 60、引擎 55，同一行客户在「风险标签」列被判低回复、
// 在「健康分标记」列却没有标记——86 家 1.76 亿点被判成相反结论。
const LOW_REPLY_RATE = COMPUTE_HEALTH_CONFIG.lowReplyRate;
// 三个阈值的单位都是**积分**。2026-07-29 全链路从底层计费单位折算为积分（÷5）时
// 同步下调，否则口径变了、门槛没变，等于把标准悄悄收严 5 倍。
const LOW_BALANCE_POINTS = 200000;
const LOW_USAGE_POINTS = 2000;
const HIGH_USAGE_POINTS = 80000;
const BALANCE_COVERAGE_RISK = 3;
// 四个分群筛选（高用量 / 低余额 / 低用量 / 零用量）随「经营判断」卡一起删了——
// 那张卡的六个小卡是它们唯一的入口，2026-07-30 按业务要求整块移除。
// 五个 is* 判据本身留着：它们仍是「在用账户数」KPI 的口径与明细表的风险标签来源。
// 健康分四档是有极性的状态，用绿↔玫瑰双极色而不是分类色板；
// 中间两档取同色相的低透明度，避免引入未登记的新色值。
// 每一档都带文字标签，identity 不依赖颜色（绿/红是色盲高风险对）。
/**
 * 四档颜色走**主题变量**，不走 COLOR.good/COLOR.warn 那两个暗色常量——
 * 后者是 hex，切到亮色主题不变色，实测亮色下「消耗偏慢」对比度只有 1.60:1。
 *
 * 颜色永远不是唯一的身份标识：分档条每一段都带文字标签，
 * 明细表的分数 chip 也有数字，色盲读者不依赖绿/玫瑰也能区分。
 */
const HEALTH_BAND_COLORS = {
  digesting: 'var(--good)',
  // 中间两档不在组件里现调 color-mix：48% 透明叠亮色白底实测只有 2.0/2.5:1，
  // 低于非文本 3:1（就是注释里 1.60:1 那个教训的复发）。改走 index.css 登记的
  // --hs-*-soft——暗色仍是 48% 透明，亮色换成混白加深，两档对比过线且互相拉开。
  slow: 'var(--hs-good-soft)',
  settling: 'var(--hs-warn-soft)',
  stuck: 'var(--warn)',
};

/**
 * 试用版七档 tone → 明细表标签/行色。
 *
 * 明细表原本对试用版**全部显示「健康使用 · 保持观察」**：buildCustomerRiskProfile
 * 的五个判据都挂在 judgementAccount 上，而 JUDGEMENT_EXCLUDED_ACCOUNT_TYPES 含试用版，
 * 于是三千个试用客户一律短路成空标签 → 兜底「健康使用」——其中 385 个是「早就不用了」、
 * 28 个「从未用过」。同一页上方刚说合格率 12.4%，下方每一行都写着健康，自相矛盾。
 *
 * 标签用 idle（灰）表示「不判档」，行色不跟着灰——观察中/已过期不是风险。
 */
const TRIAL_TAG_TONES = { good: 'stable', watch: 'warn', bad: 'risk', none: 'idle' };
const TRIAL_ROW_TONES = { good: 'stable', watch: 'warn', bad: 'risk', none: 'stable' };

// CEO 总览只展示能直接指导动作的汇总组；原七档仍保留在客户明细行与悬浮说明中。
const TRIAL_SUMMARY_GROUPS = Object.freeze([
  Object.freeze({
    key: 'qualified', label: '合格', tone: 'good', tierKeys: ['growing', 'steady'],
  }),
  Object.freeze({
    key: 'risk', label: '风险', tone: 'watch', tierKeys: ['shrinking', 'intermittent', 'justStopped'],
  }),
  Object.freeze({
    key: 'unused', label: '未使用', tone: 'bad', tierKeys: ['longStopped', 'neverUsed'],
  }),
]);
const RENEWAL_SUMMARY_GROUPS = Object.freeze([
  Object.freeze({
    key: 'priority', label: '优先争取', tone: 'good', tierKeys: ['high', 'medium'],
  }),
  Object.freeze({
    key: 'lowPriority', label: '低优先', tone: 'muted', tierKeys: ['low', 'veryLow'],
  }),
]);
const CONVERSION_GROUP_COLORS = {
  good: 'var(--good)',
  watch: 'var(--semantic-warning)',
  bad: 'var(--warn)',
  muted: 'var(--faint)',
};

function summarizeTierGroups(tiers, definitions) {
  const tierByKey = new Map((tiers ?? []).map((tier) => [tier.key, tier]));
  return definitions.map((definition) => {
    const members = definition.tierKeys.map((key) => tierByKey.get(key)).filter(Boolean);
    return {
      ...definition,
      count: members.reduce((sum, tier) => sum + Number(tier.count ?? 0), 0),
      balance: members.reduce((sum, tier) => sum + Number(tier.balance ?? 0), 0),
      detail: members.map((tier) => `${tier.label} ${formatInt(tier.count)}`).join(' · '),
    };
  });
}

function formatInt(value) {
  return Number(value).toLocaleString('zh-CN');
}

function formatWan(value) {
  return `${Number(value).toLocaleString('zh-CN')}万`;
}

function formatPct(value) {
  return `${Number(value).toFixed(Number.isInteger(value) ? 0 : 1)}%`;
}

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function percentOf(numerator, denominator) {
  const base = Number(denominator) || 0;
  if (!base) return 0;
  return round1((Number(numerator) || 0) / base * 100);
}

// 首屏四张 KPI 的主数字：**逐位打印，不折算成亿/万，也不带单位**。
// 折算成积分（÷5）后原始值可能带小数，先取整再加千分位。
function formatExactPoints(value) {
  return formatInt(Math.round(Number(value) || 0));
}

// 算力点数在亿/万量级之间横跨四个数量级，逐位打印读不出规模。
// 只给数量级，具体数字放 title——CEO 要的是「3.1 亿 vs 3,000 万」的差别。
function formatPoints(value) {
  const amount = Math.round(Number(value) || 0);
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)} 亿点`;
  // 万档也走千分位：同一行里「1,071 家 · 5024 万点」两套分组规则并排会互相打架。
  if (Math.abs(amount) >= 1e4) return `${Math.round(amount / 1e4).toLocaleString('zh-CN')} 万点`;
  return `${formatInt(amount)} 点`;
}

function formatPieLabelName(name) {
  const text = String(name || '');
  const rangeMatch = text.match(/^(\d+)<算力用量<=([\d]+)$/);
  if (rangeMatch) return `${rangeMatch[1]}-${rangeMatch[2]}`;
  if (text.startsWith('算力用量>')) return text.replace('算力用量', '');
  if (text.startsWith('算力用量=')) return text.replace('算力用量', '');
  return text;
}

function normalizeTerm(term) {
  return String(term || '').trim().toLowerCase();
}

function matchesTerm(keywords, term) {
  const normalized = normalizeTerm(term);
  if (!normalized) return false;
  return keywords.some((keyword) => String(keyword).toLowerCase().includes(normalized));
}

function clampCustomerPage(page, pageCount) {
  const numericPage = Number(page);
  if (!Number.isFinite(numericPage)) return 1;
  return Math.min(pageCount, Math.max(1, Math.round(numericPage)));
}

function getCustomerPageNumbers(currentPage, pageCount) {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1);
  if (currentPage <= 4) return [1, 2, 3, 4, 5, 'ellipsis-end', pageCount];
  if (currentPage >= pageCount - 3) {
    return [1, 'ellipsis-start', pageCount - 4, pageCount - 3, pageCount - 2, pageCount - 1, pageCount];
  }
  return [1, 'ellipsis-start', currentPage - 1, currentPage, currentPage + 1, 'ellipsis-end', pageCount];
}

/**
 * 经营判断的风险画像。
 *
 * **窗口用近30天（usage30d），不用 usage。**
 * 主同步窗口已改成滚动 30 天，两者现在应当相等；仍然锁死 usage30d，是因为它由
 * 客户级滚动窗口直接算出，不跟着主窗口口径走——而同一行里的健康分 / 主因 /
 * 到期冻结全部建在滚动 30 天上。这条曾经是真实事故：主窗口还是「本月至今」时，
 * 1,512 个正式版里 969 个两值不等，20 行显示「健康分 100 · 消耗达标」却紧挨着
 * 「低用量」标签；每月 2 号低用量会从 772 暴涨到 1,438——纯口径造出来的大规模误报。
 *
 * **同时剔除噪音账号**（测试号 / 运营备注含退款）。同一屏的 KPI 正文已经写着
 * 「扣掉已弃用 1.78 亿点」、健康分区写着「已剔除测试与已退账号 82 个」，
 * 而这里却把其中 56 个算进「零用量 496」交给客成去激活。
 */
function buildCustomerRiskProfile(row) {
  const usage = Number(row.usageWindow ?? row.usage) || 0;
  const balance = Number(row.balance) || 0;
  const replyRate = Number(row.averageReplyRate) || 0;
  const judgementAccount = !JUDGEMENT_EXCLUDED_ACCOUNT_TYPES.some((type) => String(row.accountType || '').includes(type))
    && !isNoiseAccount(row.owner ?? row.nickName, undefined, row.opsRemark);
  const lowBalance = judgementAccount && usage > 0 && (balance <= LOW_BALANCE_POINTS || balance / usage <= BALANCE_COVERAGE_RISK);
  const lowUsage = judgementAccount && usage <= LOW_USAGE_POINTS;
  const highUsage = judgementAccount && usage >= HIGH_USAGE_POINTS;
  const lowReply = judgementAccount && replyRate > 0 && replyRate < LOW_REPLY_RATE;
  const zeroUsage = judgementAccount && usage <= 0;
  const riskTags = [];

  if (zeroUsage) riskTags.push({ label: '零用量', tone: 'idle' });
  if (lowUsage && !zeroUsage) riskTags.push({ label: '低用量', tone: 'idle' });
  if (highUsage) riskTags.push({ label: '高消耗', tone: 'warn' });
  if (lowBalance) riskTags.push({ label: '低余额', tone: 'risk' });
  if (lowReply) riskTags.push({ label: '低回复', tone: 'warn' });

  const riskScore = [zeroUsage, highUsage, lowBalance, lowReply].filter(Boolean).length;
  const riskTone = riskScore >= 2 || (highUsage && lowBalance) ? 'risk' : riskScore === 1 ? 'warn' : 'stable';
  let action = '保持观察';

  if (zeroUsage) {
    action = '客成激活';
  } else if (lowUsage) {
    action = '客成激活';
  } else if (highUsage && lowBalance) {
    action = '销售提醒充值';
  } else if (lowReply) {
    action = '客成排查配置';
  } else if (highUsage) {
    action = '复盘高价值场景';
  } else if (lowBalance) {
    action = '余额预警跟进';
  }

  return {
    riskTags: riskTags.length ? riskTags : [{ label: '健康使用', tone: 'stable' }],
    riskTone,
    action,
    isHighRisk: riskTone === 'risk',
    isLowBalance: lowBalance,
    isLowUsage: lowUsage,
    isLowReply: lowReply,
    isHighUsage: highUsage,
    isZeroUsage: zeroUsage,
    isJudgementAccount: judgementAccount,
  };
}

/**
 * 试用行的标签与建议动作**改用七档行为判定的结论**，覆盖 buildCustomerRiskProfile 的兜底。
 *
 * 只覆盖这三样（riskTags / riskTone / action）：五个 is* 判据必须保持原值，
 * 它们是经营判断小卡「高用量/低余额/低用量/零用量」的计数口径，
 * 而那几个口径按业务定义就排除试用版——动它们会把小卡的数字改掉。
 */
function buildTrialRowProfile(trial) {
  return {
    riskTags: [{ label: trial.label, tone: TRIAL_TAG_TONES[trial.tone] ?? 'idle' }],
    riskTone: TRIAL_ROW_TONES[trial.tone] ?? 'stable',
    action: trial.action,
  };
}

function buildRenewalRowProfile(renewalOpportunity) {
  const tier = renewalOpportunity.tier;
  return {
    riskTags: [{
      label: `续签${tier.label} · ${formatInt(renewalOpportunity.score)}分`,
      tone: TRIAL_TAG_TONES[tier.tone] ?? 'idle',
    }],
    riskTone: TRIAL_ROW_TONES[tier.tone] ?? 'stable',
    action: tier.action,
  };
}

function buildFormalNeverUsedRowProfile() {
  return {
    riskTags: [{ label: '正式版未启用', tone: 'idle' }],
    riskTone: 'stable',
    action: '排查交付与初始化',
  };
}

// account_id 是客户账号稳定主键；旧快照依次退回 user_id、手机号。
function customerHealthKey(row) {
  const candidates = [
    ['accountId', row?.accountId],
    ['userId', row?.userId],
    ['phone', row?.phone],
  ];
  const match = candidates.find(([, value]) => String(value ?? '').trim());
  return match ? `${match[0]}:${String(match[1]).trim()}` : '';
}

function decorateCustomerRow(row, index, healthByKey, trialByKey) {
  const key = customerHealthKey(row);
  const health = healthByKey.get(key) ?? null;
  const trial = trialByKey.get(key) ?? null;
  return {
    ...row,
    rowKey: row.rowKey ?? `${row.phone}-${index}`,
    health,
    trial,
    ...buildCustomerRiskProfile(row),
    ...(trial ? buildTrialRowProfile(trial) : null),
    ...(health?.neverUsed ? buildFormalNeverUsedRowProfile() : null),
    ...(health?.renewalOpportunity && !health.neverUsed
      ? buildRenewalRowProfile(health.renewalOpportunity)
      : null),
  };
}

// rows must already be sorted by usage desc — its only caller passes
// getComputeCustomerRows(), which sorts on the same key.
function buildCustomerTableRows(rows, healthByKey, trialByKey) {
  if (!rows.length) return [];

  return rows.map((row, index) => decorateCustomerRow(row, index, healthByKey, trialByKey));
}

function buildInitialCustomerColumnFilters() {
  return CUSTOMER_COLUMN_FILTERS.reduce((filters, field) => ({
    ...filters,
    [field.key]: CUSTOMER_COLUMN_FILTER_ALL,
  }), {});
}

function buildCustomerColumnFilterOptions(rows, field) {
  const values = [...new Set(rows.map((row) => row[field]).filter(Boolean))]
    .sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));

  return [
    { value: CUSTOMER_COLUMN_FILTER_ALL, label: '全部' },
    ...values.map((value) => ({ value, label: value })),
  ];
}

function filterCustomerRowsByColumnFilters(rows, filters) {
  return rows.filter((row) => CUSTOMER_COLUMN_FILTERS.every((field) => {
    const selectedValue = filters[field.key] ?? CUSTOMER_COLUMN_FILTER_ALL;
    return selectedValue === CUSTOMER_COLUMN_FILTER_ALL || row[field.key] === selectedValue;
  }));
}

/**
 * 分档下钻**必须同时判 scoreable**。
 *
 * scoreCustomerHealth 对所有正式版客户都会算出 band（明细表要能查到分数），
 * 但引擎的 byBand 只统计 activeRows。漏判的话，页面上一行才刚声明
 * 「已剥离出分母」的过期/沉睡/流失/从未启用客户会全部泄漏回四档：
 * 实测「几乎没消耗」chip 显示 297，点开明细表 612 行，多出 315 行、
 * 泄漏余额 1.68 亿点，而且按余额排序时它们排在最前（榜首是从未启用的
 * 珠海市连盛 1,550 万点）——同屏的交叉表对同一档给的是 297，页面自相矛盾。
 *
 * 过期续约与正式版未启用由独立的「客户转化与续约」卡片触达。
 */
function filterCustomerRowsByBand(rows, bandFilter) {
  if (!bandFilter) return rows;
  return rows.filter((row) => row.health?.scoreable && row.health.band.key === bandFilter);
}

function filterCustomerRowsByReason(rows, reasonFilter) {
  if (!reasonFilter) return rows;
  return rows.filter((row) => row.health?.reason === reasonFilter);
}

/**
 * 试用版汇总组下钻：卡面三组映射回原七档，明细行仍展示具体档位。
 * 与正式版的分档/归因/交叉互斥——两边条件叠加必然筛空。
 */
function filterCustomerRowsByTrial(rows, trialFilter) {
  if (!trialFilter) return rows;
  const summaryGroup = TRIAL_SUMMARY_GROUPS.find((group) => group.key === trialFilter);
  const tierKeys = summaryGroup?.tierKeys ?? [trialFilter];
  return rows.filter((row) => tierKeys.includes(row.trial?.tier?.key));
}

function filterCustomerRowsByRenewal(rows, renewalFilter) {
  if (!renewalFilter) return rows;
  const summaryGroup = RENEWAL_SUMMARY_GROUPS.find((group) => group.key === renewalFilter);
  const tierKeys = summaryGroup?.tierKeys ?? [renewalFilter];
  return rows.filter((row) => tierKeys.includes(row.health?.renewalOpportunity?.tier.key));
}

function filterCustomerRowsByFormalNeverUsed(rows, formalNeverUsedFilter) {
  if (!formalNeverUsedFilter) return rows;
  return rows.filter((row) => Boolean(row.health?.neverUsed));
}

/**
 * 交叉表下钻：一格 = 一个分档 × 一个到期冻结档。
 *
 * 列按**算力余额**分档，与引擎 crossTable 同一口径——余额是原始事实，
 * 不需要任何公式，合计还能和「可用算力池」对上。
 */
function filterCustomerRowsByCross(rows, crossFilter) {
  if (!crossFilter) return rows;
  const { bandKey, tierKey } = crossFilter;
  return rows.filter((row) => {
    if (!row.health?.scoreable || row.health.band.key !== bandKey) return false;
    return resolveAmountTier(Number(row.balance) || 0).key === tierKey;
  });
}

// 「先做谁」= 分数低且到期冻结高的那一格，口径与引擎 focus 一致。
function filterCustomerRowsByFocus(rows, focusOn, health) {
  if (!focusOn || !health) return rows;
  return rows.filter((row) => row.health
    && row.health.scoreable
    && row.health.score < health.focusScoreBelow
    && row.health.frozen >= health.focusFrozenAtLeast);
}

function sortCustomerRows(rows, sortKey = 'usage-desc') {
  const { sortField, sortDirection } = getCustomerSortState(sortKey);
  const sortMultiplier = sortDirection === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const left = sortField.getValue(a);
    const right = sortField.getValue(b);
    // 无值的行（例如试用/免费版没有健康分）永远沉底，升序降序都一样。
    if (left == null || right == null) {
      if (left == null && right == null) return b.usage - a.usage;
      return left == null ? 1 : -1;
    }

    const primaryDiff = left - right;
    if (primaryDiff !== 0) return primaryDiff * sortMultiplier;

    const usageDiff = b.usage - a.usage;
    if (usageDiff !== 0) return usageDiff;
    return String(a.owner).localeCompare(String(b.owner), 'zh-CN');
  });
}

function getCustomerSortState(sortKey = 'usage-desc') {
  const [sortFieldKey, sortDirectionKey] = String(sortKey).split('-');
  const sortField = CUSTOMER_SORT_FIELDS.find((field) => field.key === sortFieldKey) ?? CUSTOMER_SORT_FIELDS[0];
  const sortDirection = CUSTOMER_SORT_DIRECTIONS[sortDirectionKey] ? sortDirectionKey : 'desc';

  return {
    sortField,
    sortDirection,
    sortValue: `${sortField.key}-${sortDirection}`,
  };
}

function getDistributionValue(distribution, matcher) {
  return distribution.find((item) => matcher(String(item.name || '')))?.value ?? 0;
}

function buildVersionInsight(data) {
  if (!data.length) return '暂无版本消耗数据';

  const sorted = [...data].sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, item) => sum + Number(item.value || 0), 0);
  const top = sorted[0];
  const second = sorted[1];
  const topValue = Number(top?.value) || 0;
  const secondValue = Number(second?.value) || 0;
  const topShare = percentOf(topValue, total);
  const pairShare = percentOf(topValue + secondValue, total);

  return `${top.name}贡献 ${formatPct(topShare)}，前两版本合计 ${formatPct(pairShare)}，优先看高版本客户的回复效率与余额覆盖。`;
}

function buildDistributionInsight(distribution) {
  const zeroUsage = getDistributionValue(distribution, (name) => name.includes('=0'));
  // 高用量取**最后一个桶**，不要匹配具体阈值。
  // 曾写死 name.includes('>10000')，而单位折算成积分后服务端的桶名变成「积分>2000」，
  // 匹配不上、这一档恒显示 0，且不报任何错。桶是 computeDb.js 现场分的，
  // 阈值以后还会随口径调整，锚在「最后一个」才不会再断。
  const buckets = Array.isArray(distribution) ? distribution : [];
  const highUsage = Number(buckets[buckets.length - 1]?.value) || 0;

  return `零用量 ${formatInt(zeroUsage)} 档、高用量 ${formatInt(highUsage)} 档；建议把沉默客户激活和超高消耗客户预警拆成两条运营清单。`;
}

function buildResourceHealthInsight(resourceHealth) {
  if (!resourceHealth.length) return '暂无组件级消耗数据';

  const sorted = [...resourceHealth].sort((a, b) => b.usage - a.usage);
  const top = sorted[0];
  const activeCount = sorted.filter((row) => Number(row.value || row.usage) > 0).length;
  return `${top.name}占组件消耗最高，为 ${formatPct(top.usage)}；当前有 ${formatInt(activeCount)} 个组件产生 token 消耗。`;
}

/**
 * KPI 卡要用的那几个派生数。
 *
 * 曾经它还产出「经营判断」卡的 status / tone / cause / action 与六张可筛选小卡
 * （metrics）——那张卡 2026-07-30 按业务要求整块删了，随之删掉的是：
 * 判定阶梯与它依赖的 utilizationRate / lowUsageRate / lowReplyCount，
 * 以及四个分群筛选（高用量 / 低余额 / 低用量 / 零用量）——小卡是它们唯一的入口。
 * 剩下的字段全部有明确消费方：净增与周聚合挂在「新增/消耗积分」卡的 meta 上，
 * 在用账户数与零消耗数挂在「在用账户数」卡上。
 */
function buildExecutiveSnapshot({ overview, trend, customerRows }) {
  const latest = trend[0] ?? { usage: 0, capacity: 0, addOn: 0 };
  const netCapacity = (Number(overview.addedCapacity) || 0) - (Number(overview.consumedCapacity) || 0);
  const zeroUsage = customerRows.filter((row) => row.isZeroUsage).length;
  /**
   * **周聚合**：日环比读不出趋势，只能读出噪音。
   *
   * 实测 7 月日用量均值 571 万、标准差 20 万，变异系数只有 3.6%——
   * 「较前期 +4.8%」（07-27 比 07-26）完完全全落在噪音带里。
   * 更糟的是它挂在一张写着窗口天数的卡上，而中文里「环比」默认读成月环比，
   * 看的人会读成「本月比上月涨了」，然后放心翻页。
   *
   * 真实方向是反的：周日均 573 → 583 → 578 → 548，月中见顶后一路下滑。
   * 这是全页唯一一处会让人做出方向相反判断的地方，所以改用周聚合 + 距峰值。
   */
  const chronological = [...trend].reverse();
  const weekMean = (offset) => {
    const slice = chronological.slice(Math.max(0, chronological.length - 7 * (offset + 1)),
      chronological.length - 7 * offset);
    if (!slice.length) return 0;
    return slice.reduce((sum, point) => sum + (Number(point.usage) || 0), 0) / slice.length;
  };
  const thisWeekMean = weekMean(0);
  const lastWeekMean = weekMean(1);
  const weekDeltaRate = lastWeekMean > 0 ? percentOf(thisWeekMean - lastWeekMean, lastWeekMean) : 0;
  const peakPoint = chronological.reduce(
    (best, point) => ((Number(point.usage) || 0) > (Number(best?.usage) || 0) ? point : best),
    chronological[0]
  );
  const peakUsageValue = Number(peakPoint?.usage) || 0;
  const gapToPeakRate = peakUsageValue > 0
    ? percentOf((Number(latest.usage) || 0) - peakUsageValue, peakUsageValue)
    : 0;
  // 分母是排除免费/个人/试用与噪音后的账号数，不是接口的总客户数。
  const judgementAccountCount = customerRows.filter((row) => row.isJudgementAccount).length;
  const activeAccountCount = Math.max(judgementAccountCount - zeroUsage, 0);
  const activeAccountRate = percentOf(activeAccountCount, judgementAccountCount);

  return {
    netCapacity,
    zeroUsage,
    peakUsage: Math.max(...trend.map((point) => Number(point.usage) || 0), 0),
    activeAccountCount,
    activeAccountRate,
    weekly: {
      thisWeekMean,
      lastWeekMean,
      weekDeltaRate,
      peakDay: peakPoint?.range ?? peakPoint?.label ?? '',
      peakUsage: peakUsageValue,
      gapToPeakRate,
    },
  };
}

function tooltipExtraCss() {
  return [
    'border-radius:8px',
    'background:rgba(0,0,0,.72)',
    'backdrop-filter:blur(22px) saturate(155%)',
    '-webkit-backdrop-filter:blur(22px) saturate(155%)',
    'box-shadow:0 24px 80px rgba(0,0,0,.58), inset 0 1px 0 rgba(255,255,255,.18)',
    'padding:12px 14px',
  ].join(';');
}

function tooltipHeader(label) {
  return `<div style="color:rgba(239,251,255,.72);font-size:12px;font-weight:750;margin-bottom:8px">${label}</div>`;
}

function tooltipGlowColor(color) {
  return String(color).startsWith('#') ? `${color}66` : 'rgba(230,251,255,.36)';
}

function tooltipRow({ color, label, value }) {
  return `<div style="display:flex;align-items:center;gap:8px;line-height:1.7;min-width:190px">
    <span style="width:8px;height:8px;border-radius:2px;background:${color};box-shadow:0 0 10px ${tooltipGlowColor(color)}"></span>
    <span style="color:rgba(239,251,255,.68);font-size:12px">${label}</span>
    <strong style="color:#fff;margin-left:auto;font-size:14px;font-variant-numeric:tabular-nums">${value}</strong>
  </div>`;
}

function applyComputeRingPalette(data) {
  const rankMap = new Map(
    [...data]
      .sort((a, b) => b.value - a.value)
      .map((item, index) => [item.name, index])
  );

  return data.map((item, index) => ({
    ...item,
    color: COMPUTE_RING_COLORS[(rankMap.get(item.name) ?? index) % COMPUTE_RING_COLORS.length],
  }));
}

function computePieLabelLayout(params) {
  if (!params.rect || !params.labelRect) return { moveOverlap: 'shiftY' };

  const name = String(params.name ?? params.data?.name ?? '');
  const slot = COMPUTE_PIE_LABEL_SLOTS[name];
  const isRightLabel = params.labelRect.x > params.rect.x + params.rect.width / 2;

  if (!slot) return { moveOverlap: 'shiftY' };
  if (slot.side === 'right' && !isRightLabel) return { moveOverlap: 'shiftY' };
  if (slot.side === 'left' && isRightLabel) return { moveOverlap: 'shiftY' };

  const y = params.rect.y + params.rect.height / 2 + slot.y;
  const labelLinePoints = Array.isArray(params.labelLinePoints)
    ? params.labelLinePoints.map((point) => [...point])
    : null;

  if (labelLinePoints?.length) {
    const lastIndex = labelLinePoints.length - 1;
    labelLinePoints[lastIndex][1] = y;
    if (lastIndex > 0) labelLinePoints[lastIndex - 1][1] = y;
  }

  return {
    y,
    align: slot.align,
    verticalAlign: 'middle',
    hideOverlap: false,
    ...(labelLinePoints ? { labelLinePoints } : {}),
  };
}

function formatComputePieLabel(params) {
  const name = formatPieLabelName(params.name);
  if (COMPUTE_STACKED_PIE_LABELS.has(String(params.name))) {
    return `{name|${name}}\n{value|${params.percent}%}`;
  }
  return `{name|${name}} {value|${params.percent}%}`;
}

function buildTrendPoints(trend) {
  return trend.map((point) => ({
    label: point.day,
    range: point.range ?? point.day,
    capacity: point.capacity ?? 0,
    usage: point.usage,
    // 构成用原始积分：万点取整会把两千点的增值功能抹成 0。
    // usagePoints 是后加的字段，旧快照（或没热重载的 server 进程）取不到时按万点回推。
    usagePoints: Number(point.usagePoints) || (Number(point.usage) || 0) * 10000,
    breakdown: point.breakdown ?? {},
  }));
}

function buildChronologicalTrendPoints(trend) {
  return buildTrendPoints(trend).reverse();
}

function getTrendZoomRange(pointCount) {
  const lastIndex = Math.max(0, pointCount - 1);
  const sliderValueSpan = Math.min(DEFAULT_VISIBLE_TREND_DAYS - 1, lastIndex);
  const sliderStartValue = Math.max(0, lastIndex - sliderValueSpan);
  const sliderEndValue = lastIndex;
  return {
    sliderStartValue,
    sliderEndValue,
    sliderValueSpan,
  };
}

// 与「积分消耗构成」面板保持同名同色，方便在同一页交叉查看。
const TREND_BREAKDOWN_SERIES = [
  { key: 'ocr', name: 'OCR识别', color: '#8E86FF' },
  { key: 'voc', name: 'VOC分析', color: '#B89CFF' },
  { key: 'video', name: '视频识别', color: '#D9D1FF' },
  { key: 'replyIntercept', name: '回复拦截', color: '#F06A8B' },
  { key: 'dialogueTest', name: '对话测试', color: '#C9A96B' },
];

function buildTrendOption({ trend, tokens }) {
  const buckets = buildChronologicalTrendPoints(trend);
  const days = buckets.map((point) => point.label);
  const usage = buckets.map((point) => point.usage);
  const showSlider = days.length > DEFAULT_VISIBLE_TREND_DAYS;
  const { sliderStartValue, sliderEndValue, sliderValueSpan } = getTrendZoomRange(days.length);
  const txt = tokens.chartText;
  const faint = tokens.chartMuted;
  const line = tokens.chartGrid;
  const usageColor = tokens.chartActualBarBottom;
  const usageBarColor = {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: tokens.chartActualBarTop },
      { offset: 1, color: tokens.chartActualBarBottom },
    ],
  };
  const toWan = (points) => (Number(points) || 0) / 10000;
  const breakdownData = TREND_BREAKDOWN_SERIES.map((meta) => ({
    ...meta,
    data: buckets.map((point) => toWan(point.breakdown?.[meta.key])),
  }));
  // 主对话消耗 = 当日总消耗 − 五个增值功能；接口字段偶发倒挂时不展示负数。
  const baseData = buckets.map((point) => {
    const typed = TREND_BREAKDOWN_SERIES
      .reduce((sum, meta) => sum + (Number(point.breakdown?.[meta.key]) || 0), 0);
    return toWan(Math.max(0, (Number(point.usagePoints) || 0) - typed));
  });
  const totals = buckets.map((point) => toWan(point.usagePoints));
  const usagePeakLineColor = tokens.semanticGoal;
  const usagePeakLabelColor = tokens.chartText;
  const usePlainChartText = tokens.theme === 'light';
  const maxUsage = Math.max(...usage);
  const usagePeakLineData = usage.map((value) => ({
    value,
    symbolSize: value === maxUsage ? 9 : 7,
    label: {
      show: true,
      position: 'top',
      color: usagePeakLabelColor,
      fontSize: 12,
      fontWeight: 780,
      formatter: (params) => formatWan(params.value),
      textBorderColor: usePlainChartText ? 'transparent' : 'rgba(13,0,22,.82)',
      textBorderWidth: usePlainChartText ? 0 : 2,
      textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.82)',
      textShadowBlur: usePlainChartText ? 0 : 6,
    },
  }));

  return {
    backgroundColor: 'transparent',
    textStyle: { color: faint, fontFamily: 'inherit' },
    legend: {
      top: 0,
      left: 'center',
      selectedMode: false,
      itemWidth: 18,
      itemHeight: 12,
      itemGap: 22,
      textStyle: {
        color: txt,
        fontSize: 18,
        fontWeight: 850,
        textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.55)',
        textShadowBlur: usePlainChartText ? 0 : 8,
      },
      data: ['算力用量'],
    },
    grid: { top: 42, left: 10, right: 12, bottom: showSlider ? 44 : 8, containLabel: true },
    dataZoom: showSlider ? [
      {
        type: 'inside',
        xAxisIndex: 0,
        startValue: sliderStartValue,
        endValue: sliderEndValue,
        minValueSpan: sliderValueSpan,
        maxValueSpan: sliderValueSpan,
        zoomLock: true,
        realtime: true,
      },
      {
        type: 'slider',
        xAxisIndex: 0,
        height: 18,
        bottom: 8,
        startValue: sliderStartValue,
        endValue: sliderEndValue,
        minValueSpan: sliderValueSpan,
        maxValueSpan: sliderValueSpan,
        zoomLock: true,
        realtime: true,
        borderColor: 'rgba(155,123,255,.30)',
        backgroundColor: 'rgba(255,255,255,.045)',
        fillerColor: 'rgba(224,164,92,.16)',
        handleStyle: {
          color: 'rgba(227,210,164,.86)',
          borderColor: 'rgba(224,164,92,.62)',
          shadowBlur: 16,
          shadowColor: 'rgba(224,164,92,.28)',
        },
        dataBackground: {
          lineStyle: { color: 'rgba(255,255,255,.16)' },
          areaStyle: { color: 'rgba(255,255,255,.04)' },
        },
        selectedDataBackground: {
          lineStyle: { color: 'rgba(224,164,92,.30)' },
          areaStyle: { color: 'rgba(155,123,255,.08)' },
        },
        showDetail: false,
        brushSelect: false,
      },
    ] : [],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: tokens.chartPointer } },
      appendToBody: true,
      confine: true,
      backgroundColor: 'rgba(0,0,0,.72)',
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      extraCssText: tooltipExtraCss(),
      textStyle: { color: txt, fontSize: 13 },
      formatter: (params) => {
        const index = params[0]?.dataIndex ?? 0;
        const bucket = buckets[index] ?? null;
        const total = totals[index] ?? 0;
        const share = (value) => (total > 0 ? ` · 占当日 ${formatPct(percentOf(value, total))}` : '');
        // 零值也保留；不足一万点时直接显示点数，避免明细被格式化成 0 万。
        const formatTrendAmount = (wan) => {
          const points = Math.round(wan * 10000);
          return points >= 10000 ? `${(points / 10000).toFixed(2)} 万点` : `${formatInt(points)} 点`;
        };
        return [
          tooltipHeader(`${bucket?.range || params[0]?.axisValue || ''} 积分用量 ${formatWan(total)}`),
          tooltipRow({
            color: usageColor,
            label: '主对话消耗',
            value: `${formatTrendAmount(baseData[index] ?? 0)}${share(baseData[index] ?? 0)}`,
          }),
          ...breakdownData.map((meta) => tooltipRow({
            color: meta.color,
            label: meta.name,
            value: `${formatTrendAmount(meta.data[index] ?? 0)}${share(meta.data[index] ?? 0)}`,
          })),
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: days,
      axisLine: { lineStyle: { color: line } },
      axisTick: { show: false },
      axisLabel: { color: faint, fontSize: 12, interval: 0, hideOverlap: false, margin: 12 },
    },
    yAxis: {
      type: 'value',
      name: '万点',
      nameTextStyle: { color: faint, fontSize: 12, padding: [0, 0, 0, 8] },
      axisLabel: { color: faint, fontSize: 12 },
      splitLine: { lineStyle: { color: line } },
      axisLine: { show: false },
    },
    series: [
      {
        name: '算力用量',
        type: 'bar',
        barWidth: 22,
        barCategoryGap: '42%',
        itemStyle: {
          color: usageBarColor,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: { itemStyle: { color: usageBarColor } },
        data: usage,
      },
      {
        name: '算力用量',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 7,
        showSymbol: true,
        z: 4,
        lineStyle: { color: usagePeakLineColor, width: 2.4, shadowBlur: 14, shadowColor: 'rgba(224,164,92,.26)' },
        itemStyle: {
          color: usagePeakLineColor,
          borderColor: '#ffffff',
          borderWidth: 2,
          shadowBlur: 12,
          shadowColor: 'rgba(224,164,92,.26)',
        },
        emphasis: {
          scale: true,
          itemStyle: {
            color: usagePeakLineColor,
            borderColor: '#ffffff',
            borderWidth: 2.5,
          },
        },
        data: usagePeakLineData,
      },
    ],
    media: [
      {
        query: { maxWidth: 620 },
        option: {
          grid: { top: 48, left: 4, right: 4, bottom: showSlider ? 38 : 4, containLabel: true },
          legend: { left: 0, itemGap: 10, textStyle: { fontSize: 11 } },
          xAxis: { axisLabel: { interval: 0, hideOverlap: false, fontSize: 11 } },
        },
      },
    ],
  };
}

function buildCapacityTrendOption({ trend, tokens }) {
  const buckets = buildChronologicalTrendPoints(trend);
  const days = buckets.map((point) => point.label);
  /**
   * 容量线用**当日真实值**，不再按今天的 KPI 反向拉伸。
   *
   * 此前的写法是先算出「今天的 KPI 总容量 ÷ 最新一天的池余额」当系数，
   * 把最新一天对齐到「可用算力池」KPI，然后整段历史乘这同一个系数——
   * 实测 2026-07-21 当天真实池余额 280,014 万点，图上却显示 297,275 万点（放大 6.16%）。
   * 图上每一天的容量都不是那天存在过的数。
   *
   * 两个数本来就不同源：KPI 取 getPlatformBoard.total，日序列取
   * last_30_day_pool[].pool，实测差约 6%。差异该写在图注里让人知道，
   * 不该靠拉伸历史把它藏起来。
   */
  const capacity = buckets.map((point) => Math.round(point.capacity));
  const usage = buckets.map((point) => Number(point.usage) || 0);
  const utilization = buckets.map((point, index) => percentOf(usage[index], capacity[index]));
  const showSlider = days.length > DEFAULT_VISIBLE_TREND_DAYS;
  const { sliderStartValue, sliderEndValue, sliderValueSpan } = getTrendZoomRange(days.length);
  const txt = tokens.chartText;
  const faint = tokens.chartMuted;
  const line = tokens.chartGrid;
  const capacityColor = tokens.semanticCapacity;
  const usageColor = tokens.chartActualBarBottom;
  const utilizationColor = tokens.semanticGoal;
  const usePlainChartText = tokens.theme === 'light';
  const usageBarColor = {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: tokens.chartActualBarTop },
      { offset: 1, color: tokens.chartActualBarBottom },
    ],
  };

  return {
    backgroundColor: 'transparent',
    textStyle: { color: faint, fontFamily: 'inherit' },
    legend: {
      top: 0,
      left: 'center',
      selectedMode: false,
      itemWidth: 18,
      itemHeight: 12,
      itemGap: 22,
      textStyle: {
        color: txt,
        fontSize: 18,
        fontWeight: 850,
        textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.55)',
        textShadowBlur: usePlainChartText ? 0 : 8,
      },
      data: ['积分总容量', '积分用量', '利用率'],
    },
    grid: { top: 42, left: 10, right: 12, bottom: showSlider ? 44 : 8, containLabel: true },
    dataZoom: showSlider ? [
      {
        type: 'inside',
        xAxisIndex: 0,
        startValue: sliderStartValue,
        endValue: sliderEndValue,
        minValueSpan: sliderValueSpan,
        maxValueSpan: sliderValueSpan,
        zoomLock: true,
        realtime: true,
      },
      {
        type: 'slider',
        xAxisIndex: 0,
        height: 18,
        bottom: 8,
        startValue: sliderStartValue,
        endValue: sliderEndValue,
        minValueSpan: sliderValueSpan,
        maxValueSpan: sliderValueSpan,
        zoomLock: true,
        realtime: true,
        borderColor: 'rgba(126,167,255,.34)',
        // 同趋势图：轨道跟主题走，白系硬编码在亮色下不可见。
        backgroundColor: 'transparent',
        fillerColor: 'rgba(126,167,255,.22)',
        handleStyle: {
          color: 'rgba(200,217,255,.9)',
          borderColor: 'rgba(126,167,255,.82)',
          shadowBlur: 16,
          shadowColor: 'rgba(126,167,255,.42)',
        },
        dataBackground: {
          lineStyle: { color: line },
          areaStyle: { color: 'transparent' },
        },
        selectedDataBackground: {
          lineStyle: { color: 'rgba(126,167,255,.45)' },
          areaStyle: { color: 'rgba(126,167,255,.08)' },
        },
        showDetail: false,
        brushSelect: false,
      },
    ] : [],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: 'rgba(126,167,255,.34)', width: 1 } },
      appendToBody: true,
      confine: true,
      backgroundColor: 'rgba(0,0,0,.72)',
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      extraCssText: tooltipExtraCss(),
      textStyle: { color: txt, fontSize: 13 },
      formatter: (params) => {
        const bucket = buckets[params[0]?.dataIndex] ?? null;
        const capacityValue = params.find((item) => item.seriesName === '积分总容量')?.value || 0;
        const usageValue = params.find((item) => item.seriesName === '积分用量')?.value || 0;
        const utilizationValue = params.find((item) => item.seriesName === '利用率')?.value || 0;
        return [
          tooltipHeader(`${bucket?.range || params[0]?.axisValue || ''} 积分供需`),
          tooltipRow({ color: capacityColor, label: '积分总容量', value: formatWan(capacityValue) }),
          tooltipRow({ color: usageColor, label: '积分用量', value: formatWan(usageValue) }),
          tooltipRow({ color: utilizationColor, label: '利用率', value: formatPct(utilizationValue) }),
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: days,
      boundaryGap: false,
      axisLine: { lineStyle: { color: line } },
      axisTick: { show: false },
      axisLabel: { color: faint, fontSize: 12, interval: 0, hideOverlap: false, margin: 12 },
    },
    yAxis: [
      {
        type: 'value',
        name: '万点',
        scale: true,
        nameTextStyle: { color: faint, fontSize: 12, padding: [0, 0, 0, 8] },
        axisLabel: { color: faint, fontSize: 12 },
        splitLine: { lineStyle: { color: line } },
        axisLine: { show: false },
      },
      {
        type: 'value',
        name: '利用率%',
        min: 0,
        max: (value) => Math.max(12, Math.ceil(value.max + 4)),
        nameTextStyle: { color: faint, fontSize: 12, padding: [0, 8, 0, 0] },
        axisLabel: { color: faint, fontSize: 12, formatter: '{value}%' },
        splitLine: { show: false },
        axisLine: { show: false },
      },
    ],
    series: [
      {
        name: '积分总容量',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: capacityColor, width: 2.4, shadowBlur: 10, shadowColor: 'rgba(126,167,255,.34)' },
        itemStyle: { color: capacityColor, borderColor: 'rgba(239,251,255,.88)', borderWidth: 1.5 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(126,167,255,.30)' },
              { offset: .55, color: 'rgba(126,167,255,.11)' },
              { offset: 1, color: 'rgba(126,167,255,.015)' },
            ],
          },
        },
        emphasis: { focus: 'series' },
        data: capacity,
      },
      {
        name: '算力用量',
        type: 'bar',
        barWidth: 18,
        itemStyle: {
          color: usageBarColor,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: { itemStyle: { color: '#ffffff' } },
        data: usage,
      },
      {
        name: '利用率',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: utilizationColor, width: 2.2, shadowBlur: 12, shadowColor: 'rgba(224,164,92,.24)' },
        itemStyle: { color: utilizationColor, borderColor: 'rgba(255,255,255,.92)', borderWidth: 1.5 },
        emphasis: { focus: 'series' },
        data: utilization,
      },
    ],
    media: [
      {
        query: { maxWidth: 620 },
        option: {
          grid: { top: 48, left: 4, right: 4, bottom: showSlider ? 38 : 4, containLabel: true },
          legend: { left: 0, itemGap: 10, textStyle: { fontSize: 12 } },
          xAxis: { axisLabel: { interval: 0, hideOverlap: false, fontSize: 11 } },
        },
      },
    ],
  };
}

function buildPieOption({ data, tokens, unitLabel, naturalLabelLayout = false }) {
  const colors = data.map((item) => item.color);
  const usePlainChartText = tokens.theme === 'light';

  return {
    backgroundColor: 'transparent',
    animation: false,
    animationDuration: 0,
    animationDurationUpdate: 0,
    stateAnimation: { duration: 0 },
    color: colors,
    tooltip: {
      trigger: 'item',
      appendToBody: true,
      confine: true,
      backgroundColor: 'rgba(0,0,0,.72)',
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      extraCssText: tooltipExtraCss(),
      textStyle: { color: '#fff', fontSize: 13 },
      formatter: (params) => [
        tooltipHeader(params.name),
        tooltipRow({ color: params.color, label: unitLabel, value: `${params.value}` }),
        tooltipRow({ color: params.color, label: '图表占比', value: `${params.percent}%` }),
      ].join(''),
    },
    series: [
      {
        type: 'pie',
        radius: ['58%', '92%'],
        center: ['55%', '52%'],
        avoidLabelOverlap: true,
        minShowLabelAngle: 1,
        padAngle: 1,
        silent: false,
        selectedMode: false,
        selectedOffset: 0,
        legendHoverLink: false,
        hoverAnimation: false,
        cursor: 'pointer',
        itemStyle: {
          borderRadius: 8,
          borderColor: 'rgba(255, 255, 255, .12)',
          borderWidth: 2,
          shadowBlur: 22,
          shadowColor: 'rgba(0, 0, 0, .32)',
        },
        label: {
          show: true,
          position: 'outer',
          color: tokens.chartText,
          fontSize: 14,
          lineHeight: 18,
          overflow: 'none',
          formatter: formatComputePieLabel,
          rich: {
            name: {
              color: tokens.chartText,
              fontSize: 14,
              fontWeight: 820,
              lineHeight: 18,
              overflow: 'none',
              textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.52)',
              textShadowBlur: usePlainChartText ? 0 : 8,
            },
            value: {
              color: tokens.chartText,
              fontSize: 13,
              fontWeight: 780,
              lineHeight: 18,
              overflow: 'none',
              textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.52)',
              textShadowBlur: usePlainChartText ? 0 : 8,
            },
          },
        },
        labelLine: {
          show: true,
          lineStyle: { color: tokens.chartAxis, width: 1, opacity: .72 },
        },
        ...(naturalLabelLayout ? {} : { labelLayout: computePieLabelLayout }),
        emphasis: {
          disabled: false,
          scale: false,
          scaleSize: 0,
          itemStyle: {
            shadowBlur: 28,
            shadowColor: 'rgba(255,255,255,.22)',
          },
        },
        select: {
          disabled: true,
          scale: false,
          scaleSize: 0,
          itemStyle: {
            borderWidth: 2,
          },
        },
        blur: {
          disabled: true,
          itemStyle: {
            opacity: 1,
          },
        },
        data: data.map((item) => ({
          name: item.name,
          value: item.value,
          itemStyle: { color: item.color },
        })),
      },
    ],
    media: [
      {
        query: { maxWidth: 620 },
        option: {
          series: [
            {
              radius: ['50%', '80%'],
              center: ['54%', '48%'],
              label: { fontSize: 12 },
              labelLine: { show: true },
            },
          ],
        },
      },
    ],
  };
}

function KpiCard({ label, value, sub, meta, metaTitle, extra, extraTitle, tone, active, onClick, actionLabel }) {
  const clickable = typeof onClick === 'function';

  return (
    <div
      className={`cpu-kpi-slot${clickable ? ' cpu-kpi-slot--clickable' : ''}`}
      data-anim
      data-search-match={active ? 'true' : undefined}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? actionLabel : undefined}
      onClick={onClick}
      onKeyDown={(event) => {
        if (!clickable) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick();
        }
      }}
    >
      <article className={`cpu-kpi cpu-kpi--${tone}${active ? ' cpu-kpi--match' : ''}`}>
        <span className="cpu-kpi__label">{label}</span>
        <strong className="cpu-kpi__value">{value}</strong>
        {sub ? <span className="cpu-kpi__sub">{sub}</span> : null}
        <span className="cpu-kpi__meta" title={metaTitle}>{meta}</span>
        {extra ? <span className="cpu-kpi__extra" title={extraTitle}>{extra}</span> : null}
      </article>
    </div>
  );
}

function Panel({ className = '', title, sub, active, animate = true, panelRef = null, children }) {
  return (
    <section
      ref={panelRef}
      className={`cpu-panel ${className}${active ? ' cpu-panel--match' : ''}`}
      data-anim={animate ? '' : undefined}
      data-search-match={active ? 'true' : undefined}
    >
      <header className="cpu-panel__head">
        <div>
          <h3>{title}</h3>
          {sub && <span>{sub}</span>}
        </div>
      </header>
      {children}
    </section>
  );
}

function HealthScorePanel({
  health, active, activeReason, onSelectReason, activeBand, onSelectBand, onSelectFocus,
  activeCross, onSelectCross, activeFocus = false, comparison = null, partial = false,
  loadedCount = 0,
}) {
  const scoredCount = health.scoredCount;
  // 交叉表折叠后，合计上到标题行——收起状态不能变成「什么都没有」。
  // 口径：crossTable 只含**参与打分**的客户，合计 ≠ hero 的「账上」总盘，
  // 差额正好是已停放段的余额——所以 note 里必须带「参与打分」限定词，
  // 否则 5.38 亿与三行外的 5.75 亿并排会被当成对不上的同一个数。
  const crossTotal = health.crossTable.reduce(
    (sum, row) => ({ count: sum.count + row.count, balance: sum.balance + row.balance }),
    { count: 0, balance: 0 }
  );
  // 「需要单独动作」的分区标题也要有中间档数字；
  // 合计只算表里实际列出的分类——「用量不足」不列，就不能进合计。
  const actionableReasons = health.byReason
    .filter((item) => item.reason !== '用量不足')
    .reduce(
      (acc, item) => ({
        rows: [...acc.rows, item],
        count: acc.count + item.count,
        frozen: acc.frozen + item.frozen,
      }),
      { rows: [], count: 0, frozen: 0 }
    );
  const scoredBands = health.byBand.filter((band) => band.count > 0);
  const bandFrozenTotal = scoredBands.reduce((sum, band) => sum + band.frozen, 0);
  const stuckBand = scoredBands.find((band) => band.key === 'stuck');
  const weightedBand = health.byBand.find((band) => health.powerWeightedScore >= band.min)
    ?? health.byBand.at(-1);
  const comparisonView = comparison
    ? formatComputeHealthComparison(health.powerWeightedScore, comparison.baselineScore)
    : null;

  return (
    <Panel
      className="cpu-panel--health-score"
      title="客户健康分"
      sub={partial
        ? `⚠ 客户同步未完成，以下基于已加载的 ${formatInt(loadedCount)} 个客户 · 合同有效、已启用正式版`
        : '合同有效、已启用的正式版客户 · 长期未使用仍纳入行动分类'}
      active={active}
    >
      <div className="cpu-hs">
        <div className="cpu-hs__hero">
          <strong>{health.powerWeightedScore}</strong>
          <div className="cpu-hs__hero-meta">
            <span className="cpu-hs__hero-label">积分加权健康分</span>
            {weightedBand ? (
              <em className="cpu-hs__hero-state">
                <i style={{ background: HEALTH_BAND_COLORS[weightedBand.key] }} aria-hidden="true" />
                整体{weightedBand.label}
              </em>
            ) : null}
            {comparisonView ? (
              <span className="cpu-hs__comparison">
                较上月同期
                <b className={comparisonView.tone}>{comparisonView.value}</b>
              </span>
            ) : null}
          </div>
        </div>

        <div className="cpu-hs-bands" aria-label="健康分分档分布">
          {/* 顶部只保留户数分布；冻结额退到各档 chip 的渐进披露，
              避免同一组档位用两条并列分布争夺注意力。 */}
          <div className="cpu-hs-bands__rows">
            <div className="cpu-hs-bands__row">
              <span className="cpu-hs-bands__row-label">消耗户数</span>
              <div className="cpu-hs-bands__strip" aria-hidden="true">
                {scoredBands.map((band) => (
                  <button
                    type="button"
                    key={band.key}
                    tabIndex={-1}
                    className={`cpu-hs-bands__seg${activeBand === band.key ? ' cpu-hs-bands__seg--active' : ''}`}
                    style={{ flexGrow: band.count, background: HEALTH_BAND_COLORS[band.key] }}
                    title={`${band.label} ${formatInt(band.count)} 个`}
                    onClick={() => onSelectBand(band.key)}
                  />
                ))}
              </div>
            </div>
          </div>
          <ul className="cpu-hs-bands__legend">
            {health.byBand.map((band) => (
              <li key={band.key}>
                {/* 不用 aria-label：它会覆盖按钮内容，读屏只剩一句「筛选并跳转」，
                    家数金额全部丢失。名字取自内容，动作提示放尾部的读屏专用 span。
                    金额前缀「冻结」：紧邻的交叉表金额是余额，同卡两种口径必须标注；
                    title 里旧的「一年后烧不掉」是事实性错误——冻结早已按各自剩余合同期算。 */}
                <button
                  type="button"
                  className={`cpu-hs-bands__chip${activeBand === band.key ? ' cpu-hs-bands__chip--active' : ''}`}
                  aria-pressed={activeBand === band.key}
                  title={`${formatInt(band.count)} 个客户 · 余额 ${formatInt(band.balance)} 点 · 到期冻结 ${formatInt(band.frozen)} 点`}
                  onClick={() => onSelectBand(band.key)}
                >
                  <i className="cpu-hs-bands__marker" style={{ background: HEALTH_BAND_COLORS[band.key] }} aria-hidden="true" />
                  <span className="cpu-hs-bands__primary">
                    <span>{band.label}</span>
                    <b>{formatInt(band.count)} <em>家</em></b>
                  </span>
                  {/* 冻结额是次级信息：默认收起，单档 hover / focus 时再展开。 */}
                  <span className="cpu-hs-bands__secondary" aria-hidden="true">
                    <span>到期冻结</span>
                    <b>{formatPoints(band.frozen)}</b>
                  </span>
                  <span className="cpu-sr-only">
                    ，到期冻结 {formatExactPoints(band.frozen)} 点，点击筛选该档客户并跳转到明细表
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {stuckBand && bandFrozenTotal > 0 ? (
            <p className="cpu-hs-bands__takeaway">
              在参与打分客户中，<span>几乎没消耗</span>占
              {' '}<b>{formatPct(percentOf(stuckBand.count, scoredCount))}</b>，
              却集中 <b className="is-risk">{formatPct(percentOf(stuckBand.frozen, bandFrozenTotal))}</b>
              {' '}的到期冻结额。
            </p>
          ) : null}
        </div>

        {/* 先做谁：在宽屏作为顶部右侧行动区，与健康分、结构分布组成三段式首屏。
            它是 toggle（applyCustomerFocusFilter 是 prev=>!prev），所以保留
            aria-pressed 与 --active 按下态。
            占比只以本卡合同有效、已启用的正式客户为分母，不能混入下方转化续约卡。 */}
        {health.focus.count > 0 ? (
          <button
            type="button"
            className={`cpu-hs-focus${activeFocus ? ' cpu-hs-focus--active' : ''}`}
            aria-pressed={activeFocus}
            onClick={() => onSelectFocus()}
          >
            <span className="cpu-hs-focus__summary">
              <span className="cpu-hs-focus__title">优先处理</span>
              <span className="cpu-hs-focus__figure">
                <b>{formatInt(health.focus.count)}</b>
                <em>家</em>
              </span>
            </span>
            <span className="cpu-hs-focus__details" aria-hidden="true">
              <span className="cpu-hs-focus__money">
                <span>到期冻结</span>
                <b>{formatPoints(health.focus.frozen)}</b>
                <em>占正式客户 {formatPct(health.focus.share * 100)}</em>
              </span>
              <span className="cpu-hs-focus__note">
                分数低于 {health.focusScoreBelow} · 到期冻结 {formatPoints(health.focusFrozenAtLeast)}以上
                {health.focus.nearCount > 0 && (
                  <>
                    {' '}· 180 天内到期 {formatInt(health.focus.nearCount)} 家
                    {' '}· {formatPoints(health.focus.nearFrozen)}
                  </>
                )}
              </span>
              <span className="cpu-hs-focus__action">
                查看客户名单 <span aria-hidden="true">→</span>
              </span>
            </span>
            <span className="cpu-sr-only">
              ，到期冻结 {formatExactPoints(health.focus.frozen)} 点，
              占正式客户 {formatPct(health.focus.share * 100)}；
              分数低于 {health.focusScoreBelow}，到期冻结 {formatExactPoints(health.focusFrozenAtLeast)} 点以上
              {health.focus.nearCount > 0
                ? `；180 天内到期 ${formatInt(health.focus.nearCount)} 家，${formatExactPoints(health.focus.nearFrozen)} 点`
                : ''}
              ，点击筛选并跳转到客户明细
            </span>
          </button>
        ) : null}
      </div>

      {/* 分档 × 积分余额交叉表，**默认折叠**：默认只显示标题与参与打分客户数，
          余额和下钻提示在单行 hover / focus 时再出现；点击仍使用原生 details
          展开 4 行 × 6 列网格。 */}
      <details className="cpu-hs-fold cpu-hs-cross" aria-label="健康分档与积分余额交叉分布">
        <summary>
          <span className="cpu-hs-fold__primary">
            <span className="cpu-hs-fold__title">分档 × 积分余额</span>
            <span className="cpu-hs-fold__count">参与打分 <b>{formatInt(crossTotal.count)}</b> 家</span>
          </span>
          <span className="cpu-hs-fold__details" aria-hidden="true">
            <span className="cpu-hs-fold__note">余额 {formatPoints(crossTotal.balance)}</span>
            {/* 展开后「展开可下钻」自相矛盾，由 CSS 在 [open] 态藏掉。 */}
            <i className="cpu-hs-fold__hint"> · 展开可按档位与余额下钻</i>
          </span>
          <span className="cpu-sr-only">
            ，余额 {formatExactPoints(crossTotal.balance)} 点，点击展开或收起交叉表
          </span>
        </summary>
        <div className="cpu-hs-cross__scroll">
          <table>
            {/* 「行首下钻」的旧承诺已删：行首 th 只是色点+档名，不可点。 */}
            <caption>每格 = 客户数 · 余额；点格子下钻到明细，悬停看其中的到期冻结</caption>
            <thead>
              <tr>
                <th scope="col">分档</th>
                {health.crossTable[0].cells.map((cell) => (
                  <th scope="col" key={cell.key}>{cell.label}</th>
                ))}
                <th scope="col">小计</th>
              </tr>
            </thead>
            <tbody>
              {health.crossTable.map((row) => (
                <tr key={row.key}>
                  <th scope="row">
                    <i style={{ background: HEALTH_BAND_COLORS[row.key] ?? 'transparent' }} aria-hidden="true" />
                    {row.label}
                  </th>
                  {row.cells.map((cell) => {
                    const selected = activeCross
                      && activeCross.bandKey === row.key
                      && activeCross.tierKey === cell.key;
                    // 行列语境由表格的 th scope 提供，aria-label 反而会盖掉可见数字；
                    // 冻结值只在 title 里触屏/读屏都拿不到，补读屏专用落点。
                    return (
                      <td key={cell.key} className={cell.count ? '' : 'cpu-hs-cross__empty'}>
                        {cell.count ? (
                          <button
                            type="button"
                            className={`cpu-hs-cross__cell${selected ? ' cpu-hs-cross__cell--active' : ''}`}
                            aria-pressed={Boolean(selected)}
                            title={`${formatInt(cell.count)} 个客户 · 余额 ${formatInt(cell.balance)} 点`
                              + ` · 其中 ${formatInt(cell.frozen)} 点会到期冻结`}
                            onClick={() => onSelectCross(row.key, cell.key)}
                          >
                            <b>{formatInt(cell.count)}</b>
                            <em>{formatPoints(cell.balance)}</em>
                            {/* 读屏串用取整版：frozen 是日均除法出来的浮点，
                                formatInt 不取整会念出「33,333.333 点」。 */}
                            <span className="cpu-sr-only">，到期冻结 {formatExactPoints(cell.frozen)} 点，点击下钻到明细</span>
                          </button>
                        ) : '—'}
                      </td>
                    );
                  })}
                  <td
                    className="cpu-hs-cross__total"
                    title={`${formatInt(row.count)} 个客户 · 余额 ${formatInt(row.balance)} 点`
                      + ` · 其中 ${formatInt(row.frozen)} 点会到期冻结`}
                  >
                    <b>{formatInt(row.count)}</b>
                    <em>{formatPoints(row.balance)}</em>
                    <span className="cpu-sr-only">，其中到期冻结 {formatExactPoints(row.frozen)} 点</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {/* 归因排行改成小表，并**剔掉「用量不足」**。
          那一条占该块余额 87.8%、与分档条「消耗很少 + 几乎没消耗」96% 重合，
          而且「为什么不用 — 因为用得不够」是同义反复，派不出活。
          剩下三条是真正能分辨动作的：断崖下滑（老客户突然停）、
          爬坡中（新客户在起量，别打扰）、近期停用（整月零消耗，先问为什么）。
          横条也去掉了——Math.max(2, pct) 会把 0.8% 与 0.7% 夹成一样长，
          三条数据用表比用条更诚实。金额口径统一到到期冻结。 */}
      <div className="cpu-hs-section cpu-hs-reasons" aria-label="需要单独动作的客户分类">
        <span className="cpu-hs-section__title">
          <span className="cpu-hs-section__label">需要单独动作</span>
          <b className="cpu-hs-section__figure">{formatInt(actionableReasons.count)}</b>
          <span className="cpu-hs-section__sub">
            家 · 到期冻结 {formatPoints(actionableReasons.frozen)}
          </span>
        </span>
        <div className="cpu-hs-reasons__scroll">
          <table>
            {/* caption 写给读表的人（能点、金额是什么口径）。
                「用量不足为什么不列」是编辑决策，理由在上面的代码注释里，
                印在卡上对 CEO 是噪音。 */}
            <caption>点击任意行可筛选并跳转到客户明细</caption>
            <thead>
              <tr>
                <th scope="col">分类</th>
                <th scope="col">客户数</th>
                <th scope="col">到期冻结</th>
                <th scope="col">建议动作</th>
              </tr>
            </thead>
            <tbody>
              {actionableReasons.rows.map((item) => {
                const selected = activeReason === item.reason;
                return (
                  <tr
                    key={item.reason}
                    className={selected ? 'cpu-hs-reasons__row--active' : undefined}
                    onClick={() => onSelectReason(item.reason)}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className="cpu-hs-reasons__name"
                        aria-pressed={selected}
                        title={item.detail}
                      >
                        {item.reason}
                        {/* detail 不进 th 内容：行首是 scope="row" 行头，塞整句进去
                            读屏走这一行每个格子都会先重播一遍；detail 留在 title（描述）里。 */}
                        <span className="cpu-sr-only">，点击筛选</span>
                      </button>
                    </th>
                    <td className="cpu-hs-reasons__count"><b>{formatInt(item.count)}</b></td>
                    {/* 「余额即将耗尽」的冻结按定义趋零（余额撑不过 7 天，冻结上限就是余额）。
                        风险最高的分类在钱的列挂「0 点」会被读成「没钱可救、放最后」，
                        与「催充值」的动作正好相反——趋零一律显示「—」并把原因说在 title 里。
                        判零用取整不用 ===0：frozen 是日均除法出来的浮点，组里混进一个
                        0.3 点的碎值就会重新渲染出这里想消灭的「0 点」。
                        title 按分类分开写：爬坡中的冻结为 0 是「烧得掉」，是好事不是告急。
                        不能改成置顶：computeHealth.test.js 锁死了归因排行一律按涉及余额排序。 */}
                    {Math.round(item.frozen) === 0 ? (
                      <td
                        className="cpu-hs-reasons__frozen cpu-hs-reasons__zero"
                        title={item.reason === '余额即将耗尽'
                          ? '余额将烧完，没有可冻结的额度——这一类看客户数'
                          : '按当前速度到期前可全部耗完，无冻结敞口'}
                      >
                        —
                      </td>
                    ) : (
                      <td className="cpu-hs-reasons__frozen" title={`${formatInt(item.frozen)} 点`}>
                        <b>{formatPoints(item.frozen)}</b>
                      </td>
                    )}
                    <td className="cpu-hs-reasons__action">{item.action}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

    </Panel>
  );
}

function ConversionRenewalPanel({
  health,
  active,
  activeTrial,
  onSelectTrial,
  activeRenewal,
  onSelectRenewal,
  formalNeverUsedActive,
  onSelectFormalNeverUsed,
  partial = false,
  loadedCount = 0,
}) {
  const trialGroups = summarizeTierGroups(health.trialTiers, TRIAL_SUMMARY_GROUPS);
  const renewalGroups = summarizeTierGroups(health.renewalTiers, RENEWAL_SUMMARY_GROUPS);
  const priorityRenewal = renewalGroups.find((group) => group.key === 'priority');
  const lowPriorityRenewal = renewalGroups.find((group) => group.key === 'lowPriority');
  const trialStateDetail = health.trialStates
    .map((state) => `${state.label} ${formatInt(state.count)}`)
    .join(' · ');

  return (
    <Panel
      className="cpu-panel--conversion-renewal"
      title="客户转化与续约"
      sub="试用转化 · 过期续约 · 正式版待激活"
      active={active}
    >
      <div className="cpu-cr">
        {partial ? (
          <p className="cpu-cr__partial">
            ⚠ 客户同步未完成，以下基于已加载的 {formatInt(loadedCount)} 个客户，非全量
          </p>
        ) : null}

        <section className="cpu-cr__section cpu-cr__section--trial" aria-labelledby="cpu-trial-conversion-title">
          <span className="cpu-cr__title" id="cpu-trial-conversion-title">试用转化</span>
          <div className="cpu-cr__metric">
            <strong>{formatInt(health.trialJudgedCount)}</strong>
            <span>已判档</span>
          </div>
          <div
            className="cpu-cr__summary"
            aria-label={`${trialStateDetail}不判档；观察中是窗口没走完，已过期是账号已经关闭。`}
          >
            {trialGroups.map((group) => (
              <span key={group.key}><b>{group.label}</b> {formatInt(group.count)}</span>
            ))}
          </div>
          <div className="cpu-cr__segments" aria-label="试用转化汇总分段，点击色段筛选客户明细">
            {trialGroups.filter((group) => group.count > 0).map((group, index, groups) => {
              const selected = activeTrial === group.key;
              const edgeClass = `${index === 0 ? ' cpu-cr__segment--edge-start' : ''}`
                + `${index === groups.length - 1 ? ' cpu-cr__segment--edge-end' : ''}`
                + `${index === 1 && groups.length > 2 ? ' cpu-cr__segment--tooltip-start' : ''}`;
              return (
                <button
                  type="button"
                  key={group.key}
                  className={`cpu-cr__segment${selected ? ' cpu-cr__segment--active' : ''}${edgeClass}`}
                  style={{
                    '--cpu-cr-segment-size': group.count,
                    '--cpu-cr-segment-color': CONVERSION_GROUP_COLORS[group.tone],
                  }}
                  aria-label={`${group.label} ${formatInt(group.count)} 家`}
                  aria-describedby={`cpu-cr-tooltip-${group.key}`}
                  aria-pressed={selected}
                  onClick={() => onSelectTrial(group.key)}
                >
                  <span className="cpu-cr__tooltip" id={`cpu-cr-tooltip-${group.key}`} role="tooltip">
                    <b>{group.label} {formatInt(group.count)} 家</b>
                    <span>{group.detail}</span>
                    <em>点击筛选明细</em>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="cpu-cr__insight cpu-cr__insight--good">
            {formatPct(health.trialQualifiedRate * 100)} 合格
          </p>
        </section>

        <section className="cpu-cr__section cpu-cr__section--renewal" aria-labelledby="cpu-expired-renewal-title">
          <span className="cpu-cr__title" id="cpu-expired-renewal-title">过期续约</span>
          <div className="cpu-cr__metric">
            <strong>{formatInt(health.expiredCount)}</strong>
            <span>家</span>
          </div>
          <p className="cpu-cr__meta">续约余额 {formatPoints(health.expiredBalance)}</p>
          <p
            className="cpu-cr__insight cpu-cr__insight--good"
            aria-label="续签机会分高档与中档合计；分数仅用于经营排序，不代表历史校准概率。"
          >
            优先争取 {formatInt(priorityRenewal?.count ?? 0)} 家
          </p>
          <div className="cpu-cr__segments" aria-label="过期续约优先级汇总分段，点击色段筛选客户明细">
            {renewalGroups.filter((group) => group.count > 0).map((group, index, groups) => {
              const selected = activeRenewal === group.key;
              const edgeClass = `${index === 0 ? ' cpu-cr__segment--edge-start' : ''}`
                + `${index === groups.length - 1 ? ' cpu-cr__segment--edge-end' : ''}`;
              return (
                <button
                  type="button"
                  key={group.key}
                  className={`cpu-cr__segment${selected ? ' cpu-cr__segment--active' : ''}${edgeClass}`}
                  style={{
                    '--cpu-cr-segment-size': group.count,
                    '--cpu-cr-segment-color': CONVERSION_GROUP_COLORS[group.tone],
                  }}
                  aria-label={`${group.label} ${formatInt(group.count)} 家`}
                  aria-describedby={`cpu-cr-tooltip-${group.key}`}
                  aria-pressed={selected}
                  onClick={() => onSelectRenewal(group.key)}
                >
                  <span className="cpu-cr__tooltip" id={`cpu-cr-tooltip-${group.key}`} role="tooltip">
                    <b>{group.label} {formatInt(group.count)} 家</b>
                    <span>{group.detail}</span>
                    <em>点击筛选明细</em>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="cpu-cr__scale" aria-hidden="true">
            <span>{formatInt(priorityRenewal?.count ?? 0)} 家</span>
            <span>{formatInt(lowPriorityRenewal?.count ?? 0)} 家</span>
          </div>
        </section>

        <section className="cpu-cr__section cpu-cr__section--activation" aria-labelledby="cpu-formal-activation-title">
          <span className="cpu-cr__title" id="cpu-formal-activation-title">正式版待激活</span>
          <div className="cpu-cr__metric">
            <strong>{formatInt(health.formalNeverUsedCount)}</strong>
            <span>家</span>
          </div>
          <p className="cpu-cr__meta">涉及 {formatPoints(health.formalNeverUsedBalance)}</p>
          <button
            type="button"
            className={`cpu-cr__action${formalNeverUsedActive ? ' cpu-cr__action--active' : ''}`}
            aria-label="正式版没有任何使用记录，点击筛选客户明细"
            aria-pressed={formalNeverUsedActive}
            onClick={() => onSelectFormalNeverUsed()}
          >
            <span>排查交付与初始化</span>
            <i aria-hidden="true">→</i>
            <span className="cpu-sr-only">，正式版未启用，点击筛选并跳转到明细表</span>
          </button>
        </section>
      </div>
    </Panel>
  );
}

function CustomerColumnHeader({
  label,
  filterKey,
  activeValue,
  options,
  openFilter,
  setOpenFilter,
  onChange,
}) {
  const isOpen = openFilter === filterKey;
  const isFiltered = activeValue !== CUSTOMER_COLUMN_FILTER_ALL;

  return (
    <th>
      <div className="cpu-th-filter">
        <span>{label}</span>
        <div
          className={`cpu-column-filter${isOpen ? ' cpu-column-filter--open' : ''}${isFiltered ? ' cpu-column-filter--active' : ''}`}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setOpenFilter(null);
            }
          }}
        >
          <button
            type="button"
            className="cpu-column-filter__trigger"
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            aria-label={`${label}筛选${isFiltered ? `，当前${activeValue}` : '，当前全部'}`}
            onClick={() => setOpenFilter(isOpen ? null : filterKey)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpenFilter(null);
            }}
          >
            <AppIcon name="filter" className="cpu-column-filter__icon" size={13} />
          </button>
          {isOpen && (
            <div className="cpu-column-filter__menu" role="listbox" aria-label={`${label}筛选`}>
              {options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === activeValue}
                  className={`cpu-column-filter__option${option.value === activeValue ? ' cpu-column-filter__option--active' : ''}`}
                  onClick={() => onChange(filterKey, option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </th>
  );
}

function CustomerSortableHeader({
  label,
  sortFieldKey,
  activeSortField,
  activeSortDirection,
  onSortChange,
}) {
  const isActive = activeSortField.key === sortFieldKey;
  const directionLabel = isActive ? CUSTOMER_SORT_DIRECTIONS[activeSortDirection] : '未排序';
  const nextDirectionLabel = isActive && activeSortDirection === 'desc' ? '升序' : '降序';

  return (
    <th>
      <span className="cpu-sort-header">
        <button
          type="button"
          className={`cpu-sort-header__button${isActive ? ' cpu-sort-header__button--active' : ''}`}
          aria-pressed={isActive}
          aria-label={`${label}排序，当前${directionLabel}，点击切换为${nextDirectionLabel}`}
          title={`${label} · ${isActive ? directionLabel : '点击按降序排序'}`}
          onClick={() => onSortChange(sortFieldKey)}
        >
          <span className="cpu-sort-header__label">{label}</span>
          <span className="cpu-sort-header__arrows" aria-hidden="true">
            <AppIcon name="sortAsc" className={`cpu-sort-header__arrow cpu-sort-header__arrow--up${isActive && activeSortDirection === 'asc' ? ' cpu-sort-header__arrow--active' : ''}`} size={9} strokeWidth={2.2} />
            <AppIcon name="sortDesc" className={`cpu-sort-header__arrow cpu-sort-header__arrow--down${isActive && activeSortDirection === 'desc' ? ' cpu-sort-header__arrow--active' : ''}`} size={9} strokeWidth={2.2} />
          </span>
        </button>
      </span>
    </th>
  );
}

export default function ComputeUsagePage({
  searchTerm = '',
  dim = 'month',
  dateRange = [],
  computeDataState = { status: 'ready', error: '' },
  customerSyncState = { status: 'idle', total: 0 },
}) {
  const tokens = useThemeTokens();
  const customerPanelRef = useRef(null);
  const [customerSort, setCustomerSort] = useState('usage-desc');
  const [customerColumnFilters, setCustomerColumnFilters] = useState(() => buildInitialCustomerColumnFilters());
  const [customerReasonFilter, setCustomerReasonFilter] = useState('');
  const [customerBandFilter, setCustomerBandFilter] = useState('');
  const [customerTrialFilter, setCustomerTrialFilter] = useState('');
  const [customerRenewalFilter, setCustomerRenewalFilter] = useState('');
  const [customerFormalNeverUsedFilter, setCustomerFormalNeverUsedFilter] = useState(false);
  const [customerFocusFilter, setCustomerFocusFilter] = useState(false);
  const [customerCrossFilter, setCustomerCrossFilter] = useState(null);
  const [openCustomerColumnFilter, setOpenCustomerColumnFilter] = useState(null);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerPageSize, setCustomerPageSize] = useState(DEFAULT_CUSTOMER_PAGE_SIZE);
  const [customerPageSizeMenuOpen, setCustomerPageSizeMenuOpen] = useState(false);
  const [customerJumpPage, setCustomerJumpPage] = useState('');
  const periodLabel = DIM_TREND_LABELS[dim] ?? DIM_TREND_LABELS.month;
  const overview = getComputeOverview();
  const trend = getComputeUsageTrend({ dim, dateRange });
  const versions = getComputeVersionConsumption();
  const distribution = getComputeUsageDistribution();
  const resourceHealth = getComputeResourceHealth();
  const customers = getComputeCustomerRows();
  const healthIntegrity = getComputeHealthIntegrity();
  const healthWindowReady = healthIntegrity?.windowComplete === true;
  // 全量完成后只计算一次健康分；失败时仍允许基于已加载客户展示明确标记的部分结果。
  const customerKpisReady = customerSyncState.status === 'done';
  const customerHealthReady = customerKpisReady || customerSyncState.status === 'error';
  // 30/180 天日表窗口要完整；发现缺天时由调度器补齐，补齐前不渲染会误导人的健康分。
  const hasSevenDayUsage = useMemo(
    () => customers.some((row) => Number(row.usageRecent) > 0),
    [customers]
  );
  const health = useMemo(
    () => {
      if (!customerHealthReady || !hasSevenDayUsage || !healthWindowReady) return null;
      // 「今天」取日表锚点而不是浏览器时钟：同步失败时整套口径一起后退，
      // 而不是让分数悄悄按一个没有数据的日期去算沉睡天数。
      // digestWindowDays 也必须传——它决定消化率分母按几天折算，
      // 漏传会退到 1 天、分母塌成 quota/365，92% 的客户消化维被顶满。
      const integrity = healthIntegrity;
      const now = integrity?.anchorDate
        ? new Date(`${integrity.anchorDate}T23:59:59+08:00`)
        : new Date();
      return buildComputeHealth(customers, { now, digestWindowDays: integrity?.digestWindowDays });
    },
    [customerHealthReady, customers, hasSevenDayUsage, healthIntegrity, healthWindowReady]
  );
  const rawHealthComparison = getComputeHealthComparison();
  const healthComparison = useMemo(() => {
    const integrity = getComputeHealthIntegrity();
    if (!rawHealthComparison || !health || rawHealthComparison.asOfDate !== integrity?.anchorDate) {
      return null;
    }
    const baselineScore = Number(rawHealthComparison.baselineScore);
    return Number.isFinite(baselineScore) ? { ...rawHealthComparison, baselineScore } : null;
  }, [health, rawHealthComparison]);
  const healthByKey = useMemo(
    () => new Map(
      (health?.rows ?? [])
        .map((row) => [customerHealthKey(row), row.health])
        .filter(([key]) => key)
    ),
    [health]
  );
  // 试用版的判档结论另挂一张表：它们不在 health.rows（不参与健康分）里，
  // 但明细表要拿它当风险标签与建议动作。
  const trialByKey = useMemo(
    () => new Map(
      (health?.trialRows ?? [])
        .map((row) => [customerHealthKey(row), row.trial])
        .filter(([key]) => key)
    ),
    [health]
  );
  const customerRows = useMemo(
    () => buildCustomerTableRows(customers, healthByKey, trialByKey),
    [customers, healthByKey, trialByKey]
  );
  const executive = useMemo(
    () => buildExecutiveSnapshot({ overview, trend, customerRows }),
    [overview, trend, customerRows]
  );
  // idle 是 compute-data 首批 20 行刚落地、分页 effect 尚未切到 loading 的短暂首帧；
  // error 也只代表部分客户。只有 done 才允许客户派生 KPI 展示真实数据。
  const frozenKpiReady = customerKpisReady && Boolean(health);
  const customerKpiStatus = customerSyncState.status === 'error'
    ? '客户数据同步失败，暂不展示'
    : customerKpisReady
      ? '等待近 7 天口径落库'
      : '等待全量客户同步完成';

  /**
   * 首屏口径统一为**近 30 天**（昨天往前数 30 个完整日），对齐后台管理系统
   * /lmr/hmanager/#/computingDashboard 的「近 30 日」，也对齐接口自己的
   * last_30_day_details。落库窗口见同步脚本 buildComputeSyncWindow。
   *
   * 原先是「本月 1 日至昨天」，两个毛病：月初窗口只剩一两天，任何按速度外推的
   * 数都会剧烈抖动（每月 1 号能把「几年烧完」抬到 40 年）；且同一页上
   * 「近 30 天零消耗」与「本期消耗」并列，两个口径对不上。
   *
   * 仍然优先用接口回的 consumedWindowDays——它是从落库的 start/end 反算的，
   * 万一某次同步写进了别的窗口，除数会跟着变，不会拿一个假定的 30 去除。
   */
  const consumedWindowDays = Number(overview.consumedWindowDays) || TRAILING_WINDOW_DAYS;
  const consumedPoints = Number(overview.consumedCapacity) || 0;
  const addedPoints = Number(overview.addedCapacity) || 0;
  const consumedWindowLabel = `近 ${consumedWindowDays} 天`;

  // 总容量里含着测试号与已退款账号持有的算力，它们不会再被消耗。
  // 减掉之后才是真正还在客户手上、有可能被用掉的量——口径一律给点数，不做金额换算。
  const discardedPoints = health ? health.noiseBalance : 0;
  const usablePoints = Math.max(0, Number(overview.totalCapacity) - discardedPoints);
  /**
   * 「按此速度几年烧完」：用近 30 天的消耗速度推一年，看池子能撑多久。
   *
   * 分母用**接口的总容量**，不用扣掉已弃用后的净池。净池数学上更干净
   * （那部分永远不会被消耗），但会让这个年数无法被卡片上的主数字复算，
   * 而首屏最经不起的就是当场算不平。已弃用的影响写在「可用积分池」副标里。
   *
   * 这行现在挂在「到期冻结」下面：年数只有和合同期并排才有意义，而到期冻结
   * 正是「合同到期时还剩多少」的点数答案——同一件事的比率版与点数版，放一起。
   */
  const annualizedBurn = consumedWindowDays > 0 ? consumedPoints / consumedWindowDays * 365 : 0;
  const utilizationBase = Number(overview.totalCapacity) || 0;
  const burnYears = annualizedBurn > 0 ? utilizationBase / annualizedBurn : 0;
  // 合同时长中位数：池子烧完要多久，只有和合同期比才有意义。
  const contractYears = health ? health.medianContractYears : 0;

  /**
   * 五张卡的顺序讲一句话：**账上有多少 → 到期会冻结多少 → 近 30 天进了多少 → 出了多少 → 谁在用。**
   *
   * 三处刻意的取舍：
   * 1. 「年化利用率」已删。它和「到期冻结」回答的是同一个问题（预付的积分用不用得掉），
   *    但它按整池、整年、可互相调剂来算，得出「约两成用不掉」；到期冻结逐客户按各自
   *    剩余合同期算是六成。同屏两个差 2.4 倍的答案，读的人只会不信这一整行。
   *    留下的是它真正值钱的那半句——「几年烧完 vs 合同中位几年」，移到到期冻结底下。
   * 2. 腾出的位置给「新增积分」，与「消耗积分」并排：这门生意的结构性风险就是
   *    卖得比用得快，进出两个数挨着放，差额（净增）不用心算。
   * 3. 「可用积分池」主数字仍取接口总容量，不换成净池——首屏头号数字必须与后台看板对得上。
   * 4. 四个金额主数字**逐位打印、不带单位**（formatExactPoints）。折算成「28.39 亿点」
   *    读得出规模，但业务要拿它和后台管理系统逐位核对，折算过的数核不了。
   *    规模没丢——sub / meta 里的对照数仍走 formatPoints。
   */
  const kpis = [
    {
      /**
       * 主数字**必须等于后台看板的数**（getPlatformBoard.total）。
       *
       * 曾按审计建议把主位换成扣掉已弃用后的净池 28.81 亿——理由是毛池全页
       * 没有第二处使用。那个理由本身没错，但漏了更重要的一条：
       * **驾驶舱的头号数字与源系统对不上，再有道理的调整也是在破坏信任。**
       * 业务对照后台管理系统（/lmr/hmanager/#/computingDashboard）一眼就发现不一致。
       *
       * 已弃用的 1.78 亿仍然要说，但只作为副标信息，不再**悄悄替换**主数字。
       */
      label: '可用积分池',
      value: formatExactPoints(overview.totalCapacity),
      // 净增已移到「新增积分」卡——它是新增 − 消耗，跟那两张卡放一起才读得懂。
      meta: health ? `扣除已弃用后 ${formatPoints(usablePoints)}` : '',
      metaTitle: health
        ? `已弃用 = 测试号与已退款账号持有的积分，共 ${formatInt(health.noiseCount)} 个账号 `
          + `${formatInt(discardedPoints)} 点；它们不会再被消耗，也不进健康分口径。`
          + '主数字与后台管理系统同源（getPlatformBoard.total），'
          + '数值为最近一次同步落库时的快照，与后台实时值可能有小幅时差。'
        : undefined,
      tone: 'capacity',
      keywords: ['可用积分池', '积分总容量', '容量', '余额', '已弃用'],
    },
    {
      /**
       * 到期冻结：**首屏唯一直接说钱的一张卡**，位置前移到第二格。
       *
       * 按业务规则，合同到期时未用完的余额会被冻结（续费后恢复）——
       * 这不是假想量，是会发生的事件。
       *
       * meta 收下了原「年化利用率」卡唯一值钱的那句：几年烧完 vs 合同中位几年。
       * 两个年数的差 = 合同到期时平均用不掉的比例，与主数字（逐客户按各自剩余
       * 合同期算出的点数）指向同一件事，但主数字更严——积分不能在客户之间调剂，
       * 别人烧得快救不了沉睡账户手上的余额。差异写进 metaTitle，别让人自己猜。
      */
      label: '到期冻结',
      value: frozenKpiReady ? formatExactPoints(health.totalFrozen) : '—',
      // 空态要分清是「真没消耗」还是「窗口天数取不到、算不出」——
      // 后者说成「无消耗」是在拿一个错误结论冒充事实。
      meta: frozenKpiReady
        ? (burnYears
          ? `按此速度 ${burnYears.toFixed(2)} 年烧完 · 合同中位 ${contractYears ? `${contractYears.toFixed(2)} 年` : '—'}`
          : (consumedPoints > 0 ? '窗口天数缺失，暂时算不出烧完年数' : `${consumedWindowLabel}无消耗`))
        : customerKpiStatus,
      metaTitle: frozenKpiReady && burnYears
        ? `按${consumedWindowLabel}的消耗速度推一年，可用积分池 ${burnYears.toFixed(2)} 年烧完`
          + `${contractYears ? `，而合同中位只有 ${contractYears.toFixed(2)} 年` : ''}。`
          + '两个年数按整池、可互相调剂来算，得到的用不掉比例比主数字低——'
          + '主数字是逐客户按各自剩余合同期算的，积分不能在客户之间调剂，那个更接近真实敞口。'
        : undefined,
      extra: frozenKpiReady ? `账上 ${formatPoints(health.totalBalance)}` : undefined,
      tone: 'reply',
      keywords: ['到期冻结', '冻结', '沉淀', '用不掉', '风险', '烧完', '合同'],
    },
    {
      /**
       * 新增积分与消耗积分并排：一进一出，差额就是净增。
       * 预付制生意里，长期「新增 > 消耗」不是好消息——多出来的部分不会凭空消失，
       * 它会沉淀成左边那张「到期冻结」。所以净增挂在这里，不挂在可用积分池上。
       */
      label: '新增积分',
      value: formatExactPoints(addedPoints),
      meta: `日均 ${formatPoints(Math.round(addedPoints / Math.max(consumedWindowDays, 1)))}`
        + ` · 净增 ${executive.netCapacity >= 0 ? '+' : '−'}${formatPoints(Math.abs(executive.netCapacity))}`,
      metaTitle: `净增 = ${consumedWindowLabel}新增 − 同窗口消耗。`
        + '为正说明充值比消耗快，多出来的部分会沉淀下来，最终计入到期冻结的敞口。',
      tone: 'add',
      keywords: ['新增积分', '新增', '充值', '净增', '供需'],
    },
    {
      label: '消耗积分',
      value: formatExactPoints(overview.consumedCapacity),
      /**
       * meta 用**周聚合**，不用日环比。
       * 原先写「峰值 600万 · 较前期 +4.8%」——那个 +4.8% 是昨天比前天，
       * 而 7 月日用量标准差 20 万、变异系数只有 3.6%，4.8% 完全落在噪音带里；
       * 中文里「环比」还默认读成月环比，看的人会读成「本月比上月涨了」。
       * 真实方向是反的：周日均 573 → 583 → 578 → 548，月中见顶后一路下滑。
       */
      meta: executive.weekly.lastWeekMean > 0
        ? `本周日均 ${formatWan(Math.round(executive.weekly.thisWeekMean))} · `
          + `较上周 ${executive.weekly.weekDeltaRate >= 0 ? '+' : ''}${formatPct(executive.weekly.weekDeltaRate)} · `
          + `离峰值 ${formatPct(executive.weekly.gapToPeakRate)}`
        : `峰值 ${formatWan(executive.peakUsage)}`,
      metaTitle: executive.weekly.peakDay
        ? `峰值 ${formatWan(executive.weekly.peakUsage)} 出现在 ${executive.weekly.peakDay}`
        : undefined,
      tone: 'burn',
      keywords: ['消耗积分', '本期消耗积分', '用量', '趋势', '周环比'],
    },
    {
      label: '在用账户数',
      value: customerKpisReady ? formatInt(executive.activeAccountCount) : '—',
      // 分母是 judgementAccountCount（排除免费/个人/试用与噪音后的账号），
      // 不是 overview.customerCount(5,742) 也不是 totalCustomers(5,088)——
      // 一页四个「客户数」时，副标必须说清自己用的是哪一个。
      sub: customerKpisReady ? `占付费版账户 ${formatPct(executive.activeAccountRate)}` : undefined,
      meta: customerKpisReady
        ? `近 30 天零消耗 ${formatInt(executive.zeroUsage)} 个`
        : customerKpiStatus,
      tone: 'active',
      keywords: ['在用账户数', '活跃账户', '在用客户', '激活'],
    },
  ];

  const trendOption = useMemo(() => buildTrendOption({ trend, tokens }), [trend, tokens]);
  const capacityTrendOption = useMemo(
    () => buildCapacityTrendOption({ trend, tokens }),
    [trend, tokens]
  );
  const versionPieData = useMemo(
    () => applyComputeRingPalette(versions),
    [versions]
  );
  const distributionPieData = useMemo(
    () => applyComputeRingPalette(distribution),
    [distribution]
  );
  const versionPieOption = useMemo(
    () => buildPieOption({ data: versionPieData, tokens, unitLabel: '消耗权重', naturalLabelLayout: true }),
    [versionPieData, tokens]
  );
  const distributionPieOption = useMemo(
    () => buildPieOption({ data: distributionPieData, tokens, unitLabel: '客户占比权重' }),
    [distributionPieData, tokens]
  );
  const versionInsight = useMemo(() => buildVersionInsight(versionPieData), [versionPieData]);
  const distributionInsight = useMemo(() => buildDistributionInsight(distributionPieData), [distributionPieData]);
  const resourceHealthInsight = useMemo(() => buildResourceHealthInsight(resourceHealth), [resourceHealth]);
  const customerColumnFilterOptions = useMemo(
    () => CUSTOMER_COLUMN_FILTERS.reduce((options, field) => ({
      ...options,
      [field.key]: buildCustomerColumnFilterOptions(customerRows, field.key),
    }), {}),
    [customerRows]
  );
  const columnFilteredCustomers = useMemo(
    () => filterCustomerRowsByColumnFilters(customerRows, customerColumnFilters),
    [customerRows, customerColumnFilters]
  );
  const filteredCustomers = useMemo(
    () => filterCustomerRowsByCross(
      filterCustomerRowsByFocus(
        filterCustomerRowsByBand(
          filterCustomerRowsByReason(
            filterCustomerRowsByFormalNeverUsed(
              filterCustomerRowsByRenewal(
                filterCustomerRowsByTrial(columnFilteredCustomers, customerTrialFilter),
                customerRenewalFilter
              ),
              customerFormalNeverUsedFilter
            ),
            customerReasonFilter
          ),
          customerBandFilter
        ),
        customerFocusFilter,
        health
      ),
      customerCrossFilter
    ),
    [columnFilteredCustomers, customerTrialFilter, customerRenewalFilter,
      customerFormalNeverUsedFilter, customerReasonFilter,
      customerBandFilter, customerFocusFilter, customerCrossFilter, health]
  );
  const sortedCustomers = useMemo(
    () => sortCustomerRows(filteredCustomers, customerSort),
    [filteredCustomers, customerSort]
  );
  const activeCustomerSort = getCustomerSortState(customerSort);
  const activeSortField = activeCustomerSort.sortField;
  const activeSortDirection = activeCustomerSort.sortDirection;
  const customerTotal = sortedCustomers.length;
  const selectedSortLabel = `${activeSortField.label} · ${CUSTOMER_SORT_DIRECTIONS[activeSortDirection]}`;
  const customerPageCount = Math.max(1, Math.ceil(customerTotal / customerPageSize));
  const safeCustomerPage = clampCustomerPage(customerPage, customerPageCount);
  const customerStartIndex = customerTotal ? (safeCustomerPage - 1) * customerPageSize : 0;
  const customerEndIndex = Math.min(customerTotal, customerStartIndex + customerPageSize);
  const customerRangeStart = customerTotal ? customerStartIndex + 1 : 0;
  const customerPageRows = sortedCustomers.slice(customerStartIndex, customerEndIndex);
  const customerPageNumbers = getCustomerPageNumbers(safeCustomerPage, customerPageCount);
  const customerFilterLabel = [
    customerReasonFilter,
    health?.byBand.find((band) => band.key === customerBandFilter)?.label,
    // 带「试用·」前缀：汇总组与正式版归因名同处一个标签条，
    // 不标出处会读成同一套口径。
    customerTrialFilter
      ? `试用·${TRIAL_SUMMARY_GROUPS.find((group) => group.key === customerTrialFilter)?.label
        ?? health?.trialTiers.find((tier) => tier.key === customerTrialFilter)?.label ?? ''}`
      : '',
    customerRenewalFilter
      ? `过期续约·${RENEWAL_SUMMARY_GROUPS.find((group) => group.key === customerRenewalFilter)?.label
        ?? health?.renewalTiers.find((tier) => tier.key === customerRenewalFilter)?.label ?? ''}`
      : '',
    customerFormalNeverUsedFilter ? '正式版未启用' : '',
    customerFocusFilter ? '先做谁' : '',
    // 列筛选（账号类型/销售/客成）此前既不进标签也不被清除——
    // 静默收窄比筛空更糟：分档条写 447，表里只有 42 条，而唯一线索是漏斗图标变色。
    ...CUSTOMER_COLUMN_FILTERS
      .map((field) => {
        const value = customerColumnFilters[field.key];
        return value && value !== CUSTOMER_COLUMN_FILTER_ALL ? `${field.label} ${value}` : '';
      }),
    customerCrossFilter
      ? `${health?.crossTable.find((row) => row.key === customerCrossFilter.bandKey)?.label ?? ''}`
        + ` · 沉淀 ${health?.crossTable[0]?.cells.find((cell) => cell.key === customerCrossFilter.tierKey)?.label ?? ''}`
      : '',
  ].filter(Boolean).join(' · ');
  const tableTotalNote = `已同步去重 ${formatInt(customers.length)} 条 · 接口总客户 ${formatInt(overview.customerCount)}`;

  function resetCustomerPage() {
    setCustomerPage(1);
    setCustomerJumpPage('');
  }

  function updateCustomerSort(nextSortFieldKey) {
    const nextDirection = activeSortField.key === nextSortFieldKey && activeSortDirection === 'desc' ? 'asc' : 'desc';
    setCustomerSort(`${nextSortFieldKey}-${nextDirection}`);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
  }

  function updateCustomerColumnFilter(filterKey, nextValue) {
    setCustomerColumnFilters((filters) => ({
      ...filters,
      [filterKey]: nextValue,
    }));
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
  }

  // 工具栏那颗「清除」：一次清掉全部收窄条件（列筛选 + 五个下钻入口）。
  // 名字沿用 clearCustomerSegmentFilter，它清的是整条筛选链，不只分群。
  function clearCustomerSegmentFilter() {
    setCustomerColumnFilters(buildInitialCustomerColumnFilters());
    setCustomerReasonFilter('');
    setCustomerBandFilter('');
    setCustomerTrialFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    resetCustomerPage();
  }

  // 交叉表一格下钻：分档与沉淀档同时收窄，与其他入口互斥（叠加常常筛空）。
  function applyCustomerCrossFilter(bandKey, tierKey) {
    const same = customerCrossFilter
      && customerCrossFilter.bandKey === bandKey
      && customerCrossFilter.tierKey === tierKey;
    setCustomerCrossFilter(same ? null : { bandKey, tierKey });
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
    setCustomerTrialFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerFocusFilter(false);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerBandFilter(nextBand) {
    // 分档与归因互斥：点分档时清掉归因筛选，否则两个条件叠加常常筛空。
    setCustomerBandFilter(customerBandFilter === nextBand ? '' : nextBand);
    setCustomerReasonFilter('');
    setCustomerTrialFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerReasonFilter(nextReason) {
    // 只切筛选，不动排序——用户自己选的排序方式要保住。
    setCustomerReasonFilter(customerReasonFilter === nextReason ? '' : nextReason);
    setCustomerBandFilter('');
    setCustomerTrialFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /**
   * 试用版七档下钻，与分档条/归因表/交叉表同一套交互：点一下筛选并滚到明细表，
   * 再点一下取消。清掉正式版那四个筛选——试用客户不进健康分口径，叠加必然筛空。
   * 排序切到「近30天用量降序」而不是留着健康分排序：试用行的 health 是 null，
   * 按健康分排会把整批人排成一片「—」。
   */
  function applyCustomerTrialFilter(nextTier) {
    const nextTrialFilter = customerTrialFilter === nextTier ? '' : nextTier;
    setCustomerTrialFilter(nextTrialFilter);
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    if (nextTrialFilter && activeSortField.key === 'health') setCustomerSort('usage-desc');
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerRenewalFilter(nextTier) {
    const nextRenewalFilter = customerRenewalFilter === nextTier ? '' : nextTier;
    setCustomerRenewalFilter(nextRenewalFilter);
    setCustomerFormalNeverUsedFilter(false);
    setCustomerTrialFilter('');
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerFormalNeverUsedFilter() {
    const nextFormalNeverUsedFilter = !customerFormalNeverUsedFilter;
    setCustomerFormalNeverUsedFilter(nextFormalNeverUsedFilter);
    setCustomerRenewalFilter('');
    setCustomerTrialFilter('');
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    if (nextFormalNeverUsedFilter && activeSortField.key === 'health') setCustomerSort('balance-desc');
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerFocusFilter() {
    setCustomerFocusFilter((previous) => !previous);
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
    setCustomerTrialFilter('');
    setCustomerRenewalFilter('');
    setCustomerFormalNeverUsedFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function updateCustomerPage(nextPage) {
    setCustomerPage(clampCustomerPage(nextPage, customerPageCount));
    setCustomerJumpPage('');
    setCustomerPageSizeMenuOpen(false);
  }

  function updateCustomerPageSize(nextSize) {
    setCustomerPageSize(nextSize);
    setCustomerPage(1);
    setCustomerJumpPage('');
    setCustomerPageSizeMenuOpen(false);
  }

  function submitCustomerJumpPage() {
    if (!customerJumpPage) return;
    updateCustomerPage(customerJumpPage);
  }

  if (computeDataState.status === 'idle' || computeDataState.status === 'loading') {
    return (
      <div className="cpu-page" data-ai-insight-target="compute">
        <div className="cpu-sync cpu-sync--loading" role="status">
          <span>正在加载积分用量数据</span>
          <b>数据已在后台预加载，完成后自动显示。</b>
        </div>
        <div className="cpu-skeleton-grid" aria-hidden="true">
          <div className="cpu-skeleton-card" />
          <div className="cpu-skeleton-card" />
          <div className="cpu-skeleton-card" />
          <div className="cpu-skeleton-card" />
        </div>
        <div className="cpu-skeleton-panel cpu-skeleton-panel--tall" />
        <div className="cpu-skeleton-panel" />
      </div>
    );
  }

  if (computeDataState.status === 'error') {
    return (
      <div className="cpu-page" data-ai-insight-target="compute">
        <div className="cpu-sync cpu-sync--error" role="alert">
          <span>积分数据暂不可用</span>
          <b>{computeDataState.error || '请稍后重试，或联系管理员检查积分同步任务。'}</b>
        </div>
      </div>
    );
  }

  return (
    <div className="cpu-page" data-ai-insight-target="compute">
      <div className="cpu-kpi-grid">
        {kpis.map((item) => (
          <KpiCard
            key={item.label}
            label={item.label}
            value={item.value}
            sub={item.sub}
            meta={item.meta}
            metaTitle={item.metaTitle}
            extra={item.extra}
            extraTitle={item.extraTitle}
            tone={item.tone}
            active={matchesTerm(item.keywords, searchTerm)}
            onClick={item.onClick}
            actionLabel={item.actionLabel}
          />
        ))}
      </div>

      {/* 客户是分页后台同步的，同步途中 buildComputeHealth 只看得到已到的那几页。
          实测首屏 20 个客户时算力加权健康分是 93，全量到齐后是 50——中间那个数
          既不是真相也无法察觉。所以必须等同步完成再出面板，不能先给一个会自己变的数。
          同步失败时仍然渲染（否则页面永远空着），但在副标题里写明是部分数据。 */}
      {health && customerSyncState.status !== 'loading' ? (
        <HealthScorePanel
          health={health}
          partial={customerSyncState.status === 'error'}
          loadedCount={customers.length}
          active={matchesTerm(SEARCH_KEYWORDS.healthScore, searchTerm)}
          activeReason={customerReasonFilter}
          onSelectReason={applyCustomerReasonFilter}
          activeBand={customerBandFilter}
          onSelectBand={applyCustomerBandFilter}
          onSelectFocus={applyCustomerFocusFilter}
          activeFocus={customerFocusFilter}
          activeCross={customerCrossFilter}
          onSelectCross={applyCustomerCrossFilter}
          comparison={healthComparison}
        />
      ) : (
        <div className="cpu-sync cpu-sync--loading" role="status">
          {customerSyncState.status === 'loading' ? (
            <>
              <span>
                客户健康分等待全量客户同步
                （{formatInt(customers.length)}/{formatInt(customerSyncState.total)}）
              </span>
              <b>只按已加载的客户算分会给出一个会自己变的数，同步完成后自动出现。</b>
            </>
          ) : !healthWindowReady ? (
            <>
              <span>客户健康分等待自动补齐日表</span>
              <b>
                缺少 {(healthIntegrity?.missingDates ?? []).join('、') || healthIntegrity?.expectedAnchorDate || '必要日期'}，
                自动同步完成后刷新页面即可恢复。
              </b>
            </>
          ) : (
            <>
              <span>客户健康分等待近 7 天口径落库</span>
              <b>夜间同步完成后自动出现；在此之前不展示会误导的分数。</b>
            </>
          )}
        </div>
      )}

      {health && customerSyncState.status !== 'loading' ? (
        <ConversionRenewalPanel
          health={health}
          partial={customerSyncState.status === 'error'}
          loadedCount={customers.length}
          active={matchesTerm(SEARCH_KEYWORDS.conversionRenewal, searchTerm)}
          activeTrial={customerTrialFilter}
          onSelectTrial={applyCustomerTrialFilter}
          activeRenewal={customerRenewalFilter}
          onSelectRenewal={applyCustomerRenewalFilter}
          formalNeverUsedActive={customerFormalNeverUsedFilter}
          onSelectFormalNeverUsed={applyCustomerFormalNeverUsedFilter}
        />
      ) : null}

      <div className="cpu-grid">
        <Panel
          className="cpu-panel--trend"
          title={`${periodLabel}积分用量趋势`}
          sub="积分用量"
          active={matchesTerm(SEARCH_KEYWORDS.trend, searchTerm)}
        >
          <div className="cpu-trend-chart">
            <EChart className="cpu-trend-echart" option={trendOption} style={{ height: '100%' }} />
          </div>
        </Panel>

        <Panel
          className="cpu-panel--capacity-trend"
          title={`${periodLabel}积分供需关系`}
          sub="容量池取当日真实余额（与上方「可用积分池」不同源，约差 6%）· 利用率为日耗占池比"
          active={matchesTerm(SEARCH_KEYWORDS.trend, searchTerm)}
        >
          <div className="cpu-capacity-chart">
            <EChart className="cpu-capacity-echart" option={capacityTrendOption} style={{ height: '100%' }} />
          </div>
        </Panel>

        <Panel
          className="cpu-panel--health"
          title="积分消耗构成"
          sub="OCR · VOC · 视频 · 回复拦截 · 对话测试"
          active={matchesTerm(SEARCH_KEYWORDS.health, searchTerm)}
        >
          <div className="cpu-health" aria-label="算力消耗构成">
            {resourceHealth.map((row) => (
              <div className="cpu-health-row" key={row.key}>
                <span className="cpu-health-row__name">{row.name}</span>
                <span className="cpu-health-row__bar" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, Math.max(0, Number(row.usage) || 0))}%`, background: row.color }} />
                </span>
                <span className="cpu-health-row__value">{formatPct(row.usage)}</span>
                <span className="cpu-health-row__state">{row.trend || row.state}</span>
              </div>
            ))}
          </div>
          <div className="cpu-panel-insight">{resourceHealthInsight}</div>
        </Panel>

        <Panel
          className="cpu-panel--pie cpu-panel--version-pie"
          title="各版本积分消耗"
          animate={false}
          active={matchesTerm(SEARCH_KEYWORDS.version, searchTerm)}
        >
          <div className="cpu-pie-wrap">
            <EChart option={versionPieOption} style={{ height: '100%' }} />
          </div>
          <div className="cpu-panel-insight">{versionInsight}</div>
        </Panel>

        <Panel
          className="cpu-panel--pie cpu-panel--usage-pie"
          title="积分用量分布"
          animate={false}
          active={matchesTerm(SEARCH_KEYWORDS.distribution, searchTerm)}
        >
          <div className="cpu-pie-wrap">
            <EChart option={distributionPieOption} style={{ height: '100%' }} />
          </div>
          <div className="cpu-panel-insight">{distributionInsight}</div>
        </Panel>
      </div>

      <Panel
        className="cpu-panel--customers"
        title="客户积分明细排行"
        sub={`${formatInt(customerTotal)} 条客户记录 · ${selectedSortLabel} · ${tableTotalNote}`}
        active={matchesTerm(SEARCH_KEYWORDS.customer, searchTerm)}
        panelRef={customerPanelRef}
      >
        <div className="cpu-customer-toolbar">
          {customerFilterLabel && (
            <button type="button" className="cpu-customer-segment" onClick={clearCustomerSegmentFilter}>
              <AppIcon name="filter" size={13} />
              <span>{customerFilterLabel}</span>
              <b>清除</b>
            </button>
          )}
          {customerSyncState.status === 'loading' && (
            <span className="cpu-customer-sync" role="status">
              客户数据同步中 {formatInt(customers.length)}/{formatInt(customerSyncState.total)}
            </span>
          )}
          <span className="cpu-customer-range">
            {formatInt(customerRangeStart)}-{formatInt(customerEndIndex)} / {formatInt(customerTotal)}
          </span>
        </div>

        <div className="cpu-table-wrap">
          <table className="cpu-table">
            <thead>
              <tr>
                <th>手机号</th>
                <th>负责人</th>
                <CustomerColumnHeader
                  label="账号类型"
                  filterKey="accountType"
                  activeValue={customerColumnFilters.accountType}
                  options={customerColumnFilterOptions.accountType}
                  openFilter={openCustomerColumnFilter}
                  setOpenFilter={setOpenCustomerColumnFilter}
                  onChange={updateCustomerColumnFilter}
                />
                <CustomerColumnHeader
                  label="销售负责人"
                  filterKey="salesOwner"
                  activeValue={customerColumnFilters.salesOwner}
                  options={customerColumnFilterOptions.salesOwner}
                  openFilter={openCustomerColumnFilter}
                  setOpenFilter={setOpenCustomerColumnFilter}
                  onChange={updateCustomerColumnFilter}
                />
                <CustomerColumnHeader
                  label="客成负责人"
                  filterKey="successOwner"
                  activeValue={customerColumnFilters.successOwner}
                  options={customerColumnFilterOptions.successOwner}
                  openFilter={openCustomerColumnFilter}
                  setOpenFilter={setOpenCustomerColumnFilter}
                  onChange={updateCustomerColumnFilter}
                />
                <CustomerSortableHeader
                  label="近30天用量"
                  sortFieldKey="usage"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <CustomerSortableHeader
                  label="积分余额"
                  sortFieldKey="balance"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <CustomerSortableHeader
                  label="平均回复率"
                  sortFieldKey="reply"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <CustomerSortableHeader
                  label="健康分"
                  sortFieldKey="health"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <CustomerSortableHeader
                  label="剩余合同"
                  sortFieldKey="expiry"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <CustomerSortableHeader
                  label="到期冻结"
                  sortFieldKey="frozen"
                  activeSortField={activeSortField}
                  activeSortDirection={activeSortDirection}
                  onSortChange={updateCustomerSort}
                />
                <th>主因</th>
                <th>风险标签</th>
                <th>建议动作</th>
              </tr>
            </thead>
            <tbody>
              {!customerPageRows.length && (
                <tr>
                  {/* 筛空时必须说清楚是「筛没了」而不是「坏了」，并给一条出路。
                      实测经营判断小卡与健康分入口叠加后，43% 的两击组合命中 0 条。 */}
                  {/* thead 实际是 14 列（2 裸 th + 3 列筛选头 + 6 排序头 + 3 裸 th），
                      colSpan 少一列会让空态行在「建议动作」列留洞。 */}
                  <td className="cpu-table__empty" colSpan={14}>
                    {customerFilterLabel
                      ? `当前筛选「${customerFilterLabel}」没有命中任何客户 —— 这几个条件是叠加的，点上方「清除」回到全量。`
                      : '没有客户记录。'}
                  </td>
                </tr>
              )}
              {customerPageRows.map((customer) => (
                <tr key={customer.rowKey} className={`cpu-table-row cpu-table-row--${customer.riskTone}`}>
                  <td>{customer.phone}</td>
                  <td className="cpu-table__owner">{customer.owner}</td>
                  <td>{customer.accountType}</td>
                  <td>{customer.salesOwner}</td>
                  <td>{customer.successOwner}</td>
                  <td>{formatInt(customer.usage30d ?? customer.usage)}</td>
                  <td>{formatInt(customer.balance)}</td>
                  <td>{formatPct(customer.averageReplyRate)}</td>
                  <td className="cpu-table__score">
                    {customer.health && !customer.health.neverUsed ? (
                      <span
                        className="cpu-score-chip"
                        style={{ borderColor: HEALTH_BAND_COLORS[customer.health.band.key] }}
                        title={`${customer.health.band.label} · 期望日均 ${formatInt(customer.health.expectedDaily)} 点（${customer.health.baselineSource}）· 实际日均 ${formatInt(customer.health.dailyUsage)} 点`}
                      >
                        {customer.health.score}
                      </span>
                    ) : '—'}
                    {customer.health?.renewalOpportunity ? (
                      <span
                        className="cpu-table__renewal-opportunity"
                        title={`时效分 ${formatInt(customer.health.renewalOpportunity.recencyScore)}`}
                      >
                        续签机会分 {formatInt(customer.health.renewalOpportunity.score)}
                        {' · '}{customer.health.renewalOpportunity.tier.label}
                      </span>
                    ) : null}
                    {customer.health?.markers?.length && !customer.health.neverUsed ? (
                      <span className="cpu-table__markers">
                        {customer.health.markers.map((marker) => (
                          <i key={marker.key} className={marker.renewal ? 'cpu-table__marker--renewal' : ''}>
                            {marker.label}
                          </i>
                        ))}
                      </span>
                    ) : null}
                  </td>
                  <td
                    className="cpu-table__expiry"
                    title={customer.serviceExpiresAt ? `到期日 ${customer.serviceExpiresAt}` : '无到期日'}
                  >
                    {customer.health?.daysSinceExpiry != null
                      ? `已过期 ${formatInt(customer.health.daysSinceExpiry)} 天`
                      : customer.health?.daysToExpiry == null
                        ? '—'
                        : `${formatInt(customer.health.daysToExpiry)} 天`}
                  </td>
                  <td className="cpu-table__frozen" title={customer.health ? `${formatInt(customer.health.frozen)} 点` : ''}>
                    {customer.health ? formatPoints(customer.health.frozen) : '—'}
                  </td>
                  <td className="cpu-table__reason">
                    {customer.health ? (
                      <>
                        <span className="cpu-table__reason-head">
                          {customer.health.neverUsed
                            ? '正式版未启用'
                            : customer.health.renewalOpportunity ? '过期续约' : customer.health.reason}
                        </span>
                        <em>
                          {customer.health.neverUsed
                            ? '正式版没有任何使用记录'
                            : customer.health.renewalOpportunity
                              ? `合同已过期 ${formatInt(customer.health.daysSinceExpiry)} 天`
                              : customer.health.detail}
                        </em>
                        {customer.opsRemark && (
                          <i className="cpu-table__remark" title={customer.opsRemark}>备注：{customer.opsRemark}</i>
                        )}
                      </>
                    ) : '不计分'}
                  </td>
                  <td>
                    <span className="cpu-risk-tags">
                      {customer.riskTags.map((tag) => (
                        <span className={`cpu-risk-tag cpu-risk-tag--${tag.tone}`} key={tag.label}>{tag.label}</span>
                      ))}
                    </span>
                  </td>
                  <td className="cpu-table__action">{customer.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <nav className="cpu-pagination" aria-label="客户明细分页">
          <span className="cpu-pagination__total">共 {formatInt(customerTotal)} 条</span>
          <button
            type="button"
            className="cpu-page-button"
            aria-label="上一页"
            disabled={safeCustomerPage === 1}
            onClick={() => updateCustomerPage(safeCustomerPage - 1)}
          >
            <AppIcon name="chevronLeft" size={14} />
          </button>
          {customerPageNumbers.map((item) => (
            typeof item === 'number' ? (
              <button
                key={item}
                type="button"
                className={`cpu-page-button${item === safeCustomerPage ? ' cpu-page-button--active' : ''}`}
                onClick={() => updateCustomerPage(item)}
              >
                {item}
              </button>
            ) : (
              <span key={item} className="cpu-page-ellipsis">...</span>
            )
          ))}
          <button
            type="button"
            className="cpu-page-button"
            aria-label="下一页"
            disabled={safeCustomerPage === customerPageCount}
            onClick={() => updateCustomerPage(safeCustomerPage + 1)}
          >
            <AppIcon name="chevronRight" size={14} />
          </button>
          <div
            className={`cpu-page-size${customerPageSizeMenuOpen ? ' cpu-page-size--open' : ''}`}
            aria-label="每页条数"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setCustomerPageSizeMenuOpen(false);
              }
            }}
          >
            {customerPageSizeMenuOpen && (
              <div className="cpu-page-size-menu" role="listbox" aria-label="每页条数">
                {CUSTOMER_PAGE_SIZE_OPTIONS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    role="option"
                    aria-selected={size === customerPageSize}
                    className={`cpu-page-size-option${size === customerPageSize ? ' cpu-page-size-option--active' : ''}`}
                    onClick={() => updateCustomerPageSize(size)}
                  >
                    {size}条/页
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className={`cpu-page-size-select${customerPageSizeMenuOpen ? ' cpu-page-size-select--open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={customerPageSizeMenuOpen}
              onClick={() => setCustomerPageSizeMenuOpen((open) => !open)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setCustomerPageSizeMenuOpen(false);
              }}
            >
              <span>{customerPageSize}条/页</span>
              <AppIcon name="chevronDown" className="cpu-page-size-select__chevron" size={14} />
            </button>
          </div>
          <label className="cpu-page-jump">
            <span>前往</span>
            <input
              type="number"
              min="1"
              max={customerPageCount}
              value={customerJumpPage}
              onChange={(event) => setCustomerJumpPage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitCustomerJumpPage();
              }}
            />
            <span>页</span>
          </label>
          <button type="button" className="cpu-page-go" onClick={submitCustomerJumpPage}>确定</button>
        </nav>
      </Panel>
    </div>
  );
}
