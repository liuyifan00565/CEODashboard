import { useMemo, useState } from 'react';
import SearchResultBorder from './SearchResultBorder';
import EChart from './EChart';
import ChannelMemberModal from './ChannelMemberModal';
import {
  KPI,
  KPI_DERIVED,
  REVENUE_STRUCTURE,
  getChannelCompletionRows,
} from '../data/mock';
import { channelCompletionBarBackground } from '../lib/channelCompletionBar';
import { matchesSearchTerm } from '../lib/searchMatch';
import { CATEGORICAL, CATEGORICAL_LIGHT, useThemeTokens } from '../lib/theme';
import './OperatingOverview.css';

const PROGRESS_KEYWORDS_BASE = [
  '本月回款总览',
  '本月回款',
  '退款',
  '月度完成率',
  '目标缺口',
  '超额完成',
  '未完成',
  '实际',
  '目标',
  '风险',
  '线下华东',
];
const ANNUAL_KEYWORDS = [
  '年度回款总览',
  '年度回款结构',
  '年度累计',
  '退款',
  '年度目标',
  '年度完成率',
  '年度目标进度',
  '剩余目标',
  '经营情况',
  '未完成',
  '风险',
];
const MONTH_STRUCTURE_META = {
  seriesName: '回款结构',
  recoveredLabel: '实际回款',
  targetLabel: '目标回款',
  centerLabel: '月目标完成率',
};
const ANNUAL_STRUCTURE_META = {
  seriesName: '回款结构',
  recoveredLabel: '年度回款',
  targetLabel: '年度目标',
  centerLabel: '年目标完成率',
};
// 平涂系列色：品牌紫/青/品红/琥珀 + 中性灰（固定顺序，取自 lib/theme.js 统一分类色板）
const CHANNEL_STRUCTURE_STYLES = {
  online: { color: CATEGORICAL.violet, swatch: CATEGORICAL.violet },
  south: { color: CATEGORICAL.cyan, swatch: CATEGORICAL.cyan },
  east: { color: CATEGORICAL.magenta, swatch: CATEGORICAL.magenta },
  agent: { color: CATEGORICAL.amber, swatch: CATEGORICAL.amber },
  special: { color: CATEGORICAL.slate, swatch: CATEGORICAL.slate },
};
const CHANNEL_STRUCTURE_STYLES_LIGHT = {
  online: { color: CATEGORICAL_LIGHT.violet, swatch: CATEGORICAL_LIGHT.violet },
  south: { color: CATEGORICAL_LIGHT.cyan, swatch: CATEGORICAL_LIGHT.cyan },
  east: { color: CATEGORICAL_LIGHT.magenta, swatch: CATEGORICAL_LIGHT.magenta },
  agent: { color: CATEGORICAL_LIGHT.amber, swatch: CATEGORICAL_LIGHT.amber },
  special: { color: CATEGORICAL_LIGHT.slate, swatch: CATEGORICAL_LIGHT.slate },
};
const INCOMPLETE_STRUCTURE_STYLE = {
  color: 'rgba(255,255,255,.055)',
  swatch: 'rgba(255,255,255,.28)',
};
const INCOMPLETE_STRUCTURE_STYLE_LIGHT = {
  color: 'rgba(17,24,39,.08)',
  swatch: 'rgba(17,24,39,.30)',
};
function formatWan(value) {
  return Number(value).toLocaleString('zh-CN');
}

function formatPct(value) {
  return `${Number(value).toFixed(1)}%`;
}

function safeRatioPercent(value, total) {
  return total ? +((Number(value) || 0) / total * 100).toFixed(1) : 0;
}

function channelStyle(key, tokens) {
  const styles = tokens.theme === 'light' ? CHANNEL_STRUCTURE_STYLES_LIGHT : CHANNEL_STRUCTURE_STYLES;
  return styles[key] ?? styles.online;
}

function incompleteStyle(tokens) {
  return tokens.theme === 'light' ? INCOMPLETE_STRUCTURE_STYLE_LIGHT : INCOMPLETE_STRUCTURE_STYLE;
}

