/*
 * 更新时间: 2026-07-17 19:20:00 CST
 * 更新内容: 交付看板支持由全局经营月份受控，避免总览与交付显示不同月份。
 */
import { useEffect, useMemo, useState } from 'react';

import {
  DEFAULT_PRESALE_TRIAL_MONTH,
  PRESALE_TRIAL_MONTH_OPTIONS,
  TRIAL_AGE_BANDS,
  applyAgeBandFilter,
  loadPresaleTrialDashboard,
} from '../data/presaleTrialDelivery';
import { CATEGORICAL, CATEGORICAL_LIGHT, useThemeTokens } from '../lib/theme';
import EChart from './EChart';
import GlassSelect from './GlassSelect.jsx';
import Segmented from './Segmented';
import './DeliveryPanel.css';

const DISTRIBUTION_OPTIONS = [
  { value: 'count', label: '当前用户数' },
  { value: 'amount', label: '本月预计额' },
];

// 月度成交率的分母按试用账龄筛：勾掉哪一档，那一档的可能成交与它自己的成交一起离开。
// 默认全选 —— 默认口径必须是「所有在试账号」，缩小分母得由人主动点，不能悄悄替他决定。
const AGE_BAND_OPTIONS = TRIAL_AGE_BANDS.map((band) => ({ value: band.key, label: band.label }));
const ALL_AGE_BAND_KEYS = AGE_BAND_OPTIONS.map((option) => option.value);

/** 月度成交率图的三条系列，名字必须与 option.series 的 name 逐字一致。 */
const MONTHLY_SERIES_LEGEND = [
  { name: '可能成交合计', tone: 'slate' },
  { name: '当月成交', tone: 'violet' },
  { name: '当月成交率', tone: 'magenta' },
];

/**
 * 月度成交率图的图例：ECharts 自带图例画在画布里，账龄开关只能放到卡片头部，
 * 两者一个在画布内一个在画布外，永远排不到同一行。所以关掉自带图例
 * （`legend.show = false`，但 `legend.selected` 仍然管系列显隐），
 * 用一行 HTML 把系列开关和账龄开关并排画出来，样式统一。
 *
 * 账龄那组单独框起来并冠以「账龄」：它们筛的是分母口径，和左边三个「显/隐系列」
 * 不是一回事，混在一排没有分隔会被当成还有四条系列没画出来。
 * 四个方块同为 slate —— 四档都是「可能成交合计」那根柱的一部分。
 */
function MonthlyRateLegend({ seriesSelected, onSeriesToggle, ageKeys, onAgeToggle, tokens }) {
  const palette = tokens.theme === 'light' ? CATEGORICAL_LIGHT : CATEGORICAL;
  const toneColor = { slate: palette.slate, violet: palette.violet, magenta: palette.magenta };
  const toggleAge = (key) => {
    const next = ageKeys.includes(key) ? ageKeys.filter((item) => item !== key) : [...ageKeys, key];
    // 至少留一档，全关掉分母就空了
    if (next.length) onAgeToggle?.(next);
  };

  return (
    <div className="dlv-chart-legend">
      {MONTHLY_SERIES_LEGEND.map((item) => (
        <button
          key={item.name}
          type="button"
          className="dlv-chart-legend__btn"
          aria-pressed={seriesSelected[item.name] !== false}
          onClick={() => onSeriesToggle?.(item.name)}
        >
          <i aria-hidden="true" style={{ background: toneColor[item.tone] }} />
          {item.name}
        </button>
      ))}
      <span className="dlv-chart-legend__group" role="group" aria-label="按试用账龄筛选分母">
        <span className="dlv-chart-legend__group-label">账龄</span>
        {AGE_BAND_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className="dlv-chart-legend__btn"
            aria-pressed={ageKeys.includes(option.value)}
            onClick={() => toggleAge(option.value)}
          >
            <i aria-hidden="true" style={{ background: palette.slate }} />
            {option.label}
          </button>
        ))}
      </span>
    </div>
  );
}

const EXPIRY_FILTER_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'near', label: '临期' },
  { value: 'overdue', label: '超期' },
];

// 所选月一行售前明细都没导入时的统一文案：0 会被读成「一个都没转化」，必须说清是没有数据。
// 只用在纯 Excel 口径的卡片上；成交版本占比走 conversionEvents，不受本月导没导入影响。
const PRESALE_DETAIL_MISSING_HINT = '本月未导入售前明细';

// 渠道色与经营总览的 CHANNEL_STRUCTURE_STYLES 保持一致：同一个渠道在整个驾驶舱里必须是同一个颜色。
// 待归属固定用中性灰。原先是 4 色按下标循环，5 个渠道时第 5 片「待归属」回卷成第 1 片「线上」
// 的同一个紫，而中间两片取 --semantic-capacity 与 --chart-cyan，是两个几乎分不出的蓝。
const CHANNEL_COLORS = {
  online: CATEGORICAL.violet,
  south: CATEGORICAL.cyan,
  east: CATEGORICAL.magenta,
  agent: CATEGORICAL.amber,
  unassigned: CATEGORICAL.slate,
};
const CHANNEL_COLORS_LIGHT = {
  online: CATEGORICAL_LIGHT.violet,
  south: CATEGORICAL_LIGHT.cyan,
  east: CATEGORICAL_LIGHT.magenta,
  agent: CATEGORICAL_LIGHT.amber,
  unassigned: CATEGORICAL_LIGHT.slate,
};
// 出现映射外的新渠道键时按这个顺序补色，不回卷到上面已用过的五个颜色。
const CHANNEL_OVERFLOW_COLORS = [CATEGORICAL.indigo, CATEGORICAL.blue, CATEGORICAL.slateDim];
const CHANNEL_OVERFLOW_COLORS_LIGHT = [CATEGORICAL_LIGHT.indigo, CATEGORICAL_LIGHT.blue, CATEGORICAL_LIGHT.slateDim];

// 成交版本环图按下标取色。原先取 accentStart / accentMid / accentLine 三档品牌紫，
// 浅色主题下 --accent-start 与 --accent-mid 解析成同一个值，三片扇形直接糊成一片。
const VERSION_COLORS = [
  CATEGORICAL.violet, CATEGORICAL.cyan, CATEGORICAL.magenta, CATEGORICAL.amber,
  CATEGORICAL.indigo, CATEGORICAL.blue, CATEGORICAL.slate,
];
const VERSION_COLORS_LIGHT = [
  CATEGORICAL_LIGHT.violet, CATEGORICAL_LIGHT.cyan, CATEGORICAL_LIGHT.magenta, CATEGORICAL_LIGHT.amber,
  CATEGORICAL_LIGHT.indigo, CATEGORICAL_LIGHT.blue, CATEGORICAL_LIGHT.slate,
];
function isLightTheme(tokens) {
  return tokens?.theme === 'light';
}

function channelColor(channelKey, index, tokens) {
  const light = isLightTheme(tokens);
  const mapped = (light ? CHANNEL_COLORS_LIGHT : CHANNEL_COLORS)[channelKey];
  if (mapped) return mapped;
  const overflow = light ? CHANNEL_OVERFLOW_COLORS_LIGHT : CHANNEL_OVERFLOW_COLORS;
  return overflow[index % overflow.length];
}

function versionColor(index, tokens) {
  const list = isLightTheme(tokens) ? VERSION_COLORS_LIGHT : VERSION_COLORS;
  return list[index % list.length];
}

const TONE_NAMES = new Set(['good', 'warn', 'risk', 'neutral', 'info', 'primary']);
const DEFAULT_DELIVERY_LOADER = loadPresaleTrialDashboard;

function safeTone(tone) {
  return TONE_NAMES.has(tone) ? tone : 'neutral';
}

function formatInt(value) {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function formatWan(value) {
  return `${(Number(value) || 0).toFixed(2)}万`;
}

function formatPct(value) {
  return `${(Number(value) || 0).toFixed(1)}%`;
}

function ratio(value, total) {
  return total > 0 ? (Number(value || 0) / total) * 100 : 0;
}

function compactMonthLabel(label) {
  const month = String(label || '').match(/(\d{1,2})月/);
  return month ? `${Number(month[1])}月` : String(label || '');
}

function buildDistributionOption({ snapshot, metric, selectedChannel, tokens }) {
  const totalCount = snapshot.distribution.reduce((sum, item) => sum + Number(item.count || 0), 0);
  const totalAmount = snapshot.distribution.reduce((sum, item) => sum + Number(item.expectedAmountWan || 0), 0);

  return {
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: `${snapshot.monthLabel}当前试用用户渠道构成与本月预计金额`,
    },
    tooltip: {
      trigger: 'item',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const item = params.data;
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:8px">${item.name}</div>`,
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}"><span>当前试用</span><b style="color:${tokens.text}">${formatInt(item.count)}个 · ${formatPct(ratio(item.count, totalCount))}</b></div>`,
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}"><span>本月预计</span><b style="color:${tokens.semanticGoal}">${formatWan(item.expectedAmountWan)} · ${formatPct(ratio(item.expectedAmountWan, totalAmount))}</b></div>`,
        ].join('');
      },
    },
    series: [
      {
        name: '当前试用用户分布',
        type: 'pie',
        radius: ['58%', '82%'],
        center: ['50%', '51%'],
        startAngle: 90,
        clockwise: true,
        minAngle: 3,
        padAngle: 2,
        stillShowZeroSum: false,
        selectedMode: 'single',
        selectedOffset: 4,
        label: { show: false },
        labelLine: { show: false },
        emphasis: { scale: true, scaleSize: 4 },
        itemStyle: {
          borderColor: tokens.theme === 'light' ? '#F3F6FA' : '#0B1020',
          borderWidth: 2,
          borderRadius: 5,
          shadowBlur: 5,
          shadowColor: 'rgba(0,0,0,.18)',
        },
        data: snapshot.distribution.map((item, index) => ({
          ...item,
          value: metric === 'amount' ? item.expectedAmountWan : item.count,
          selected: item.key === selectedChannel,
          itemStyle: { color: channelColor(item.key, index, tokens) },
        })),
      },
    ],
  };
}

