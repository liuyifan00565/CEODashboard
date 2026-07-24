// 更新时间: 2026-07-20 16:56:00 CST
// 更新内容: 经营总览侧栏隐藏全量用户管理入口，保留页面与数据能力。
// 更新时间: 2026-07-20 09:55:00 CST
// 更新内容: 解耦经营与算力快照，并保护历史月开户数不被迟到的最新算力响应覆盖。
// 更新时间: 2026-07-17 11:48:00 CST
// 更新内容: 首页与算力 mock 的报告月、默认累计范围统一截止北京时间 D-1，并兼容旧 todayOpeningCustomers 字段。
// 更新时间: 2026-07-16 17:15:00 CST
// 更新内容: 首页开户卡把今日开户改为昨日开户，匹配每日 0 点同步完整日数据的口径。
// 更新时间: 2026-07-16 10:28:55 CST
// 更新内容: 首页开户卡只使用接口明确的今日与本月开户数字段，避免被客户总数覆盖。
import { calculateRenewalOverview, getRenewalChannelBreakdown } from '../lib/renewal.js';
import { chinaReportingDateKey, reportingMonthToDateRange } from '../lib/reportingDate.js';

function currentMonthParts(date = new Date()) {
  const reportingDate = chinaReportingDateKey(date);
  const [year, month] = reportingDate.split('-').map(Number);
  const monthIndex = month - 1;
  const monthKey = String(month).padStart(2, '0');
  const lastDay = String(new Date(year, monthIndex + 1, 0).getDate()).padStart(2, '0');
  return { year, month, monthKey, lastDay, reportingDate };
}

function currentMonthLabel() {
  const { year, month } = currentMonthParts();
  return `${year}年${month}月`;
}

function currentMonthDateRange(date = new Date()) {
  return reportingMonthToDateRange(date);
}

export const META = {
  title: 'AI 客服销售经营驾驶舱',
  company: '成都福客人工智能',
  monthLabel: currentMonthLabel(),
  annualTarget: 5800, // 万元
  businessMonth: '',
  businessAsOfDate: '',
  latestAvailableMonth: '',
  previousAvailableMonth: '',
  isHistorical: false,
};

// ===== 核心 KPI（经营总览，单位：万元）=====
export const KPI = {
  monthRecovered: 486,     // 本月回款
  monthTarget: 580,        // 本月目标
  lastMonthRecovered: 432, // 上月回款
  yearRecovered: 3120,     // 年度累计回款
  yearTarget: 5800,        // 年度目标
  lastYearSameRecovered: 2760, // 去年同期（年度环比用）
  monthRefund: 0,          // 本月退款
  yearRefund: 0,           // 年度累计退款
  totalCost: 156,          // 总投入费用（运营+人力）
  operationsCost: 96,      // 渠道运营成本
  adCost: 96,              // 兼容旧字段，值等于 operationsCost
  laborCost: 60,           // 人力成本
  received: 486,           // 已回款
  receivable: 96,          // 应收/未回款
  // ROI = 回款 / 运营成本
};

export const KPI_DERIVED = {
  monthCompletion: +(KPI.monthRecovered / KPI.monthTarget * 100).toFixed(1), // 83.8
  monthGap: KPI.monthTarget - KPI.monthRecovered,                            // 94
  monthMoM: +((KPI.monthRecovered - KPI.lastMonthRecovered) / KPI.lastMonthRecovered * 100).toFixed(1), // +12.5
  yearCompletion: +(KPI.yearRecovered / KPI.yearTarget * 100).toFixed(1),    // 53.8
  yearGap: KPI.yearTarget - KPI.yearRecovered,                               // 2680
  yearYoY: +((KPI.yearRecovered - KPI.lastYearSameRecovered) / KPI.lastYearSameRecovered * 100).toFixed(1), // +13.0
  costRatio: +(KPI.totalCost / KPI.monthRecovered * 100).toFixed(1),         // 32.1 费比
  channelRoi: +(KPI.monthRecovered / KPI.totalCost).toFixed(2),              // 3.12 销售投入 ROI
  roi: +(KPI.monthRecovered / KPI.totalCost).toFixed(2),                     // 3.12 总成本 ROI
};

export const OPERATING_OVERVIEW_METRICS = {
  monthTimeProgress: 76.7,
  monthPaceDelta: 7.1,
  riskImpactGap: 36,
  annualTimeProgress: 50.0,
  annualPaceDelta: 3.8,
  annualRemainingRate: +(100 - KPI_DERIVED.yearCompletion).toFixed(1),
  remainingMonths: 6,
  remainingMonthlyRequired: Math.round(KPI_DERIVED.yearGap / 6),
};

// ===== 开户数趋势（经营总览，单位：户）=====
export const OPENING_ACCOUNT_METRICS = [
  { key: 'month-openings', title: '本月开户数', metric: 'monthOpenings', value: 126, unit: '户', delta: 8.2, compareLabel: '较上月', keywords: ['开户', '本月开户数'] },
  { key: 'yesterday-openings', title: '昨日开户数', metric: 'yesterdayOpenings', value: 9, unit: '户', delta: 12.5, compareLabel: '较前日', keywords: ['开户', '昨日开户数'] },
];

function syncOpeningMetricsFromComputeSnapshot(overview) {
  const monthValue = overview?.monthOpeningCustomers;
  const completedDayValue = overview?.yesterdayOpeningCustomers ?? overview?.todayOpeningCustomers;
  if (monthValue == null && completedDayValue == null) return;
  OPENING_ACCOUNT_METRICS.forEach((metric) => {
    if (metric.key === 'month-openings' && monthValue != null) metric.value = round0(monthValue);
    if (metric.key === 'yesterday-openings' && completedDayValue != null) metric.value = round0(completedDayValue);
  });
}

// ===== 销售明细（4 个，单位：万元）=====
// 线下分华南/华东战区；城市仅作背景。
export const CHANNELS = [
  { key: 'online',  name: '线上',     recovered: 210, target: 240, warn: false },
  { key: 'south',   name: '华南线下', recovered: 96,  target: 110, warn: false, zone: '华南战区', cities: ['广州', '普宁'] },
  { key: 'east',    name: '华东线下', recovered: 84,  target: 120, warn: true,  zone: '华东战区', cities: ['杭州', '武汉'] },
  { key: 'agent',   name: '代理',     recovered: 96,  target: 110, warn: false },
].map(c => ({ ...c, completion: +(c.recovered / c.target * 100).toFixed(1) }));

const CHANNEL_INVESTMENT_BY_KEY = {
  online: 48,
  south: 18,
  east: 20,
  agent: 10,
};

export const CHANNEL_ROI = CHANNELS.map((channel) => {
  const investment = CHANNEL_INVESTMENT_BY_KEY[channel.key] ?? 0;
  const roi = +(channel.recovered / investment).toFixed(2);
  return {
    key: channel.key,
    name: channel.name,
    recovered: channel.recovered,
    investment,
    roi,
    costRatio: +(investment / channel.recovered * 100).toFixed(1),
    warn: roi < 2,
    strong: roi >= 3,
  };
}).sort((a, b) => b.roi - a.roi);

// 历史兼容字段仍保留；费比展示统一使用 all-inclusive 费用。
const CHANNEL_LABOR_BY_KEY = {
  online: 24,
  south: 13,
  east: 13,
  agent: 10,
};

// 渠道费比：费用为各渠道 all-inclusive 成本，直接作为费比分母。
export const CHANNEL_EXPENSE_RATIO = CHANNELS.map((channel) => {
  const cost = (CHANNEL_INVESTMENT_BY_KEY[channel.key] ?? 0) + (CHANNEL_LABOR_BY_KEY[channel.key] ?? 0);
  const roi = cost ? +(channel.recovered / cost).toFixed(2) : 0;
  return {
    key: channel.key,
    name: channel.name,
    recovered: channel.recovered,
    adCost: cost,
    laborCost: 0,
    cost,
    costRatio: channel.recovered ? +(cost / channel.recovered * 100).toFixed(1) : 0,
    roi,
    basis: 'fee',
    warn: roi > 0 && roi < 2,
    strong: roi >= 3,
  };
});

export const CHANNEL_SOURCE_BREAKDOWN = [];
export const REVENUE_STRUCTURE = { month: [], year: [] };

export const SALES_GROUPS = [
  { key: 'online', name: '线上', salesKeys: ['online'] },
  { key: 'south', name: '线下华南', salesKeys: ['south'] },
  { key: 'east', name: '线下华东', salesKeys: ['east'] },
  { key: 'agent', name: '代理', salesKeys: ['agent'] },
];

export const SALES_MEMBER_ROWS = [
  { key: 'online-01', group: 'online', name: '王丽英', target: 30, recovered: 29 },
  { key: 'online-02', group: 'online', name: '李思雨', target: 28, recovered: 26 },
  { key: 'online-03', group: 'online', name: '周明轩', target: 26, recovered: 24 },
  { key: 'online-04', group: 'online', name: '陈嘉禾', target: 25, recovered: 23 },
  { key: 'online-05', group: 'online', name: '赵一诺', target: 24, recovered: 22 },
  { key: 'online-06', group: 'online', name: '刘子昂', target: 23, recovered: 20 },
  { key: 'online-07', group: 'online', name: '林沐阳', target: 22, recovered: 18 },
  { key: 'online-08', group: 'online', name: '许清源', target: 21, recovered: 17 },
  { key: 'online-09', group: 'online', name: '何佳宁', target: 20, recovered: 16 },
  { key: 'online-10', group: 'online', name: '唐亦然', target: 21, recovered: 15 },
  { key: 'south-01', group: 'south', name: '杨磊', target: 36, recovered: 32 },
  { key: 'south-02', group: 'south', name: '郭嘉琪', target: 32, recovered: 27 },
  { key: 'south-03', group: 'south', name: '宋子涵', target: 24, recovered: 20 },
  { key: 'south-04', group: 'south', name: '秦若曦', target: 18, recovered: 17 },
  { key: 'east-01', group: 'east', name: '马骏', target: 34, recovered: 26 },
  { key: 'east-02', group: 'east', name: '朱雨桐', target: 30, recovered: 22 },
  { key: 'east-03', group: 'east', name: '罗一航', target: 28, recovered: 20 },
  { key: 'east-04', group: 'east', name: '沈知夏', target: 28, recovered: 16 },
  { key: 'agent-01', group: 'agent', name: '南唐代理', target: 26, recovered: 25 },
  { key: 'agent-02', group: 'agent', name: '蜀都伙伴', target: 24, recovered: 22 },
  { key: 'agent-03', group: 'agent', name: '华中伙伴', target: 22, recovered: 19 },
  { key: 'agent-04', group: 'agent', name: '西南伙伴', target: 20, recovered: 16 },
  { key: 'agent-05', group: 'agent', name: '华东伙伴', target: 18, recovered: 14 },
];

function withCompletion(row) {
  return {
    ...row,
    completion: row.target ? +((row.recovered / row.target) * 100).toFixed(1) : 0,
  };
}