function buildChannelStructure(rows, structureRows = [], tokens) {
  const totalRecovered = rows.reduce((sum, row) => sum + (Number(row.recovered) || 0), 0);
  const rawStructureRecovered = structureRows.reduce((sum, row) => sum + Math.max(0, Number(row.recovered) || 0), 0);
  const structureRecovered = Math.min(rawStructureRecovered, Math.max(0, totalRecovered));
  const channelDisplayScale = totalRecovered > 0 ? (totalRecovered - structureRecovered) / totalRecovered : 0;
  const structureDisplayScale = rawStructureRecovered > 0 ? structureRecovered / rawStructureRecovered : 0;
  const totalTarget = rows.reduce((sum, row) => sum + (Number(row.target) || 0), 0);
  const completion = totalTarget ? +((totalRecovered / totalTarget) * 100).toFixed(1) : 0;
  const riskBaseline = Math.min(100, completion);
  const incompleteGap = Math.max(0, totalTarget - totalRecovered);
  const structureTotal = totalRecovered + incompleteGap;
  const channelItems = rows.map((row) => {
    const style = channelStyle(row.key, tokens);
    const recovered = Number(row.recovered) || 0;
    const pieRecovered = Math.max(0, recovered * channelDisplayScale);
    const rowCompletion = Number(row.completion) || 0;
    const target = Number(row.target) || 0;

    return {
      ...row,
      recovered,
      pieRecovered,
      target,
      completion: rowCompletion,
      risk: row.warn || rowCompletion < riskBaseline,
      gap: Math.max(0, target - recovered),
      share: safeRatioPercent(pieRecovered, Math.max(structureTotal, 1)),
      swatch: style.swatch,
      itemStyle: { color: style.color },
    };
  });
  const structureItems = structureRows.map((row) => {
    const style = channelStyle(row.key, tokens);
    const recovered = Number(row.recovered) || 0;
    const pieRecovered = Math.max(0, recovered * structureDisplayScale);
    return {
      ...row,
      recovered,
      pieRecovered,
      target: 0,
      completion: 0,
      share: safeRatioPercent(pieRecovered, Math.max(structureTotal, 1)),
      swatch: style.swatch,
      itemStyle: { color: style.color },
      isStructureOnly: true,
    };
  });
  const incompleteSlice = incompleteGap > 0
    ? {
      value: incompleteGap,
      rawValue: incompleteGap,
      targetValue: totalTarget,
      completion,
      share: safeRatioPercent(incompleteGap, Math.max(structureTotal, 1)),
      name: '未完成',
      isIncomplete: true,
      swatch: incompleteStyle(tokens).swatch,
      itemStyle: {
        color: incompleteStyle(tokens).color,
        opacity: .34,
        borderColor: 'rgba(255,255,255,.08)',
        borderWidth: 1,
        shadowBlur: 0,
      },
    }
    : null;
  const pieData = structureTotal
    ? [
      ...channelItems.map((row) => ({
        key: row.key,
        value: row.pieRecovered,
        rawValue: row.recovered,
        targetValue: row.target,
        completion: row.completion,
        share: row.share,
        name: row.name,
        swatch: row.swatch,
        itemStyle: row.itemStyle,
      })),
      ...structureItems.map((row) => ({
        key: row.key,
        value: row.pieRecovered,
        rawValue: row.recovered,
        targetValue: 0,
        completion: 0,
        share: row.share,
        name: row.name,
        swatch: row.swatch,
        itemStyle: row.itemStyle,
        isStructureOnly: true,
      })),
      ...(incompleteSlice ? [incompleteSlice] : []),
    ]
    : [{
      value: 1,
      rawValue: 0,
      targetValue: totalTarget,
      completion,
      share: 0,
      name: '暂无回款',
      isEmpty: true,
      swatch: incompleteStyle(tokens).swatch,
      itemStyle: {
        color: incompleteStyle(tokens).color,
        opacity: .42,
        borderColor: 'rgba(255,255,255,.08)',
        borderWidth: 1,
      },
    }];

  return {
    completion,
    totalRecovered,
    totalTarget,
    rows: channelItems,
    pieData,
  };
}

