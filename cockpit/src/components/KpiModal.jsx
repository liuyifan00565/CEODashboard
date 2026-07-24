import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import echarts from '../lib/echarts';
import gsap from 'gsap';
import AppIcon from './AppIcon';
import MultiSegmented from './MultiSegmented';
import Segmented from './Segmented';
import AiAnalysisPanel from './AiAnalysisPanel';
import { CHANNELS, KPI, KPI_DERIVED, META, getKpiSeries, getRenewalModalData, getRevenueOrderRows, VERSIONS } from '../data/mock';
import { authAwareFetch } from '../lib/auth';
import { fmtDelta, progressFill } from '../lib/format';
import { useThemeTokens } from '../lib/theme';
import './KpiModal.css';

const SALES_FILTER_OPTS = [
  { value: 'online', label: '线上' },
  { value: 'south', label: '华南线下' },
  { value: 'east', label: '华东线下' },
  { value: 'agent', label: '代理' },
];
const DIM_OPTS = [
  { value: 'year', label: '年' },
  { value: 'month', label: '月' },
  { value: 'day', label: '日' },
];
const COST_DIM_OPTS = [
  { value: 'month', label: '月' },
];
const MOM_LABEL = { year: '年度环比', month: '月度环比', day: '日度环比' };
const DIM_COPY = { year: '年度', month: '月度', day: '日度' };
const ORDER_PAGE_SIZE = 40;

function versionOptions() {
  return [
    { value: 'all', label: '全部版本' },
    ...VERSIONS.map((version) => ({ value: version.key, label: version.name })),
  ];
}

function metricNoun(card, isRenewal = false) {
  if (isRenewal) return '续费率';
  if (card.metric === 'recovered') return '回款金额';
  if (card.metric === 'cost') return '投入金额';
  if (card.metric === 'yesterdayOpenings' || card.metric === 'monthOpenings') return '开户数量';
  return card.title ?? '指标';
}

function isCostCard(card) {
  return card.metric === 'cost';
}

function modalSubtitle(card, dim, isRenewal) {
  if (isCostCard(card)) return '按月度成本表查看当前筛选投入、环比和全渠道构成';
  return `按${DIM_COPY[dim] ?? '月度'}维度查看${metricNoun(card, isRenewal)}变化趋势`;
}

function metricLabel(card, dim, isRenewal) {
  if (isRenewal) return `${DIM_COPY[dim] ?? '当前'}续费率`;
  if (card.metric === 'recovered') return `${DIM_COPY[dim] ?? '当前'}回款金额`;
  if (card.metric === 'cost') return '当前筛选投入';
  if (card.metric === 'yesterdayOpenings' || card.metric === 'monthOpenings') {
    return dim === 'day' ? '当日开户数' : dim === 'year' ? '当年开户总数' : '当月开户总数';
  }
  return card.title ?? '当前指标';
}

function initialSalesKeys(channelKey) {
  return channelKey && channelKey !== 'all'
    ? [channelKey]
    : SALES_FILTER_OPTS.map((opt) => opt.value);
}

function salesSelectionLabel(salesKeys) {
  const labels = SALES_FILTER_OPTS
    .filter((option) => salesKeys.includes(option.value))
    .map((option) => option.label);
  return labels.length === SALES_FILTER_OPTS.length ? '全渠道' : labels.join(' + ');
}

function selectedPeriodLabel(label, dim) {
  const year = String(META.monthLabel || '2026年').match(/^\d{4}/)?.[0] ?? '2026';
  if (dim === 'year') return label;
  if (dim === 'day') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(label)) return label;
    return /^\d{2}-\d{2}$/.test(label) ? `${year}-${label}` : label;
  }
  const month = String(label || '').match(/^(\d+)月$/)?.[1];
  return month ? `${year}年${Number(month)}月` : label;
}

function scopeText({ salesKeys, dim, selectedLabel, extra = [] }) {
  return [
    salesSelectionLabel(salesKeys),
    ...extra,
    DIM_COPY[dim] ?? '月度',
    selectedPeriodLabel(selectedLabel, dim),
  ].filter(Boolean).join(' · ');
}

function formatMetricNumber(value, unit, decimals = 0) {
  const number = Number(value) || 0;
  if (unit === '%') return number.toFixed(decimals ?? 1);
  return Number.isInteger(number)
    ? number.toLocaleString('zh-CN')
    : number.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}

function formatMetricWithUnit(value, unit, decimals = 0) {
  return `${formatMetricNumber(value, unit, decimals)} ${unit}`;
}