function buildConversionVersionOption({ rows, scopeName, tokens }) {
  const total = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);

  return {
    backgroundColor: 'transparent',
    animationDuration: 0,
    animationDurationUpdate: 280,
    animationEasingUpdate: 'cubicOut',
    aria: {
      enabled: true,
      description: `${scopeName}本月成交客户购买版本占比`,
    },
    tooltip: {
      trigger: 'item',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => (
        `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:7px">${params.data.name}</div>`
        + `<div style="color:${tokens.muted}">${formatInt(params.data.count)}个 · ${formatPct(ratio(params.data.count, total))}</div>`
      ),
    },
    series: [
      {
        name: '成交版本占比',
        type: 'pie',
        radius: ['58%', '82%'],
        center: ['50%', '51%'],
        startAngle: 90,
        clockwise: true,
        minAngle: 3,
        padAngle: 2,
        stillShowZeroSum: false,
        label: { show: false },
        labelLine: { show: false },
        emphasis: { scale: true, scaleSize: 4 },
        itemStyle: {
          borderColor: tokens.theme === 'light' ? '#F3F6FA' : '#0B1020',
          borderWidth: 2,
          borderRadius: 5,
          shadowBlur: 5,
          shadowColor: 'rgba(0,0,0,.18)',
        },
        data: rows.map((row, index) => ({
          ...row,
          value: row.count,
          itemStyle: { color: versionColor(index, tokens) },
        })),
      },
    ],
  };
}

const COHORT_COVERAGE_NOTE = {
  preTracking: '这批账号的成交发生在成交追踪开始之前，全部落进「正式版·无成交记录」，算不出成交率',
  postTracking: '这批账号的试用期还没走完成交追踪的终点，一笔成交都还观察不到，算不出成交率',
  accruing: '这批账号还在继续成交，成交追踪窗口尚未覆盖完，当前成交率是下限',
  covered: '',
};

// 队列图与月度成交率图上下叠着看，两条月份轴必须逐列对齐，所以共用一套固定边距。
// 不能用 containLabel：它按各自 y 轴标签的宽度收缩绘图区，一边最大 500、另一边 1800，
// 标签宽度差一截，同一个月份就会错开十来个像素，两张图对不上。
// left 52 够放到「1,800」，right 46 够放右轴的百分比。
const PAIRED_TREND_GRID = { top: 34, left: 52, right: 46, bottom: 26, containLabel: false };

// 队列图：一个 x 位置 = 一个开通月 = 同一批账号，四段堆叠就是这批账号今天的去向。
// 成交率因此是这根柱自己的算术（已成交 ÷ 去向已知三段），读者能在图上除出来。
//
// 「正式版·无成交记录」单独一段、不进分子也不进分母：里面既有从没试用过的直签，
// 也有等级历史（2026-07-27 起）和售前 deal_at（2026-05 起）都覆盖不到的旧成交，
// 现有数据分不开。这一段有多高，成交率的不确定性就有多大——所以再画一条下界虚线
// （把整段都当成没成交），真值落在两条线之间的带里。
function buildAccountConversionTrendOption({ trend, tokens }) {
  const palette = tokens.theme === 'light' ? CATEGORICAL_LIGHT : CATEGORICAL;
  const labels = trend.map((row) => row.monthKey.slice(2));
  const hasAnyRate = trend.some((row) => row.conversionRate != null);
  const unknownColor = tokens.theme === 'light' ? 'rgba(100,116,139,.16)' : CATEGORICAL.slateFaint;
  // textColor 与柱子的填充色分开：去向不明那段的填充只有 .16~.18 透明度，涂在柱子上
  // 刚好读作「没算进去」，但同一个色值拿去写 tooltip 里的数字就糊成一片，根本看不清。
  const segments = [
    { name: '已成交', key: 'won', color: palette.violet },
    { name: '仍在试', key: 'stillTrial', color: palette.cyan },
    { name: '试用到期未成交', key: 'lapsed', color: palette.slate },
    { name: '正式版·无成交记录', key: 'officialUnknown', color: unknownColor, textColor: palette.slate },
  ];
  // 空心点 = 队列还在成交，实心点 = 观察窗已走完。同一条线上用符号区分，不另开图例。
  const ratePoint = (row) => (row.conversionRate == null ? null : {
    value: row.conversionRate,
    symbol: row.coverage === 'covered' ? 'circle' : 'emptyCircle',
    symbolSize: row.coverage === 'covered' ? 8 : 9,
  });

  return {
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: '按开通月份分组的试用队列去向：已成交、仍在试、试用到期未成交、正式版无成交记录，以及该队列的成交率',
    },
    grid: PAIRED_TREND_GRID,
    legend: {
      top: 0,
      right: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: tokens.muted, fontSize: 11 },
      data: [...segments.map((segment) => segment.name), '队列成交率'],
    },
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const row = trend[params?.[0]?.dataIndex ?? 0];
        if (!row) return '';
        const line = (name, value, color) => (
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}">`
          + `<span>${name}</span><b style="color:${color || tokens.text}">${value}</b></div>`
        );
        const note = (text) => (
          `<div style="margin-top:7px;color:${tokens.muted};font-size:11px;max-width:220px;line-height:1.5">${text}</div>`
        );
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:8px">${row.monthLabel} 开通的账号</div>`,
          ...segments.map((segment) => line(
            segment.name,
            `${formatInt(row[segment.key])}个`,
            segment.textColor || segment.color,
          )),
          line('去向已知合计', `${formatInt(row.knownCohort)}个`, tokens.text),
          row.conversionRate == null
            ? ''
            : line(
              '队列成交率',
              `${formatPct(row.conversionRate)}（${formatInt(row.won)} ÷ ${formatInt(row.knownCohort)}）`,
              palette.magenta,
            ),
          row.conversionRateLow == null || row.officialUnknown === 0
            ? ''
            : line('下界（去向不明全算未成交）', formatPct(row.conversionRateLow), tokens.muted),
          COHORT_COVERAGE_NOTE[row.coverage] ? note(COHORT_COVERAGE_NOTE[row.coverage]) : '',
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: tokens.chartAxis } },
      axisTick: { show: false },
      axisLabel: { color: tokens.muted, fontSize: 10, interval: 0, hideOverlap: true },
    },
    yAxis: [
      {
        type: 'value',
        name: '账号数',
        nameTextStyle: { color: tokens.muted, fontSize: 11, align: 'left' },
        minInterval: 1,
        splitLine: { lineStyle: { color: tokens.chartGrid, type: 'dashed' } },
        axisLabel: { color: tokens.muted, fontSize: 11 },
      },
      {
        // 不给轴名：右上角就是图例，再写一遍会叠在一起；轴标签的 % 已经说明了单位。
        type: 'value',
        min: 0,
        max: 100,
        splitLine: { show: false },
        axisLabel: { color: tokens.muted, fontSize: 11, formatter: '{value}%' },
      },
    ],
    series: [
      ...segments.map((segment, index) => ({
        name: segment.name,
        type: 'bar',
        stack: 'cohort',
        yAxisIndex: 0,
        barMaxWidth: 26,
        itemStyle: {
          color: segment.color,
          // 只有最上面一段收圆角，中间段收圆角会在堆叠里割出缝。
          borderRadius: index === segments.length - 1 ? [3, 3, 0, 0] : 0,
          // 去向不明那段描虚线边：低透明度的填充在深色底上跟背景糊成一片，
          // 看着像柱子被截断，而不像「这一段没算进成交率」。
          ...(segment.key === 'officialUnknown'
            ? { borderColor: palette.slate, borderWidth: 1, borderType: 'dashed' }
            : {}),
        },
        data: trend.map((row) => row[segment.key]),
      })),
      {
        // 率线用品红：柱子里已经有一根品牌紫，两者在图例里分不出来。
        // connectNulls 保持 false —— 追踪不到的月份必须断开，连起来等于凭空补一段趋势。
        name: '队列成交率',
        type: 'line',
        yAxisIndex: 1,
        z: 5,
        smooth: false,
        connectNulls: false,
        lineStyle: { width: 2.4, color: palette.magenta },
        itemStyle: { color: palette.magenta },
        data: trend.map(ratePoint),
        silent: !hasAnyRate,
      },
      {
        // 下界：把「正式版·无成交记录」整段都当成没成交。真值在两条线之间。
        name: '队列成交率下界',
        type: 'line',
        yAxisIndex: 1,
        smooth: false,
        connectNulls: false,
        symbol: 'none',
        lineStyle: { width: 1.2, type: 'dashed', color: palette.magenta, opacity: 0.5 },
        data: trend.map((row) => row.conversionRateLow),
        tooltip: { show: false },
        silent: true,
      },
    ],
  };
}