function channelStructureTooltipPosition(point, params, dom, rect, size) {
  const gap = 14;
  const contentWidth = size.contentSize[0];
  const contentHeight = size.contentSize[1];
  const viewWidth = size.viewSize[0];
  const viewHeight = size.viewSize[1];
  let left = point[0] + gap;
  let top = point[1] + gap;

  if (left + contentWidth + gap > viewWidth) {
    left = point[0] - contentWidth - gap;
  }

  if (top + contentHeight + gap > viewHeight) {
    top = point[1] - contentHeight - gap;
  }

  left = Math.max(gap, Math.min(left, viewWidth - contentWidth - gap));
  top = Math.max(gap, Math.min(top, viewHeight - contentHeight - gap));

  void params;
  void dom;
  void rect;

  return [left, top];
}

function channelStructureOption(structure, periodMeta, tokens) {
  return {
    color: Object.values(tokens.theme === 'light' ? CHANNEL_STRUCTURE_STYLES_LIGHT : CHANNEL_STRUCTURE_STYLES).map((style) => style.color),
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      borderWidth: 0,
      padding: 0,
      position: channelStructureTooltipPosition,
      textStyle: {
        color: tokens.chartText,
        fontSize: 12,
        lineHeight: 16,
      },
      formatter: (params) => {
        const value = Number(params.data?.rawValue ?? params.value) || 0;
        const share = Number(params.data?.share ?? params.percent ?? 0).toFixed(1);
        const target = Number(params.data?.targetValue ?? 0) || 0;
        const completion = Number(params.data?.completion ?? 0) || 0;
        const isIncomplete = Boolean(params.data?.isIncomplete);
        const isStructureOnly = Boolean(params.data?.isStructureOnly);
        const valueLabel = isIncomplete ? '目标缺口' : periodMeta.recoveredLabel;
        const swatch = params.data?.swatch ?? INCOMPLETE_STRUCTURE_STYLE.swatch;

        return `
          <div class="op-channel-tooltip" style="--op-channel-tooltip-accent: ${swatch};" aria-label="${params.name}${periodMeta.recoveredLabel}${value}万">
            <div class="op-channel-tooltip__head">
              <span class="op-channel-tooltip__marker"></span>
              <div class="op-channel-tooltip__name">${periodMeta.seriesName} · ${params.name}</div>
            </div>
            <div class="op-channel-tooltip__value">${valueLabel} <strong>${formatWan(value)}</strong> 万</div>
            <div class="op-channel-tooltip__meta">${isStructureOnly ? `图上占比 <strong>${share}%</strong>` : `图上占比 <strong>${share}%</strong> · 目标 ${formatWan(target)} 万 · 完成率 ${formatPct(completion)}`}</div>
          </div>
        `;
      },
      extraCssText: 'padding:0;border:0;background:transparent;box-shadow:none;pointer-events:none;',
    },
    animationDuration: 900,
    animationEasing: 'cubicOut',
    series: [
      {
        type: 'pie',
        name: periodMeta.seriesName,
        radius: ['45%', '76%'],
        center: ['49.5%', '68%'],
        startAngle: 180,
        endAngle: 360,
        padAngle: 3,
        minShowLabelAngle: 1,
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 8,
          borderColor: 'rgba(255, 255, 255, .11)',
          borderWidth: 1,
          shadowBlur: 5,
          shadowColor: 'rgba(155, 123, 255, .08)',
        },
        label: {
          show: false,
          position: 'outside',
          formatter: (params) => `{name|${params.name}}\n{percent|${params.percent}%}`,
          distanceToLabelLine: 5,
          overflow: 'none',
          color: tokens.chartText,
          rich: {
            name: {
              color: tokens.chartText,
              fontSize: 11,
              fontWeight: 850,
              lineHeight: 17,
            },
            percent: {
              color: tokens.chartText,
              fontSize: 10,
              fontWeight: 850,
              lineHeight: 15,
            },
          },
        },
        labelLine: {
          show: false,
          lineStyle: {
            color: tokens.chartText,
            opacity: 0.58,
            width: 1.5,
          },
          smooth: false,
          length: 15,
          length2: 15,
        },
        data: structure.pieData.map((item) => {
          const isChannelLabel = !item.isIncomplete && !item.isEmpty && Number(item.value) > 0;
          const isIncompleteLabel = item.isIncomplete && Number(item.value) > 0;
          return {
            ...item,
            label: {
              show: isChannelLabel || isIncompleteLabel,
            },
            labelLine: {
              show: isChannelLabel || isIncompleteLabel,
            },
          };
        }),
      },
    ],
  };
}