function compactText(value, fallback = '-') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function formatWanCell(value) {
  const number = Number(value) || 0;
  return number.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

function trendDescription(series, selIndex, sel, cardUnit) {
  const prevPoint = series[selIndex - 1];
  const prevLabel = prevPoint?.label ?? '上期';
  const previous = Number(sel.prev ?? prevPoint?.value ?? 0) || 0;
  const change = Number(sel.value ?? 0) - previous;
  const direction = change >= 0 ? '增加' : '减少';
  return `较 ${prevLabel} ${direction} ${formatMetricWithUnit(Math.abs(change), cardUnit, cardUnit === '%' ? 1 : 0)}`;
}

function trendInsight(trendText, mom, isRenewal = false) {
  const direction = mom >= 0 ? '环比上涨' : '环比下降';
  const suffix = isRenewal ? '个百分点' : '%';
  return `${trendText}，${direction} ${Math.abs(Number(mom) || 0).toFixed(1)}${suffix}`;
}

function signedMetricWithUnit(value, unit, decimals = 0) {
  const number = Number(value) || 0;
  const prefix = number > 0 ? '+' : number < 0 ? '-' : '';
  return `${prefix}${formatMetricWithUnit(Math.abs(number), unit, decimals)}`;
}

function targetLabelForCard(card) {
  if (card.key === 'year') return '年度目标';
  if (card.metric === 'yesterdayOpenings' || card.metric === 'monthOpenings') return '月度目标';
  return '月度目标';
}

function buildGoalSummary(card, sel, cardUnit) {
  if (card.progress != null && card.gap != null) {
    const completed = Number(card.value ?? sel.value ?? 0) || 0;
    const gap = Math.max(Number(card.gap) || 0, 0);
    const target = completed + gap;
    const rate = Number(card.progress) || 0;
    return {
      targetLabel: targetLabelForCard(card),
      targetValue: formatMetricWithUnit(target, cardUnit),
      completedLabel: '已完成',
      completedValue: formatMetricWithUnit(completed, cardUnit, card.decimals ?? 0),
      rateLabel: card.progressLabel ?? '完成率',
      rate,
      rateValue: `${rate.toFixed(1)}%`,
      gapLabel: '目标差距',
      gapValue: formatMetricWithUnit(gap, cardUnit),
      gapTone: gap > 0 ? 'risk' : 'good',
    };
  }

  const current = Number(sel.value ?? 0) || 0;
  const previous = Number(sel.prev ?? 0) || 0;
  const changePct = previous ? +(((current - previous) / previous) * 100).toFixed(1) : 0;
  return {
    targetLabel: '当前口径',
    targetValue: formatMetricWithUnit(current, cardUnit, card.decimals ?? 0),
    completedLabel: '上期',
    completedValue: formatMetricWithUnit(previous, cardUnit, card.decimals ?? 0),
    rateLabel: '变化幅度',
    rate: Math.min(Math.abs(changePct), 100),
    rateValue: fmtDelta(changePct),
    gapLabel: '数据说明',
    gapValue: card.sub ?? '已按筛选更新',
    gapTone: 'neutral',
  };
}


// 抽屉卡的目标/完成/差距改用数据库权威口径（/api/analysis/context），
// 与首页总览和右侧 AI 关键事实三方对齐，避免同屏出现两个月度目标。
function canonicalGoalSummary(context, cardUnit) {
  if (context?.revenueFactsAvailable !== true) return null;
  const target = Number(context?.monthTargetWan);
  const completed = Number(context?.monthTotalWan);
  if (!Number.isFinite(target) || !Number.isFinite(completed) || target <= 0) return null;
  const gap = Math.max(target - completed, 0);
  const rate = +((completed / target) * 100).toFixed(1);
  return {
    targetLabel: '月度目标',
    targetValue: formatMetricWithUnit(target, cardUnit),
    completedLabel: '已完成',
    completedValue: formatMetricWithUnit(completed, cardUnit, 1),
    rateLabel: '完成率',
    rate,
    rateValue: `${rate.toFixed(1)}%`,
    gapLabel: '目标差距',
    gapValue: formatMetricWithUnit(gap, cardUnit, 1),
    gapTone: gap > 0 ? 'risk' : 'good',
  };
}

function buildCostSummary(sel, cardUnit) {
  const current = Number(sel.value ?? 0) || 0;
  const previous = Number(sel.prev ?? 0) || 0;
  const diff = current - previous;
  return [
    { label: '当前口径', value: formatMetricWithUnit(current, cardUnit) },
    { label: '上期', value: formatMetricWithUnit(previous, cardUnit) },
    {
      label: '差额',
      value: signedMetricWithUnit(diff, cardUnit),
      tone: diff < 0 ? 'risk' : 'positive',
    },
    {
      label: '全渠道构成',
      value: `全渠道费用 ${KPI.totalCost} 万`,
      tone: 'neutral',
    },
  ];
}

function modalBarColor(active, tokens) {
  return active ? tokens.chartBarCurrent : tokens.chartBarMuted;
}

function resolveAnalysisMonth(point, dim, fallbackMonth) {
  const periodKey = String(point?.periodKey || '');
  if ((dim === 'month' || dim === 'day') && /^\d{4}-\d{2}/.test(periodKey)) {
    return periodKey.slice(0, 7);
  }
  return fallbackMonth;
}

function buildKpiAiPrompts(card, modalTitle, analysisMonth) {
  const isMonthlyRevenue = card.metric === 'recovered' && card.key === 'month';
  const kind = isMonthlyRevenue ? 'revenue' : card.metric === 'renewalRate' ? 'renewal' : null;
  const analysisTargetFor = (intent, webSearch) => (
    kind ? {
      kind,
      month: analysisMonth,
      webSearch,
      ...(isMonthlyRevenue ? { intent } : {}),
    } : undefined
  );
  const prompts = [
    {
      id: 'analyze-card',
      label: '分析这张卡',
      prompt: isMonthlyRevenue
        ? `请只针对「${modalTitle}」做新版回款经营分析：使用净回款、目标、真实日历进度、数据覆盖、渠道目标差距与 ROI/费比；联网核验与未来回款直接相关的政策、平台活动或临近节点，并用【前瞻提示】最多写 1 条。任何大促、政策或季节性只能支持未来机会或待验证假设，不能反向解释已经发生的环比。若订单摘要不可用，明确不能分析订单或客户集中度。`
        : `请只针对「${modalTitle}」这张卡分析目标、结构、数据缺口与下一步动作，不扩展到未提供口径。`,
      analysisTarget: analysisTargetFor('summary', isMonthlyRevenue),
    },
    {
      id: 'gap',
      label: '目标差距',
      prompt: '当前目标差距有多少？只在数据库提供渠道目标时才说明缺口来自哪些渠道；未按渠道维护目标时必须明确无法归因。区分真实日历进度、数据覆盖与未入库天数，再给补救优先级。',
      analysisTarget: analysisTargetFor('gap', false),
    },
    {
      id: 'trend',
      label: '趋势与环比',
      prompt: '请解读当前趋势与环比，先检查报告月是否完整、覆盖区间是否缺自然日。联网只核验可公开追溯的外部背景；外部证据不足时直接说无法确认季节性，禁止把“618后回落”等常识当成已证实原因。',
      analysisTarget: analysisTargetFor('trend', isMonthlyRevenue),
    },
  ];
  if (kind) {
    prompts.push({
      id: 'benchmark',
      label: '行业对标',
      prompt: card.metric === 'recovered'
        ? '请联网检索与本月回款直接相关、可核验的官方政策、平台活动公告与临近电商节点。外部内容只作未来线索或待验证背景，不能覆盖我方实数，也不能证明本月环比原因；每条必须给发布机构、发布日期和官网链接，查不到就写“未查到可靠外部信息”。'
        : '请联网检索中国 SaaS 续费率或 NDR 的可靠行业粗略基准，区分行业估计与我方实数并标注来源；查不到可靠资料就直说。',
      analysisTarget: analysisTargetFor('benchmark', true),
    });
  }
  if (isMonthlyRevenue) {
    prompts.push({
      id: 'orders',
      label: '订单结构',
      prompt: '请先检查订单摘要是否来自真实订单事实。只有可用且可对账时才分析大额订单与客户集中度；若权威来源是日报或公司月度聚合，直接说明当前没有订单级依据，不得把聚合行当订单。',
      analysisTarget: analysisTargetFor('orders', false),
    });
  }
  return prompts;
}

function buildKpiAiSnapshot({
  modalTitle,
  card,
  salesKeys,
  dim,
  sel,
  mom,
  goalSummary,
  series,
  orderRows,
  orderSummary,
}) {
  return {
    meta: META,
    view: modalTitle,
    card: {
      key: card.key,
      title: card.title,
      metric: card.metric,
      unit: card.unit,
      value: card.value ?? null,
      progress: card.progress ?? null,
      gap: card.gap ?? null,
      channelKey: card.channelKey ?? null,
    },
    filters: {
      channels: salesSelectionLabel(salesKeys),
      granularity: DIM_COPY[dim] ?? '月度',
      period: sel.label,
    },
    selected: {
      label: sel.label,
      value: sel.value ?? null,
      prev: sel.prev ?? null,
      momPercent: mom,
    },
    goal: goalSummary,
    series: series.map((point) => ({ label: point.label, value: point.value ?? null, prev: point.prev ?? null })),
    channels: CHANNELS,
    // 仅提供与本卡相关的季节性/同比上下文，不再倾倒成本、版本、续费等无关口径，
    // 避免「分析这张卡」发散成全公司报告。
    context: {
      monthMoM: KPI_DERIVED.monthMoM,
      yearRecovered: KPI.yearRecovered,
      yearTarget: KPI.yearTarget,
      yearCompletion: KPI_DERIVED.yearCompletion,
      lastYearSameRecovered: KPI.lastYearSameRecovered,
      yearYoY: KPI_DERIVED.yearYoY,
      dataGap: '缺少真实月度同比与多年同口径序列，当前无法验证季节性；任何大促或政策节点只能作为待验证背景，不能直接解释已经发生的环比。',
    },
    orders: card.metric === 'recovered' && card.key === 'month' && orderSummary?.available === true
      ? orderRows.slice(0, 30).map((row) => ({
        date: row.date,
        sales: row.salesName,
        customer: row.customerName,
        version: row.versionName,
        channel: row.channelName,
        netRecovered: row.value,
        refund: row.refund,
      }))
      : undefined,
  };
}

export default function KpiModal({ card, onClose }) {
  const tokens = useThemeTokens();
  const isCost = isCostCard(card);
  const isMonthlyRevenue = card.metric === 'recovered' && card.key === 'month';
  const [salesKeys, setSalesKeys] = useState(() => initialSalesKeys(card.channelKey));
  const [version, setVersion] = useState('all');
  // 昨日开户数是日口径卡片，弹层默认也用日粒度，避免点开后看到的是当月总数。
  const initialDim = isCost ? 'month' : card.key === 'year' ? 'year' : card.metric === 'yesterdayOpenings' ? 'day' : 'month';
  const [dim, setDim] = useState(initialDim);
  const isRenewal = card.metric === 'renewalRate';
  const dimForSeries = isCost ? 'month' : dim;
  const modalTitle = isCost ? '投入趋势与环比' : card.key === 'year' ? '年度回款明细' : card.key === 'month' ? '月度回款明细' : card.title;
  const renewalData = useMemo(
    () => (isRenewal ? getRenewalModalData(version, dimForSeries, salesKeys) : null),
    [isRenewal, version, dimForSeries, salesKeys]
  );
  const currentVersionOptions = versionOptions();
  const series = useMemo(() => {
    if (isRenewal) {
      return (renewalData?.breakdown ?? []).map((item) => ({
        label: item.name,
        value: item.rate,
        prev: item.prevRate,
        due: item.due,
        renewed: item.renewed,
        revenue: item.revenue,
        delta: item.delta,
      }));
    }
    return getKpiSeries(card.metric, { salesKeys, dim: dimForSeries });
  }, [card.metric, dimForSeries, isRenewal, renewalData, salesKeys]);
  const [selIndex, setSelIndex] = useState(series.length - 1);
  const [authoritative, setAuthoritative] = useState(null);
  const sel = series[selIndex] ?? series[series.length - 1] ?? { label: '', value: 0, prev: 0 };
  const analysisMonth = resolveAnalysisMonth(sel, dimForSeries, META.businessMonth);

  const stageRef = useRef(null);
  const aiPaneRef = useRef(null);
  const maskRef = useRef(null);
  const chartElRef = useRef(null);
  const chartRef = useRef(null);
  const orderScrollRef = useRef(null);
  const closingRef = useRef(false);

  // 月度回款卡：拉取数据库权威口径，用于覆盖目标/完成/差距，消除与首页和 AI 面板的口径分歧。
  useEffect(() => {
    if (card.metric !== 'recovered' || card.key !== 'month') return undefined;
    setAuthoritative(null);
    let alive = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ kind: 'revenue' });
    if (analysisMonth) params.set('month', analysisMonth);
    (async () => {
      try {
        const res = await authAwareFetch(`/api/analysis/context?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) return;
        const json = await res.json();
        if (alive && json?.data) setAuthoritative(json.data);
      } catch {
        // 取不到权威口径时保持原有展示，不影响弹窗。
      }
    })();
    return () => { alive = false; controller.abort(); };
  }, [analysisMonth, card.metric, card.key]);

  // 筛选变化时默认选中最后一根；续费率柱状图为销售维度对比，普通 KPI 为时间序列。
  useEffect(() => { setSelIndex(Math.max(series.length - 1, 0)); }, [series.length]);

  // GSAP 开场动画：左明细 + 右 AI 面板作为一个整体入场，AI 面板再从右侧轻微滑入，
  // 不出现「先居中再跳成一左一右」的抖动。
  useEffect(() => {
    const tl = gsap.timeline();
    tl.fromTo(maskRef.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.22, ease: 'power3.out' });
    tl.fromTo(
      stageRef.current,
      { autoAlpha: 0, scale: 0.975, y: 10 },
      { autoAlpha: 1, scale: 1, y: 0, duration: 0.24, ease: 'power3.out' },
      '-=0.12'
    );
    if (aiPaneRef.current) {
      tl.fromTo(
        aiPaneRef.current,
        { autoAlpha: 0, x: 28 },
        { autoAlpha: 1, x: 0, duration: 0.28, ease: 'power3.out' },
        '-=0.08'
      );
    }
    return () => tl.kill();
  }, []);

  // 关闭：先反向动画，再调 onClose
  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const tl = gsap.timeline({ onComplete: onClose });
    if (aiPaneRef.current) {
      tl.to(aiPaneRef.current, { autoAlpha: 0, x: 20, duration: 0.14, ease: 'power2.in' });
    }
    tl.to(stageRef.current, { autoAlpha: 0, scale: 0.975, y: 8, duration: 0.18, ease: 'power2.in' }, aiPaneRef.current ? '-=0.06' : 0);
    tl.to(maskRef.current, { autoAlpha: 0, duration: 0.18, ease: 'power2.in' }, '-=0.1');
  }, [onClose]);

  // 对话框键盘契约：打开后把焦点放到可见关闭按钮，Tab 留在弹窗内，Escape 关闭，
  // 卸载后把焦点还给触发卡片。移动端 AI 排在首屏时优先聚焦 AI 区关闭按钮。
  useEffect(() => {
    const previousFocus = document.activeElement;
    const focusTimer = window.setTimeout(() => {
      const closeButton = aiPaneRef.current?.querySelector('.aip-close')
        || stageRef.current?.querySelector('.km-close');
      // AI 面板入场时会短暂 visibility:hidden；等它可见后再聚焦。若用户已经
      // 主动点进弹窗，则不抢走其焦点。
      if (document.activeElement === previousFocus || document.activeElement === document.body) {
        closeButton?.focus({ preventScroll: true });
      }
    }, 360);
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== 'Tab' || !stageRef.current) return;
      let focusable = [...stageRef.current.querySelectorAll(
        'button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      )].filter((node) => node.offsetParent !== null);
      if (!focusable.length) return;
      // 月度回款在手机端把 AI 区视觉上排到明细之前；键盘顺序也按同一分组重排，
      // 避免 Shift+Tab 从 AI 首屏跳到视觉上位于下一屏的明细控件。
      if (
        stageRef.current.classList.contains('km-stage--monthly-revenue')
        && window.matchMedia('(max-width: 760px)').matches
        && aiPaneRef.current
      ) {
        focusable = [
          ...focusable.filter((node) => aiPaneRef.current.contains(node)),
          ...focusable.filter((node) => !aiPaneRef.current.contains(node)),
        ];
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const currentIndex = focusable.indexOf(document.activeElement);
      const nextIndex = event.shiftKey
        ? currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1
        : currentIndex < 0 || currentIndex === focusable.length - 1 ? 0 : currentIndex + 1;
      event.preventDefault();
      (focusable[nextIndex] || (event.shiftKey ? last : first)).focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [handleClose]);

  // ECharts 初始化
  useEffect(() => {
    if (!chartElRef.current) return;
    chartRef.current = echarts.init(chartElRef.current, null, { renderer: 'canvas' });
    const onResize = () => chartRef.current?.resize();
    window.addEventListener('resize', onResize);
    const handler = (p) => setSelIndex(p.dataIndex);
    chartRef.current.on('click', handler);
    return () => {
      window.removeEventListener('resize', onResize);
      chartRef.current?.off('click', handler);
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  // ECharts 渲染/更新
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const option = {
      grid: { left: 10, right: 12, top: 18, bottom: 6, containLabel: true },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidth: 0,
        padding: 0,
        textStyle: { color: tokens.chartText, fontSize: 12, lineHeight: 16 },
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(169,155,255,0.05)' } },
        formatter: (params) => {
          const point = params[0] ?? {};
          const value = point.data?.value ?? point.value ?? 0;
          return `
            <div class="km-chart-tooltip" aria-label="${params[0]?.axisValue ?? ''}${formatMetricWithUnit(value, card.unit, card.decimals ?? 0)}">
              <div class="km-chart-tooltip__title">${params[0]?.axisValue ?? ''}</div>
              <div class="km-chart-tooltip__row"><span></span><strong>${formatMetricWithUnit(value, card.unit, card.decimals ?? 0)}</strong></div>
            </div>
          `;
        },
        extraCssText: 'padding:0;border:0;background:transparent;box-shadow:none;pointer-events:none;',
      },
      xAxis: {
        type: 'category',
        data: series.map((d) => d.label),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.08)' } },
        axisTick: { show: false },
        axisLabel: { color: 'rgba(255,255,255,0.30)', fontSize: 11, margin: 10 },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisLabel: { color: 'rgba(255,255,255,0.30)', fontSize: 11, formatter: isRenewal ? '{value}%' : undefined },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.028)' } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 38,
          data: series.map((d, i) => ({
            value: d.value,
            itemStyle: {
              color: modalBarColor(i === selIndex, tokens),
              borderRadius: [8, 8, 3, 3],
              opacity: i === selIndex ? 1 : 0.48,
              shadowBlur: i === selIndex ? 16 : 0,
              shadowColor: i === selIndex ? 'rgba(155,123,255,0.22)' : 'transparent',
            },
          })),
          emphasis: {
            focus: 'series',
            itemStyle: {
              color: modalBarColor(true, tokens),
              opacity: 1,
            },
          },
          animationDuration: 520,
          animationDelay: (index) => index * 24,
          animationEasing: 'cubicOut',
        },
      ],
    };
    chart.setOption(option, true);
  }, [series, selIndex, isRenewal, tokens, card.unit, card.decimals]);

  // headline 取数
  const mom = isRenewal
    ? +(sel.value - (sel.prev ?? 0)).toFixed(1)
    : (sel.prev ? +(((sel.value - sel.prev) / sel.prev) * 100).toFixed(1) : 0);
  const headlineValue = card.unit === '%' ? Number(sel.value ?? 0).toFixed(card.decimals ?? 1) : sel.value;
  const renewalOverview = renewalData?.overview;
  const goalSummary = authoritative
    ? canonicalGoalSummary(authoritative, card.unit)
    : buildGoalSummary(card, sel, card.unit);
  const costSummary = isCost ? buildCostSummary(sel, card.unit) : [];
  const trendText = trendDescription(series, selIndex, sel, card.unit);
  const scope = scopeText({
    salesKeys,
    dim: dimForSeries,
    selectedLabel: sel.label,
    extra: isRenewal && version !== 'all'
      ? [currentVersionOptions.find((option) => option.value === version)?.label]
      : [],
  });
  const insight = trendInsight(trendText, mom, isRenewal);
  const orderRows = useMemo(() => (
    card.metric === 'recovered'
      ? getRevenueOrderRows({
        salesKeys,
        dim: dimForSeries,
        selectedLabel: sel.label,
        selectedPeriodKey: sel.periodKey,
      })
      : []
  ), [card.metric, dimForSeries, salesKeys, sel.label, sel.periodKey]);
  const [orderPage, setOrderPage] = useState(0);
  const orderPageCount = Math.max(1, Math.ceil(orderRows.length / ORDER_PAGE_SIZE));
  const visibleOrderRows = useMemo(() => {
    const start = orderPage * ORDER_PAGE_SIZE;
    return orderRows.slice(start, start + ORDER_PAGE_SIZE);
  }, [orderPage, orderRows]);
  const orderRangeStart = orderRows.length ? orderPage * ORDER_PAGE_SIZE + 1 : 0;
  const orderRangeEnd = Math.min((orderPage + 1) * ORDER_PAGE_SIZE, orderRows.length);

  useEffect(() => { setOrderPage(0); }, [dimForSeries, salesKeys, sel.label]);

  const changeOrderPage = (nextPage) => {
    setOrderPage(Math.max(0, Math.min(nextPage, orderPageCount - 1)));
    orderScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  };

  const aiPrompts = buildKpiAiPrompts(card, modalTitle, analysisMonth);
  const aiSnapshot = buildKpiAiSnapshot({
    modalTitle,
    card,
    salesKeys,
    dim: dimForSeries,
    sel,
    mom,
    goalSummary,
    series,
    orderRows,
    orderSummary: authoritative?.orderSummary,
  });
  const aiIntro = {
    id: 'intro',
    role: 'assistant',
    content: `我可以基于「${modalTitle}」当前的筛选、趋势和明细做分析。点上方快捷问题，或直接提问。`,
  };

  return (
    <div className="km-overlay" role="dialog" aria-modal="true" aria-labelledby="kpi-modal-title">
      <div className="km-mask" ref={maskRef} onClick={handleClose} />
      <div className={`km-stage${isMonthlyRevenue ? ' km-stage--monthly-revenue' : ''}`} ref={stageRef}>
      <div className="km-card">
        <div className="km-head">
          <div className="km-title-wrap">
            <h3 className="km-title" id="kpi-modal-title">{modalTitle}</h3>
            <p className="km-subtitle">{modalSubtitle(card, dimForSeries, isRenewal)}</p>
          </div>
          <button type="button" className="km-close" aria-label="关闭" onClick={handleClose}>
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="km-controls">
          {isRenewal ? (
            <div className="km-filter-group">
              <span className="km-filter-label">版本</span>
              <Segmented options={currentVersionOptions} value={version} onChange={setVersion} />
            </div>
          ) : null}
          <div className="km-filter-group">
            <span className="km-filter-label">渠道</span>
            <MultiSegmented options={SALES_FILTER_OPTS} value={salesKeys} onChange={setSalesKeys} />
          </div>
          <div className="km-filter-group">
            <span className="km-filter-label">粒度</span>
            <Segmented options={isCost ? COST_DIM_OPTS : DIM_OPTS} value={dim} onChange={setDim} />
          </div>
        </div>

        <div className="km-metric-section">
          <div className="km-metric-main">
            <span className="km-time-tag">{sel.label}</span>
            <div className="km-metric-copy">
              <span className="km-hl-value">
                {formatMetricNumber(headlineValue, card.unit, card.decimals ?? 0)}
                <span className="km-hl-unit">{card.unit}</span>
              </span>
              <span className="km-hl-label">{metricLabel(card, dimForSeries, isRenewal)}</span>
              <span className="km-scope-line">当前筛选：{scope}</span>
              <span className="km-hl-insight">{insight}</span>
            </div>
          </div>
          <div className="km-trend-card">
            <span className="km-trend-label">{isRenewal ? '较上期' : MOM_LABEL[dimForSeries]}</span>
            <span className={`km-trend-value ${mom >= 0 ? 'up' : 'down'}`}>{fmtDelta(mom)}</span>
            <span className="km-trend-desc">{trendText}</span>
          </div>
        </div>

        <div className={`km-chart${isRenewal ? ' km-chart--renewal' : ''}`} ref={chartElRef} />

        {isCost ? (
          <div className="km-summary km-summary--plain">
            {costSummary.map((item) => (
              <div className={`km-summary-cell${item.tone ? ` km-summary-cell--${item.tone}` : ''}`} key={item.label}>
                <span className="km-summary-label">{item.label}</span>
                <b className="km-summary-value">{item.value}</b>
              </div>
            ))}
          </div>
        ) : (
          <div className="km-summary">
            <div className="km-summary-cell">
              <span className="km-summary-label">{goalSummary.targetLabel}</span>
              <b className="km-summary-value">{goalSummary.targetValue}</b>
            </div>
            <div className="km-summary-cell km-summary-cell--progress">
              <span className="km-summary-label">{goalSummary.completedLabel}</span>
              <b className="km-summary-value">
                {goalSummary.completedValue}
                <em>{goalSummary.rateValue}</em>
              </b>
              <span className="km-summary-progress" aria-label={`${goalSummary.rateLabel} ${goalSummary.rateValue}`}>
                <span
                  className="km-summary-progress-fill"
                  style={{
                    width: `${Math.min(Number(goalSummary.rate) || 0, 100)}%`,
                    background: progressFill(goalSummary.rate),
                  }}
                />
              </span>
            </div>
            <div className={`km-summary-cell km-summary-cell--${goalSummary.gapTone}`}>
              <span className="km-summary-label">{goalSummary.gapLabel}</span>
              <b className="km-summary-value">{goalSummary.gapValue}</b>
            </div>
          </div>
        )}

        {isRenewal && (
          <>
            <div className="km-renewal-list" aria-label="销售续费率明细">
              {series.map((item, index) => (
                <button
                  type="button"
                  className={`km-renewal-row${index === selIndex ? ' km-renewal-row--active' : ''}`}
                  onClick={() => setSelIndex(index)}
                  key={item.label}
                >
                  <span className="km-renewal-row-name">{item.label}</span>
                  <b>{Number(item.value ?? 0).toFixed(1)}%</b>
                  <span>到期 {item.due ?? 0} 单</span>
                  <span>已续 {item.renewed ?? 0} 单</span>
                  <span>续费 {item.revenue ?? 0} 万</span>
                </button>
              ))}
            </div>

            <div className="km-renewal">
              <div className="km-renewal-cell">
                <span>当前筛选总续费率</span>
                <b>{Number(renewalOverview?.rate ?? 0).toFixed(1)}%</b>
              </div>
              <div className="km-renewal-cell">
                <span>{sel.label}到期客户</span>
                <b>{sel.due ?? 0}<i>单</i></b>
              </div>
              <div className="km-renewal-cell">
                <span>{sel.label}已续客户</span>
                <b>{sel.renewed ?? 0}<i>单</i></b>
              </div>
              <div className="km-renewal-cell">
                <span>{sel.label}未续客户</span>
                <b>{Math.max((sel.due ?? 0) - (sel.renewed ?? 0), 0)}<i>单</i></b>
              </div>
              <div className="km-renewal-cell">
                <span>{sel.label}续费金额</span>
                <b>{sel.revenue ?? 0}<i>万</i></b>
              </div>
            </div>
          </>
        )}

        {card.metric === 'recovered'
          && orderRows.length > 0
          && (card.key !== 'month' || authoritative?.orderSummary?.available === true) && (
          <div className="km-order-detail" aria-label="自营收入订单明细">
            <div className="km-order-detail__head">
              <span>自营收入明细</span>
              <b>第 {orderRangeStart}-{orderRangeEnd} 条，共 {orderRows.length} 条</b>
            </div>
            <div className="km-order-detail__scroll" ref={orderScrollRef}>
              <table className="km-order-detail__table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>销售</th>
                    <th>客户</th>
                    <th>企微群</th>
                    <th>福客负责人</th>
                    <th>版本</th>
                    <th>订单号</th>
                    <th>销售业绩(万)</th>
                    <th>价格(万)</th>
                    <th>退款(万)</th>
                    <th>净回款(万)</th>
                    <th>线索来源</th>
                    <th>其他说明</th>
                    <th>备注</th>
                    <th>来源行</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOrderRows.map((row, index) => (
                    <tr key={`${row.orderNo || 'order'}-${row.date || row.yearMonth}-${index}`}>
                      <td>{compactText(row.date)}</td>
                      <td>{compactText(row.salesName)}</td>
                      <td title={compactText(row.customerName)}>{compactText(row.customerName)}</td>
                      <td title={compactText(row.groupName)}>{compactText(row.groupName)}</td>
                      <td title={compactText(row.systemOwnerName)}>{compactText(row.systemOwnerName)}</td>
                      <td>{compactText(row.versionName)}</td>
                      <td title={compactText(row.orderNo)}>{compactText(row.orderNo)}</td>
                      <td>{formatWanCell(row.salesAmount)}</td>
                      <td>{formatWanCell(row.price)}</td>
                      <td>{formatWanCell(row.refund)}</td>
                      <td>{formatWanCell(row.value)}</td>
                      <td>{compactText(row.channelName)}</td>
                      <td title={compactText(row.otherNote)}>{compactText(row.otherNote)}</td>
                      <td title={compactText(row.remark)}>{compactText(row.remark)}</td>
                      <td>{row.sourceSheet && row.sourceRowNo ? `${row.sourceSheet}!${row.sourceRowNo}` : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {orderPageCount > 1 && (
              <div className="km-order-detail__pagination" aria-label="自营收入明细分页">
                <button
                  type="button"
                  aria-label="上一页"
                  title="上一页"
                  disabled={orderPage === 0}
                  onClick={() => changeOrderPage(orderPage - 1)}
                >
                  <AppIcon name="chevronLeft" size={16} />
                </button>
                <span>{orderPage + 1} / {orderPageCount}</span>
                <button
                  type="button"
                  aria-label="下一页"
                  title="下一页"
                  disabled={orderPage >= orderPageCount - 1}
                  onClick={() => changeOrderPage(orderPage + 1)}
                >
                  <AppIcon name="chevronRight" size={16} />
                </button>
              </div>
            )}
          </div>
        )}

        {card.metric === 'recovered'
          && card.key === 'month'
          && authoritative?.orderSummary?.available === false && (
          <div className="km-order-detail km-order-detail--empty" aria-label="订单明细不可用">
            <div className="km-order-detail__head">
              <span>订单明细</span>
              <b>当前不可分析</b>
            </div>
            <p>{authoritative.orderSummary.reason}</p>
          </div>
        )}
      </div>

        <aside className="km-ai-pane" ref={aiPaneRef}>
          <AiAnalysisPanel
            title="AI 经营分析"
            subtitle={
              isMonthlyRevenue
                ? `权威数据判断 · ${modalTitle}`
                : `通义 Qwen3.7 Max · ${modalTitle}`
            }
            autoRunFirst
            snapshot={aiSnapshot}
            analysisTarget={
              isMonthlyRevenue
                ? {
                    kind: 'revenue',
                    month: analysisMonth,
                    webSearch: false,
                    intent: 'question',
                  }
                : card.metric === 'renewalRate'
                  ? { kind: 'renewal', month: analysisMonth, webSearch: false }
                  : undefined
            }
            quickPrompts={aiPrompts}
            intro={aiIntro}
            onClose={handleClose}
          />
        </aside>
      </div>
    </div>
  );
}