function sortByCompletionDesc(rows) {
  return [...rows].sort((a, b) => b.completion - a.completion);
}

export function getSalesCompletionRows() {
  return sortByCompletionDesc(SALES_GROUPS.map((group) => {
    const target = group.salesKeys.reduce((sum, key) => sum + (findChannel(key)?.target ?? 0), 0);
    const recovered = group.salesKeys.reduce((sum, key) => sum + (findChannel(key)?.recovered ?? 0), 0);
    return withCompletion({
      key: group.key,
      name: group.name,
      target,
      recovered,
      warn: target ? recovered / target < 0.8 : false,
    });
  }));
}

export function getChannelCompletionRows(period = 'month', channelKey = 'all') {
  const safePeriod = period === 'year' ? 'year' : 'month';
  const selectedChannel = findChannel(channelKey);
  const sourceGroups = selectedChannel
    ? SALES_GROUPS.filter((group) => group.salesKeys.includes(selectedChannel.key))
    : SALES_GROUPS;
  const monthRecoveredTotal = KPI.monthRecovered || 1;
  const monthTargetTotal = KPI.monthTarget || 1;

  const rows = sourceGroups.map((group) => {
    const monthRecovered = group.salesKeys.reduce((sum, key) => sum + (findChannel(key)?.recovered ?? 0), 0);
    const monthTarget = group.salesKeys.reduce((sum, key) => sum + (findChannel(key)?.target ?? 0), 0);
    const monthCompletion = monthTarget ? +((monthRecovered / monthTarget) * 100).toFixed(1) : 0;
    const hasYearRecovered = group.salesKeys.some((key) => findChannel(key)?.yearRecovered != null);
    const hasYearTarget = group.salesKeys.some((key) => findChannel(key)?.yearTarget != null);
    const yearRecovered = hasYearRecovered
      ? group.salesKeys.reduce((sum, key) => sum + (Number(findChannel(key)?.yearRecovered) || 0), 0)
      : Math.round(KPI.yearRecovered * (monthRecovered / monthRecoveredTotal));
    const yearTarget = hasYearTarget
      ? group.salesKeys.reduce((sum, key) => sum + (Number(findChannel(key)?.yearTarget) || 0), 0)
      : Math.round(KPI.yearTarget * (monthTarget / monthTargetTotal));
    const yearCompletion = yearTarget ? +((yearRecovered / yearTarget) * 100).toFixed(1) : 0;
    const monthGap = Math.max(0, monthTarget - monthRecovered);
    const yearGap = Math.max(0, yearTarget - yearRecovered);
    const recovered = safePeriod === 'year' ? yearRecovered : monthRecovered;
    const target = safePeriod === 'year' ? yearTarget : monthTarget;
    const warn = safePeriod === 'year' ? yearCompletion < 80 : monthCompletion < 80;

    return withCompletion({
      key: group.key,
      name: group.name,
      period: safePeriod,
      target,
      recovered,
      monthRecovered,
      monthTarget,
      monthCompletion,
      monthGap,
      yearRecovered,
      yearTarget,
      yearCompletion,
      yearGap,
      annualContribution: KPI.yearRecovered ? +((yearRecovered / KPI.yearRecovered) * 100).toFixed(1) : 0,
      status: warn ? '需关注' : '正常',
      warn,
    });
  });

  return sortByCompletionDesc(rows);
}

export function getOperatingOverviewMetrics() {
  return { ...OPERATING_OVERVIEW_METRICS };
}

export function getSalesMemberRows(groupKey = 'online', period = 'month') {
  const safePeriod = period === 'year' ? 'year' : 'month';
  return SALES_MEMBER_ROWS
    .filter((row) => row.group === groupKey)
    .map((row) => ({
      key: row.key,
      name: row.name,
      recovered: safePeriod === 'year' ? (row.yearRecovered ?? row.recovered) : (row.monthRecovered ?? row.recovered),
    }))
    .sort((a, b) => b.recovered - a.recovered);
}

function findChannel(channelKey) {
  return CHANNELS.find((channel) => channel.key === channelKey) ?? null;
}

function renewalRate(due, paid) {
  return due ? +((paid / due) * 100).toFixed(1) : 0;
}

export function getChannelRows(channelKey = 'all') {
  const channel = findChannel(channelKey);
  return channel ? [channel] : CHANNELS;
}

// ===== 产品版本（6 个，金额单位：万元）=====
export const VERSIONS = [
  { key: 'qihang', name: '启航版', price: 16800, units: 86, recovered: 144, mom: 8.2, currentRenewalDue: 156, currentRenewalPaid: 123 },
  { key: 'zhuoyue', name: '卓越版', price: 39800, units: 52, recovered: 207, mom: 15.4, currentRenewalDue: 232, currentRenewalPaid: 184 },
  { key: 'zhizun',  name: '至尊版', price: 99800, units: 14, recovered: 135, mom: -3.1, currentRenewalDue: 165, currentRenewalPaid: 130 },
  { key: 'custom', name: '定制版', price: 188000, units: 8, recovered: 150, mom: 11.6, currentRenewalDue: 72, currentRenewalPaid: 58 },
  { key: 'trial', name: '试用版', price: 0, units: 126, recovered: 18, mom: 26.4, currentRenewalDue: 18, currentRenewalPaid: 6 },
  { key: 'addon', name: '增购包', price: 6800, units: 64, recovered: 44, mom: 9.7, currentRenewalDue: 49, currentRenewalPaid: 42 },
].map((version) => ({
  ...version,
  currentRenewalRate: version.currentRenewalDue
    ? +(version.currentRenewalPaid / version.currentRenewalDue * 100).toFixed(1)
    : 0,
}));

export function combineVersionRows(rows) {
  const grouped = new Map();

  rows.forEach((row) => {
    const key = row.key;
    if (!key) return;
    const current = grouped.get(key) ?? {
      ...row,
      units: 0,
      recovered: 0,
      comparisonRecovered: 0,
      previousRecovered: 0,
      hasComparableRecovery: false,
      legacyMom: null,
      currentRenewalDue: 0,
      currentRenewalPaid: 0,
    };

    current.units += Number(row.units) || 0;
    current.recovered += Number(row.recovered) || 0;
    current.currentRenewalDue += Number(row.currentRenewalDue) || 0;
    current.currentRenewalPaid += Number(row.currentRenewalPaid) || 0;
    current.price = Number(row.price) || current.price || 0;
    if (Object.hasOwn(row, 'previousRecovered')) {
      current.hasComparableRecovery = true;
      current.comparisonRecovered += Number(row.comparisonRecovered ?? row.recovered) || 0;
      current.previousRecovered += Number(row.previousRecovered) || 0;
    } else if (row.mom != null && Number.isFinite(Number(row.mom))) {
      current.legacyMom = Number(row.mom);
    }
    grouped.set(key, current);
  });

  return [...grouped.values()].map((row) => {
    const result = {
      ...row,
      units: round0(row.units),
      recovered: round0(row.recovered),
      mom: row.hasComparableRecovery
        ? (row.previousRecovered
            ? +(((row.comparisonRecovered - row.previousRecovered) / row.previousRecovered) * 100).toFixed(1)
            : null)
        : (row.legacyMom ?? 0),
      currentRenewalDue: round0(row.currentRenewalDue),
      currentRenewalPaid: round0(row.currentRenewalPaid),
      currentRenewalRate: renewalRate(row.currentRenewalDue, row.currentRenewalPaid),
    };
    delete result.hasComparableRecovery;
    delete result.legacyMom;
    if (!row.hasComparableRecovery) {
      delete result.comparisonRecovered;
      delete result.previousRecovered;
    }
    return result;
  });
}

export function getVersionRows(channelKey = 'all') {
  const rows = channelKey === 'all'
    ? VERSIONS
    : VERSIONS.filter((version) => version.channelKey === channelKey || version.channel_key === channelKey);
  return combineVersionRows(rows);
}

function renewalPeriods(month) {
  const rate = month.due ? month.renewed / month.due : 0;
  const prevRate = month.prevDue ? month.prevRenewed / month.prevDue : 0;
  const yearDue = Math.round(month.due * 8.4);
  const yearPrevDue = Math.round(month.prevDue * 8.2);
  const dayDue = Math.max(1, Math.round(month.due / 6));
  const dayPrevDue = Math.max(1, Math.round(month.prevDue / 6));
  return {
    month,
    year: {
      due: yearDue,
      renewed: Math.round(yearDue * Math.min(rate + 0.025, 0.96)),
      revenue: Math.round(month.revenue * 8.1),
      prevDue: yearPrevDue,
      prevRenewed: Math.round(yearPrevDue * Math.max(prevRate - 0.01, 0)),
    },
    day: {
      due: dayDue,
      renewed: Math.round(dayDue * Math.max(rate - 0.045, 0)),
      revenue: Math.max(1, Math.round(month.revenue / 6)),
      prevDue: dayPrevDue,
      prevRenewed: Math.round(dayPrevDue * Math.max(prevRate - 0.03, 0)),
    },
  };
}

function renewalRow(channel, channelName, version, month) {
  return { channel, channelName, version, periods: renewalPeriods(month) };
}

// ===== 续费率（按销售明细 × 购买版本，金额单位：万元）=====
export const RENEWAL_ROWS = [
  renewalRow('online', '线上', 'qihang', { due: 38, renewed: 31, revenue: 52, prevDue: 36, prevRenewed: 29 }),
  renewalRow('online', '线上', 'zhuoyue', { due: 22, renewed: 18, revenue: 72, prevDue: 20, prevRenewed: 15 }),
  renewalRow('online', '线上', 'zhizun', { due: 6, renewed: 4, revenue: 40, prevDue: 7, prevRenewed: 5 }),
  renewalRow('south', '华南线下', 'qihang', { due: 19, renewed: 15, revenue: 25, prevDue: 18, prevRenewed: 13 }),
  renewalRow('south', '华南线下', 'zhuoyue', { due: 14, renewed: 11, revenue: 44, prevDue: 13, prevRenewed: 9 }),
  renewalRow('south', '华南线下', 'zhizun', { due: 4, renewed: 3, revenue: 30, prevDue: 4, prevRenewed: 3 }),
  renewalRow('east', '华东线下', 'qihang', { due: 21, renewed: 13, revenue: 22, prevDue: 20, prevRenewed: 15 }),
  renewalRow('east', '华东线下', 'zhuoyue', { due: 12, renewed: 7, revenue: 28, prevDue: 12, prevRenewed: 9 }),
  renewalRow('east', '华东线下', 'zhizun', { due: 3, renewed: 2, revenue: 20, prevDue: 3, prevRenewed: 2 }),
  renewalRow('agent', '代理', 'qihang', { due: 18, renewed: 14, revenue: 24, prevDue: 18, prevRenewed: 12 }),
  renewalRow('agent', '代理', 'zhuoyue', { due: 13, renewed: 10, revenue: 40, prevDue: 12, prevRenewed: 8 }),
  renewalRow('agent', '代理', 'zhizun', { due: 5, renewed: 4, revenue: 40, prevDue: 5, prevRenewed: 3 }),
];