function RecoveryStructure({ structure, option, periodMeta, chartEvents, onBlankClick, title = '' }) {
  return (
    <div className="op-recovery-structure">
      {title && <h2 className="op-structure-title">{title}</h2>}
      <div
        className="op-channel-chart-wrap"
        aria-label={`${periodMeta.centerLabel} ${formatPct(structure.completion)}，${periodMeta.recoveredLabel} ${formatWan(structure.totalRecovered)} 万`}
      >
        <EChart
          className="op-channel-chart"
          option={option}
          onEvents={chartEvents}
          onBlankClick={onBlankClick}
          style={{ height: '100%' }}
        />
      </div>
    </div>
  );
}

function MonthlyRecoveryStructure({ structure, option, chartEvents, onBlankClick }) {
  return (
    <RecoveryStructure
      structure={structure}
      option={option}
      periodMeta={MONTH_STRUCTURE_META}
      chartEvents={chartEvents}
      onBlankClick={onBlankClick}
    />
  );
}

function AnnualRecoveryStructure({ structure, option, chartEvents, onBlankClick }) {
  return (
    <RecoveryStructure
      structure={structure}
      option={option}
      periodMeta={ANNUAL_STRUCTURE_META}
      chartEvents={chartEvents}
      onBlankClick={onBlankClick}
    />
  );
}

function OperatingSituation({ structure, subLabel = '实际回款 / 目标回款', insightTarget, onChannelClick }) {
  return (
    <aside className="op-operating-side" data-ai-insight-target={insightTarget}>
      <div className="op-operating-head">
        <div>
          <h2>经营情况</h2>
          <span>{subLabel}</span>
        </div>
      </div>

      <div className="op-channel-list">
        {structure.rows.map((row) => (
          <button
            type="button"
            className={`op-channel-item${row.risk ? ' op-channel-item--warn' : ''}`}
            key={row.key}
            onClick={(event) => {
              event.stopPropagation();
              onChannelClick(row.key);
            }}
            title={`查看${row.name}人员明细`}
          >
            <span
              className="op-channel-fill"
              style={{
                width: `${Math.min(Math.max(Number(row.completion) || 0, 0), 100)}%`,
                background: channelCompletionBarBackground(row),
              }}
              aria-hidden="true"
            />
            <span
              className="op-channel-swatch"
              style={{ background: row.swatch, boxShadow: `0 0 12px ${row.swatch}55` }}
              aria-hidden="true"
            />
            <div className="op-channel-item-copy">
              <span className="op-channel-name">{row.name}</span>
              <span className="op-channel-meta">
                {formatWan(row.recovered)} / {formatWan(row.target)}万
              </span>
              {row.risk && row.gap > 0 && <span className="op-channel-gap">缺口 {formatWan(row.gap)}万</span>}
            </div>
            <div className="op-channel-result">
              <b>{formatPct(row.completion)}</b>
            </div>
          </button>
        ))}
      </div>
    </aside>
  );
}