// 月度成交率：一条**成交月**轴，分母、分子、成交率三样放在一起。
//
// 分母与分子并排画在**同一根从 0 起的线性刻度**上，柱高之比就是真实之比：
// 6 月 52 对 1296，分子只有 4% 柱高——这就是它本来的样子。
// 曾改成对数刻度想让两根柱都「看得见」，结果 25 倍的差距被压成视觉上不到 2 倍，
// 把很差的转化画得挺好看。宁可分子矮到几乎看不见，也不能把比例画歪。
// 准确数值由柱顶的数字和 tooltip 给出，不需要靠柱高去估。
//
// 试用账龄四档不画成堆叠柱，只进 tooltip：这张图是用来比分子分母的，
// 再叠一层构成会把主对比淹掉。要看构成就 hover。
function buildMonthlyRateOption({ trend, tokens, selectedAgeBands = null, seriesSelected = {} }) {
  const palette = tokens.theme === 'light' ? CATEGORICAL_LIGHT : CATEGORICAL;
  const labels = trend.map((row) => row.monthKey.slice(2));
  const hasAnyRate = trend.some((row) => row.conversionRate != null);
  // 只在 tooltip 里用来拆分母的构成，不再作为可见系列，因此也不带颜色：
  // 图上没有对应的柱子，配色只会让人去找它对应哪一段。
  const bands = [
    { key: 'new', name: '本月新开' },
    { key: 'd60', name: '开通 0-2 月' },
    { key: 'd180', name: '开通 2-6 月' },
    { key: 'old', name: '开通 6 月以上' },
  ];
  // 被勾掉的档仍然列在 tooltip 里，只是标成已排除：看不见被排除了什么，
  // 就没法判断眼前这个率是从多大的盘子里算出来的。
  const isBandOn = (key) => !selectedAgeBands?.length || selectedAgeBands.includes(key);
  const excludedBands = bands.filter((band) => !isBandOn(band.key));
  // 空心点 = 追踪窗口只覆盖了本月一部分，实心点 = 整月都覆盖到。
  const ratePoint = (row) => (row.conversionRate == null ? null : {
    value: row.conversionRate,
    symbol: row.coverage === 'covered' ? 'circle' : 'emptyCircle',
    symbolSize: row.coverage === 'covered' ? 8 : 9,
  });

  return {
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: '按成交月份的当月可能成交数、当月成交数（对数刻度并排）与当月成交率',
    },
    // 左右与队列图共用同一套边距，两张图逐列对齐；顶部收窄，因为图例挪到画布外面了。
    // containLabel 会按轴标签宽度收绘图区，必须关掉。
    grid: { ...PAIRED_TREND_GRID, top: 18 },
    // 自带图例不画：它在画布里，账龄开关在画布外，两者永远排不到同一行。
    // 但 legend 组件本身要留着 —— `selected` 仍然是系列显隐的开关，由外面那行 HTML 驱动。
    legend: {
      show: false,
      data: ['可能成交合计', '当月成交', '当月成交率'],
      selected: seriesSelected,
    },
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const row = trend[params?.[0]?.dataIndex ?? 0];
        if (!row) return '';
        const line = (name, value, color) => (
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}">`
          + `<span>${name}</span><b style="color:${color || tokens.text}">${value}</b></div>`
        );
        const divider = `<div style="margin:7px 0 5px;border-top:1px solid ${tokens.chartTooltipBorder}"></div>`;
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:8px">${row.monthLabel} 成交</div>`,
          line('当月成交', `${formatInt(row.deals)}`, palette.violet),
          line(
            excludedBands.length ? '可能成交（已筛账龄）' : '可能成交合计',
            `${formatInt(row.pool)}`,
            palette.slate,
          ),
          row.conversionRate == null
            ? ''
            : line('当月成交率', formatPct(row.conversionRate), palette.magenta),
          // 账龄构成只在这里出现：图上不画，hover 才展开
          divider,
          `<div style="color:${tokens.muted};font-size:11px;margin-bottom:3px">按试用账龄拆分（成交 / 可能）</div>`,
          ...bands.map((band) => {
            const cell = row.bands[band.key] || { pool: 0, deals: 0 };
            const rate = row.conversionRate == null || cell.pool === 0
              ? ''
              : ` · ${formatPct((cell.deals / cell.pool) * 100)}`;
            // 不上色：账龄已经不画成柱子了，颜色在图上没有对应物，涂了只会让人去找它对应哪一段。
            const off = !isBandOn(band.key);
            return line(
              `${band.name}${off ? '（已排除）' : ''}`,
              `${formatInt(cell.deals)} / ${formatInt(cell.pool)}${rate}`,
              off ? tokens.faint : undefined,
            );
          }),
          excludedBands.length
            ? `<div style="margin-top:6px;color:${tokens.muted};font-size:11px">`
              + `已排除 ${formatInt(row.poolAll - row.pool)} 个可能成交、`
              + `${formatInt(row.dealsAll - row.deals)} 笔成交`
              + '</div>'
            : '',
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: tokens.chartAxis } },
      axisTick: { show: false },
      axisLabel: { color: tokens.muted, fontSize: 10, interval: 0, hideOverlap: true },
    },
    yAxis: [
      {
        // 从 0 起的线性刻度，不截断也不取对数：柱高之比必须等于数值之比。
        // min 固定 0 —— 让它随数据漂移就等于偷偷截断基线，比例照样是歪的。
        type: 'value',
        name: '账号数',
        nameTextStyle: { color: tokens.muted, fontSize: 11, align: 'left' },
        min: 0,
        minInterval: 1,
        splitLine: { lineStyle: { color: tokens.chartGrid, type: 'dashed' } },
        axisLabel: { color: tokens.muted, fontSize: 11 },
      },
      {
        // 不锁 0–100：这条率量级在个位数百分点，锁死满量程会压成贴着 0 的一条直线。
        // 留 12% 上边距：最高点正好压在顶轴上会被当成图被截断了。
        type: 'value',
        min: 0,
        boundaryGap: [0, '12%'],
        splitLine: { show: false },
        axisLabel: { color: tokens.muted, fontSize: 11, formatter: '{value}%' },
      },
    ],
    series: [
      {
        // 分母。不标数字：24 根柱各顶一个四位数太吵，柱子本身够高，读刻度就够了，
        // 准确值 hover 有；而且成交率高的月份，率的点正落在柱顶上，标了必被压住。
        name: '可能成交合计',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 18,
        itemStyle: { color: palette.slate, borderRadius: [2, 2, 0, 0] },
        data: trend.map((row) => row.pool),
      },
      {
        // 分子。与分母同一根线性刻度、同一个 0 基线，因此两根柱的高度之比就是真实之比。
        // 这根柱只有分母的 4%，矮到几乎看不见，所以它的数字必须标出来。
        //
        // 用品牌紫而不是品红：分子柱永远贴着轴（只有分母的 4%），成交率低的月份
        // 率的点也贴着轴，两者同色时线直接糊进柱子里看不见了。
        // 品红整个看板只留给「成交率」这一族，紫色留给「成交」——两张图都照此。
        name: '当月成交',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 18,
        itemStyle: { color: palette.violet, borderRadius: [2, 2, 0, 0] },
        label: {
          show: true,
          position: 'top',
          distance: 2,
          color: palette.violet,
          fontSize: 10,
          fontWeight: 700,
          formatter: ({ value }) => (Number(value) > 0 ? formatInt(value) : ''),
        },
        data: trend.map((row) => row.deals),
      },
      {
        // 与队列图共用品红：两张图上的「成交率」是同一族指标，颜色必须一致。
        // z 高于柱子，且点描一圈底色的边：率低的月份点会压在分子柱上，
        // 没有这圈边，点和柱糊在一起就读不出率落在哪。
        name: '当月成交率',
        type: 'line',
        yAxisIndex: 1,
        z: 6,
        smooth: false,
        connectNulls: false,
        lineStyle: { width: 2.4, color: palette.magenta },
        itemStyle: { color: palette.magenta, borderColor: tokens.chartPointBorder, borderWidth: 1.5 },
        data: trend.map(ratePoint),
        silent: !hasAnyRate,
      },
    ],
  };
}