export const RENEWAL_OVERVIEW = calculateRenewalOverview(RENEWAL_ROWS, { version: 'all', period: 'month' });

export function getRenewalModalData(version = 'all', period = 'month', channel = 'all') {
  return {
    overview: calculateRenewalOverview(RENEWAL_ROWS, { version, period, channel }),
    breakdown: getRenewalChannelBreakdown(RENEWAL_ROWS, { version, period, channel }),
  };
}

// ===== 月度经营趋势（近 6 个月，单位：万元）=====
export const MONTHLY_TREND = [
  { month: '1月', target: 480, recovered: 372 },
  { month: '2月', target: 480, recovered: 410 },
  { month: '3月', target: 520, recovered: 455 },
  { month: '4月', target: 540, recovered: 498 },
  { month: '5月', target: 560, recovered: 432 },
  { month: '6月', target: 580, recovered: 486 },
].map(m => ({ ...m, completion: +(m.recovered / m.target * 100).toFixed(1) }));

// 本月每日回款占位数据，粗略汇总接近 KPI.monthRecovered；biz_target_monthly 无日粒度目标，
// 日视图只展示实际回款，不构造目标/完成率。
const DAILY_REVENUE_VALUE_TEMPLATE = [
  14, 15, 17, 13, 18, 16, 15, 19, 14, 17, 16, 15, 18, 17, 14,
  16, 19, 15, 17, 16, 14, 18, 16, 15, 17, 19, 14, 16, 18, 17, 15,
];
export const DAILY_REVENUE_TREND = (() => {
  const { year, monthKey, lastDay } = currentMonthParts();
  return Array.from({ length: Number(lastDay) }, (_, index) => {
    const dayNum = String(index + 1).padStart(2, '0');
    return {
      day: `${monthKey}-${dayNum}`,
      date: `${year}-${monthKey}-${dayNum}`,
      recovered: DAILY_REVENUE_VALUE_TEMPLATE[index % DAILY_REVENUE_VALUE_TEMPLATE.length],
    };
  });
})();

// ===== 年度经营趋势（近 4 年，单位：万元）=====
// 前 3 年为演示占位值，当前年直接复用 KPI.yearTarget/yearRecovered 保持口径一致；
// 真实数据来自 fact_revenue_daily 按年聚合，数据库积累不足 4 年时接口侧只返回已有年份。
export const YEARLY_TREND = [
  { year: '2023', target: 4200, recovered: 3550 },
  { year: '2024', target: 4800, recovered: 4120 },
  { year: '2025', target: 5300, recovered: 4680 },
  { year: '2026', target: KPI.yearTarget, recovered: KPI.yearRecovered },
].map(y => ({ ...y, completion: y.target ? +(y.recovered / y.target * 100).toFixed(1) : 0 }));

export const COST_TREND = [
  { yearMonth: '2026-01', label: '1月', channels: { online: 38, south: 14, east: 16, agent: 8 }, laborCost: 50 },
  { yearMonth: '2026-02', label: '2月', channels: { online: 40, south: 15, east: 17, agent: 9 }, laborCost: 52 },
  { yearMonth: '2026-03', label: '3月', channels: { online: 42, south: 16, east: 18, agent: 10 }, laborCost: 54 },
  { yearMonth: '2026-04', label: '4月', channels: { online: 45, south: 17, east: 19, agent: 10 }, laborCost: 56 },
  { yearMonth: '2026-05', label: '5月', channels: { online: 50, south: 18, east: 20, agent: 10 }, laborCost: 58 },
  { yearMonth: '2026-06', label: '6月', channels: CHANNEL_INVESTMENT_BY_KEY, laborCost: KPI.laborCost },
].map((row) => {
  const operationsCost = Object.values(row.channels).reduce((sum, value) => sum + Number(value || 0), 0);
  return {
    ...row,
    operationsCost,
    adCost: operationsCost,
    laborCost: Number(row.laborCost) || 0,
    totalCost: operationsCost + (Number(row.laborCost) || 0),
  };
});

let LIVE_REVENUE_DETAIL_ROWS = [];
let LIVE_REVENUE_ORDER_ROWS = [];
let LIVE_OPENING_DETAIL_ROWS = [];
let LIVE_VERSION_DETAIL_ROWS = [];

// ===== 算力用量分析（参考原算力看板，算力单位为点，趋势单位为万点）=====
export const COMPUTE_OVERVIEW = {
  totalCapacity: 2650773741,
  addedCapacity: 449249887,
  consumedCapacity: 139751667,
  customerCount: 5558,
  customerUsage: 34186157,
  customerBalance: 2650773741,
  newCustomers: 52,
  newStores: 1174,
  monthOpeningCustomers: null,
  yesterdayOpeningCustomers: null,
  todayOpeningCustomers: null,
  averageReplyRate: 70,
  totalCustomers: 4905,
};

const COMPUTE_DAYS = Array.from({ length: 29 }, (_, index) => `06-${String(index + 2).padStart(2, '0')}`);
const COMPUTE_USAGE = [468, 462, 459, 442, 435, 444, 452, 438, 458, 453, 429, 423, 456, 486, 492, 487, 504, 423, 441, 468, 482, 477, 471, 455, 466, 486, 496, 512, 536];
const COMPUTE_ADD_ON = [16, 14, 13, 11, 10, 12, 11, 9, 14, 12, 10, 8, 12, 18, 16, 15, 17, 8, 10, 13, 14, 13, 12, 10, 12, 14, 15, 16, 18];
const COMPUTE_CAPACITY = [2360, 2380, 2376, 2382, 2392, 2388, 2394, 2401, 2410, 2408, 2417, 2440, 2438, 2434, 2441, 2480, 2501, 2512, 2510, 2515, 2512, 2522, 2534, 2540, 2552, 2570, 2582, 2578, 2600];
const COMPUTE_DEFAULT_RANGE = currentMonthDateRange();
const COMPUTE_YEAR = String(currentMonthParts().year);
let COMPUTE_USAGE_TREND_IS_EXTERNAL = false;
let COMPUTE_SNAPSHOT_IS_EXTERNAL = false;
let COMPUTE_ACTIVE_DEFAULT_RANGE = [...COMPUTE_DEFAULT_RANGE];

export const COMPUTE_USAGE_TREND = COMPUTE_DAYS.map((day, index) => ({
  day,
  usage: COMPUTE_USAGE[index],
  addOn: COMPUTE_ADD_ON[index],
  capacity: COMPUTE_CAPACITY[index],
}));
const COMPUTE_USAGE_TREND_BY_DATE = new Map(COMPUTE_USAGE_TREND.map((row) => [computeTrendDateKey(row.day), row]));

export const COMPUTE_VERSION_CONSUMPTION = [
  { name: '试用版', value: 2, color: '#94A3B8' },
  { name: '企业版', value: 3, color: '#C9822E' },
  { name: '旗舰版', value: 5, color: '#E0A45C' },
  { name: '免费版', value: 3, color: '#9B7BFF' },
  { name: '卓越版', value: 37, color: '#8A63F5' },
  { name: '创世版', value: 28, color: '#2E9BDE' },
  { name: '至尊版ultra', value: 1, color: '#C93FA5' },
  { name: '启航版', value: 31, color: '#3B82F6' },
];

export const COMPUTE_USAGE_DISTRIBUTION = [
  { name: '算力用量=0', value: 75, color: '#94A3B8' },
  { name: '0<算力用量<=100', value: 3, color: '#C9822E' },
  { name: '100<算力用量<=1000', value: 5, color: '#3B82F6' },
  { name: '1000<算力用量<=5000', value: 7, color: '#C93FA5' },
  { name: '5000<算力用量<=10000', value: 5, color: '#2E9BDE' },
  { name: '算力用量>10000', value: 10, color: '#8A63F5' },
];

export const COMPUTE_CUSTOMER_ROWS = [
  { phone: '150****1491', owner: '一本官方旗舰店-开心图书-周维', accountType: '至尊版pro', salesOwner: '雪姐', successOwner: '龙涛', usage: 2010190, balance: 7783896, averageReplyRate: 81 },
  { phone: '187****8478', owner: 'XNDSFK-主账号', accountType: '定制尊享版', salesOwner: '雪姐虾米', successOwner: '小管家灵灵', usage: 656964, balance: 64577177, averageReplyRate: 61 },
  { phone: '158****7950', owner: '春雨牧童旗舰店-斗半匠', accountType: '至尊版', salesOwner: '雪姐', successOwner: '小管家昭昭', usage: 589933, balance: 1108058, averageReplyRate: 86 },
  { phone: '188****0298', owner: '上海弘智科技发展有限公司-孟秀英', accountType: '至尊版pro', salesOwner: '李莉', successOwner: '小管家灵灵', usage: 556213, balance: 8224138, averageReplyRate: 56 },
  { phone: '137****5114', owner: '美的总部', accountType: '定制尊享版', salesOwner: '黄俊伟', successOwner: '陈敬丰', usage: 491937, balance: 36143629, averageReplyRate: 63 },
  { phone: '173****3531', owner: '宁波塔塔-波咯咯母婴旗舰店-方奕敏', accountType: '至尊版', salesOwner: '李莉', successOwner: '小管家昭昭', usage: 480535, balance: 4291374, averageReplyRate: 54 },
  { phone: '189****4175', owner: '玺承福客ai-李浩创世版对接群', accountType: '至尊版pro', salesOwner: '糖宝', successOwner: '小管家灵灵', usage: 417875, balance: 5738763, averageReplyRate: 74 },
  { phone: '153****5080', owner: 'kocotree旗舰店-章珍珍-kk', accountType: '至尊版pro', salesOwner: '雪姐', successOwner: '小管家灵灵', usage: 412499, balance: 10188917, averageReplyRate: 82 },
  { phone: '139****5342', owner: '猫人家纺旗舰店', accountType: '至尊版', salesOwner: '李莉', successOwner: '陈映全', usage: 396419, balance: 790946, averageReplyRate: 80 },
  { phone: '187****6226', owner: '多方达-叶旭挺', accountType: '至尊版pro', salesOwner: '雪姐', successOwner: '小管家灵灵', usage: 389098, balance: 2552717, averageReplyRate: 75 },
];

export const COMPUTE_RESOURCE_HEALTH = [
  { key: 'reply', name: '自动回复', usage: 57.4, trend: '+6.8%', state: '高频稳定', tone: 'good', color: '#8A63F5' },
  { key: 'sync', name: '商品同步', usage: 18.9, trend: '+2.1%', state: '增长可控', tone: 'neutral', color: '#2E9BDE' },
  { key: 'smart-eye', name: '会眼智宝', usage: 10.8, trend: '+1.6%', state: '稳态调用', tone: 'neutral', color: '#5B62F0' },
  { key: 'vision', name: '视频识别', usage: 9.6, trend: '-1.4%', state: '低峰运行', tone: 'neutral', color: '#C93FA5' },
  { key: 'guard', name: '后置回复拦截', usage: 6.8, trend: '+0.9%', state: '需关注', tone: 'warn', color: '#D6536E' },
  { key: 'dialog-test', name: '对话测试', usage: 5.2, trend: '+0.4%', state: '轻量验证', tone: 'neutral', color: '#C9822E' },
];