export default function OperatingOverview({ searchTerm = '', monthKpiCard, yearKpiCard, onOpenKpi }) {
  const tokens = useThemeTokens();
  const [annualExpanded, setAnnualExpanded] = useState(false);
  const [personDrilldown, setPersonDrilldown] = useState(null);
  const progressTitle = '本月回款总览';
  const progressKeywords = [progressTitle, ...PROGRESS_KEYWORDS_BASE];
  const monthChannelRows = getChannelCompletionRows('month');
  const annualChannelRows = getChannelCompletionRows('year');
  const monthlyStructure = useMemo(() => buildChannelStructure(monthChannelRows, REVENUE_STRUCTURE.month, tokens), [monthChannelRows, tokens]);
  const annualStructure = useMemo(() => buildChannelStructure(annualChannelRows, REVENUE_STRUCTURE.year, tokens), [annualChannelRows, tokens]);
  const monthlyStructureOption = useMemo(() => channelStructureOption(monthlyStructure, MONTH_STRUCTURE_META, tokens), [monthlyStructure, tokens]);
  const annualStructureOption = useMemo(() => channelStructureOption(annualStructure, ANNUAL_STRUCTURE_META, tokens), [annualStructure, tokens]);
  const monthlyChartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.data?.key && !params.data.isIncomplete && !params.data.isEmpty && !params.data.isStructureOnly) {
        params.event?.event?.stopPropagation?.();
        setPersonDrilldown({ channelKey: params.data.key, period: 'month' });
      }
    },
  }), []);
  const annualChartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.data?.key && !params.data.isIncomplete && !params.data.isEmpty && !params.data.isStructureOnly) {
        params.event?.event?.stopPropagation?.();
        setPersonDrilldown({ channelKey: params.data.key, period: 'year' });
      }
    },
  }), []);
  const annualCapsuleWidth = `${Math.min(KPI_DERIVED.yearCompletion, 100)}%`;
  const annualRemainingTarget = Math.max(0, KPI.yearTarget - KPI.yearRecovered);
  const annualTargetOver = Math.max(0, KPI.yearRecovered - KPI.yearTarget);
  const annualTargetStatusRisk = annualRemainingTarget > 0;
  const annualTargetStatusLabel = annualTargetStatusRisk ? '剩余目标' : '超额完成';
  const annualTargetStatusValue = annualTargetStatusRisk ? annualRemainingTarget : annualTargetOver;
  const monthTargetGap = Math.max(0, KPI.monthTarget - KPI.monthRecovered);
  const monthTargetOver = Math.max(0, KPI.monthRecovered - KPI.monthTarget);
  const targetStatusRisk = monthTargetGap > 0;
  const targetStatusLabel = targetStatusRisk ? '剩余目标' : '超额完成';
  const targetStatusValue = targetStatusRisk ? monthTargetGap : monthTargetOver;

  return (
    <div className="op-overview">
      <SearchResultBorder active={matchesSearchTerm(ANNUAL_KEYWORDS, searchTerm)} className="op-search-result op-search-result--annual">
        <section
          className={`op-panel op-panel--annual op-panel--clickable${annualExpanded ? ' is-expanded' : ''}`}
          data-anim
          role="button"
          tabIndex={0}
          aria-label="打开年度回款明细"
          onClick={() => {
            if (yearKpiCard) onOpenKpi?.(yearKpiCard);
          }}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              if (yearKpiCard) onOpenKpi?.(yearKpiCard);
            }
          }}
        >
          <header className="op-annual-summary">
            <h2>年度回款总览</h2>
            <div
              className="op-annual-summary-progress"
              role="progressbar"
              aria-label="年度目标完成进度"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={Math.min(Math.max(Math.round(KPI_DERIVED.yearCompletion), 0), 100)}
              aria-valuetext={formatPct(KPI_DERIVED.yearCompletion)}
            >
              <div className="op-annual-progress-track">
                <span className="op-annual-fill" style={{ width: annualCapsuleWidth }} />
              </div>
              <strong>{formatPct(KPI_DERIVED.yearCompletion)}</strong>
            </div>
            <button
              type="button"
              className="op-annual-toggle"
              aria-expanded={annualExpanded}
              aria-controls="annual-overview-details"
              aria-label={annualExpanded ? '收起年度回款总览' : '展开年度回款总览'}
              onClick={(event) => {
                event.stopPropagation();
                setAnnualExpanded((expanded) => !expanded);
              }}
            >
              <span className="op-annual-toggle-icon" aria-hidden="true" />
            </button>
          </header>

          <div
            id="annual-overview-details"
            className="op-annual-details"
            aria-hidden={!annualExpanded}
            inert={!annualExpanded}
          >
            <div className="op-annual-details-inner">
              <div className="op-annual-grid">
                <div className="op-annual-primary">
                  <div className="op-month-primary-value-row op-annual-primary-value-row">
                    <b>{formatWan(KPI.yearRecovered)}万</b>
                    <span className="op-primary-target-inline">/ {formatWan(KPI.yearTarget)}万</span>
                  </div>
                  <div className="op-month-primary-meta-row">
                    <span className="op-summary-sub op-month-refund-note">退款{formatWan(KPI.yearRefund ?? 0)}万</span>
                  </div>
                  <div className="op-month-primary-facts op-annual-primary-facts">
                    <span>年目标完成率 {formatPct(KPI_DERIVED.yearCompletion)}</span>
                    <span className={annualTargetStatusRisk ? 'op-month-primary-fact--risk' : 'op-month-primary-fact--over'}>
                      {annualTargetStatusLabel} {formatWan(annualTargetStatusValue)}万
                    </span>
                  </div>
                </div>

                <AnnualRecoveryStructure
                  structure={annualStructure}
                  option={annualStructureOption}
                  chartEvents={annualChartEvents}
                  onBlankClick={() => {
                    if (yearKpiCard) onOpenKpi?.(yearKpiCard);
                  }}
                />

                <OperatingSituation
                  structure={annualStructure}
                  subLabel="年度回款 / 年度目标"
                  onChannelClick={(channelKey) => setPersonDrilldown({ channelKey, period: 'year' })}
                />
              </div>
            </div>
          </div>
        </section>
      </SearchResultBorder>

      <SearchResultBorder active={matchesSearchTerm(progressKeywords, searchTerm)} className="op-search-result op-search-result--progress">
        <section
          className="op-panel op-panel--progress op-panel--clickable"
          data-ai-insight-target="performance"
          data-anim
          role="button"
          tabIndex={0}
          aria-label="打开本月回款明细"
          onClick={() => {
            if (monthKpiCard) onOpenKpi?.(monthKpiCard);
          }}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              if (monthKpiCard) onOpenKpi?.(monthKpiCard);
            }
          }}
        >
          <header className="op-progress-head">
            <div>
              <h2>{progressTitle}</h2>
            </div>
          </header>

          <div className="op-month-grid">
            <div className="op-month-primary">
              <div className="op-month-primary-value-row">
                <b>{formatWan(KPI.monthRecovered)}万</b>
                <span className="op-primary-target-inline">/ {formatWan(KPI.monthTarget)}万</span>
              </div>
              <div className="op-month-primary-meta-row">
                <span className="op-summary-sub op-month-refund-note">退款{formatWan(KPI.monthRefund ?? 0)}万</span>
              </div>
              <div className="op-month-primary-facts">
                <span>月目标完成率 {formatPct(KPI_DERIVED.monthCompletion)}</span>
                <span className={targetStatusRisk ? 'op-month-primary-fact--risk' : 'op-month-primary-fact--over'}>
                  {targetStatusLabel} {formatWan(targetStatusValue)}万
                </span>
              </div>
            </div>

            <MonthlyRecoveryStructure
              structure={monthlyStructure}
              option={monthlyStructureOption}
              chartEvents={monthlyChartEvents}
              onBlankClick={() => {
                if (monthKpiCard) onOpenKpi?.(monthKpiCard);
              }}
            />

            <OperatingSituation
              structure={monthlyStructure}
              insightTarget="channels"
              onChannelClick={(channelKey) => setPersonDrilldown({ channelKey, period: 'month' })}
            />
          </div>
        </section>
      </SearchResultBorder>
      {personDrilldown && (
        <ChannelMemberModal
          channelKey={personDrilldown.channelKey}
          period={personDrilldown.period}
          onClose={() => setPersonDrilldown(null)}
        />
      )}
    </div>
  );
}