function buildConversionTrendOption({ trend, tokens }) {
  const labels = trend.map((row) => compactMonthLabel(row.monthLabel));
  // 未满观察窗的月份排在末尾，实线画到最后一个成熟月，其后接虚线表示还会继续走高。
  const lastMatureIndex = trend.reduce((last, row, index) => (row.isMature ? index : last), -1);
  const hasPending = trend.some((row) => !row.isMature);
  const rateOf = (row) => (row.startedCustomers > 0 ? row.conversionRate : null);
  const matureSeriesData = trend.map((row, index) => (index <= lastMatureIndex ? rateOf(row) : null));
  const pendingSeriesData = trend.map((row, index) => (
    hasPending && index >= lastMatureIndex ? rateOf(row) : null
  ));

  return {
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: `按试用开始月份分组的新开试用数与到期后 ${trend[0]?.graceDays || 7} 天内转化率趋势`,
    },
    grid: { top: 34, left: 8, right: 8, bottom: 6, containLabel: true },
    legend: {
      top: 0,
      right: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: tokens.muted, fontSize: 11 },
      data: ['新开试用', '转化率'],
    },
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const row = trend[params?.[0]?.dataIndex ?? 0];
        if (!row) return '';
        const line = (name, value, color) => (
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}">`
          + `<span>${name}</span><b style="color:${color || tokens.text}">${value}</b></div>`
        );
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:8px">${row.monthLabel}开始的试用</div>`,
          line('新开试用', `${formatInt(row.startedCustomers)}个`),
          line(`到期${row.graceDays}天内成交`, `${formatInt(row.wonInWindowCustomers)}个 · ${formatPct(row.conversionRate)}`, tokens.accentMid),
          line('至今累计成交', `${formatInt(row.wonTotalCustomers)}个`),
          line('仍在跟进 / 已流失', `${formatInt(row.openCustomers)} / ${formatInt(row.lostCustomers)}个`),
          row.isMature
            ? ''
            : `<div style="margin-top:7px;color:${tokens.semanticGoal};font-size:11px">${formatInt(row.pendingCustomers)}个试用期还没走完，转化率还会继续走高</div>`,
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: tokens.chartAxis } },
      axisTick: { show: false },
      axisLabel: { color: tokens.muted, fontSize: 11 },
    },
    yAxis: [
      {
        type: 'value',
        name: '新开试用',
        nameTextStyle: { color: tokens.muted, fontSize: 11, align: 'left' },
        minInterval: 1,
        splitLine: { lineStyle: { color: tokens.chartGrid, type: 'dashed' } },
        axisLabel: { color: tokens.muted, fontSize: 11 },
      },
      {
        type: 'value',
        name: '转化率',
        nameTextStyle: { color: tokens.muted, fontSize: 11, align: 'right' },
        min: 0,
        max: 100,
        splitLine: { show: false },
        axisLabel: { color: tokens.muted, fontSize: 11, formatter: '{value}%' },
      },
    ],
    series: [
      {
        name: '新开试用',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 26,
        itemStyle: { color: tokens.chartCyan, borderRadius: [5, 5, 0, 0], opacity: 0.62 },
        data: trend.map((row) => row.startedCustomers),
      },
      {
        name: '转化率',
        type: 'line',
        yAxisIndex: 1,
        smooth: false,
        connectNulls: false,
        symbolSize: 7,
        lineStyle: { width: 2.4, color: tokens.accentMid },
        itemStyle: { color: tokens.accentMid },
        data: matureSeriesData,
      },
      {
        name: '转化率',
        type: 'line',
        yAxisIndex: 1,
        smooth: false,
        connectNulls: false,
        symbolSize: 7,
        symbol: 'emptyCircle',
        legendHoverLink: false,
        tooltip: { show: false },
        lineStyle: { width: 2.4, color: tokens.accentLine, type: 'dashed' },
        itemStyle: { color: tokens.accentLine },
        data: pendingSeriesData,
      },
    ],
  };
}

function PageHeader({ monthKey, monthOptions, onMonthChange, loading, updatedAt, asOfDate, containsSeedData }) {
  return (
    <header className="dlv-page-head">
      <div>
        <h2 id="delivery-dashboard-title">试用转化</h2>
        <p>
          售前试用转化与配置负载
          <span className="dlv-source-badge">数据库明细{containsSeedData ? ' · 含本地种子' : ''}</span>
        </p>
      </div>
      <div className="dlv-page-head__actions">
        <label className="dlv-month-control">
          <span>月份</span>
          <GlassSelect
            value={monthKey}
            onChange={onMonthChange}
            options={monthOptions}
            aria-label="选择试用转化月份"
            disabled={loading}
            align="end"
            className="dlv-month-select"
          />
        </label>
        <span className="dlv-updated-at">统计日 {asOfDate || '—'} · 更新 {updatedAt || '—'}</span>
      </div>
    </header>
  );
}

function KpiCard({ label, value, unit, helper, tone = 'primary' }) {
  return (
    <article className={`dlv-kpi dlv-kpi--${safeTone(tone)}`}>
      <span>{label}</span>
      <div className="dlv-kpi__value">
        <strong>{value}</strong>
        {unit && <i>{unit}</i>}
      </div>
      <p>{helper}</p>
    </article>
  );
}

function Panel({ title, subtitle, actions, className = '', onTitleClick = null, expanded = false, children }) {
  return (
    <section className={`dlv-card${className ? ` ${className}` : ''}`}>
      <header className="dlv-card-head">
        {onTitleClick ? (
          <div className="dlv-card-title-block">
            <h3>
              <button className="dlv-card-title-button" type="button" onClick={onTitleClick} aria-expanded={expanded} aria-controls="delivery-version-detail">
                <span>{title}</span>
                <i aria-hidden="true">{expanded ? '收起' : '展开'}</i>
              </button>
            </h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        ) : (
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        )}
        {actions && <div className="dlv-card-head__actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

// 单色柱状而不是多段堆叠：本地库有 18 个开通月份，18 个色块必然撞色也读不出顺序。
// 账号口径没有「已转正」：上游给正式版另开新账号，试用账号只是到期停用，转正只能由售前明细给。
function TrialOpenedMonthChart({ months, total, tokens }) {
  const option = useMemo(() => ({
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: `仍在试的试用账号按开通月份分布，共 ${total} 个`,
    },
    grid: { top: 12, left: 4, right: 4, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const row = months[params?.[0]?.dataIndex ?? 0];
        if (!row) return '';
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:7px">${row.monthLabel}开通</div>`,
          `<div style="color:${tokens.muted}">仍在试 <b style="color:${tokens.text}">${formatInt(row.count)}个</b> · ${formatPct(ratio(row.count, total))}</div>`,
        ].join('');
      },
    },
    xAxis: {
      type: 'category',
      data: months.map((row) => row.monthKey.slice(2)),
      axisLine: { lineStyle: { color: tokens.chartAxis } },
      axisTick: { show: false },
      axisLabel: { color: tokens.muted, fontSize: 10, interval: 0, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: tokens.chartGrid, type: 'dashed' } },
      axisLabel: { color: tokens.muted, fontSize: 11 },
    },
    series: [{
      name: '仍在试',
      type: 'bar',
      barMaxWidth: 22,
      itemStyle: { borderRadius: [3, 3, 0, 0] },
      // 所选月那一根点亮，其余用同色低饱和，既能定位又不引入第二个色相。
      data: months.map((row) => ({
        value: row.count,
        itemStyle: { color: row.isSelected ? tokens.chartBarCurrent : tokens.chartBarMuted },
      })),
    }],
  }), [months, total, tokens]);

  return (
    <div className="dlv-inventory__months">
      <EChart option={option} style={{ height: '100%' }} />
    </div>
  );
}