export function getComputeOverview() {
  return COMPUTE_OVERVIEW;
}

function computeTrendDateKey(day) {
  return `${COMPUTE_YEAR}-${day}`;
}

function parseDateKey(key) {
  const [year, month, day] = String(key).split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatComputeDayLabel(dateKey) {
  return dateKey.startsWith(`${COMPUTE_YEAR}-`) ? dateKey.slice(5) : dateKey;
}

function normalizeComputeDateKey(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }

  if (typeof value === 'string') {
    const matched = value.match(/\d{4}-\d{2}-\d{2}/);
    if (matched) return matched[0];
  }

  return null;
}

function normalizeComputeDateRange(dateRange) {
  const keys = (Array.isArray(dateRange) ? dateRange : [])
    .map(normalizeComputeDateKey)
    .filter(Boolean)
    .sort();

  if (!keys.length) return [...COMPUTE_ACTIVE_DEFAULT_RANGE];
  if (keys.length === 1) return [keys[0], keys[0]];
  return [keys[0], keys.at(-1)];
}

function makeComputeDayPoint(dateKey) {
  const existing = COMPUTE_USAGE_TREND_BY_DATE.get(dateKey);
  if (existing) {
    return {
      ...existing,
      day: formatComputeDayLabel(dateKey),
      range: dateKey,
    };
  }

  return null;
}

function getComputeDayRows(dateRange) {
  if (COMPUTE_USAGE_TREND_IS_EXTERNAL) return getExternalComputeDayRows(dateRange);

  const [start, end] = normalizeComputeDateRange(dateRange);
  const rows = [];
  for (let current = parseDateKey(end); formatDateKey(current) >= start; current = addDays(current, -1)) {
    const row = makeComputeDayPoint(formatDateKey(current));
    if (row) rows.push(row);
  }

  return rows;
}

function getComputeMonthRows(dateRange) {
  return getExternalComputePeriodRows(dateRange, 'month');
}

function getComputeYearRows(dateRange) {
  return getExternalComputePeriodRows(dateRange, 'year');
}

function getExternalComputeDayRows(dateRange) {
  const [start, end] = normalizeComputeDateRange(dateRange);
  const rows = [];
  for (let current = parseDateKey(end); formatDateKey(current) >= start; current = addDays(current, -1)) {
    const row = makeComputeDayPoint(formatDateKey(current));
    if (row) rows.push(row);
  }

  return rows;
}

function getExternalComputePeriodRows(dateRange, period) {
  const rows = getExternalComputeDayRows(dateRange);
  const grouped = new Map();

  rows.forEach((row) => {
    const range = period === 'year' ? String(row.range).slice(0, 4) : String(row.range).slice(0, 7);
    const current = grouped.get(range) ?? {
      day: period === 'year' ? `${range}年` : range.replace('-', '.'),
      range,
      usage: 0,
      addOn: 0,
      capacity: 0,
    };
    current.usage += Number(row.usage) || 0;
    current.addOn += Number(row.addOn) || 0;
    if (!current.capacity) current.capacity = Number(row.capacity) || 0;
    grouped.set(range, current);
  });

  return [...grouped.values()];
}

export function getComputeUsageTrend(request = '30d') {
  if (request && typeof request === 'object') {
    if (request.dim === 'year') return getComputeYearRows(request.dateRange);
    if (request.dim === 'day') return getComputeDayRows(request.dateRange);
    return getComputeMonthRows(request.dateRange);
  }

  if (request === '7d') return COMPUTE_USAGE_TREND.slice(-7);
  if (request === 'half-year') return getExternalComputePeriodRows(COMPUTE_ACTIVE_DEFAULT_RANGE, 'month');
  return COMPUTE_USAGE_TREND;
}

export function getComputeVersionConsumption() {
  return COMPUTE_VERSION_CONSUMPTION;
}

export function getComputeUsageDistribution() {
  return COMPUTE_USAGE_DISTRIBUTION;
}

export function getComputeCustomerRows() {
  return [...COMPUTE_CUSTOMER_ROWS].sort((a, b) => b.usage - a.usage);
}

let COMPUTE_CUSTOMER_INDEX = new Map(COMPUTE_CUSTOMER_ROWS.map((row, index) => [row.phone, index]));

function reindexComputeCustomerRows() {
  COMPUTE_CUSTOMER_INDEX = new Map(COMPUTE_CUSTOMER_ROWS.map((row, index) => [row.phone, index]));
}

export function getComputeResourceHealth() {
  return COMPUTE_RESOURCE_HEALTH.filter((row) => row.usage > 0);
}

function normalizeSalesKeys(salesKeys) {
  const salesKeySet = new Set(CHANNELS.map((channel) => channel.key));
  const selected = Array.isArray(salesKeys)
    ? salesKeys.filter((key) => salesKeySet.has(key))
    : [];
  return selected.length ? selected : CHANNELS.map((channel) => channel.key);
}

function rowMatchesSales(row, safeKeys) {
  const channelKey = row.channelKey || row.channel_key || '';
  if (!channelKey) return safeKeys.length === CHANNELS.length;
  return safeKeys.includes(channelKey);
}

function seriesKey(row, dim) {
  if (dim === 'year') return String(row.year || row.yearMonth?.slice(0, 4) || row.date?.slice(0, 4) || '');
  if (dim === 'day') return String(row.date || '');
  return String(row.yearMonth || row.date?.slice(0, 7) || '');
}

function seriesLabel(key, dim) {
  if (!key) return '';
  if (dim === 'year') return key;
  if (dim === 'day') return key;
  const month = Number(String(key).slice(5, 7));
  return month ? `${month}月` : key;
}

function seriesSortValue(key, dim) {
  if (dim === 'year') return Number(key) || 0;
  return Number(String(key).replaceAll('-', '')) || 0;
}

function withPreviousValues(points) {
  return points.map((point, index, list) => ({
    ...point,
    prev: index === 0 ? 0 : list[index - 1].value,
  }));
}

function aggregateDetailSeries(rows, { salesKeys, dim = 'month', valueField = 'value', filter = null } = {}) {
  const safeKeys = normalizeSalesKeys(salesKeys);
  const grouped = new Map();

  (rows ?? []).forEach((row) => {
    if (!rowMatchesSales(row, safeKeys)) return;
    if (filter && !filter(row)) return;
    const key = seriesKey(row, dim);
    if (!key) return;
    grouped.set(key, (grouped.get(key) ?? 0) + Number(row[valueField] ?? 0));
  });

  return withPreviousValues([...grouped.entries()]
    .sort(([a], [b]) => seriesSortValue(a, dim) - seriesSortValue(b, dim))
    .map(([key, value]) => ({
      periodKey: key,
      label: seriesLabel(key, dim),
      value: round1(value),
    })));
}

export function getRevenueOrderRows({
  salesKeys,
  dim = 'month',
  selectedLabel = '',
  selectedPeriodKey = '',
  limit = 500,
} = {}) {
  const safeKeys = normalizeSalesKeys(salesKeys);
  const selectedKey = (() => {
    if (selectedPeriodKey) return String(selectedPeriodKey);
    if (!selectedLabel) return '';
    if (dim === 'year') return String(selectedLabel).match(/^\d{4}/)?.[0] ?? String(selectedLabel);
    if (dim === 'day') return String(selectedLabel).replace(/[年月]/g, '-').replace(/日$/, '');
    const year = String(META.monthLabel || '').match(/^\d{4}/)?.[0] ?? String(new Date().getFullYear());
    const month = String(selectedLabel).match(/^(\d+)月$/)?.[1];
    return month ? `${year}-${String(Number(month)).padStart(2, '0')}` : String(selectedLabel);
  })();

  return (LIVE_REVENUE_ORDER_ROWS ?? [])
    .filter((row) => rowMatchesSales(row, safeKeys))
    .filter((row) => !selectedKey || seriesKey(row, dim) === selectedKey)
    .slice()
    .sort((a, b) => seriesSortValue(b.date || b.yearMonth || b.year, 'day') - seriesSortValue(a.date || a.yearMonth || a.year, 'day'))
    .slice(0, limit);
}

function costTrendValue(row, salesKeys) {
  const safeKeys = normalizeSalesKeys(salesKeys);
  const costChannelKeys = Object.keys(row.channels ?? {});
  const isAllCostChannels = costChannelKeys.length > 0
    ? costChannelKeys.every((key) => safeKeys.includes(key))
    : safeKeys.length === CHANNELS.length;
  if (isAllCostChannels) return Number(row.totalCost) || 0;
  return safeKeys.reduce((sum, key) => sum + (Number(row.channels?.[key]) || 0), 0);
}

function getCostSeries({ salesKeys, dim = 'month' } = {}) {
  const monthSeries = COST_TREND.map((row) => ({
    label: row.label,
    value: costTrendValue(row, salesKeys),
  })).map((point, index, list) => ({
    ...point,
    prev: index === 0 ? Math.round(point.value * 0.9) : list[index - 1].value,
  }));

  if (dim === 'year') {
    const value = monthSeries.reduce((sum, point) => sum + Number(point.value || 0), 0);
    const year = String(META.monthLabel || '').match(/^\d{4}/)?.[0] ?? String(new Date().getFullYear());
    return value ? [{ label: year, value, prev: 0 }] : [];
  }

  return dim === 'month' ? monthSeries : [];
}

function getKpiDetailSeries({ metric, salesKeys, orderType = 'all', dim = 'month' }) {
  if (metric === 'cost') {
    return getCostSeries({ salesKeys, dim });
  }

  if (metric === 'monthOpenings' || metric === 'yesterdayOpenings') {
    return aggregateDetailSeries(LIVE_OPENING_DETAIL_ROWS, { salesKeys, dim, valueField: 'value' });
  }

  return aggregateDetailSeries(LIVE_REVENUE_DETAIL_ROWS, {
    salesKeys,
    dim,
    valueField: 'value',
    filter: (row) => !orderType || orderType === 'all' || row.orderType === orderType,
  });
}

export function getChannelTrend(channelKey = 'all') {
  if (channelKey === 'all') return MONTHLY_TREND;

  const channel = findChannel(channelKey);
  if (!channel) return [];

  const latestMonthLabel = String(META.monthLabel || '').replace(/^\d{4}年/, '');
  const recoveredSeries = getKpiDetailSeries({ metric: 'recovered', salesKeys: [channelKey], dim: 'month' });
  return recoveredSeries.map((point) => {
    const target = point.label === latestMonthLabel ? round0(channel.target) : 0;
    const recovered = round0(point.value);
    return {
      month: point.label,
      recovered,
      target,
      completion: target ? round1((recovered / target) * 100) : 0,
    };
  });
}

export function getDailyRevenueTrend() {
  return DAILY_REVENUE_TREND;
}

export function getYearlyTrend() {
  return YEARLY_TREND;
}

