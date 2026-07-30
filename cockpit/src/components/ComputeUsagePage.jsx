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
  getComputeHealthIntegrity,
  getComputeResourceHealth,
  getComputeOverview,
  getComputeUsageDistribution,
  getComputeUsageTrend,
  getComputeVersionConsumption,
} from '../data/mock';
import {
  COMPUTE_HEALTH_CONFIG, buildComputeHealth, isNoiseAccount, resolveAmountTier, TOP_LIST_SIZE,
} from '../lib/computeHealth';
import { COLOR } from '../lib/format';
import { CATEGORICAL, useThemeTokens } from '../lib/theme';
import './ComputeUsagePage.css';

const SEARCH_KEYWORDS = {
  // 「算力」保留为搜索词：业务口径已改叫积分，但过渡期两个词都要能搜到这一页。
  overview: ['积分', '算力', '总容量', '新增', '消耗', '客户', '回复率', '余额', '利用率', '低用量', '低余额', '经营判断'],
  trend: ['趋势', '年', '月', '日', '日期', '自动回复', '商品同步', '容量', '供需', '利用率', '峰值'],
  version: ['版本', '试用版', '企业版', '旗舰版', '卓越版', '创世版', '启航版', '版本效率'],
  distribution: ['分布', '用量', '客户占比', '高消耗', '零用量', '激活'],
  healthScore: ['健康分', '健康', '亚健康', '预警', '沉睡', '归因', '主因', '待启用', '未启用', '断崖', '充值', '基准'],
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
const CUSTOMER_SEGMENT_FILTER_ALL = 'all';
const CUSTOMER_SEGMENT_FILTERS = {
  highUsage: 'high-usage',
  lowBalance: 'low-balance',
  lowUsage: 'low-usage',
  zeroUsage: 'zero-usage',
};
const CUSTOMER_SEGMENT_META = {
  [CUSTOMER_SEGMENT_FILTERS.highUsage]: { label: '高用量客户', sort: 'usage-desc' },
  [CUSTOMER_SEGMENT_FILTERS.lowBalance]: { label: '低余额客户', sort: 'balance-asc' },
  [CUSTOMER_SEGMENT_FILTERS.lowUsage]: { label: '低用量客户', sort: 'usage-asc' },
  [CUSTOMER_SEGMENT_FILTERS.zeroUsage]: { label: '零用量客户', sort: 'usage-asc' },
};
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
  slow: 'color-mix(in srgb, var(--good) 48%, transparent)',
  settling: 'color-mix(in srgb, var(--warn) 48%, transparent)',
  stuck: 'var(--warn)',
};

// 试用七档只有三种色调（合格/有救/凉了），同样走主题变量而不是 hex 常量。
// 档名本身已经说清是什么，色点只是让版面能一眼扫出比例。
const TRIAL_TONE_COLORS = {
  good: 'var(--good)',
  watch: 'color-mix(in srgb, var(--warn) 48%, transparent)',
  bad: 'var(--warn)',
};

function formatInt(value) {
  return Number(value).toLocaleString('zh-CN');
}