function TrialInventoryBar({ inventory, asOfDate, tokens }) {
  if (!inventory?.totalCustomers) return null;
  const usesAccountScope = inventory.source === 'account';
  const segments = (usesAccountScope
    ? []
    : [
      { key: 'active', label: '当前在试', value: inventory.activeCustomers, tone: 'info' },
      { key: 'overdue', label: '超期未处理', value: inventory.overdueCustomers, tone: 'warn' },
      { key: 'won', label: '已转正', value: inventory.wonCustomers, tone: 'good' },
      { key: 'lost', label: '已流失', value: inventory.lostCustomers, tone: 'risk' },
    ]
  ).filter((segment) => segment.value > 0);

  return (
    <section className="dlv-inventory" aria-labelledby="delivery-inventory-title">
      <div className="dlv-inventory__head">
        <div>
          <h3 id="delivery-inventory-title">{usesAccountScope ? '在试账号按开通月份' : '累计试用用户'}</h3>
          <p>
            {usesAccountScope ? (
              <>
                {'快照 '}
                {inventory.snapshotDate || asOfDate}
                {' · 已到期停用不计入；各月之和等于当前试用用户'}
              </>
            ) : (
              <>
                {inventory.firstMonthLabel ? `${inventory.firstMonthLabel}起` : '全部历史'}
                {' 至 '}
                {asOfDate}
                {' · 累计转化率 '}
                {formatPct(inventory.conversionRate)}
              </>
            )}
          </p>
        </div>
        <strong className="dlv-inventory__total">
          {formatInt(inventory.totalCustomers)}<em>个</em>
        </strong>
      </div>
      {usesAccountScope ? (
        <TrialOpenedMonthChart months={inventory.months} total={inventory.totalCustomers} tokens={tokens} />
      ) : (
        <>
          <div className="dlv-inventory__bar" role="img" aria-label={segments.map((segment) => `${segment.label}${segment.value}个`).join('，')}>
            {segments.map((segment) => (
              <span
                key={segment.key}
                className={`dlv-inventory__seg dlv-inventory__seg--${segment.tone}`}
                style={{ flexGrow: segment.value }}
              />
            ))}
          </div>
          <dl className="dlv-inventory__legend">
            {segments.map((segment) => (
              <div key={segment.key}>
                <dt><i className={`dlv-inventory__dot dlv-inventory__dot--${segment.tone}`} aria-hidden="true" />{segment.label}</dt>
                <dd>{formatInt(segment.value)}个 · {formatPct(ratio(segment.value, inventory.totalCustomers))}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}


function ComparisonTrendline({ row }) {
  const tone = safeTone(row.statusTone);
  // value 为 null 表示该月没导入售前明细：不能当成 0 画进折线，否则「没上传」看着就是「掉到 0」。
  const plottedPoints = row.points
    .map((point, index) => ({ ...point, plotIndex: index }))
    .filter((point) => point.value !== null);
  const values = plottedPoints.map((point) => point.value);
  const max = values.length ? Math.max(...values) : 0;
  const min = values.length ? Math.min(...values) : 0;
  const span = max - min;
  // 全平时压在中线，避免除零把折线甩出画布。
  const pointY = (value) => (span === 0 ? 50 : 82 - ((value - min) / span) * 64);
  // 只画真实值，并保留它在完整月份轴上的位置；末月缺数据时，折线停在最后一个已知月份。
  const pointX = (index) => (row.points.length <= 1 ? 50 : 4 + (index / (row.points.length - 1)) * 92);
  const path = plottedPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${pointX(point.plotIndex)} ${pointY(point.value)}`)
    .join(' ');

  return (
    <article className="dlv-comparison-item">
      <figure
        className={`dlv-slope dlv-slope--${tone}`}
        aria-label={`${row.label}最近${row.points.length}个月：${row.points.map((point) => `${point.monthLabel}${point.label}`).join('，')}`}
      >
        <figcaption className="dlv-slope__head">
          <span>{row.label}</span>
          <span className={`dlv-slope__result dlv-slope__result--${tone}`}>
            <em>{row.status}</em>
            <b>{row.changeLabel}</b>
          </span>
        </figcaption>
        <svg className="dlv-slope__plot" viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="36" aria-hidden="true" focusable="false">
          <path className="dlv-slope__line" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="dlv-slope__values">
          {row.points.map((point) => (
            <span key={point.monthKey}>
              <em>{compactMonthLabel(point.monthLabel)}</em>
              <b>{point.value === null ? '—' : point.label}</b>
            </span>
          ))}
        </div>
      </figure>
    </article>
  );
}

function ComparisonBand({ rows, monthLabel }) {
  const monthCount = rows[0]?.points?.length || 0;
  return (
    <section className="dlv-comparison-band" aria-labelledby="delivery-comparison-title">
      <header className="dlv-comparison-head">
        <div>
          <h3 id="delivery-comparison-title">近 {monthCount} 个月交付对比</h3>
          <p>统一紫色折线看走势，右上角环比看最近一个月的幅度；风险和周期下降为改善</p>
        </div>
        <span className="dlv-period-note">截至 {monthLabel}</span>
      </header>
      {rows.length ? (
        <div className="dlv-comparison-grid">
          {rows.map((row) => <ComparisonTrendline row={row} key={row.key} />)}
        </div>
      ) : <EmptyBlock text="该月暂无可比较数据" />}
    </section>
  );
}

function EmptyBlock({ text }) {
  return (
    <div className="dlv-empty" role="status">
      <span aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

function LoadingView() {
  return (
    <div className="dlv-loading" role="status" aria-label="正在加载试用转化数据">
      <div className="dlv-kpi-grid">
        {Array.from({ length: 5 }, (_, index) => <span className="dlv-skeleton dlv-skeleton--kpi" key={index} />)}
      </div>
      <span className="dlv-skeleton dlv-skeleton--comparison" />
      <div className="dlv-overview-grid">
        <span className="dlv-skeleton dlv-skeleton--panel" />
        <span className="dlv-skeleton dlv-skeleton--panel" />
      </div>
      <div className="dlv-execution-grid">
        <span className="dlv-skeleton dlv-skeleton--panel" />
        <span className="dlv-skeleton dlv-skeleton--panel" />
      </div>
    </div>
  );
}

function DataState({ status, error, onRetry }) {
  return (
    <div className={`dlv-data-state dlv-data-state--${status}`} role={status === 'error' ? 'alert' : 'status'}>
      <span className="dlv-data-state__mark" aria-hidden="true" />
      <div>
        <b>{status === 'error' ? '售前试用数据加载失败' : '该月暂无试用交付数据'}</b>
        <p>{status === 'error' ? error : '请切换其它月份，或等待后续数据同步。'}</p>
      </div>
      {status === 'error' && <button type="button" onClick={onRetry}>重试</button>}
    </div>
  );
}

function expiryStatus(candidate) {
  if (candidate.riskState === 'overdue') return { label: `超期${Math.abs(candidate.daysRemaining)}天`, tone: 'risk' };
  if (candidate.riskState === 'near') return { label: `剩余${candidate.daysRemaining}天`, tone: 'warn' };
  if (candidate.forecastEligible) return { label: '计入本月预计', tone: 'good' };
  return { label: '已移出本月预计', tone: 'neutral' };
}

function DistributionDetailPanel({ snapshot, selectedChannel, onClearChannel }) {
  const visibleChannels = selectedChannel
    ? snapshot.distribution.filter((channel) => channel.key === selectedChannel)
    : snapshot.distribution;
  const populatedChannels = visibleChannels.filter((channel) => channel.versionBreakdown.length > 0);
  const scopeName = selectedChannel ? visibleChannels[0]?.name || '所选渠道' : '全部渠道';
  const currentTotal = visibleChannels.reduce((sum, channel) => sum + Number(channel.currentTrials || 0), 0);
  const forecastTotal = visibleChannels.reduce((sum, channel) => (
    sum + channel.versionBreakdown.reduce((versionSum, version) => versionSum + Number(version.forecastUsers || 0), 0)
  ), 0);
  const amountTotal = visibleChannels.reduce((sum, channel) => sum + Number(channel.expectedAmountWan || 0), 0);

  return (
    <section className="dlv-version-drawer" id="delivery-version-detail" aria-labelledby="delivery-version-detail-title">
      <header className="dlv-version-drawer__head">
        <div>
          <h3 id="delivery-version-detail-title">意向版本与预计金额</h3>
          <p>紧跟分布展示当前范围；预计金额仅纳入本月到期、距离到期至少 5 天且尚未超期的用户</p>
        </div>
        {selectedChannel && (
          <button className="dlv-filter-chip" type="button" onClick={onClearChannel} aria-label={`清除${scopeName}筛选`}>
            {scopeName}<span aria-hidden="true">×</span>
          </button>
        )}
      </header>

      <dl className="dlv-version-summary" aria-label={`${scopeName}版本预计摘要`}>
        <div><dt>当前范围</dt><dd>{scopeName}</dd></div>
        <div><dt>当前试用</dt><dd>{formatInt(currentTotal)}个</dd></div>
        <div><dt>本月可预计</dt><dd>{formatInt(forecastTotal)}个</dd></div>
        <div className="dlv-version-summary__money"><dt>预计金额</dt><dd>{formatOptionalWan(amountTotal)}</dd></div>
      </dl>

      {populatedChannels.length ? (
        <div className="dlv-version-groups">
          {populatedChannels.map((channel, index) => (
            <article className="dlv-version-group" key={channel.key}>
              <header className="dlv-version-group__head">
                <span className="dlv-version-group__swatch" style={{ '--dlv-channel-index': index }} aria-hidden="true" />
                <div>
                  <h4>{channel.name}</h4>
                  <p>{formatInt(channel.currentTrials)}个当前试用 · {formatOptionalWan(channel.expectedAmountWan)}预计</p>
                </div>
              </header>
              <div className="dlv-version-rows" role="table" aria-label={`${channel.name}意向版本与预计金额`}>
                <div className="dlv-version-row dlv-version-row--head" role="row">
                  <span role="columnheader">意向版本</span>
                  <span role="columnheader">当前试用</span>
                  <span role="columnheader">本月可预计</span>
                  <span role="columnheader">参考标准价</span>
                  <span role="columnheader">预计金额</span>
                </div>
                {channel.versionBreakdown.map((row) => (
                  <div className="dlv-version-row" role="row" key={row.key}>
                    <span role="cell" data-label="意向版本"><b className="dlv-version-chip">{row.name}</b></span>
                    <span role="cell" data-label="当前试用">{formatInt(row.currentTrials)}个</span>
                    <span role="cell" data-label="本月可预计">{formatInt(row.forecastUsers)}个</span>
                    <span role="cell" data-label="参考标准价">{row.standardPriceWan > 0 ? formatWan(row.standardPriceWan) : '—'}</span>
                    <strong className="dlv-money" role="cell" data-label="预计金额">{formatOptionalWan(row.expectedAmountWan)}</strong>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : <EmptyBlock text={`${scopeName}暂无当前试用版本数据`} />}
    </section>
  );
}


function ExpiryPanel({
  snapshot,
  statusFilter,
  onStatusFilterChange,
  channelFilter,
  channelFilterName,
  onClearChannelFilter,
}) {
  const scopedCandidates = channelFilter
    ? snapshot.expiryWatchlist.filter((candidate) => candidate.channelKey === channelFilter)
    : snapshot.expiryWatchlist;
  const visibleCandidates = scopedCandidates.filter((candidate) => {
    if (statusFilter === 'near') return candidate.riskState === 'near';
    if (statusFilter === 'overdue') return candidate.riskState === 'overdue';
    return true;
  });

  return (
    <section className="dlv-extension-panel" aria-labelledby="delivery-expiry-title">
      <header className="dlv-extension-head">
        <div>
          <h3 id="delivery-expiry-title">试用到期</h3>
          <p>独立查看全部渠道的到期状态；到期日由试用导入维护。</p>
        </div>
        <div className="dlv-extension-head__actions">
          {channelFilter && (
            <button
              className="dlv-filter-chip"
              type="button"
              onClick={onClearChannelFilter}
              aria-label={`清除${channelFilterName}渠道筛选`}
            >
              {channelFilterName}<span aria-hidden="true">×</span>
            </button>
          )}
          <Segmented options={EXPIRY_FILTER_OPTIONS} value={statusFilter} onChange={onStatusFilterChange} />
        </div>
      </header>

      <div className="dlv-extension-list" role="list" aria-label="试用到期用户列表">
        {visibleCandidates.map((candidate) => {
          const state = expiryStatus(candidate);
          return (
            <article className="dlv-extension-row dlv-extension-row--readonly" role="listitem" key={candidate.id}>
              <div className="dlv-extension-row__identity">
                <b>{candidate.customerName}</b>
                <span>{candidate.channelName} · {candidate.configOwner || '未配置负责人'} · 意向{candidate.expectedVersionName}</span>
                <span className="dlv-extension-row__meta">
                  账号类型 {candidate.accountTypeName}
                </span>
              </div>
              <div className="dlv-extension-row__date">
                <span>到期日</span>
                <b>{candidate.expiryDate}</b>
              </div>
              <span className={`dlv-status dlv-status--${state.tone}`}>{state.label}</span>
            </article>
          );
        })}
        {!visibleCandidates.length && <EmptyBlock text="当前状态下暂无在办试用用户" />}
      </div>
    </section>
  );
}

// 成交/正式版开户客户明细：与上方环图使用同一批事实，开户回退绝不展示伪成交日期。
function DealCustomersPanel({ customers, versionKey, versionName, onClearVersion, dataMode = 'deal' }) {
  const usesOpeningFallback = dataMode === 'official-opening';
  const [channel, setChannel] = useState('');
  const scoped = versionKey
    ? customers.filter((customer) => customer.versionKey === versionKey)
    : customers;
  const byChannel = new Map();
  scoped.forEach((customer) => {
    const key = customer.channelKey || 'unknown';
    const name = customer.channelName || customer.channelKey || '未归属';
    if (!byChannel.has(key)) byChannel.set(key, { value: key, label: name, count: 0 });
    byChannel.get(key).count += 1;
  });
  const channelOptions = [
    { value: '', label: '全部渠道', count: scoped.length },
    ...byChannel.values(),
  ];
  const visible = channel ? scoped.filter((c) => (c.channelKey || 'unknown') === channel) : scoped;

  return (
    <section className="dlv-extension-panel" aria-labelledby="delivery-deal-list-title">
      <header className="dlv-extension-head">
        <div>
          <h3 id="delivery-deal-list-title">{usesOpeningFallback ? '正式版开户账号' : '成交客户'}</h3>
          <p>{usesOpeningFallback
            ? '本月开户且当前为正式版；这里只证明开户与当前版本，不代表本月成交'
            : '点击上方成交版本或渠道查看对应客户明细；成交日期按升级日期统计'}</p>
        </div>
        <div className="dlv-extension-head__actions">
          {versionKey && (
            <button
              className="dlv-filter-chip"
              type="button"
              onClick={onClearVersion}
              aria-label={`清除${versionName}版本筛选`}
            >
              {versionName}<span aria-hidden="true">×</span>
            </button>
          )}
          <div className="dlv-ext-tabs" role="tablist" aria-label={`${usesOpeningFallback ? '正式版开户账号' : '成交客户'}渠道筛选`}>
            {channelOptions.map((option) => {
              const selected = channel === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`dlv-ext-tab dlv-ext-tab--neutral${selected ? ' is-selected' : ''}`}
                  onClick={() => setChannel((current) => (current === option.value ? '' : option.value))}
                >
                  <span>{option.label}</span>
                  <b>{option.count}</b>
                </button>
              );
            })}
          </div>
        </div>
      </header>
      <div className="dlv-deal-list" role="list" aria-label={`${usesOpeningFallback ? '正式版开户账号' : '成交客户'}列表`}>
        {visible.map((customer) => (
          <article className="dlv-deal-row" role="listitem" key={customer.id}>
            <div className="dlv-deal-row__identity">
              <b>{customer.customerName}</b>
              <span>{customer.channelName || customer.channelKey || '未归属'} · {customer.versionName || '未标记版本'}</span>
            </div>
            <div className="dlv-deal-row__date">
              {!usesOpeningFallback && (
                <div className="dlv-extension-row__date-cell">
                  <span>成交日期</span>
                  <b>{String(customer.dealAt || '').slice(0, 10) || '未知'}</b>
                </div>
              )}
              <div className="dlv-extension-row__date-cell">
                <span>开户时间</span>
                <b>{customer.openedAt || '未知'}</b>
              </div>
            </div>
          </article>
        ))}
        {!visible.length && <EmptyBlock text={`该条件下暂无${usesOpeningFallback ? '正式版开户账号' : '成交客户'}`} />}
      </div>
    </section>
  );
}

export default function DeliveryPanel({
  dataLoader = DEFAULT_DELIVERY_LOADER,
}) {
  const tokens = useThemeTokens();
  // 月份由本页自己管：全局经营月份取「最近有实收的月份」，收入没导到本月就会把本页拉回上个月。
  const [monthKey, setMonthKey] = useState(DEFAULT_PRESALE_TRIAL_MONTH);
  const [distributionMetric, setDistributionMetric] = useState('count');
  const [ageBandKeys, setAgeBandKeys] = useState(ALL_AGE_BAND_KEYS);
  // 系列显隐：只记被关掉的，默认全开。交给 option.legend.selected 生效。
  const [seriesSelected, setSeriesSelected] = useState({});
  const [distributionChannel, setDistributionChannel] = useState(null);
  const [versionBreakdownOpen, setVersionBreakdownOpen] = useState(false);
  const [conversionChannel, setConversionChannel] = useState('');
  const [dealVersion, setDealVersion] = useState('');
  const [detailMode, setDetailMode] = useState('trial');
  const [expiryStatusFilter, setExpiryStatusFilter] = useState('all');
  const [reloadKey, setReloadKey] = useState(0);
  const [dataState, setDataState] = useState({ status: 'loading', data: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    setDataState({ status: 'loading', data: null, error: '' });

    Promise.resolve()
      .then(() => dataLoader(monthKey))
      .then((data) => {
        if (cancelled) return;
        setDataState({ status: data ? 'ready' : 'empty', data, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        setDataState({ status: 'error', data: null, error: error?.message || '未知数据异常' });
      });

    return () => {
      cancelled = true;
    };
  }, [dataLoader, monthKey, reloadKey]);

  useEffect(() => {
    setDistributionChannel(null);
    setVersionBreakdownOpen(false);
    setConversionChannel('');
    setExpiryStatusFilter('all');
    setDealVersion('');
    setDetailMode('trial');
  }, [monthKey]);

  const snapshot = dataState.data;
  const distributionTotal = snapshot?.distribution?.reduce((sum, item) => sum + Number(item.count || 0), 0) ?? 0;
  const distributionAmountTotal = snapshot?.distribution?.reduce((sum, item) => sum + Number(item.expectedAmountWan || 0), 0) ?? 0;
  const distributionOption = useMemo(
    () => snapshot && distributionTotal > 0
      ? buildDistributionOption({ snapshot, metric: distributionMetric, selectedChannel: distributionChannel, tokens })
      : null,
    [snapshot, distributionMetric, distributionChannel, tokens, distributionTotal],
  );
  const distributionChannelName = distributionChannel
    ? snapshot?.distribution?.find((item) => item.key === distributionChannel)?.name || '所选渠道'
    : '';
  // 有账号快照就画账号口径的队列趋势；没有才回退售前明细的队列趋势。
  const usesAccountTrend = Boolean(snapshot?.accountConversionTrend?.length);
  // 账龄筛选只改分母口径，不重新取数：从已经算好的四档里挑，分子分母同时按同一组档筛。
  const monthlyRateRows = useMemo(
    () => applyAgeBandFilter(snapshot?.monthlyConversionRate || [], ageBandKeys),
    [snapshot, ageBandKeys],
  );
  const monthlyRateOption = useMemo(
    () => (monthlyRateRows.length
      ? buildMonthlyRateOption({
        trend: monthlyRateRows,
        tokens,
        selectedAgeBands: ageBandKeys,
        seriesSelected,
      })
      : null),
    [monthlyRateRows, tokens, ageBandKeys, seriesSelected],
  );
  const toggleMonthlySeries = (name) => setSeriesSelected((current) => ({
    ...current,
    [name]: current[name] === false,
  }));
  const conversionTrendOption = useMemo(
    () => {
      if (snapshot?.accountConversionTrend?.length) {
        return buildAccountConversionTrendOption({ trend: snapshot.accountConversionTrend, tokens });
      }
      return snapshot?.conversionTrend?.length
        ? buildConversionTrendOption({ trend: snapshot.conversionTrend, tokens })
        : null;
    },
    [snapshot, tokens],
  );
  // 点渠道只切明细 tab 与筛选，不滚动页面，避免界面跳动。
  const chartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.seriesType !== 'pie' || !params?.data?.key) return;
      setDistributionChannel((current) => current === params.data.key ? null : params.data.key);
      setVersionBreakdownOpen(true);
      setDetailMode('trial');
    },
  }), []);

  function handleMonthChange(nextMonthKey) {
    if (nextMonthKey === monthKey) return;
    setDataState({ status: 'loading', data: null, error: '' });
    setMonthKey(nextMonthKey);
  }

  const conversionRows = snapshot?.channelConversion ?? [];
  const conversionChannelTotal = conversionRows.reduce(
    (sum, row) => sum + Number(row.convertedCustomers || 0), 0,
  );
  const channelNameByKey = useMemo(() => Object.fromEntries(
    conversionRows.map((row) => [row.channelKey, row.name]),
  ), [conversionRows]);
  // 渠道构成卡下线后，这里成为切换成交版本占比渠道的唯一入口。
  const conversionChannelOptions = useMemo(() => [
    { value: '', label: '全部渠道' },
    ...conversionRows.map((row) => ({
      value: row.channelKey,
      label: row.name,
    })),
  ], [conversionRows]);
  const conversionScopeName = conversionChannel
    ? conversionRows.find((row) => row.channelKey === conversionChannel)?.name || '所选渠道'
    : '全部渠道';
  const conversionVersionRows = useMemo(
    () => (conversionChannel
      ? snapshot?.conversionVersionBreakdownByChannel?.[conversionChannel] ?? []
      : snapshot?.conversionVersionBreakdown ?? []),
    [conversionChannel, snapshot],
  );
  const conversionVersionTotal = conversionVersionRows.reduce(
    (sum, row) => sum + Number(row.count || 0), 0,
  );
  const conversionVersionOption = useMemo(
    () => conversionVersionTotal > 0
      ? buildConversionVersionOption({ rows: conversionVersionRows, scopeName: conversionScopeName, tokens })
      : null,
    [conversionScopeName, conversionVersionRows, conversionVersionTotal, tokens],
  );
  const usesOpeningFallback = snapshot?.conversionDataMode === 'official-opening';
  const conversionVersionMetricLabel = usesOpeningFallback
    ? '按开户时间统计，非成交口径'
    : snapshot?.usesCurrentCustomerSnapshot
      ? '按试用转正式的成交日期统计'
      : '本月成交';
  const headlineConversion = snapshot?.monthlyConversionRate?.find((row) => row.isSelected) || null;
  const headlineConversionHelper = headlineConversion
    ? headlineConversion.coverage === 'untracked'
      ? '成交追踪未覆盖本月'
      : `本月成交${formatInt(headlineConversion.deals)}个 ÷ 所有可能成交${formatInt(headlineConversion.pool)}个${
        headlineConversion.coverage === 'partial' ? ' · 追踪覆盖不完整' : ''
      }`
    : '当前客户成交追踪暂无数据';

  // 成交客户明细：与成交版本环图同批成交事实（快照口径 level 级 key），点版本可筛到同一批客户。
  const dealCustomers = useMemo(() => (
    (snapshot?.dealCustomers || []).map((customer) => ({
      ...customer,
      channelName: channelNameByKey[customer.channelKey] || customer.channelKey || '未归属',
    }))
  ), [snapshot, channelNameByKey]);
  const dealVersionName = dealVersion
    ? conversionVersionRows.find((row) => row.key === dealVersion)?.name
      || dealCustomers.find((customer) => customer.versionKey === dealVersion)?.versionName
      || '所选版本'
    : '';
  // 点版本只切明细 tab 与筛选，不滚动页面，避免界面跳动。
  const versionChartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.seriesType !== 'pie' || !params?.data?.key) return;
      setDealVersion((current) => current === params.data.key ? '' : params.data.key);
      setDetailMode('deal');
    },
  }), []);

  return (
    <section className="dlv-panel" aria-labelledby="delivery-dashboard-title">
      <PageHeader
        monthKey={monthKey}
        monthOptions={snapshot?.monthOptions || PRESALE_TRIAL_MONTH_OPTIONS}
        onMonthChange={handleMonthChange}
        loading={dataState.status === 'loading'}
        updatedAt={snapshot?.updatedAt}
        asOfDate={snapshot?.asOfDate}
        containsSeedData={snapshot?.containsSeedData}
      />

      {dataState.status === 'loading' && <LoadingView />}
      {dataState.status === 'error' && (
        <DataState status="error" error={dataState.error} onRetry={() => setReloadKey((key) => key + 1)} />
      )}
      {(dataState.status === 'empty' || (dataState.status === 'ready' && !snapshot?.hasData)) && (
        <DataState status="empty" />
      )}

      {dataState.status === 'ready' && snapshot?.hasData && (
        <>
          <div className="dlv-scope-note" role="note" aria-label="页面时间口径">
            <strong>页面时间口径</strong>
            <span>
              当前存量固定读取 {snapshot.currentCustomerSnapshotDate || snapshot.asOfDate} 快照；
              月度复盘读取 {snapshot.monthLabel}（截至 {snapshot.asOfDate}）。
            </span>
            {!snapshot.hasPresaleDetailForMonth && snapshot.usesCurrentCustomerSnapshot && (
              <span>
                本月售前明细未导入；平台账号中本月开户且当前为试用版
                {formatInt(snapshot.platformOpeningCounts?.trial)}个、正式版
                {formatInt(snapshot.platformOpeningCounts?.official)}个。
              </span>
            )}
          </div>

          <div className="dlv-kpi-grid" aria-label="整体试用情况">
            <KpiCard
              label="当前试用用户"
              value={formatInt(snapshot.kpis.currentTrials)}
              unit="个"
              helper={snapshot.usesCurrentCustomerSnapshot
                ? `快照 ${snapshot.currentCustomerSnapshotDate} · 仅计未到期`
                : `历史延续${formatInt(snapshot.kpis.historicalCarryover)} · 本月在试${formatInt(snapshot.kpis.currentMonthActiveTrials)}`}
            />
            <KpiCard
              label="月度成交率"
              value={headlineConversion?.conversionRate == null ? '—' : formatPct(headlineConversion.conversionRate)}
              helper={headlineConversionHelper}
              tone="good"
            />
            <KpiCard
              label="总预计成交金额"
              value={snapshot.hasPresaleDetailForMonth ? (Number(snapshot.kpis.expectedAmountWan) || 0).toFixed(2) : '—'}
              unit={snapshot.hasPresaleDetailForMonth ? '万' : ''}
              helper={snapshot.hasPresaleDetailForMonth
                ? `${formatInt(snapshot.kpis.pricedForecastUserCount)}个本月到期用户按版本计价`
                : PRESALE_DETAIL_MISSING_HINT}
              tone="warn"
            />
            <KpiCard
              label="风险及超期用户"
              value={formatInt(snapshot.kpis.urgentRisk)}
              unit="个"
              helper={`${formatInt(snapshot.kpis.nearDeadline)}个临期 · ${formatInt(snapshot.kpis.overdue)}个超期`}
              tone="risk"
            />
            <KpiCard
              label="平均试用周期"
              value={snapshot.hasPresaleDetailForMonth ? (Number(snapshot.kpis.averageTrialDays) || 0).toFixed(1) : '—'}
              unit={snapshot.hasPresaleDetailForMonth ? '天' : ''}
              helper={snapshot.hasPresaleDetailForMonth
                ? `${formatInt(snapshot.kpis.averageTrialCustomerCount)}个本月成交用户 · 结束点为成交日`
                : PRESALE_DETAIL_MISSING_HINT}
              tone="good"
            />
          </div>

          {/* 账号口径下这张存量条已并入下方的转化趋势图；只有回退到售前明细口径时才单独出现 */}
          {!usesAccountTrend && (
            <TrialInventoryBar inventory={snapshot.trialInventory} asOfDate={snapshot.asOfDate} tokens={tokens} />
          )}

          <ComparisonBand
            rows={snapshot.comparisonSeries?.length ? snapshot.comparisonSeries : []}
            monthLabel={snapshot.monthLabel}
          />

          <Panel
            className="dlv-card--conversion-trend"
            title={usesAccountTrend ? '试用队列去向（按开通月份）' : '每月试用转化趋势'}
            subtitle={usesAccountTrend
              ? `快照 ${snapshot.currentCustomerSnapshotDate} · 一根柱 = 一批同月开通的账号，四段是它们今天的去向（「仍在试」各月之和等于顶部「当前试用用户」） · 成交率 = 已成交 ÷ 去向已知三段，「正式版·无成交记录」不进分子分母，虚线是把它整段算作未成交的下界 · 成交追踪只覆盖 ${snapshot.accountDealTrackingRange?.start || '—'} 至 ${snapshot.accountDealTrackingRange?.end || '—'}（共 ${formatInt(snapshot.accountKnownDealTotal)} 笔），更早的队列不给点，空心点表示仍在继续成交`
              : '按试用开始月份分组，成交只认试用到期后 7 天内（含已批延期）；虚线段的队列尚未走完观察期'}
          >
            {conversionTrendOption ? (
              <div className="dlv-trend-chart">
                <EChart option={conversionTrendOption} style={{ height: '100%' }} />
              </div>
            ) : (
              <div className="dlv-empty" role="status">暂无可对比的试用队列。</div>
            )}
          </Panel>

          {/* 上面那张按开通月，这张按成交月——两条轴含义不同，必须是两张图 */}
          {monthlyRateOption && (
            <Panel
              className="dlv-card--conversion-trend"
              title="月度成交率（按成交月份）"
              subtitle={`可能成交 = 该月内任一时刻是试用账号的账号（成交的算到成交前那一段），与当月成交并排画在同一根从 0 起的线性刻度上，柱高之比就是真实之比 · 右上角按试用账龄筛分母，勾掉的档连同它自己的成交一起排除，分子分母同口径 · 按账龄的拆分不画在图上，hover 展开 · 成交追踪只覆盖 ${snapshot.accountDealTrackingRange?.start || '—'} 至 ${snapshot.accountDealTrackingRange?.end || '—'}，窗口外的月份不给率，空心点表示只覆盖了半个月 · 筛完分母小于 20 的月份也不给率 · 分母不含去向不可还原的账号，是下限`}
            >
              <MonthlyRateLegend
                seriesSelected={seriesSelected}
                onSeriesToggle={toggleMonthlySeries}
                ageKeys={ageBandKeys}
                onAgeToggle={setAgeBandKeys}
                tokens={tokens}
              />
              <div className="dlv-trend-chart">
                <EChart option={monthlyRateOption} style={{ height: '100%' }} />
              </div>
            </Panel>
          )}

          <div className="dlv-overview-grid">
            <Panel
              className="dlv-card--distribution"
              title="当前试用用户分布（最新快照）"
              subtitle={snapshot.usesCurrentCustomerSnapshot
                ? `固定为 ${snapshot.currentCustomerSnapshotDate} 当前存量，不随月份切换 · 点击渠道查看下方客户明细`
                : '当前试用用户渠道构成 · 点击渠道查看下方客户明细'}
              actions={(
                <Segmented
                  options={DISTRIBUTION_OPTIONS}
                  value={distributionMetric}
                  onChange={setDistributionMetric}
                />
              )}
            >
              {distributionOption ? (
                <div className="dlv-distribution-body">
                  <div className="dlv-ring-wrap">
                    <EChart option={distributionOption} onEvents={chartEvents} style={{ height: '100%' }} />
                    <div className="dlv-ring-center" aria-label={distributionMetric === 'amount' ? `${formatWan(snapshot.kpis.expectedAmountWan)}本月预计` : `${formatInt(distributionTotal)}个当前试用`}>
                      <strong>{distributionMetric === 'amount' ? formatWan(snapshot.kpis.expectedAmountWan) : `${formatInt(distributionTotal)}个`}</strong>
                      <span>{distributionMetric === 'amount' ? '本月预计' : '当前试用'}</span>
                    </div>
                  </div>
                  <div className="dlv-distribution-legend">
                    {snapshot.distribution.map((item, index) => {
                      const color = channelColor(item.key, index, tokens);
                      const activeValue = distributionMetric === 'amount' ? item.expectedAmountWan : item.count;
                      const activeTotal = distributionMetric === 'amount' ? distributionAmountTotal : distributionTotal;
                      return (
                        <button
                          className={`dlv-legend-row${item.key === distributionChannel ? ' is-selected' : ''}`}
                          type="button"
                          aria-pressed={item.key === distributionChannel}
                          onClick={() => {
                            setDistributionChannel((current) => current === item.key ? null : item.key);
                            setDetailMode('trial');
                          }}
                          key={item.key}
                        >
                          <span className="dlv-legend-swatch" style={{ background: color }} aria-hidden="true" />
                          <span className="dlv-legend-name">{item.name}</span>
                          <b>{distributionMetric === 'amount' ? formatWan(activeValue) : `${formatInt(activeValue)}个`}</b>
                          <em>{formatPct(ratio(activeValue, activeTotal))}</em>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : <EmptyBlock text="该月暂无可用的渠道分布数据" />}
            </Panel>

            <Panel
              className="dlv-card--stage"
              title={`${snapshot.monthLabel}试用阶段与风险`}
              subtitle={snapshot.hasPresaleDetailForMonth
                ? `售前明细在办 ${formatInt(snapshot.kpis.operationalTrials)}个 · 临期与超期统一覆盖阶段状态`
                : `仅基于此前已导入的售前记录 · ${snapshot.monthLabel}新增售前明细未覆盖`}
            >
              {snapshot.stages.length ? (
                <>
                  <div
                    className="dlv-stage-progress"
                    role="img"
                    aria-label={snapshot.stages.map((stage) => `${stage.name}${formatInt(stage.count)}个`).join('，')}
                  >
                    {snapshot.stages.map((stage) => (
                      <span
                        className={`dlv-stage-segment dlv-stage-segment--${safeTone(stage.tone)}`}
                        style={{ flexGrow: Math.max(0, Number(stage.count) || 0) }}
                        key={stage.key}
                      />
                    ))}
                  </div>
                  <div className="dlv-stage-labels">
                    {snapshot.stages.map((stage) => (
                      <div key={stage.key}>
                        <span>{stage.name}</span>
                        <b>{formatInt(stage.count)}</b>
                      </div>
                    ))}
                  </div>
                </>
              ) : <EmptyBlock text="该月暂无试用阶段数据" />}

              <div className="dlv-risk-list" aria-label="试用风险提醒">
                {snapshot.riskAlerts.map((alert) => (
                  <div className="dlv-risk-row" key={alert.key}>
                    <span className={`dlv-risk-icon dlv-risk-icon--${safeTone(alert.tone)}`} aria-hidden="true" />
                    <p>{alert.text}</p>
                    <span className="dlv-risk-arrow" aria-hidden="true">›</span>
                  </div>
                ))}
              </div>
            </Panel>

          </div>

          {versionBreakdownOpen && (
            <DistributionDetailPanel
              snapshot={snapshot}
              selectedChannel={distributionChannel}
              onClearChannel={() => setDistributionChannel(null)}
            />
          )}

          <div className="dlv-execution-grid">
            <Panel
              className="dlv-card--version-share"
              title={usesOpeningFallback ? '本月开户账号版本构成' : '成交版本占比'}
              subtitle={`${conversionScopeName} · ${conversionVersionMetricLabel} ${formatInt(conversionVersionTotal)}个`}
              actions={(
                <GlassSelect
                  value={conversionChannel}
                  onChange={setConversionChannel}
                  options={conversionChannelOptions}
                  aria-label={`选择${usesOpeningFallback ? '开户账号版本构成' : '成交版本占比'}的渠道`}
                />
              )}
            >
              <div id="delivery-conversion-version-card" aria-live="polite">
                {conversionVersionOption ? (
                  <div className="dlv-version-share-body">
                    <div className="dlv-ring-wrap">
                      <EChart option={conversionVersionOption} onEvents={versionChartEvents} style={{ height: '100%' }} />
                      <div className="dlv-ring-center" aria-label={`${conversionScopeName}${usesOpeningFallback ? '本月开户且当前为正式版' : '本月成交'}${formatInt(conversionVersionTotal)}个`}>
                        <strong>{formatInt(conversionVersionTotal)}</strong>
                        <span>{usesOpeningFallback ? '正式版开户' : '成交客户'}</span>
                      </div>
                    </div>
                    <div className="dlv-version-share-legend" aria-label={`${conversionScopeName}${usesOpeningFallback ? '开户账号当前版本' : '成交版本'}图例`}>
                      {conversionVersionRows.map((row, index) => (
                        <button
                          className={`dlv-version-share-row${row.key === dealVersion ? ' is-selected' : ''}`}
                          type="button"
                          key={row.key}
                          aria-pressed={row.key === dealVersion}
                          onClick={() => {
                            setDealVersion((current) => current === row.key ? '' : row.key);
                            setDetailMode('deal');
                          }}
                        >
                          <span className="dlv-version-share-swatch" style={{ background: versionColor(index, tokens) }} aria-hidden="true" />
                          <span>{row.name}</span>
                          <b>{formatInt(row.count)}个</b>
                          <em>{formatPct(ratio(row.count, conversionVersionTotal))}</em>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyBlock text={snapshot.usesCurrentCustomerSnapshot
                    ? `${conversionScopeName}本月暂无试用转正式的成交`
                    : `${conversionScopeName}暂无成交版本数据`}
                  />
                )}
              </div>
            </Panel>

            <Panel
              className="dlv-card--conversion"
              title={usesOpeningFallback ? '本月开户账号渠道构成' : '成交客户渠道构成'}
              subtitle={usesOpeningFallback
                ? `${snapshot.monthLabel}开户且当前为正式版 ${formatInt(conversionChannelTotal)}个 · 非成交口径`
                : `${snapshot.monthLabel}成交 ${formatInt(conversionChannelTotal)}个 · 点击渠道筛选成交版本占比`}
            >
              {conversionRows.length ? (
                <div className="dlv-conversion-list" role="list" aria-label={`本月${usesOpeningFallback ? '正式版开户账号' : '成交客户'}的渠道构成`}>
                  {conversionRows.map((row) => (
                    <article
                      className={`dlv-conversion-row${row.channelKey === conversionChannel ? ' is-selected' : ''}`}
                      role="listitem"
                      key={row.key}
                    >
                      <button
                        className="dlv-row-hit"
                        type="button"
                        aria-pressed={row.channelKey === conversionChannel}
                        aria-controls="delivery-conversion-version-card"
                        aria-label={`${row.name}渠道${usesOpeningFallback ? '开户且当前为正式版' : '成交'}${formatInt(row.convertedCustomers)}个，查看版本占比`}
                        onClick={() => {
                          setConversionChannel((current) => current === row.channelKey ? '' : row.channelKey);
                          setDetailMode('deal');
                        }}
                      />
                      <div className="dlv-detail-row__top">
                        <div className="dlv-detail-row__identity"><b>{row.name}</b></div>
                        <strong className="dlv-conversion-count">{formatInt(row.convertedCustomers)}个</strong>
                      </div>
                      <div className="dlv-conversion-share">
                        <span
                          className="dlv-conversion-share__bar"
                          style={{ width: `${Math.min(100, Number(row.share) || 0)}%` }}
                          aria-hidden="true"
                        />
                        <em>{formatPct(row.share)}</em>
                      </div>
                    </article>
                  ))}
                </div>
              ) : <EmptyBlock text={`${snapshot.monthLabel}暂无${usesOpeningFallback ? '正式版开户账号' : '试用转正式的成交客户'}`} />}
            </Panel>
          </div>

          <div className="dlv-detail">
            <div className="dlv-detail__switch" role="tablist" aria-label="客户明细切换">
              <button
                type="button"
                role="tab"
                aria-selected={detailMode === 'trial'}
                className={`dlv-detail__mode${detailMode === 'trial' ? ' is-selected' : ''}`}
                onClick={() => setDetailMode('trial')}
              >
                试用客户
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailMode === 'deal'}
                className={`dlv-detail__mode${detailMode === 'deal' ? ' is-selected' : ''}`}
                onClick={() => setDetailMode('deal')}
              >
                {usesOpeningFallback ? '正式版开户' : '成交客户'}
              </button>
            </div>

            {detailMode === 'trial' ? (
              <ExpiryPanel
                snapshot={snapshot}
                statusFilter={expiryStatusFilter}
                onStatusFilterChange={setExpiryStatusFilter}
                channelFilter={distributionChannel}
                channelFilterName={distributionChannelName}
                onClearChannelFilter={() => setDistributionChannel(null)}
              />
            ) : (
              <DealCustomersPanel
                key={dealVersion}
                customers={dealCustomers}
                versionKey={dealVersion}
                versionName={dealVersionName}
                onClearVersion={() => setDealVersion('')}
                dataMode={snapshot.conversionDataMode}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