// 总成本 ROI 小卡：环比读取 COST_TREND 上一条（上月）总成本 + KPI.lastMonthRecovered。
export function getAdRoiMetric() {
  const previousRow = COST_TREND.length > 1 ? COST_TREND[COST_TREND.length - 2] : null;
  const previousTotalCost = Number(previousRow?.totalCost) || 0;
  const previousRoi = previousTotalCost ? KPI.lastMonthRecovered / previousTotalCost : 0;
  const roi = KPI_DERIVED.roi;
  const delta = previousRoi ? +(((roi - previousRoi) / previousRoi) * 100).toFixed(1) : 0;

  return {
    key: 'ad-roi',
    title: '总成本ROI',
    value: roi,
    unit: '',
    delta,
    compareLabel: '较上月',
    keywords: ['总成本ROI', 'ROI', '投入产出比', '总成本'],
  };
}

export function getAnnualRhythmPoints() {
  const firstMonth = MONTHLY_TREND[0];
  const rawCurrent = MONTHLY_TREND.reduce((sum, row) => sum + row.recovered, 0);
  const scale = rawCurrent ? KPI.yearRecovered / rawCurrent : 1;

  return [
    { label: firstMonth?.month ?? '1月', value: Math.round((firstMonth?.recovered ?? 0) * scale), tone: 'actual' },
    { label: META.monthLabel.replace(/^\d{4}年/, ''), value: KPI.yearRecovered, tone: 'current' },
    { label: '12月目标', value: KPI.yearTarget, tone: 'target' },
  ];
}

export function getVersionDetailSeries({ salesKeys, mode = 'amount', dim = 'month', versionKey = '' } = {}) {
  const valueField = mode === 'count' ? 'units' : 'recovered';
  return aggregateDetailSeries(LIVE_VERSION_DETAIL_ROWS, {
    salesKeys,
    dim,
    valueField,
    filter: (row) => !versionKey || row.versionKey === versionKey || row.version_key === versionKey,
  });
}

// ===== KPI 二级卡片：按真实数据库明细聚合销售维度、订单类型和年/月/日柱状数据。=====
// 兼容旧签名 getKpiSeries(metric, channel, dim)，新签名 getKpiSeries(metric, { salesKeys, orderType, dim })。
// 返回 {label, value, prev}[]，prev 用于环比。
export function getKpiSeries(metric, channelOrOptions = 'all', dim = 'month') {
  if (channelOrOptions && typeof channelOrOptions === 'object' && !Array.isArray(channelOrOptions)) {
    return getKpiDetailSeries({
      metric,
      salesKeys: channelOrOptions.salesKeys,
      orderType: channelOrOptions.orderType ?? 'all',
      dim: channelOrOptions.dim ?? dim,
    });
  }

  const channel = channelOrOptions;
  return getKpiDetailSeries({
    metric,
    salesKeys: channel === 'all' ? undefined : [channel],
    dim,
  });
}

// KPI 卡片元信息（用于二级卡片标题/单位）
export const KPI_CARDS = [
  { key: 'month',  title: '本月回款', metric: 'recovered', unit: '万', value: KPI.monthRecovered, sub: `本月目标 ${KPI.monthTarget} 万`, progress: KPI_DERIVED.monthCompletion, progressLabel: '本月目标完成率', gap: KPI_DERIVED.monthGap, delta: KPI_DERIVED.monthMoM, keywords: ['本月回款', '回款', '退款', '目标', '完成率', '缺口'] },
  { key: 'year',   title: '年度累计回款', metric: 'recovered', unit: '万', value: KPI.yearRecovered, sub: `年度目标 ${KPI.yearTarget} 万`, progress: KPI_DERIVED.yearCompletion, progressLabel: '年度目标完成率', gap: KPI_DERIVED.yearGap, delta: KPI_DERIVED.yearYoY, keywords: ['年度累计', '年度回款', '回款', '退款', '年度', '年目标', '缺口'] },
  { key: 'cost',   title: '费用 · 费比', metric: 'cost', unit: '万', value: KPI.totalCost, sub: `费用 ${KPI.totalCost} 万 · 费比 ${KPI_DERIVED.costRatio}%`, gap: null, delta: null, keywords: ['投入', '成本', '费用', '费比'] },
  { key: 'renewal', title: '续费率', metric: 'renewalRate', unit: '%', decimals: 1, value: RENEWAL_OVERVIEW.rate, sub: `到期 ${RENEWAL_OVERVIEW.due} 单 · 已续 ${RENEWAL_OVERVIEW.renewed} 单 · 续费 ${RENEWAL_OVERVIEW.revenue} 万`, progress: RENEWAL_OVERVIEW.rate, progressLabel: '当期续费率', gap: null, delta: RENEWAL_OVERVIEW.delta, keywords: ['续费率', '续费', '复购', '版本', '销售'] },
];

export const DELIVERY_TARGET_COUNT = 15;

const DELIVERY_ENGINEERS = [
  { key: 'delivery-01', name: '廖玉琼', orders: 18, prices: [9.98, 9.98, 3.98, 3.98, 1.68, 1.68, 3.98, 9.98, 3.98, 1.68, 3.98, 9.98, 1.68, 3.98, 1.68, 3.98, 9.98, 1.68] },
  { key: 'delivery-02', name: '张若溪', orders: 16, prices: [9.98, 3.98, 3.98, 1.68, 1.68, 3.98, 3.98, 9.98, 1.68, 3.98, 1.68, 3.98, 9.98, 3.98, 1.68, 3.98] },
  { key: 'delivery-03', name: '何书言', orders: 15, prices: [3.98, 3.98, 1.68, 1.68, 3.98, 3.98, 1.68, 3.98, 9.98, 1.68, 3.98, 1.68, 3.98, 3.98, 1.68] },
  { key: 'delivery-04', name: '苏明远', orders: 13, prices: [3.98, 1.68, 1.68, 3.98, 3.98, 1.68, 3.98, 1.68, 3.98, 1.68, 3.98, 1.68, 3.98] },
  { key: 'delivery-05', name: '周雨晴', orders: 11, prices: [1.68, 1.68, 3.98, 1.68, 3.98, 1.68, 1.68, 3.98, 1.68, 3.98, 1.68] },
];

let LIVE_DELIVERY_ROWS = null;

function roundMoney(value) {
  return Math.round(value * 10) / 10;
}

export function getDeliveryRows() {
  if (Array.isArray(LIVE_DELIVERY_ROWS)) {
    return [...LIVE_DELIVERY_ROWS].sort((a, b) => {
      const targetOrder = Number(b.targetConfigured ?? (Number(b.targetCount) > 0)) - Number(a.targetConfigured ?? (Number(a.targetCount) > 0));
      if (targetOrder) return targetOrder;
      const completionOrder = Number(b.completion || 0) - Number(a.completion || 0);
      if (completionOrder) return completionOrder;
      return Number(b.deliveredCount || 0) - Number(a.deliveredCount || 0);
    });
  }

  return DELIVERY_ENGINEERS.map((row) => {
    const valuePerPerson = roundMoney(row.prices.reduce((sum, price) => sum + price, 0));
    const averageOrderPrice = roundMoney(valuePerPerson / row.orders);
    const completion = +((row.orders / DELIVERY_TARGET_COUNT) * 100).toFixed(1);
    return {
      key: row.key,
      name: row.name,
      deliveredCount: row.orders,
      targetCount: DELIVERY_TARGET_COUNT,
      targetConfigured: true,
      averageOrderPrice,
      valuePerPerson,
      completion,
      warn: completion < 80,
    };
  }).sort((a, b) => b.completion - a.completion);
}

export function getLiveDeliveryRows() {
  if (!Array.isArray(LIVE_DELIVERY_ROWS)) return [];
  return getDeliveryRows();
}

export function getDeliverySummary() {
  const rows = getDeliveryRows();
  const people = rows.length;
  const totalCount = rows.reduce((sum, row) => sum + row.deliveredCount, 0);
  const totalValue = rows.reduce((sum, row) => sum + row.valuePerPerson, 0);
  const configuredTargetRows = rows.filter((row) => Number(row.targetCount) > 0);
  const totalTargetCount = configuredTargetRows.reduce((sum, row) => sum + Number(row.targetCount || 0), 0);
  const averageTargetPerPerson = configuredTargetRows.length ? roundMoney(totalTargetCount / configuredTargetRows.length) : 0;
  return {
    people,
    targetCount: averageTargetPerPerson,
    totalTargetCount,
    configuredTargetPeople: configuredTargetRows.length,
    allTargetsConfigured: people > 0 && configuredTargetRows.length === people,
    totalCount,
    totalValue: roundMoney(totalValue),
    averageCountPerPerson: people ? roundMoney(totalCount / people) : 0,
    averageValuePerPerson: people ? roundMoney(totalValue / people) : 0,
  };
}

function splitStageSource(total, directRatio = 0.48, channelRatio = 0.34) {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0));
  const direct = Math.round(safeTotal * directRatio);
  const channel = Math.round(safeTotal * channelRatio);
  return {
    direct,
    channel,
    agent: Math.max(0, safeTotal - direct - channel),
  };
}