function formatSignedInt(value) {
  const numericValue = Number(value) || 0;
  return `${numericValue > 0 ? '+' : ''}${formatInt(numericValue)}`;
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

// 算力点数在亿/万量级之间横跨四个数量级，逐位打印读不出规模。
// 只给数量级，具体数字放 title——CEO 要的是「3.1 亿 vs 3,000 万」的差别。
function formatPoints(value) {
  const amount = Math.round(Number(value) || 0);
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)} 亿点`;
  if (Math.abs(amount) >= 1e4) return `${(amount / 1e4).toFixed(0)} 万点`;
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

// user_id 是外部平台的稳定主键；旧快照没有该字段时退回手机号。
function customerHealthKey(row) {
  return String(row.userId || row.phone || '');
}

function decorateCustomerRow(row, index, healthByKey) {
  return {
    ...row,
    rowKey: row.rowKey ?? `${row.phone}-${index}`,
    health: healthByKey.get(customerHealthKey(row)) ?? null,
    ...buildCustomerRiskProfile(row),
  };
}

// rows must already be sorted by usage desc — its only caller passes
// getComputeCustomerRows(), which sorts on the same key.
function buildCustomerTableRows(rows, healthByKey) {
  if (!rows.length) return [];

  return rows.map((row, index) => decorateCustomerRow(row, index, healthByKey));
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
 * 停放客户仍可从交叉表第 5 行与停放卡片触达，不会有人被孤立。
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
 * 交叉表下钻：一格 = 一个分档 × 一个到期冻结档。
 *
 * 列按**算力余额**分档，与引擎 crossTable 同一口径——余额是原始事实，
 * 不需要任何公式，合计还能和「可用算力池」对上。
 */
function filterCustomerRowsByCross(rows, crossFilter) {
  if (!crossFilter) return rows;
  const { bandKey, tierKey } = crossFilter;
  return rows.filter((row) => {
    if (!row.health) return false;
    const parked = !row.health.scoreable;
    if (bandKey === 'parked' ? !parked : (parked || row.health.band.key !== bandKey)) return false;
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

function filterCustomerRowsBySegment(rows, segmentFilter) {
  if (segmentFilter === CUSTOMER_SEGMENT_FILTERS.highUsage) {
    return rows.filter((row) => row.isHighUsage);
  }
  if (segmentFilter === CUSTOMER_SEGMENT_FILTERS.lowBalance) {
    return rows.filter((row) => row.isLowBalance);
  }
  if (segmentFilter === CUSTOMER_SEGMENT_FILTERS.lowUsage) {
    return rows.filter((row) => row.isLowUsage);
  }
  if (segmentFilter === CUSTOMER_SEGMENT_FILTERS.zeroUsage) {
    return rows.filter((row) => row.isZeroUsage);
  }
  return rows;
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

function buildExecutiveSnapshot({ overview, trend, customerRows }) {
  const latest = trend[0] ?? { usage: 0, capacity: 0, addOn: 0 };
  const previous = trend[1] ?? latest;
  const utilizationRate = percentOf(overview.consumedCapacity, overview.totalCapacity);
  const netCapacity = (Number(overview.addedCapacity) || 0) - (Number(overview.consumedCapacity) || 0);
  const lowUsageCount = customerRows.filter((row) => row.isLowUsage).length;
  const lowBalanceCount = customerRows.filter((row) => row.isLowBalance).length;
  const lowReplyCount = customerRows.filter((row) => row.isLowReply).length;
  const highUsageCount = customerRows.filter((row) => row.isHighUsage).length;
  const zeroUsage = customerRows.filter((row) => row.isZeroUsage).length;
  const usageDelta = (Number(latest.usage) || 0) - (Number(previous.usage) || 0);
  const usageDeltaRate = percentOf(usageDelta, previous.usage || latest.usage);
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
  const averageCustomerUsage = Math.round((Number(overview.customerUsage) || 0) / Math.max(Number(overview.customerCount) || 1, 1));
  const judgementAccountCount = customerRows.filter((row) => row.isJudgementAccount).length;
  const activeAccountCount = Math.max(judgementAccountCount - zeroUsage, 0);
  const activeAccountRate = percentOf(activeAccountCount, judgementAccountCount);
  const lowUsageRate = percentOf(lowUsageCount, judgementAccountCount);
  const weekly = {
    thisWeekMean,
    lastWeekMean,
    weekDeltaRate,
    peakDay: peakPoint?.range ?? peakPoint?.label ?? '',
    peakUsage: peakUsageValue,
    gapToPeakRate,
  };

  let status = '健康';
  let tone = 'healthy';
  let cause = `容量消耗率 ${formatPct(utilizationRate)}，当前容量池仍有余量。`;
  let action = '继续观察新增积分与消耗峰值是否同步抬升。';

  if (utilizationRate >= 75 || lowUsageRate >= 15 || lowUsageCount >= 50) {
    status = '偏紧';
    tone = 'risk';
    cause = `低用量客户 ${formatInt(lowUsageCount)} 个，低余额 ${formatInt(lowBalanceCount)} 个，消耗质量需要前置管控。`;
    action = '先激活低用量客户，再处理低余额账户补充积分。';
  } else if (lowUsageCount >= 10 || lowReplyCount >= 10) {
    status = '低效待激活';
    tone = 'warn';
    cause = `低用量客户 ${formatInt(lowUsageCount)} 个，低回复客户 ${formatInt(lowReplyCount)} 个，消耗质量仍有提升空间。`;
    action = '客成优先激活低用量客户，并排查低回复账号配置。';
  }

  return {
    status,
    tone,
    cause,
    action,
    utilizationRate,
    netCapacity,
    lowUsageCount,
    lowBalanceCount,
    lowReplyCount,
    highUsageCount,
    zeroUsage,
    peakUsage: Math.max(...trend.map((point) => Number(point.usage) || 0), 0),
    averageCustomerUsage,
    activeAccountCount,
    activeAccountRate,
    usageDeltaLabel: `${usageDelta >= 0 ? '较前期 +' : '较前期 '}${formatPct(usageDeltaRate)}`,
    metrics: [
      { label: '供需差', value: formatSignedInt(netCapacity), icon: 'compute' },
      { label: '日峰值', value: formatWan(Math.max(...trend.map((point) => Number(point.usage) || 0), 0)), icon: 'monitor' },
      { label: '高用量客户', value: formatInt(highUsageCount), segmentFilter: CUSTOMER_SEGMENT_FILTERS.highUsage },
      { label: '低余额客户', value: formatInt(lowBalanceCount), segmentFilter: CUSTOMER_SEGMENT_FILTERS.lowBalance },
      { label: '低用量客户', value: formatInt(lowUsageCount), segmentFilter: CUSTOMER_SEGMENT_FILTERS.lowUsage },
      { label: '零用量客户', value: formatInt(zeroUsage), segmentFilter: CUSTOMER_SEGMENT_FILTERS.zeroUsage },
    ],
    weekly,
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

/**
 * 日度积分用量趋势：按消耗类型堆叠。
 *
 * **接口只对五个增值功能给了日度金额，其余约 97% 没有任何分类字段。**
 * 实测 2026-07-28：日消耗 112.2 万点，OCR 1.54 万 + VOC 1.65 万 + 视频 0.04 万
 * + 回复拦截 0 + 对话测试 0 = 3.2 万点，占 2.9%。所以差额单列一段「主对话消耗」——
 * 它是残差，不是某个产品功能，名字就只能说到这一步；给残差安功能名等于编数。
 *
 * 「回复拦截」（自动回复）确有日度数据但极小且已归零：6/30 是 2,019 点、7/1 是 9,249 点，
 * 7/10 之后每天都是 0。它在图上几乎不可见是**事实**，不是漏采——所以图例可点选，
 * 关掉「主对话消耗」后纵轴自动重算，五个增值功能才读得出来。
 *
 * 原先只有一条总量序列 + 每根柱子头上一排数字；数字排成一行既挡视线又读不出结构，
 * 换成堆叠后总量看柱高、构成看分段、精确值看悬停。
 */
const TREND_BASE_SERIES_NAME = '主对话消耗';
// 分类与配色和「积分消耗构成」面板同名同色（server/computeApi.js buildResourceHealth），
// 同一个词在一页里必须是同一个颜色，否则两处对照时会读成两件事。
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
  const usePlainChartText = tokens.theme === 'light';
  // 纵轴单位是万点，但**不取整**：取整会让不足 1 万点的增值功能整条变成 0。
  const toWan = (points) => (Number(points) || 0) / 10000;
  const breakdownData = TREND_BREAKDOWN_SERIES.map((meta) => ({
    ...meta,
    data: buckets.map((point) => toWan(point.breakdown?.[meta.key])),
  }));
  // 主对话消耗 = 当日总消耗 − 五个增值功能，夹到 0 以上：
  // 总量与分项来自接口的不同字段，个别日子分项之和略大于总量时不能画成负段。
  const baseData = buckets.map((point) => {
    const typed = TREND_BREAKDOWN_SERIES
      .reduce((sum, meta) => sum + (Number(point.breakdown?.[meta.key]) || 0), 0);
    return toWan(Math.max(0, (Number(point.usagePoints) || 0) - typed));
  });
  const totals = buckets.map((point) => toWan(point.usagePoints));

  return {
    backgroundColor: 'transparent',
    textStyle: { color: faint, fontFamily: 'inherit' },
    legend: {
      top: 0,
      left: 'center',
      // **可点选**：主对话消耗占 97%，不关掉它就永远看不见五个增值功能。
      selectedMode: true,
      itemWidth: 14,
      itemHeight: 10,
      itemGap: 14,
      textStyle: {
        color: txt,
        fontSize: 13,
        fontWeight: 700,
        textShadowColor: usePlainChartText ? 'transparent' : 'rgba(0,0,0,.55)',
        textShadowBlur: usePlainChartText ? 0 : 8,
      },
      inactiveColor: faint,
      data: [TREND_BASE_SERIES_NAME, ...TREND_BREAKDOWN_SERIES.map((meta) => meta.name)],
    },
    grid: { top: 48, left: 10, right: 12, bottom: showSlider ? 44 : 8, containLabel: true },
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
        // 只列当天有值的分段：五个增值功能里长期有三个是 0，
        // 每天都把 0 摆出来会把真正在动的两项埋掉。
        const rows = [
          { color: usageColor, label: TREND_BASE_SERIES_NAME, value: baseData[index] ?? 0 },
          ...breakdownData.map((meta) => ({ color: meta.color, label: meta.name, value: meta.data[index] ?? 0 })),
        ].filter((row) => row.value > 0);

        return [
          tooltipHeader(`${bucket?.range || params[0]?.axisValue || ''} 积分用量 ${formatWan(total)}`),
          ...rows.map((row) => tooltipRow({
            color: row.color,
            label: row.label,
            value: `${formatWan(row.value)}${total > 0 ? ` · ${formatPct(percentOf(row.value, total))}` : ''}`,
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
    // 堆叠顺序：主对话消耗在底，五个增值功能自下而上，圆角只给最顶上那段。
    // 顶段随图例开关变化，所以每段都给圆角——ECharts 会把被覆盖的圆角画在接缝里，
    // 视觉上仍只有最上面一段是圆的。
    series: [
      {
        name: TREND_BASE_SERIES_NAME,
        type: 'bar',
        stack: 'usage',
        barWidth: 22,
        barCategoryGap: '42%',
        itemStyle: {
          color: usageBarColor,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: { focus: 'series' },
        data: baseData,
      },
      ...breakdownData.map((meta) => ({
        name: meta.name,
        type: 'bar',
        stack: 'usage',
        barWidth: 22,
        barCategoryGap: '42%',
        itemStyle: {
          color: meta.color,
          borderRadius: [4, 4, 0, 0],
        },
        emphasis: { focus: 'series' },
        data: meta.data,
      })),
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
        backgroundColor: 'rgba(255,255,255,.045)',
        fillerColor: 'rgba(126,167,255,.22)',
        handleStyle: {
          color: 'rgba(200,217,255,.9)',
          borderColor: 'rgba(126,167,255,.82)',
          shadowBlur: 16,
          shadowColor: 'rgba(126,167,255,.42)',
        },
        dataBackground: {
          lineStyle: { color: 'rgba(255,255,255,.16)' },
          areaStyle: { color: 'rgba(255,255,255,.04)' },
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
        <span className="cpu-kpi__sub">{sub}</span>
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
  activeCross, onSelectCross, partial = false, loadedCount = 0,
}) {
  const scoredCount = health.scoredCount;

  return (
    <Panel
      className="cpu-panel--health-score"
      title="客户健康分"
      sub={partial
        ? `⚠ 客户同步未完成，以下基于已加载的 ${formatInt(loadedCount)} 个客户，非全量`
        : `活跃正式版客户 · 合同过期或超过 ${health.dormancyThresholdDays} 天无消耗的已剥离出分母`}
      active={active}
    >
      <div className="cpu-hs">
        <div className="cpu-hs__hero">
          <strong>{health.powerWeightedScore}</strong>
          <span>积分加权健康分</span>
          <em>
            {/* 「人数平均分」这个**数字**已撤下，只留它的结论。
                分数分布是硬双峰（0–9 分 192 家、90+ 367 家，两端占 52%，
                而长得像「55 分」的 50–59 分只有 58 家、5.4%）——在双峰上取平均
                本来就读不出东西；两个分数并排的唯一效果是让人记混。
                但两者的**差**仍是信息：把余额 Top5 救到满分，加权分 +12.4、
                人数平均分只 +0.3，说明它们不响应同一件事。 */}
            {health.powerWeightedScore < health.averageScore
              ? '余额大的客户比小客户用得更差'
              : '余额大的客户比小客户用得更好'}
            （按人头算是 {health.averageScore} 分）。
            <br />
            账上 {formatPoints(health.totalBalance)}，按各自剩余合同期算有
            {' '}{formatPoints(health.totalFrozen)}
            （{formatPct(percentOf(health.totalFrozen, health.totalBalance))}）用不掉、会被冻结。
            <details className="cpu-hs__scope">
              <summary>口径</summary>
              正式版 {formatInt(health.formalCount)} 个，剥离过期/沉睡/流失/从未启用
              {' '}{formatInt(health.parkedCount)} 个后 {formatInt(scoredCount)} 个参与打分 ·
              试用版 {formatInt(health.trialCount)} 个单列 ·
              免费与个人版 {formatInt(health.excludedCount)} 个不打分 ·
              已剔除测试与已退账号 {formatInt(health.noiseCount)} 个
            </details>
          </em>
        </div>

        <div className="cpu-hs-bands" aria-label="健康分分档分布">
          {/* 条宽按**客户数**（业务 2026-07-29 定）。这一条读的是「人怎么分布」，
              金额分布交给下面的交叉表，两处各说一件事，不重复。
              曾按到期冻结画宽，结果 442 个「消耗达标」画得比 360 个「几乎没消耗」还窄，
              条形与紧挨着的人数标签自相矛盾。
              过滤条件同步改成 count > 0：有人但冻结为 0 的档不能整段消失。 */}
          <div className="cpu-hs-bands__strip">
            {health.byBand.filter((band) => band.count > 0).map((band) => (
              <button
                type="button"
                key={band.key}
                className={`cpu-hs-bands__seg${activeBand === band.key ? ' cpu-hs-bands__seg--active' : ''}`}
                style={{ flexGrow: band.count, background: HEALTH_BAND_COLORS[band.key] }}
                aria-pressed={activeBand === band.key}
                aria-label={`筛选${band.label}客户并跳转到明细表`}
                title={`${band.label} ${formatInt(band.count)} 个 · 到期冻结 ${formatInt(band.frozen)} 点`}
                onClick={() => onSelectBand(band.key)}
              />
            ))}
          </div>
          <ul className="cpu-hs-bands__legend">
            {health.byBand.map((band) => (
              <li key={band.key}>
                <button
                  type="button"
                  className={`cpu-hs-bands__chip${activeBand === band.key ? ' cpu-hs-bands__chip--active' : ''}`}
                  aria-pressed={activeBand === band.key}
                  aria-label={`筛选${band.label}客户并跳转到明细表`}
                  title={`${formatInt(band.count)} 个客户 · 余额 ${formatInt(band.balance)} 点 · 一年后烧不掉 ${formatInt(band.frozen)} 点`}
                  onClick={() => onSelectBand(band.key)}
                >
                  <i style={{ background: HEALTH_BAND_COLORS[band.key] }} aria-hidden="true" />
                  <span>{band.label}</span>
                  <b>{formatInt(band.count)}</b>
                  {/* 金额与人数同字重：条宽按人数（业务已定），
                      但字重若也偏向人数，整条就在替页面说「人数才是重点」，
                      而钱的真相相反——消耗达标条宽 41% 只握 14% 的冻结，
                      几乎没消耗条宽 28% 却握 47%。 */}
                  <em className="cpu-hs-bands__money">{formatPoints(band.frozen)}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 先做谁：分数选人群，到期冻结决定顺序。直接给出那一格，不让人自己交叉筛。 */}
      {health.focus.count > 0 ? (
        <button
          type="button"
          className="cpu-hs-focus"
          aria-label="筛选高冻结低消耗客户并跳转到明细表"
          onClick={() => onSelectFocus()}
        >
          <span className="cpu-hs-focus__title">先做谁</span>
          <b>{formatInt(health.focus.count)}</b>
          <span className="cpu-hs-focus__note">
            分数低于 {health.focusScoreBelow} 且到期冻结 {formatPoints(health.focusFrozenAtLeast)} 以上
            {health.focus.nearCount > 0 && (
              <>
                {' '}· 其中 180 天内到期 {formatInt(health.focus.nearCount)} 家
                {' '}{formatPoints(health.focus.nearFrozen)}
              </>
            )}
          </span>
          <span className="cpu-hs-focus__money">
            合计到期冻结 {formatPoints(health.focus.frozen)} = 全体的 {formatPct(health.focus.share * 100)}
          </span>
        </button>
      ) : null}

      {/* 分档 × 到期冻结交叉表。停放区作为第 5 行进表——
          不打分不等于从「哪批人、多少算力」里消失。 */}
      <div className="cpu-hs-cross" aria-label="健康分档与到期冻结交叉分布">
        <table>
          <caption>分档 × 积分余额（人数 · 余额点数）· 点格子或行首下钻到明细，悬停看其中会到期冻结多少</caption>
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
                  return (
                    <td key={cell.key} className={cell.count ? '' : 'cpu-hs-cross__empty'}>
                      {cell.count ? (
                        <button
                          type="button"
                          className={`cpu-hs-cross__cell${selected ? ' cpu-hs-cross__cell--active' : ''}`}
                          aria-pressed={Boolean(selected)}
                          aria-label={`筛选${row.label}且积分余额${cell.label}的客户并跳转到明细表`}
                          title={`${formatInt(cell.count)} 个客户 · 余额 ${formatInt(cell.balance)} 点`
                            + ` · 其中 ${formatInt(cell.frozen)} 点会到期冻结`}
                          onClick={() => onSelectCross(row.key, cell.key)}
                        >
                          <b>{formatInt(cell.count)}</b>
                          <em>{formatPoints(cell.balance)}</em>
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 停放段压成一行 chips：已流失只占全体冻结 0.64%、从未启用 1.41%，
          却各占一张 19px 主数字卡，与占 47% 的「几乎没消耗」视觉权重相当，
          等于教人把注意力平均分配。主数字仍给算力不给家数——那个取舍是对的。
          位置挪到交叉表之后，接上原「已停放」行被删掉的位置。 */}
      <div className="cpu-hs-parkedline" aria-label="已停放客户分段">
        <span className="cpu-hs-parkedline__lead">
          已停放 {formatInt(health.parkedCount)} 家 ·
          {' '}{formatPoints(health.parkedSegments.reduce((sum, item) => sum + item.balance, 0))}
        </span>
        {health.parkedSegments.map((segment) => {
          const selected = activeReason === segment.reason;
          return (
            <button
              type="button"
              key={segment.reason}
              className={`cpu-hs-parkedline__chip${selected ? ' cpu-hs-parkedline__chip--active' : ''}`}
              aria-pressed={selected}
              aria-label={`筛选${segment.label}并跳转到明细表`}
              title={`${segment.note} · ${segment.action}`}
              onClick={() => onSelectReason(segment.reason)}
            >
              <span>{segment.label === '从未启用' ? '正式版·从未启用' : segment.label}</span>
              <b>{formatPoints(segment.balance)}</b>
              <em>{formatInt(segment.count)} 家</em>
            </button>
          );
        })}
      </div>

      {/* 归因排行改成小表，并**剔掉「用量不足」**。
          那一条占该块余额 87.8%、与分档条「消耗很少 + 几乎没消耗」96% 重合，
          而且「为什么不用 — 因为用得不够」是同义反复，派不出活。
          剩下三条是真正能分辨动作的：断崖下滑（老客户突然停）、
          爬坡中（新客户在起量，别打扰）、近期停用（整月零消耗，先问为什么）。
          横条也去掉了——Math.max(2, pct) 会把 0.8% 与 0.7% 夹成一样长，
          三条数据用表比用条更诚实。金额口径统一到到期冻结。 */}
      <div className="cpu-hs-reasons" aria-label="需要单独动作的客户分类">
        <table>
          <caption>需要单独动作的分类（「用量不足」不列——它与分档条重合，且派不出活）</caption>
          <thead>
            <tr>
              <th scope="col">分类</th>
              <th scope="col">客户数</th>
              <th scope="col">到期冻结</th>
              <th scope="col">建议动作</th>
            </tr>
          </thead>
          <tbody>
            {health.byReason
              .filter((item) => item.reason !== '用量不足')
              .map((item) => {
                const selected = activeReason === item.reason;
                return (
                  <tr key={item.reason} className={selected ? 'cpu-hs-reasons__row--active' : undefined}>
                    <th scope="row">
                      <button
                        type="button"
                        className="cpu-hs-reasons__name"
                        aria-pressed={selected}
                        aria-label={`筛选${item.reason}客户并跳转到明细表`}
                        title={item.detail}
                        onClick={() => onSelectReason(item.reason)}
                      >
                        {item.reason}
                      </button>
                    </th>
                    <td>{formatInt(item.count)}</td>
                    <td title={`${formatInt(item.frozen)} 点`}>{formatPoints(item.frozen)}</td>
                    <td className="cpu-hs-reasons__action">{item.action}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      <div className="cpu-hs-trial" aria-label="试用版行为分档">
        <span className="cpu-hs-trial__title">
          试用版已判档 {formatInt(health.trialJudgedCount)} 个 · 合格{' '}
          {formatInt(health.trialQualifiedCount)}（{formatPct(health.trialQualifiedRate * 100)}）
          · 只看在不在用，不看用了多少
        </span>
        <div className="cpu-hs-trial__grid">
          {health.trialTiers.map((tier) => (
            <div className="cpu-hs-trial__item" key={tier.key} title={tier.action}>
              <i style={{ background: TRIAL_TONE_COLORS[tier.tone] }} aria-hidden="true" />
              <b>{formatInt(tier.count)}</b>
              <span>{tier.label}</span>
            </div>
          ))}
        </div>
        <em className="cpu-hs-trial__note">
          {health.trialStates.map((state) => `${state.label} ${formatInt(state.count)} 个`).join(' · ')}
          ，两者都不判档、也不进合格率分母——观察中是窗口没走完，已过期是号已经关了，
          它的「近 7 日零消耗」是账号被关掉而不是客户不想用。
        </em>
      </div>

      <div className="cpu-panel-insight">
        健康分只有两个维度，权重按客龄分三档（半年内 80/20、半年到一年 65/35、满一年 50/50）：<b>速率达成</b>（近 30 天日均 ÷ 期望日均，管「这个月烧得够不够快」）
        与<b>额度消化</b>（近 365 天消耗 ÷ 按在册天数折算后的年度额度，管「这一单是不是买大了」）。
        沉睡、余额续航、回复率都已移出分数——实测它们的名义权重合计 45 分，
        对分数排序的贡献只有 0.0006 / 0.0163 / 0.0092，85.9% 的客户开局白送 40 分；
        其中余额续航的方向还是反的（撑得越久分越高，而续航与达成率秩相关 −0.912），等于给用不掉的算力发奖。
        它们现在分别是剥离规则、续费触发器和横切标记。
        <br />
        <b>分数选人群，到期冻结决定先做谁</b>——按分数升序取 20 人只覆盖 5.1% 的冻结量，
        按到期冻结取 20 人覆盖 26.5%，所以明细表默认按到期冻结排序。
        期望日均与消化率共用同一个年度额度分母：有统一套餐的版本取套餐常量（客户续费时分数不塌），
        一客一议的版本按他自己拿到过的点数推导并扣掉套餐重置
        {health.festivalCoefficient === 1
          ? '；节日系数当前未启用（历史用量不足以标定，不给期望乘无依据的系数）'
          : `；并乘当月节日系数 ${health.festivalCoefficient.toFixed(2)}`}
        。点击任一分组可下钻到客户明细。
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
  const [customerSegmentFilter, setCustomerSegmentFilter] = useState(CUSTOMER_SEGMENT_FILTER_ALL);
  const [customerReasonFilter, setCustomerReasonFilter] = useState('');
  const [customerBandFilter, setCustomerBandFilter] = useState('');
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
  // 近 7 天窗口要等同步脚本落库；没有该口径时不渲染会误导人的健康分。
  const hasSevenDayUsage = useMemo(
    () => customers.some((row) => Number(row.usageRecent) > 0),
    [customers]
  );
  const health = useMemo(
    () => {
      if (!hasSevenDayUsage) return null;
      // 「今天」取日表锚点而不是浏览器时钟：同步失败时整套口径一起后退，
      // 而不是让分数悄悄按一个没有数据的日期去算沉睡天数。
      // digestWindowDays 也必须传——它决定消化率分母按几天折算，
      // 漏传会退到 1 天、分母塌成 quota/365，92% 的客户消化维被顶满。
      const integrity = getComputeHealthIntegrity();
      const now = integrity?.anchorDate
        ? new Date(`${integrity.anchorDate}T23:59:59+08:00`)
        : new Date();
      return buildComputeHealth(customers, { now, digestWindowDays: integrity?.digestWindowDays });
    },
    [customers, hasSevenDayUsage]
  );
  const healthByKey = useMemo(
    () => new Map((health?.rows ?? []).map((row) => [customerHealthKey(row), row.health])),
    [health]
  );
  const customerRows = useMemo(
    () => buildCustomerTableRows(customers, healthByKey),
    [customers, healthByKey]
  );
  const executive = useMemo(
    () => buildExecutiveSnapshot({ overview, trend, customerRows }),
    [overview, trend, customerRows]
  );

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
      value: formatPoints(overview.totalCapacity),
      sub: health
        ? `与后台看板同源 · 其中已弃用 ${formatPoints(discardedPoints)}（测试号与已退款账号）`
        : '当前可调度总容量',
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
      value: health ? formatPoints(health.totalFrozen) : '—',
      sub: health
        ? `占账上 ${formatPct(percentOf(health.totalFrozen, health.totalBalance))} · 按各自剩余合同期逐客户算`
        : '等待客户同步',
      // 空态要分清是「真没消耗」还是「窗口天数取不到、算不出」——
      // 后者说成「无消耗」是在拿一个错误结论冒充事实。
      meta: burnYears
        ? `按此速度 ${burnYears.toFixed(2)} 年烧完 · 合同中位 ${contractYears ? `${contractYears.toFixed(2)} 年` : '—'}`
        : (consumedPoints > 0 ? '窗口天数缺失，暂时算不出烧完年数' : `${consumedWindowLabel}无消耗`),
      metaTitle: burnYears
        ? `按${consumedWindowLabel}的消耗速度推一年，可用积分池 ${burnYears.toFixed(2)} 年烧完`
          + `${contractYears ? `，而合同中位只有 ${contractYears.toFixed(2)} 年` : ''}。`
          + '两个年数按整池、可互相调剂来算，得到的用不掉比例比主数字低——'
          + '主数字是逐客户按各自剩余合同期算的，积分不能在客户之间调剂，那个更接近真实敞口。'
        : undefined,
      extra: health ? `账上 ${formatPoints(health.totalBalance)}` : undefined,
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
      value: formatPoints(addedPoints),
      sub: `${consumedWindowLabel}累计新增`,
      meta: `日均 ${formatPoints(Math.round(addedPoints / Math.max(consumedWindowDays, 1)))}`
        + ` · 净增 ${executive.netCapacity >= 0 ? '+' : '−'}${formatPoints(Math.abs(executive.netCapacity))}`,
      metaTitle: `净增 = ${consumedWindowLabel}新增 − 同窗口消耗。`
        + '为正说明充值比消耗快，多出来的部分会沉淀下来，最终计入到期冻结的敞口。',
      tone: 'add',
      keywords: ['新增积分', '新增', '充值', '净增', '供需'],
    },
    {
      label: '消耗积分',
      value: formatPoints(overview.consumedCapacity),
      sub: `${consumedWindowLabel}累计消耗`,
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
      value: formatInt(executive.activeAccountCount),
      // 分母是 judgementAccountCount（排除免费/个人/试用与噪音后的账号），
      // 不是 overview.customerCount(5,742) 也不是 totalCustomers(5,088)——
      // 一页四个「客户数」时，副标必须说清自己用的是哪一个。
      sub: `占付费版账户 ${formatPct(executive.activeAccountRate)}`,
      meta: `近 30 天零消耗 ${formatInt(executive.zeroUsage)} 个`,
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
            filterCustomerRowsBySegment(columnFilteredCustomers, customerSegmentFilter),
            customerReasonFilter
          ),
          customerBandFilter
        ),
        customerFocusFilter,
        health
      ),
      customerCrossFilter
    ),
    [columnFilteredCustomers, customerSegmentFilter, customerReasonFilter, customerBandFilter,
      customerFocusFilter, customerCrossFilter, health]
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
    CUSTOMER_SEGMENT_META[customerSegmentFilter]?.label,
    customerReasonFilter,
    health?.byBand.find((band) => band.key === customerBandFilter)?.label,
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

  function applyCustomerSegmentFilter(nextFilter) {
    const nextSegmentFilter = customerSegmentFilter === nextFilter ? CUSTOMER_SEGMENT_FILTER_ALL : nextFilter;
    setCustomerSegmentFilter(nextSegmentFilter);
    // **取消筛选时不碰排序。** 此前取消会走 `?.sort ?? 'usage-desc'`，
    // 而 'all' 不在 CUSTOMER_SEGMENT_META 里，于是落回用量降序——
    // 那既不是用户选的，也和工具栏「清除」按钮的行为不一致（后者完全不动排序）。
    // 两条取消路径给出不同结果，且都不是用户的选择。
    if (nextSegmentFilter !== CUSTOMER_SEGMENT_FILTER_ALL) {
      const presetSort = CUSTOMER_SEGMENT_META[nextSegmentFilter]?.sort;
      if (presetSort) setCustomerSort(presetSort);
    }
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function clearCustomerSegmentFilter() {
    setCustomerColumnFilters(buildInitialCustomerColumnFilters());
    setCustomerSegmentFilter(CUSTOMER_SEGMENT_FILTER_ALL);
    setCustomerReasonFilter('');
    setCustomerBandFilter('');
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
    setCustomerFocusFilter(false);
    setCustomerCrossFilter(null);
    setOpenCustomerColumnFilter(null);
    resetCustomerPage();
    window.requestAnimationFrame?.(() => {
      customerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function applyCustomerFocusFilter() {
    setCustomerFocusFilter((previous) => !previous);
    setCustomerBandFilter('');
    setCustomerReasonFilter('');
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
          <span>正在同步 token 用量数据</span>
          <b>加载完成后自动显示，不使用本地示例数据。</b>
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

      <section
        className={`cpu-command cpu-command--${executive.tone}`}
        data-anim
        data-search-match={matchesTerm(SEARCH_KEYWORDS.overview, searchTerm) ? 'true' : undefined}
      >
        <div className="cpu-command__copy">
          <span className="cpu-command__eyebrow">经营判断 · {periodLabel}口径</span>
          <strong className="cpu-command__status">{executive.status}</strong>
          <span className="cpu-command__text">{executive.cause}</span>
          <span className="cpu-command__action">{executive.action}</span>
        </div>
        <div className="cpu-command__metrics" aria-label="积分经营判断指标">
          {executive.metrics.map((metric) => (
            metric.segmentFilter ? (
              <button
                type="button"
                className={`cpu-command__metric cpu-command__metric--button${customerSegmentFilter === metric.segmentFilter ? ' cpu-command__metric--active' : ''}`}
                key={metric.label}
                onClick={() => applyCustomerSegmentFilter(metric.segmentFilter)}
                aria-label={`筛选${metric.label}并跳转到客户明细表`}
              >
                <span className="cpu-command__metric-icon" aria-hidden="true">
                  <AppIcon name="filter" size={13} />
                </span>
                <b>{metric.value}</b>
                <em>{metric.label}</em>
              </button>
            ) : (
              <span className="cpu-command__metric" key={metric.label}>
                <span className="cpu-command__metric-icon" aria-hidden="true">
                  <AppIcon name={metric.icon ?? 'monitor'} size={13} />
                </span>
                <b>{metric.value}</b>
                <em>{metric.label}</em>
              </span>
            )
          ))}
        </div>
      </section>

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
          activeCross={customerCrossFilter}
          onSelectCross={applyCustomerCrossFilter}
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
          ) : (
            <>
              <span>客户健康分等待近 7 天口径落库</span>
              <b>执行 npm run sync:compute 后自动出现；在此之前不展示会误导的分数。</b>
            </>
          )}
        </div>
      )}

      <div className="cpu-grid">
        <Panel
          className="cpu-panel--trend"
          title={`${periodLabel}积分用量趋势`}
          sub="按消耗类型堆叠 · 接口只给五个增值功能的日度金额，其余计入主对话消耗 · 点图例可单看增值功能"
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
                  <td className="cpu-table__empty" colSpan={13}>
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
                    {customer.health ? (
                      <span
                        className="cpu-score-chip"
                        style={{ borderColor: HEALTH_BAND_COLORS[customer.health.band.key] }}
                        title={`${customer.health.band.label} · 期望日均 ${formatInt(customer.health.expectedDaily)} 点（${customer.health.baselineSource}）· 实际日均 ${formatInt(customer.health.dailyUsage)} 点`}
                      >
                        {customer.health.score}
                      </span>
                    ) : '—'}
                    {customer.health?.markers?.length ? (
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
                    {customer.health?.daysToExpiry == null
                      ? '—'
                      : `${formatInt(customer.health.daysToExpiry)} 天`}
                  </td>
                  <td className="cpu-table__frozen" title={customer.health ? `${formatInt(customer.health.frozen)} 点` : ''}>
                    {customer.health ? formatPoints(customer.health.frozen) : '—'}
                  </td>
                  <td className="cpu-table__reason">
                    {customer.health ? (
                      <>
                        <span className="cpu-table__reason-head">{customer.health.reason}</span>
                        <em>{customer.health.detail}</em>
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
