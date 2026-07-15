import { CHANNEL_ROI, CHANNELS, COST_TREND, KPI, KPI_CARDS, KPI_DERIVED, getRenewalModalData } from '../data/mock.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DIM_KEYS = new Set(['year', 'month', 'day']);

function currentMonthRange(date = new Date()) {
  const year = date.getFullYear();
  const monthIndex = date.getMonth();
  const month = String(monthIndex + 1).padStart(2, '0');
  const lastDay = String(new Date(year, monthIndex + 1, 0).getDate()).padStart(2, '0');
  return [`${year}-${month}-01`, `${year}-${month}-${lastDay}`];
}

export const DEFAULT_FILTER_RANGE = currentMonthRange();

function getDimConfig() {
  const yearCostScale = KPI.monthRecovered ? KPI.yearRecovered / KPI.monthRecovered : 0;
  return {
    year: {
      label: '年度',
      recovered: KPI.yearRecovered,
      target: KPI.yearTarget,
      previous: KPI.lastYearSameRecovered,
      cost: Math.round(KPI.totalCost * yearCostScale),
      adCost: Math.round(KPI.adCost * yearCostScale),
      laborCost: Math.round(KPI.laborCost * yearCostScale),
      renewalPeriod: 'year',
    },
    month: {
      label: '月度',
      recovered: KPI.monthRecovered,
      target: KPI.monthTarget,
      previous: KPI.lastMonthRecovered,
      cost: KPI.totalCost,
      adCost: KPI.adCost,
      laborCost: KPI.laborCost,
      renewalPeriod: 'month',
    },
    day: {
      label: '日度',
      recovered: Math.round(KPI.monthRecovered / 7),
      target: Math.round(KPI.monthTarget / 7),
      previous: Math.round(KPI.lastMonthRecovered / 7),
      cost: Math.round(KPI.totalCost / 7),
      adCost: Math.round(KPI.adCost / 7),
      laborCost: Math.round(KPI.laborCost / 7),
      renewalPeriod: 'day',
    },
  };
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function round0(value) {
  return Math.round(value);
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toDateKey(input) {
  if (!input) return null;
  if (input instanceof Date && !Number.isNaN(input.getTime())) return formatDateKey(input);
  if (typeof input === 'string') {
    const match = input.match(/^\d{4}-\d{2}-\d{2}/);
    if (match) return match[0];
  }
  return null;
}

function parseDateKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function normalizeDateRange(dateRange) {
  const keys = Array.isArray(dateRange)
    ? dateRange.map(toDateKey).filter(Boolean).slice(0, 2)
    : [];
  if (!keys.length) return [...DEFAULT_FILTER_RANGE];
  if (keys.length === 1) return [keys[0]];
  return [...keys].sort();
}

export function formatDateRangeLabel(dateRange) {
  const range = normalizeDateRange(dateRange);
  if (range.length === 1) return range[0];
  return `${range[0]} 至 ${range[1]}`;
}

function isFullMonthRange(range) {
  if (range.length !== 2) return false;
  const [startYear, startMonth, startDay] = range[0].split('-').map(Number);
  const [endYear, endMonth, endDay] = range[1].split('-').map(Number);
  if (startYear !== endYear || startMonth !== endMonth || startDay !== 1) return false;
  return endDay === new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
}

function getDateRangeFactor(dateRange) {
  const range = normalizeDateRange(dateRange);
  if (isFullMonthRange(range)) return 1;

  const start = parseDateKey(range[0]);
  const end = parseDateKey(range[1] ?? range[0]);
  const days = Math.max(1, Math.round((end - start) / DAY_MS) + 1);
  const spanRatio = clamp(days / 30, 0.04, 1.25);
  const phase = ((start.getDate() % 6) - 2) * 0.015 + ((end.getDate() % 5) - 2) * 0.012;

  return round2(clamp(0.58 + spanRatio * 0.48 + phase, 0.28, 1.24));
}

function scaled(value, factor) {
  const result = round0(value * factor);
  return Number(value) > 0 ? Math.max(1, result) : result;
}

function completion(recovered, target) {
  return target ? round1((recovered / target) * 100) : 0;
}

function delta(current, previous) {
  return previous ? round1(((current - previous) / previous) * 100) : 0;
}

function getChannelContext(channelKey) {
  const channel = CHANNELS.find((item) => item.key === channelKey);
  if (!channel) {
    return {
      channelKey: 'all',
      channel: null,
      recoveredRatio: 1,
      targetRatio: 1,
      investmentRatio: 1,
      investment: KPI.totalCost,
    };
  }

  const investment = CHANNEL_ROI.find((item) => item.key === channel.key)?.investment
    ?? latestCostTrendRow().channels?.[channel.key]
    ?? Math.round(KPI.adCost * (channel.recovered / KPI.monthRecovered));
  return {
    channelKey: channel.key,
    channel,
    recoveredRatio: channel.recovered / KPI.monthRecovered,
    targetRatio: channel.target / KPI.monthTarget,
    investmentRatio: KPI.adCost ? investment / KPI.adCost : 0,
    investment,
  };
}

function latestCostTrendRow() {
  return COST_TREND.at(-1) ?? {
    adCost: KPI.adCost,
    laborCost: KPI.laborCost,
    totalCost: KPI.totalCost,
    channels: {},
  };
}

function getScopedDimConfig(dim, context, dimConfig = getDimConfig()) {
  const base = dimConfig[dim] ?? dimConfig.month;
  if (context.channelKey === 'all') return base;

  if (dim === 'month') {
    return {
      ...base,
      recovered: context.channel.recovered,
      target: context.channel.target,
      previous: scaled(KPI.lastMonthRecovered, context.recoveredRatio),
      cost: context.investment,
      adCost: context.investment,
      laborCost: 0,
    };
  }

  return {
    ...base,
    recovered: scaled(base.recovered, context.recoveredRatio),
    target: scaled(base.target, context.targetRatio),
    previous: scaled(base.previous, context.recoveredRatio),
    cost: scaled(base.cost, context.investmentRatio),
    adCost: scaled(base.adCost, context.investmentRatio),
    laborCost: scaled(base.laborCost, context.investmentRatio),
  };
}

function createRenewalCard(baseCard, dim, factor, channelKey) {
  const dimConfig = getDimConfig();
  const config = dimConfig[dim] ?? dimConfig.month;
  const overview = getRenewalModalData('all', config.renewalPeriod, channelKey).overview;
  const adjustedRate = round1(clamp(overview.rate + (factor - 1) * 8, 0, 99));
  const adjustedPrevRate = round1(clamp(overview.prevRate + (factor - 1) * 6, 0, 99));
  const due = scaled(overview.due, factor);
  const renewed = Math.min(due, round0(due * (adjustedRate / 100)));
  const revenue = scaled(overview.revenue, factor);

  return {
    ...baseCard,
    title: dim === 'month' ? baseCard.title : `${config.label}续费率`,
    value: adjustedRate,
    sub: `到期 ${due} 单 · 已续 ${renewed} 单 · 续费 ${revenue} 万`,
    progress: adjustedRate,
    delta: round1(adjustedRate - adjustedPrevRate),
    channelKey,
  };
}

function targetSub(targetLabel, target) {
  return `${targetLabel} ${target} 万`;
}

function withVisibleKeywords(baseKeywords, ...visibleTerms) {
  return Array.from(new Set([
    ...(baseKeywords ?? []),
    ...visibleTerms,
  ].filter((term) => String(term ?? '').trim()).map(String)));
}

function recoverySectionKeywords(cardKey) {
  if (cardKey === 'year') {
    return ['年度回款总览', '点击查看年度拆解', '年度累计回款', '年度回款结构', '退款', '年度目标', '年度完成率', '年目标完成率', '剩余目标', '年度目标进度', '时间进度 50.0%', '高于线性进度 3.8pp', '后续月均需完成 447万', '经营情况', '年度回款', '未完成', '实际', '目标', '缺口', '风险'];
  }
  if (cardKey === 'month') {
    return ['本月回款总览', '点击查看近期明细', '本月回款', '退款', '月度完成率', '经营情况', '实际回款', '目标回款', '未完成', '实际', '目标', '缺口', '超额完成', '风险', '完成率 70%'];
  }
  return [];
}

export function getFilteredKpiCards({ dim = 'month', dateRange = DEFAULT_FILTER_RANGE, channel = 'all' } = {}) {
  const dimConfig = getDimConfig();
  const safeDim = DIM_KEYS.has(dim) ? dim : 'month';
  const channelContext = getChannelContext(channel);
  const config = getScopedDimConfig(safeDim, channelContext, dimConfig);
  const factor = getDateRangeFactor(dateRange);

  const recovered = scaled(config.recovered, factor);
  const target = scaled(config.target, factor);
  const previous = scaled(config.previous, factor * (factor === 1 ? 1 : 0.96));
  const cumulativeBase = safeDim === 'month'
    ? round0(KPI.yearRecovered * channelContext.recoveredRatio)
    : config.recovered;
  const cumulativeTargetBase = safeDim === 'month'
    ? round0(KPI.yearTarget * channelContext.targetRatio)
    : config.target;
  const cumulativePrevBase = safeDim === 'month'
    ? round0(KPI.lastYearSameRecovered * channelContext.recoveredRatio)
    : config.previous;
  const cumulativeRecovered = scaled(cumulativeBase, factor);
  const cumulativeTarget = scaled(cumulativeTargetBase, factor);
  const cumulativePrevious = scaled(cumulativePrevBase, factor * (factor === 1 ? 1 : 0.96));
  const cost = scaled(config.cost, factor);
  const adCost = scaled(config.adCost, factor);
  const laborCost = scaled(config.laborCost, factor);
  const costRatio = recovered ? round1((cost / recovered) * 100) : KPI_DERIVED.costRatio;
  const costSub = channelContext.channelKey === 'all'
    ? `全渠道总投入 ${cost} 万 · 运营 ${adCost} 万 + 人力 ${laborCost} 万`
    : `当前渠道投入 ${cost} 万 · 全渠道总投入 ${KPI.totalCost} 万 · 费比 ${costRatio}%`;

  const cardsByKey = new Map(KPI_CARDS.map((card) => [card.key, card]));
  const monthCard = cardsByKey.get('month');
  const yearCard = cardsByKey.get('year');
  const costCard = cardsByKey.get('cost');
  const renewalCard = cardsByKey.get('renewal');

  const monthTitle = safeDim === 'month' ? monthCard?.title : `${config.label}回款`;
  const monthSub = targetSub(`${config.label}目标`, target);
  const monthProgressLabel = `${config.label}目标完成率`;
  const yearTitle = safeDim === 'month' ? yearCard?.title : `${config.label}累计回款`;
  const yearSub = targetSub(safeDim === 'month' ? '年度目标' : `${config.label}目标`, cumulativeTarget);
  const yearProgressLabel = '年度累计完成率';
  const costTitle = safeDim === 'month' ? costCard?.title : `${config.label}投入 · 费比`;

  return [
    {
      ...monthCard,
      title: monthTitle,
      value: recovered,
      sub: monthSub,
      progress: completion(recovered, target),
      progressLabel: monthProgressLabel,
      gap: Math.max(target - recovered, 0),
      delta: delta(recovered, previous),
      channelKey: channelContext.channelKey,
      keywords: withVisibleKeywords(monthCard.keywords, ...recoverySectionKeywords('month'), monthTitle, monthSub, monthProgressLabel),
    },
    {
      ...yearCard,
      title: yearTitle,
      value: cumulativeRecovered,
      sub: yearSub,
      progress: completion(cumulativeRecovered, cumulativeTarget),
      progressLabel: yearProgressLabel,
      gap: Math.max(cumulativeTarget - cumulativeRecovered, 0),
      delta: delta(cumulativeRecovered, cumulativePrevious),
      channelKey: channelContext.channelKey,
      keywords: withVisibleKeywords(yearCard.keywords, ...recoverySectionKeywords('year'), yearTitle, yearSub, yearProgressLabel),
    },
    {
      ...costCard,
      title: costTitle,
      value: cost,
      unit: '万',
      displayValue: costRatio,
      displayUnit: '%',
      displayDecimals: 1,
      sub: costSub,
      channelKey: channelContext.channelKey,
      keywords: withVisibleKeywords(costCard.keywords, costTitle, costSub, `${cost} 万`, `${costRatio}%`),
    },
    createRenewalCard(renewalCard, safeDim, factor, channelContext.channelKey),
  ];
}