export function getDeliveryCollaborationSummary() {
  const rows = getDeliveryRows();
  const summary = getDeliverySummary();
  const totalCount = Math.max(1, Number(summary.totalCount) || 0);
  const totalValue = Math.max(1, Number(summary.totalValue) || 0);
  const formalCount = summary.totalCount || rows.reduce((sum, row) => sum + Number(row.deliveredCount || 0), 0);
  const trialCount = Math.max(6, Math.round(formalCount * 0.32));
  const riskCount = rows.filter((row) => row.warn).length + 2;
  const closedCount = Math.max(0, formalCount - riskCount);
  const pendingOrderCount = Math.max(1, Math.round(totalCount * 0.08));
  const activeOrderCount = Math.max(1, Math.round(totalCount * 0.28));
  const overdueOrderCount = Math.max(1, Math.round(activeOrderCount * 0.18));
  const highRiskOrderCount = Math.max(1, Math.round(riskCount * 0.65));
  const rdOrderCount = Math.max(1, Math.round(riskCount * 0.35));

  return {
    deliverySummary: {
      people: summary.people,
      averageCountPerPerson: summary.averageCountPerPerson,
      averageValuePerPerson: summary.averageValuePerPerson,
    },
    flowStages: [
      { key: 'trial', name: '售前试用', count: trialCount, ...splitStageSource(trialCount, 0.5, 0.32), note: '试用客户池' },
      { key: 'formal', name: '正式交付', count: formalCount, ...splitStageSource(formalCount), note: '合同回款后进入' },
      { key: 'risk', name: '问题处理中', count: riskCount, ...splitStageSource(riskCount, 0.35, 0.4), note: '问题登记与预警' },
      { key: 'closed', name: '已完成交付', count: closedCount, ...splitStageSource(closedCount, 0.5, 0.3), note: '交付完成归档' },
    ],
    engineerStats: rows.map((row) => ({
      key: row.key,
      name: row.name,
      deliveredCount: row.deliveredCount,
      contractShare: roundMoney((Number(row.valuePerPerson || 0) / totalValue) * 100),
    })),
    workOrders: [
      { key: 'pending', label: '待指派', value: pendingOrderCount, tone: 'warn' },
      { key: 'overdue', label: '超时未处理', value: overdueOrderCount, tone: 'risk' },
      { key: 'highRisk', label: '高风险待推进', value: highRiskOrderCount, tone: 'risk' },
      { key: 'rd', label: '待产研协同', value: rdOrderCount, tone: 'neutral' },
    ],
    responsibility: [
      { key: 'owner', label: '负责人指派', text: '合同回款后生成交付工单，由交付负责人承接并同步管理人员。' },
      { key: 'issue', label: '问题登记', text: '交付过程中的配置、数据、客户响应问题统一记录风险等级。' },
      { key: 'rd', label: '产研排障', text: '涉及产品缺陷或数据异常时进入产研排障队列，闭环后回写状态。' },
    ],
    issueDetailSummary: {
      amountAtRisk: 286.4,
      highRiskAmount: 128.6,
      avgStuckDays: 4.8,
      over7Days: 2,
    },
    issueTypeDistribution: [
      { key: 'data', label: '数据问题', count: 3, share: 33 },
      { key: 'product', label: '产品功能', count: 2, share: 22 },
      { key: 'permission', label: '权限账号', count: 2, share: 22 },
      { key: 'response', label: '客户配合', count: 2, share: 23 },
    ],
    problemCustomers: [
      {
        key: 'issue-001',
        customerName: '成都福客人工智能',
        source: '直营',
        contractAmount: 126.09,
        amountAtRisk: 86.2,
        stage: '正式交付',
        issueType: '数据问题',
        riskLevel: '高',
        owner: '李明',
        salesOwner: '线上销售部',
        successOwner: '王工',
        stuckDays: 9,
        nextAction: '补齐历史回款明细，产研确认同步脚本后回归验证。',
        expectedResolve: '7月17日',
      },
      {
        key: 'issue-002',
        customerName: '华南区域重点客户',
        source: '渠道',
        contractAmount: 72.4,
        amountAtRisk: 42.4,
        stage: '售前试用',
        issueType: '产品功能',
        riskLevel: '高',
        owner: '周敏',
        salesOwner: '线下华南',
        successOwner: '陈工',
        stuckDays: 7,
        nextAction: '梳理试用反馈，确认版本能力边界并安排专项答疑。',
        expectedResolve: '7月18日',
      },
      {
        key: 'issue-003',
        customerName: '线下华东集团客户',
        source: '渠道',
        contractAmount: 58.7,
        amountAtRisk: 31.8,
        stage: '正式交付',
        issueType: '权限账号',
        riskLevel: '中',
        owner: '赵强',
        salesOwner: '线下华东',
        successOwner: '刘工',
        stuckDays: 4,
        nextAction: '收敛804元/年高成本账号范围，只保留必要录入权限。',
        expectedResolve: '7月16日',
      },
      {
        key: 'issue-004',
        customerName: '代理渠道试点客户',
        source: '代理',
        contractAmount: 44.3,
        amountAtRisk: 24.6,
        stage: '问题处理中',
        issueType: '客户配合',
        riskLevel: '中',
        owner: '孙倩',
        salesOwner: '代理渠道部',
        successOwner: '钱工',
        stuckDays: 3,
        nextAction: '推动客户确认负责人，补充上线时间表和验收口径。',
        expectedResolve: '7月15日',
      },
    ],
    controls: {
      highCostAccountPrice: 804,
      highCostAccounts: 7,
      authorizedPeople: Math.max(3, rows.length + 2),
      unnecessaryPeople: 2,
      migrationItems: 4,
      suggestion: '非核心交付过程沉淀到 TPD或多维表格，驾驶舱只保留指标和风险结果。',
    },
  };
}

// 侧边菜单
export const MENU = [
  { key: 'overview', name: '经营总览', channelKey: 'all' },
  { key: 'compute', name: '算力用量分析', channelKey: 'all' },
  { key: 'delivery', name: '售前与试用', channelKey: 'all', icon: 'delivery' },
  { key: 'customers', name: '客户概览', channelKey: 'all', icon: 'accounts' },
];

// 数据维护侧栏扁平化：不再按"数据状态/主数据/计划/业务事实"细分小组（一组一两项太碎），
// 统一归入"数据维护"分组（见 buildMaintenanceMenu 的 section 兜底）。
export const MAINTENANCE_MENU = [
  { key: 'update-monitor-maintenance', name: '数据更新看板', icon: 'monitor' },
  { key: 'org-maintenance', name: '组织与人员', icon: 'accounts' },
  { key: 'channel-maintenance', name: '渠道维护', icon: 'target' },
  { key: 'target-maintenance', name: '目标与预期', icon: 'target' },
  { key: 'cost-maintenance', name: '成本维护', icon: 'cost' },
  { key: 'customer-workbook-maintenance', name: '客户数据导入', icon: 'accounts' },
  { key: 'presale-trial-maintenance', name: '试用数据导入', icon: 'delivery' },
  // 正式交付维护：按改造计划暂时隐藏入口（页面实现、路由与存盘全部保留），
  // 等正式交付看板建设时去掉 hidden 即可恢复显示。
  { key: 'delivery-maintenance', name: '正式交付维护', icon: 'delivery', hidden: true },
];

const MAINTENANCE_MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];
const MAINTENANCE_QUARTERS = {
  q1: ['m01', 'm02', 'm03'],
  q2: ['m04', 'm05', 'm06'],
  q3: ['m07', 'm08', 'm09'],
  q4: ['m10', 'm11', 'm12'],
};

export const MAINTENANCE_PERIOD_COLUMNS = [
  { key: 'year', label: '全年' },
  { key: 'q1', label: '第一季度' },
  { key: 'm01', label: '1月', month: 1 },
  { key: 'm02', label: '2月', month: 2 },
  { key: 'm03', label: '3月', month: 3 },
  { key: 'q2', label: '第二季度' },
  { key: 'm04', label: '4月', month: 4 },
  { key: 'm05', label: '5月', month: 5 },
  { key: 'm06', label: '6月', month: 6 },
  { key: 'q3', label: '第三季度' },
  { key: 'm07', label: '7月', month: 7 },
  { key: 'm08', label: '8月', month: 8 },
  { key: 'm09', label: '9月', month: 9 },
  { key: 'q4', label: '第四季度' },
  { key: 'm10', label: '10月', month: 10 },
  { key: 'm11', label: '11月', month: 11 },
  { key: 'm12', label: '12月', month: 12 },
];

function maintenanceStatus(pct) {
  if (pct >= 120) return 'good';
  if (pct >= 80) return 'warning';
  return 'danger';
}

function targetPeriod(target, actual) {
  const safeTarget = Math.max(0, Math.round(Number(target || 0)));
  const safeActual = Math.max(0, Math.round(Number(actual || 0)));
  const pct = safeTarget ? +((safeActual / safeTarget) * 100).toFixed(1) : 0;
  return { target: safeTarget, actual: safeActual, pct, status: safeTarget ? maintenanceStatus(pct) : 'unset' };
}

function costPeriod(operations, labor, actual, deals = 0, refund = 0) {
  const safeOperations = Math.max(0, Math.round(Number(operations || 0)));
  const safeLabor = Math.max(0, Math.round(Number(labor || 0)));
  const totalCost = safeOperations + safeLabor;
  const safeActual = Math.max(0, Math.round(Number(actual || 0)));
  const safeDeals = Math.max(0, Math.round(Number(deals || 0)));
  const safeRefund = Math.max(0, Math.round(Number(refund || 0)));
  const netRecovered = safeActual - safeRefund;
  const roi = totalCost ? +(netRecovered / totalCost).toFixed(2) : 0;
  return { operations: safeOperations, labor: safeLabor, totalCost, actual: safeActual, deals: safeDeals, refund: safeRefund, roi };
}

function sumValues(keys, periods, field) {
  return keys.reduce((sum, key) => sum + Number(periods[key]?.[field] || 0), 0);
}

function createTargetPeriods(monthTargets, monthActuals) {
  const periods = {};
  MAINTENANCE_MONTH_KEYS.forEach((key, index) => {
    const target = monthTargets[index] ?? 0;
    const actual = monthActuals[index] ?? Math.round(target * 0.82);
    periods[key] = targetPeriod(target, actual);
  });
  Object.entries(MAINTENANCE_QUARTERS).forEach(([key, months]) => {
    periods[key] = targetPeriod(sumValues(months, periods, 'target'), sumValues(months, periods, 'actual'));
  });
  periods.year = targetPeriod(sumValues(MAINTENANCE_MONTH_KEYS, periods, 'target'), sumValues(MAINTENANCE_MONTH_KEYS, periods, 'actual'));
  return periods;
}

function createCostPeriods(monthOperations, monthActuals, monthDeals, monthRefunds = [], monthLabor = []) {
  const periods = {};
  MAINTENANCE_MONTH_KEYS.forEach((key, index) => {
    periods[key] = costPeriod(monthOperations[index] ?? 0, monthLabor[index] ?? 0, monthActuals[index] ?? 0, monthDeals[index] ?? 0, monthRefunds[index] ?? 0);
  });
  Object.entries(MAINTENANCE_QUARTERS).forEach(([key, months]) => {
    periods[key] = costPeriod(
      sumValues(months, periods, 'operations'),
      sumValues(months, periods, 'labor'),
      sumValues(months, periods, 'actual'),
      sumValues(months, periods, 'deals'),
      sumValues(months, periods, 'refund')
    );
  });
  periods.year = costPeriod(
    sumValues(MAINTENANCE_MONTH_KEYS, periods, 'operations'),
    sumValues(MAINTENANCE_MONTH_KEYS, periods, 'labor'),
    sumValues(MAINTENANCE_MONTH_KEYS, periods, 'actual'),
    sumValues(MAINTENANCE_MONTH_KEYS, periods, 'deals'),
    sumValues(MAINTENANCE_MONTH_KEYS, periods, 'refund')
  );
  return periods;
}

function createLaborPeriods(monthCosts) {
  const periods = {};
  MAINTENANCE_MONTH_KEYS.forEach((key, index) => {
    periods[key] = { cost: Number(monthCosts[index]) || 0 };
  });
  Object.entries(MAINTENANCE_QUARTERS).forEach(([key, months]) => {
    periods[key] = { cost: sumValues(months, periods, 'cost') };
  });
  periods.year = { cost: sumValues(MAINTENANCE_MONTH_KEYS, periods, 'cost') };
  return periods;
}

export const TARGET_MAINTENANCE_ORG_TREE = {
  id: 'all',
  name: '成都福客人工智能',
  userCount: 21,
  children: [
    { id: 'online-sales', name: '线上销售部', userCount: 10, children: [] },
    {
      id: 'offline-sales',
      name: '线下销售部',
      userCount: 8,
      children: [
        { id: 'south-sales', name: '华南战区', userCount: 4, children: [] },
        { id: 'east-sales', name: '华东战区', userCount: 4, children: [] },
      ],
    },
    { id: 'agent-sales', name: '代理渠道部', userCount: 5, children: [] },
  ],
};

export const TARGET_MAINTENANCE_ROWS = [
  { id: 'summary-all', type: 'department', name: '所有部门', role: '组织合计', periods: createTargetPeriods([480, 480, 520, 540, 560, 580, 600, 620, 640, 660, 680, 700], [372, 410, 455, 498, 432, 486, 0, 0, 0, 0, 0, 0]) },
  { id: 'online-sales', type: 'department', name: '线上销售部', role: '组织合计', periods: createTargetPeriods([210, 210, 228, 236, 242, 240, 250, 258, 266, 272, 280, 288], [168, 180, 198, 214, 206, 210, 0, 0, 0, 0, 0, 0]) },
  { id: 'user-online-01', type: 'user', name: '王丽英', role: '人员', deptId: 'online-sales', periods: createTargetPeriods([26, 26, 28, 29, 30, 30, 31, 32, 33, 34, 35, 36], [22, 24, 26, 27, 29, 29, 0, 0, 0, 0, 0, 0]) },
  { id: 'user-online-02', type: 'user', name: '李思雨', role: '人员', deptId: 'online-sales', periods: createTargetPeriods([24, 25, 26, 27, 28, 28, 29, 30, 31, 32, 33, 34], [20, 21, 24, 25, 26, 26, 0, 0, 0, 0, 0, 0]) },
  { id: 'user-south-01', type: 'user', name: '杨磊', role: '人员', deptId: 'south-sales', periods: createTargetPeriods([32, 32, 34, 35, 36, 36, 38, 39, 40, 41, 42, 43], [25, 27, 30, 31, 30, 32, 0, 0, 0, 0, 0, 0]) },
  { id: 'user-east-01', type: 'user', name: '马骏', role: '人员', deptId: 'east-sales', periods: createTargetPeriods([30, 31, 32, 33, 34, 34, 35, 36, 37, 38, 39, 40], [21, 22, 24, 25, 24, 26, 0, 0, 0, 0, 0, 0]) },
  { id: 'user-agent-01', type: 'user', name: '南唐代理', role: '人员', deptId: 'agent-sales', periods: createTargetPeriods([22, 22, 24, 25, 26, 26, 27, 28, 29, 30, 31, 32], [18, 20, 21, 23, 24, 25, 0, 0, 0, 0, 0, 0]) },
];

export const COST_MAINTENANCE_CHANNELS = [
  { id: 'all', name: '全部渠道', kind: '全部', parentId: '' },
  { id: 'group_paid_flow', name: '付费流量', kind: '大类', parentId: '' },
  { id: 'online_ads', name: '线上广告', kind: '明细', parentId: 'group_paid_flow' },
  { id: 'group_offline', name: '线下获客', kind: '大类', parentId: '' },
  { id: 'south_events', name: '华南会销', kind: '明细', parentId: 'group_offline' },
  { id: 'east_events', name: '华东会销', kind: '明细', parentId: 'group_offline' },
  { id: 'group_agent', name: '代理渠道', kind: '大类', parentId: '' },
  { id: 'agent_rebate', name: '代理返点', kind: '明细', parentId: 'group_agent' },
];

export const COST_MAINTENANCE_ROWS = [
  { id: 'group_paid_flow', type: 'group', name: '付费流量', periods: createCostPeriods([58, 62, 66, 70, 74, 74, 78, 80, 82, 84, 86, 88], [172, 184, 196, 205, 188, 210, 0, 0, 0, 0, 0, 0], [18, 20, 21, 23, 20, 24, 0, 0, 0, 0, 0, 0], [], [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]) },
  { id: 'online_ads', type: 'channel', name: '线上广告', parentId: 'group_paid_flow', periods: createCostPeriods([58, 62, 66, 70, 74, 74, 78, 80, 82, 84, 86, 88], [172, 184, 196, 205, 188, 210, 0, 0, 0, 0, 0, 0], [18, 20, 21, 23, 20, 24, 0, 0, 0, 0, 0, 0], [], [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]) },
  { id: 'south_events', type: 'channel', name: '华南会销', parentId: 'group_offline', periods: createCostPeriods([22, 24, 26, 28, 28, 28, 30, 31, 32, 33, 34, 35], [72, 78, 88, 92, 84, 96, 0, 0, 0, 0, 0, 0], [7, 8, 9, 10, 8, 10, 0, 0, 0, 0, 0, 0], [], [12, 12, 13, 13, 14, 14, 15, 15, 16, 16, 17, 17]) },
  { id: 'east_events', type: 'channel', name: '华东会销', parentId: 'group_offline', periods: createCostPeriods([30, 32, 34, 36, 38, 38, 40, 42, 44, 45, 46, 48], [70, 74, 82, 86, 76, 84, 0, 0, 0, 0, 0, 0], [6, 7, 8, 8, 7, 8, 0, 0, 0, 0, 0, 0], [], [11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 16, 16]) },
  { id: 'agent_rebate', type: 'channel', name: '代理返点', parentId: 'group_agent', periods: createCostPeriods([12, 13, 14, 15, 16, 16, 17, 18, 19, 20, 21, 22], [62, 68, 74, 82, 88, 96, 0, 0, 0, 0, 0, 0], [6, 7, 8, 8, 9, 10, 0, 0, 0, 0, 0, 0], [], [5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8]) },
];

const SALES_LABOR_BY_MONTH = MAINTENANCE_MONTH_KEYS.map((monthKey) => COST_MAINTENANCE_ROWS
  .filter((row) => row.type === 'channel')
  .reduce((sum, row) => sum + Number(row.periods[monthKey]?.labor || 0), 0));

export const LABOR_COST_MAINTENANCE_ROWS = [
  { id: 'labor-sales', costType: 'sales', name: '销售部人力成本', source: '四个渠道人力成本合计', editable: false, periods: createLaborPeriods(SALES_LABOR_BY_MONTH) },
  { id: 'labor-marketing', costType: 'marketing', name: '市场部人力成本', source: '独立维护', editable: true, periods: createLaborPeriods([28, 30, 29, 31, 30, 32, 33, 33, 34, 35, 35, 36]) },
  { id: 'labor-delivery', costType: 'delivery', name: '交付部人力成本', source: '独立维护', editable: true, periods: createLaborPeriods([18, 18, 19, 19, 20, 20, 21, 21, 22, 22, 23, 23]) },
];

export const ORG_MAINTENANCE_DEPARTMENTS = [
  { id: 'headquarters', name: '成都福客人工智能', parentId: '', enabled: true },
  { id: 'online-sales', name: '线上销售部', parentId: 'headquarters', enabled: true },
  { id: 'offline-sales', name: '线下销售部', parentId: 'headquarters', enabled: true },
  { id: 'south-sales', name: '华南战区', parentId: 'offline-sales', enabled: true },
  { id: 'east-sales', name: '华东战区', parentId: 'offline-sales', enabled: true },
  { id: 'agent-sales', name: '代理渠道部', parentId: 'headquarters', enabled: true },
  { id: 'paused-team', name: '历史停用团队', parentId: 'headquarters', enabled: false },
];

export const ORG_MAINTENANCE_USERS = [
  { id: 'u-online-01', name: '王丽英', sourceName: 'BI 销售', deptId: 'online-sales', isSales: true, enabled: true, sourceUserId: 'wl_10086' },
  { id: 'u-online-02', name: '李思雨', sourceName: 'BI 销售', deptId: 'online-sales', isSales: true, enabled: true, sourceUserId: 'wl_10087' },
  { id: 'u-south-01', name: '杨磊', sourceName: 'BI 销售', deptId: 'south-sales', isSales: true, enabled: true, sourceUserId: 'wl_10091' },
  { id: 'u-east-01', name: '马骏', sourceName: 'BI 销售', deptId: 'east-sales', isSales: true, enabled: true, sourceUserId: 'wl_10095' },
  { id: 'u-agent-01', name: '南唐代理', sourceName: '渠道伙伴', deptId: 'agent-sales', isSales: true, enabled: true, sourceUserId: 'wl_partner_01' },
  { id: 'u-paused-01', name: '旧账号样本', sourceName: '历史人员', deptId: 'paused-team', isSales: false, enabled: false, sourceUserId: 'wl_archived_01' },
];

export const CHANNEL_MAINTENANCE_GROUPS = [
  { id: 'group_paid_flow', name: '付费流量', parentId: '', enabled: true },
  { id: 'group_offline', name: '线下获客', parentId: '', enabled: true },
  { id: 'group_private_domain', name: '私域转介绍', parentId: '', enabled: true },
  { id: 'group_agent', name: '代理渠道', parentId: '', enabled: true },
  { id: 'group_paid_search', name: '搜索投放', parentId: 'group_paid_flow', enabled: true },
  { id: 'group_unattributed', name: '未归因', parentId: '', enabled: false },
];

export const CHANNEL_MAINTENANCE_SOURCES = [
  { code: '1001', name: '百度搜索', groupId: 'group_paid_flow', enabled: true, excluded: false },
  { code: '1002', name: '巨量广告', groupId: 'group_paid_flow', enabled: true, excluded: false },
  { code: '2001', name: '广州会销', groupId: 'group_offline', enabled: true, excluded: false },
  { code: '2002', name: '杭州会销', groupId: 'group_offline', enabled: true, excluded: false },
  { code: '3001', name: '老客转介绍', groupId: 'group_private_domain', enabled: true, excluded: false },
  { code: '4001', name: '代理商报备', groupId: 'group_agent', enabled: true, excluded: false },
  { code: '9999', name: '测试来源', groupId: '', enabled: false, excluded: true },
];

export function getMaintenancePageMeta(pageKey = 'target-maintenance') {
  const meta = {
    'daily-data-correction': { title: '日数据修正', scope: '六类日级经营数据', saveText: '预览并保存' },
    'update-monitor-maintenance': { title: '数据更新看板', scope: '每日到数状态', saveText: '只读' },
    'target-maintenance': { title: '目标与预期', scope: '所有部门 / 未来月份', saveText: '保存目标与预期' },
    'cost-maintenance': { title: '成本维护', scope: '渠道投入 / 人力 / 收入调整', saveText: '保存成本' },
    'org-maintenance': { title: '组织与人员', scope: '部门 / 人员编码 / 业务角色', saveText: '保存组织' },
    'channel-maintenance': { title: '渠道维护', scope: '卫瓴线索来源字典', saveText: '保存渠道' },
    'customer-workbook-maintenance': { title: '客户数据导入', scope: '按客户名导入回款 / 试用转正 / 退款', saveText: 'Excel 导入' },
    'presale-trial-maintenance': { title: '试用数据导入', scope: '按客户名称导入试用 / 行为 / 人员归属', saveText: 'Excel 导入' },
    'delivery-maintenance': { title: '正式交付维护', scope: '交付订单 / 工程师月目标', saveText: '保存交付数据' },
  };
  return meta[pageKey] ?? meta['target-maintenance'];
}

export function getDashboardChannelKey(menuKey = 'overview') {
  return MENU.find((item) => item.key === menuKey)?.channelKey ?? 'all';
}

export function getDashboardMenuLabel(menuKey = 'overview') {
  return MENU.find((item) => item.key === menuKey)?.name ?? MENU[0].name;
}

function round0(value) {
  return Math.round(Number(value) || 0);
}

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function replaceArray(target, source = []) {
  target.splice(0, target.length, ...source);
}

function assignObject(target, source = {}) {
  Object.keys(target).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      target[key] = source[key];
    }
  });
}

function withRuntimeCompletion(channel) {
  const recovered = round0(channel.recovered);
  const target = round0(channel.target);
  return {
    ...channel,
    recovered,
    target,
    completion: target ? round1((recovered / target) * 100) : 0,
  };
}

function updateKpiCardsFromRuntimeData() {
  const renewalOverview = calculateRenewalOverview(RENEWAL_ROWS, { version: 'all', period: 'month' });
  const updates = {
    month: {
      value: KPI.monthRecovered,
      sub: `本月目标 ${KPI.monthTarget} 万`,
      progress: KPI_DERIVED.monthCompletion,
      gap: KPI_DERIVED.monthGap,
      delta: KPI_DERIVED.monthMoM,
    },
    year: {
      value: KPI.yearRecovered,
      sub: `年度目标 ${KPI.yearTarget} 万`,
      progress: KPI_DERIVED.yearCompletion,
      gap: KPI_DERIVED.yearGap,
      delta: KPI_DERIVED.yearYoY,
    },
    cost: {
      value: KPI.totalCost,
      sub: `费用 ${KPI.totalCost} 万 · 费比 ${KPI_DERIVED.costRatio}%`,
    },
    renewal: {
      value: renewalOverview.rate,
      sub: `到期 ${renewalOverview.due} 单 · 已续 ${renewalOverview.renewed} 单 · 续费 ${renewalOverview.revenue} 万`,
      progress: renewalOverview.rate,
      delta: renewalOverview.delta,
    },
  };

  KPI_CARDS.forEach((card) => {
    Object.assign(card, updates[card.key] ?? {});
  });
}

function mergeColors(nextRows, existingRows, key = 'name') {
  const colorByKey = new Map(existingRows.map((row) => [row[key], row.color]));
  return nextRows.map((row, index) => ({
    ...row,
    color: row.color ?? colorByKey.get(row[key]) ?? ['#8A63F5', '#2E9BDE', '#5B62F0', '#C93FA5', '#9B7BFF', '#C9822E'][index % 6],
  }));
}

export function applyDashboardDataSnapshot(snapshot) {
  if (!snapshot || snapshot.source !== 'mysql') {
    throw new Error('dashboard snapshot must come from mysql');
  }

  assignObject(META, snapshot.meta);
  assignObject(KPI, snapshot.kpi);
  assignObject(KPI_DERIVED, snapshot.kpiDerived);
  assignObject(OPERATING_OVERVIEW_METRICS, snapshot.operatingOverviewMetrics);

  if (Array.isArray(snapshot.channels)) {
    replaceArray(CHANNELS, snapshot.channels.map(withRuntimeCompletion));
  }

  if (snapshot.revenueStructure) {
    replaceArray(REVENUE_STRUCTURE.month, snapshot.revenueStructure.month ?? []);
    replaceArray(REVENUE_STRUCTURE.year, snapshot.revenueStructure.year ?? []);
  }

  if (Array.isArray(snapshot.channelRoi)) {
    replaceArray(CHANNEL_ROI, snapshot.channelRoi);
  }

  if (Array.isArray(snapshot.channelExpenseRatio)) {
    replaceArray(CHANNEL_EXPENSE_RATIO, snapshot.channelExpenseRatio);
  }

  if (Array.isArray(snapshot.channelSourceBreakdown)) {
    replaceArray(CHANNEL_SOURCE_BREAKDOWN, snapshot.channelSourceBreakdown);
  }

  if (Array.isArray(snapshot.salesMemberRows)) {
    replaceArray(SALES_MEMBER_ROWS, snapshot.salesMemberRows);
  }

  if (Array.isArray(snapshot.monthlyTrend)) {
    replaceArray(MONTHLY_TREND, snapshot.monthlyTrend);
  }

  if (Array.isArray(snapshot.dailyRevenueTrend)) {
    replaceArray(DAILY_REVENUE_TREND, snapshot.dailyRevenueTrend);
  }

  if (Array.isArray(snapshot.yearlyTrend)) {
    replaceArray(YEARLY_TREND, snapshot.yearlyTrend);
  }

  if (Array.isArray(snapshot.costTrend)) {
    replaceArray(COST_TREND, snapshot.costTrend);
  }

  if (Array.isArray(snapshot.versions)) {
    replaceArray(VERSIONS, snapshot.versions.map((version) => ({
      ...version,
      currentRenewalRate: version.currentRenewalRate ?? (version.currentRenewalDue ? round1((version.currentRenewalPaid / version.currentRenewalDue) * 100) : 0),
    })));
  }

  if (Array.isArray(snapshot.renewalRows)) {
    replaceArray(RENEWAL_ROWS, snapshot.renewalRows);
  }

  if (Array.isArray(snapshot.openingAccountMetrics)) {
    replaceArray(OPENING_ACCOUNT_METRICS, snapshot.openingAccountMetrics);
  }

  if (snapshot.detailRows) {
    const detailRows = snapshot.detailRows;
    if (Array.isArray(detailRows.revenue)) {
      LIVE_REVENUE_DETAIL_ROWS = detailRows.revenue;
    }
    if (Array.isArray(detailRows.revenueOrders)) {
      LIVE_REVENUE_ORDER_ROWS = detailRows.revenueOrders;
    } else {
      LIVE_REVENUE_ORDER_ROWS = [];
    }
    if (Array.isArray(detailRows.openings)) {
      LIVE_OPENING_DETAIL_ROWS = detailRows.openings;
    }
    if (Array.isArray(detailRows.versions)) {
      LIVE_VERSION_DETAIL_ROWS = detailRows.versions;
    }
  }

  if (snapshot.computeOverview) {
    if (!Object.prototype.hasOwnProperty.call(snapshot.computeOverview, 'monthOpeningCustomers')) {
      COMPUTE_OVERVIEW.monthOpeningCustomers = null;
    }
    if (!Object.prototype.hasOwnProperty.call(snapshot.computeOverview, 'yesterdayOpeningCustomers')) {
      COMPUTE_OVERVIEW.yesterdayOpeningCustomers = null;
    }
    if (!Object.prototype.hasOwnProperty.call(snapshot.computeOverview, 'todayOpeningCustomers')) {
      COMPUTE_OVERVIEW.todayOpeningCustomers = null;
    }
    assignObject(COMPUTE_OVERVIEW, snapshot.computeOverview);
  }

  if (Array.isArray(snapshot.computeUsageTrend)) {
    replaceArray(COMPUTE_USAGE_TREND, snapshot.computeUsageTrend);
    COMPUTE_USAGE_TREND_IS_EXTERNAL = true;
    COMPUTE_USAGE_TREND_BY_DATE.clear();
    snapshot.computeUsageTrend.forEach((row) => {
      if (row.range) COMPUTE_USAGE_TREND_BY_DATE.set(row.range, row);
    });
    const loadedRanges = snapshot.computeUsageTrend
      .map((row) => normalizeComputeDateKey(row.range))
      .filter(Boolean)
      .sort();
    if (loadedRanges.length) {
      COMPUTE_ACTIVE_DEFAULT_RANGE = [loadedRanges[0], loadedRanges.at(-1)];
    }
  }

  if (Array.isArray(snapshot.computeVersionConsumption)) {
    replaceArray(COMPUTE_VERSION_CONSUMPTION, mergeColors(snapshot.computeVersionConsumption, COMPUTE_VERSION_CONSUMPTION));
  }

  if (Array.isArray(snapshot.computeUsageDistribution)) {
    replaceArray(COMPUTE_USAGE_DISTRIBUTION, mergeColors(snapshot.computeUsageDistribution, COMPUTE_USAGE_DISTRIBUTION));
  }

  if (snapshot.computeOverview && META.isHistorical !== true) {
    syncOpeningMetricsFromComputeSnapshot(COMPUTE_OVERVIEW);
  }

  if (Array.isArray(snapshot.computeCustomerRows)) {
    replaceArray(COMPUTE_CUSTOMER_ROWS, snapshot.computeCustomerRows);
    reindexComputeCustomerRows();
  }

  if (Array.isArray(snapshot.computeResourceHealth)) {
    replaceArray(COMPUTE_RESOURCE_HEALTH, mergeColors(snapshot.computeResourceHealth, COMPUTE_RESOURCE_HEALTH, 'key'));
  }

  if (Array.isArray(snapshot.deliveryRows)) {
    LIVE_DELIVERY_ROWS = snapshot.deliveryRows;
  }

  updateKpiCardsFromRuntimeData();
}

export function applyBusinessDashboardSnapshot(snapshot) {
  const businessSnapshot = { ...(snapshot ?? {}) };
  [
    'computeOverview',
    'computeUsageTrend',
    'computeVersionConsumption',
    'computeUsageDistribution',
    'computeCustomerRows',
    'computeResourceHealth',
  ].forEach((key) => delete businessSnapshot[key]);

  const result = applyDashboardDataSnapshot(businessSnapshot);
  if (COMPUTE_SNAPSHOT_IS_EXTERNAL && META.isHistorical !== true) {
    syncOpeningMetricsFromComputeSnapshot(COMPUTE_OVERVIEW);
  }
  return result;
}

export function applyComputeDashboardSnapshot(snapshot) {
  const computeSnapshot = {
    source: snapshot?.source,
    computeOverview: snapshot?.computeOverview,
    computeUsageTrend: snapshot?.computeUsageTrend,
    computeVersionConsumption: snapshot?.computeVersionConsumption,
    computeUsageDistribution: snapshot?.computeUsageDistribution,
    computeCustomerRows: snapshot?.computeCustomerRows,
    computeResourceHealth: snapshot?.computeResourceHealth,
  };

  const result = applyDashboardDataSnapshot(computeSnapshot);
  COMPUTE_SNAPSHOT_IS_EXTERNAL = true;
  return result;
}

export function appendComputeCustomerRows(rows = []) {
  if (!Array.isArray(rows) || !rows.length) return COMPUTE_CUSTOMER_ROWS.length;

  rows.forEach((row) => {
    const existingIndex = COMPUTE_CUSTOMER_INDEX.get(row.phone);
    if (existingIndex !== undefined) {
      COMPUTE_CUSTOMER_ROWS[existingIndex] = row;
    } else {
      COMPUTE_CUSTOMER_ROWS.push(row);
      COMPUTE_CUSTOMER_INDEX.set(row.phone, COMPUTE_CUSTOMER_ROWS.length - 1);
    }
  });

  return COMPUTE_CUSTOMER_ROWS.length;
}
