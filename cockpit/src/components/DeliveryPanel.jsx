/*
 * 更新时间: 2026-07-17 19:20:00 CST
 * 更新内容: 交付看板支持由全局经营月份受控，避免总览与交付显示不同月份。
 */
import { useEffect, useMemo, useState } from 'react';

import {
  DEFAULT_PRESALE_TRIAL_MONTH,
  PRESALE_TRIAL_MONTH_OPTIONS,
  loadPresaleTrialDashboard,
  saveTrialExtension,
} from '../data/presaleTrialDelivery';
import { useThemeTokens } from '../lib/theme';
import EChart from './EChart';
import GlassSelect from './GlassSelect.jsx';
import Segmented from './Segmented';
import './DeliveryPanel.css';

const DISTRIBUTION_OPTIONS = [
  { value: 'count', label: '当前用户数' },
  { value: 'amount', label: '本月预计额' },
];

const EXTENSION_FILTER_OPTIONS = [
  { value: 'all', label: '全部', tone: 'neutral' },
  { value: 'near', label: '临期', tone: 'warn' },
  { value: 'overdue', label: '超期', tone: 'risk' },
  { value: 'extended', label: '已延期', tone: 'good' },
];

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
  const palette = [tokens.accentMid, tokens.semanticCapacity, tokens.chartCyan, tokens.semanticGoal];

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
          itemStyle: { color: palette[index % palette.length] },
        })),
      },
    ],
  };
}

function buildConversionVersionOption({ rows, scopeName, tokens }) {
  const total = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const palette = [tokens.accentStart, tokens.semanticCapacity, tokens.accentMid, tokens.accentLine];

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
          itemStyle: { color: palette[index % palette.length] },
        })),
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

function PageHeader({ monthKey, monthOptions, onMonthChange, loading, updatedAt, asOfDate, containsSeedData, showMonthControl = true }) {
  return (
    <header className="dlv-page-head">
      <div>
        <h2 id="delivery-dashboard-title">售前与试用</h2>
        <p>
          售前试用转化与配置负载
          <span className="dlv-source-badge">数据库明细{containsSeedData ? ' · 含本地种子' : ''}</span>
        </p>
      </div>
      <div className="dlv-page-head__actions">
        {showMonthControl && (
          <label className="dlv-month-control">
            <span>月份</span>
            <GlassSelect
              value={monthKey}
              onChange={onMonthChange}
              options={monthOptions}
              aria-label="选择售前与试用月份"
              disabled={loading}
              align="end"
              className="dlv-month-select"
            />
          </label>
        )}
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

// 存量视角：截止统计日累计开过多少试用账号，现在分别落在哪个状态。
// 与队列视角对账——累计转正必然等于各月队列累计成交之和。
function TrialInventoryBar({ inventory, asOfDate }) {
  if (!inventory?.totalCustomers) return null;
  const segments = [
    { key: 'active', label: '当前在试', value: inventory.activeCustomers, tone: 'info' },
    { key: 'overdue', label: '超期未处理', value: inventory.overdueCustomers, tone: 'warn' },
    { key: 'won', label: '已转正', value: inventory.wonCustomers, tone: 'good' },
    { key: 'lost', label: '已流失', value: inventory.lostCustomers, tone: 'risk' },
  ].filter((segment) => segment.value > 0);

  return (
    <section className="dlv-inventory" aria-labelledby="delivery-inventory-title">
      <div className="dlv-inventory__head">
        <div>
          <h3 id="delivery-inventory-title">累计试用用户</h3>
          <p>
            {inventory.firstMonthLabel ? `${inventory.firstMonthLabel}起` : '全部历史'}
            {' 至 '}
            {asOfDate}
            {' · 累计转化率 '}
            {formatPct(inventory.conversionRate)}
          </p>
        </div>
        <strong className="dlv-inventory__total">
          {formatInt(inventory.totalCustomers)}<em>个</em>
        </strong>
      </div>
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
    </section>
  );
}

function ComparisonTrendline({ row }) {
  const tone = safeTone(row.statusTone);
  const values = row.points.map((point) => point.value);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min;
  // 全平时压在中线，避免除零把折线甩出画布。
  const pointY = (value) => (span === 0 ? 50 : 82 - ((value - min) / span) * 64);
  const pointX = (index) => (row.points.length === 1 ? 50 : 4 + (index / (row.points.length - 1)) * 92);
  const polyline = row.points.map((point, index) => `${pointX(index)},${pointY(point.value)}`).join(' ');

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
        <svg className="dlv-slope__plot" viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="30" aria-hidden="true" focusable="false">
          <polyline className="dlv-slope__line" points={polyline} vectorEffect="non-scaling-stroke" />
          {row.points.map((point, index) => (
            <circle
              key={point.monthKey}
              className={`dlv-slope__point${index < row.points.length - 1 ? ' dlv-slope__point--previous' : ' dlv-slope__point--current'}`}
              cx={pointX(index)}
              cy={pointY(point.value)}
              r={index === row.points.length - 1 ? 4.5 : 3}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div className="dlv-slope__values">
          {row.points.map((point, index) => (
            <span key={point.monthKey} className={index === row.points.length - 1 ? 'is-current' : undefined}>
              <em>{compactMonthLabel(point.monthLabel)}</em>
              <b>{point.label}</b>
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
          <p>折线看走势，右上角环比看最近一个月的幅度；风险和周期下降为改善</p>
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
    <div className="dlv-loading" role="status" aria-label="正在加载售前与试用数据">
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

function extensionStatus(candidate) {
  if (candidate.riskState === 'overdue') return { label: `超期${Math.abs(candidate.daysRemaining)}天`, tone: 'risk' };
  if (candidate.riskState === 'near') return { label: `剩余${candidate.daysRemaining}天`, tone: 'warn' };
  if (candidate.forecastEligible) return { label: '计入本月预计', tone: 'good' };
  return { label: '已移出本月预计', tone: 'neutral' };
}


function ExtensionPanel({
  snapshot,
  canWriteBusinessData,
  statusFilter,
  onStatusFilterChange,
  channelFilter,
  channelFilterName,
  onClearChannelFilter,
  extensionDrafts,
  extensionNotice,
  onDraftChange,
  onExtend,
  submittingTrialId,
}) {
  const isAtRiskOrExtended = (candidate) => (
    candidate.riskState === 'near'
    || candidate.riskState === 'overdue'
    || candidate.extensionDays > 0
  );
  // 渠道筛选先于状态生效，计数与列表因此描述同一批客户。
  const scopedCandidates = channelFilter
    ? snapshot.extensionCandidates.filter((candidate) => candidate.channelKey === channelFilter)
    : snapshot.extensionCandidates;
  const statusCounts = {
    all: scopedCandidates.filter(isAtRiskOrExtended).length,
    near: scopedCandidates.filter((c) => c.riskState === 'near').length,
    overdue: scopedCandidates.filter((c) => c.riskState === 'overdue').length,
    extended: scopedCandidates.filter((c) => c.extensionDays > 0).length,
  };
  const visibleCandidates = scopedCandidates.filter((candidate) => {
    if (statusFilter === 'near') return candidate.riskState === 'near';
    if (statusFilter === 'overdue') return candidate.riskState === 'overdue';
    if (statusFilter === 'extended') return candidate.extensionDays > 0;
    return isAtRiskOrExtended(candidate);
  });

  return (
    <section className="dlv-extension-panel" aria-labelledby="delivery-extension-title">
      <header className="dlv-extension-head">
        <div>
          <h3 id="delivery-extension-title">试用到期与延期</h3>
          <p>{canWriteBusinessData
            ? (snapshot.canExtend ? '独立查看全部渠道的到期状态；延期会写入数据库并叠加到已有天数' : '历史月份仅供回看；请切回本月办理延期')
            : '当前账号为只读权限，可查看到期与延期记录。'}</p>
        </div>
        <div className="dlv-extension-head__actions">
          {extensionNotice && <span className="dlv-extension-notice" role="status">{extensionNotice}</span>}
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
          <div className="dlv-ext-tabs" role="tablist" aria-label="试用到期状态筛选">
            {EXTENSION_FILTER_OPTIONS.map((option) => {
              const count = statusCounts[option.value];
              const selected = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`dlv-ext-tab dlv-ext-tab--${option.tone}${selected ? ' is-selected' : ''}`}
                  onClick={() => onStatusFilterChange(option.value)}
                >
                  <span>{option.label}</span>
                  <b>{count}</b>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="dlv-extension-list" role="list" aria-label="试用延期用户列表">
        {visibleCandidates.map((candidate) => {
          const state = extensionStatus(candidate);
          return (
            <article className={`dlv-extension-row${canWriteBusinessData ? '' : ' dlv-extension-row--readonly'}`} role="listitem" key={candidate.id}>
              <div className="dlv-extension-row__identity">
                <b>{candidate.customerName}</b>
                <span>{candidate.channelName} · {candidate.configOwner || '未配置负责人'} · 意向{candidate.expectedVersionName}</span>
                <span className="dlv-extension-row__meta">
                  账号类型 {candidate.accountTypeName}
                </span>
              </div>
              <div className="dlv-extension-row__date">
                <div className="dlv-extension-row__date-cell">
                  <span>开户时间</span>
                  <b>{candidate.accountOpenedDate || '未知'}</b>
                </div>
                <div className="dlv-extension-row__date-group">
                  <div className="dlv-extension-row__date-cell">
                    <span>当前到期日</span>
                    <b>{candidate.expiryDate}</b>
                  </div>
                  {candidate.extensionCount > 0
                    ? <em>已延期 {candidate.extensionCount} 次 · 累计 {candidate.extensionDays} 天</em>
                    : <em className="dlv-extension-row__none">未延期</em>}
                </div>
              </div>
              <span className={`dlv-status dlv-status--${state.tone}`}>{state.label}</span>
              {canWriteBusinessData && (
                <>
                  <label className="dlv-extension-control">
                    <span>延期</span>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      step="1"
                      value={extensionDrafts[candidate.id] ?? 7}
                      onChange={(event) => onDraftChange(candidate.id, event.target.value)}
                      aria-label={`${candidate.customerName}延期天数`}
                      disabled={!snapshot.canExtend || Boolean(submittingTrialId)}
                    />
                    <i>天</i>
                  </label>
                  <button
                    className="dlv-extension-button"
                    type="button"
                    onClick={() => onExtend(candidate.id)}
                    disabled={!snapshot.canExtend || Boolean(submittingTrialId)}
                    aria-busy={submittingTrialId === candidate.id}
                  >
                    {submittingTrialId === candidate.id ? '正在保存' : '确认延期'}
                  </button>
                </>
              )}
            </article>
          );
        })}
        {!visibleCandidates.length && <EmptyBlock text="当前状态下暂无在办试用用户" />}
      </div>
    </section>
  );
}

// 成交客户明细：点击成交版本环图后按版本筛，右上角用渠道计数 tab 替代风险状态 tab。
function DealCustomersPanel({ customers, versionKey, versionName, onClearVersion }) {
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
          <h3 id="delivery-deal-list-title">成交客户</h3>
          <p>点击上方成交版本或渠道查看对应客户明细；成交日期按升级日期统计</p>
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
          <div className="dlv-ext-tabs" role="tablist" aria-label="成交客户渠道筛选">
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
      <div className="dlv-deal-list" role="list" aria-label="成交客户列表">
        {visible.map((customer) => (
          <article className="dlv-deal-row" role="listitem" key={customer.id}>
            <div className="dlv-deal-row__identity">
              <b>{customer.customerName}</b>
              <span>{customer.channelName || customer.channelKey || '未归属'} · {customer.versionName || '未标记版本'}</span>
            </div>
            <div className="dlv-deal-row__date">
              <div className="dlv-extension-row__date-cell">
                <span>成交日期</span>
                <b>{String(customer.dealAt || '').slice(0, 10) || '未知'}</b>
              </div>
              <div className="dlv-extension-row__date-cell">
                <span>开户时间</span>
                <b>{customer.openedAt || '未知'}</b>
              </div>
            </div>
          </article>
        ))}
        {!visible.length && <EmptyBlock text="该条件下暂无成交客户" />}
      </div>
    </section>
  );
}

export default function DeliveryPanel({
  analysisMonthKey = '',
  dataLoader = DEFAULT_DELIVERY_LOADER,
  canWriteBusinessData = false,
}) {
  const tokens = useThemeTokens();
  const [localMonthKey, setLocalMonthKey] = useState(DEFAULT_PRESALE_TRIAL_MONTH);
  const monthKey = analysisMonthKey || localMonthKey;
  const usesControlledMonth = Boolean(analysisMonthKey);
  const [distributionMetric, setDistributionMetric] = useState('count');
  const [distributionChannel, setDistributionChannel] = useState(null);
  const [conversionChannel, setConversionChannel] = useState('');
  const [dealVersion, setDealVersion] = useState('');
  const [detailMode, setDetailMode] = useState('trial');
  const [extensionStatusFilter, setExtensionStatusFilter] = useState('all');
  const [extensionDrafts, setExtensionDrafts] = useState({});
  const [extensionNotice, setExtensionNotice] = useState('');
  const [submittingTrialId, setSubmittingTrialId] = useState('');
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
    setConversionChannel('');
    setExtensionStatusFilter('all');
    setExtensionNotice('');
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
  const conversionTrendOption = useMemo(
    () => (snapshot?.conversionTrend?.length
      ? buildConversionTrendOption({ trend: snapshot.conversionTrend, tokens })
      : null),
    [snapshot, tokens],
  );
  // 点渠道只切明细 tab 与筛选，不滚动页面，避免界面跳动。
  const chartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.seriesType !== 'pie' || !params?.data?.key) return;
      setDistributionChannel((current) => current === params.data.key ? null : params.data.key);
      setDetailMode('trial');
    },
  }), []);

  function handleMonthChange(nextMonthKey) {
    if (nextMonthKey === monthKey) return;
    setDataState({ status: 'loading', data: null, error: '' });
    setLocalMonthKey(nextMonthKey);
  }

  function handleExtensionDraftChange(trialId, value) {
    setExtensionDrafts((current) => ({ ...current, [trialId]: value }));
  }

  async function handleExtendTrial(trialId) {
    const days = Number(extensionDrafts[trialId] ?? 7);
    if (!canWriteBusinessData) {
      setExtensionNotice('当前账号没有业务数据写入权限');
      return;
    }
    if (!snapshot?.canExtend) {
      setExtensionNotice('历史月份不可修改，请切回本月办理延期');
      return;
    }
    const candidate = snapshot.extensionCandidates.find((item) => item.id === trialId);
    setSubmittingTrialId(trialId);
    try {
      const result = await saveTrialExtension({
        trialId,
        additionalDays: days,
        reason: '交付看板申请延期',
      });
      setExtensionDrafts((current) => ({ ...current, [trialId]: 7 }));
      setExtensionNotice(`${candidate?.customerName || '试用用户'}已写入延期 ${days} 天，新到期日 ${result.extension.expiryDate}`);
      setReloadKey((key) => key + 1);
    } catch (error) {
      setExtensionNotice(error?.message || '延期处理失败');
    } finally {
      setSubmittingTrialId('');
    }
  }

  const conversionRows = snapshot?.channelConversion ?? [];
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
  const conversionVersionMetricLabel = snapshot?.usesCurrentCustomerSnapshot
    ? '按试用转正式的成交日期统计'
    : '本月成交';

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
        showMonthControl={!usesControlledMonth}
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
          <div className="dlv-kpi-grid" aria-label="整体试用情况">
            <KpiCard
              label="当前试用用户"
              value={formatInt(snapshot.kpis.currentTrials)}
              unit="个"
              helper={`历史延续${formatInt(snapshot.kpis.historicalCarryover)} · 本月在试${formatInt(snapshot.kpis.currentMonthActiveTrials)}`}
            />
            <KpiCard
              label="试用转化率"
              value={formatPct(snapshot.kpis.conversionRate)}
              helper={`本月开始${formatInt(snapshot.kpis.cohortStartedCustomers)}个 · 到期7天内成交${formatInt(snapshot.kpis.cohortWonCustomers)}个${
                snapshot.kpis.cohortLateWonCustomers > 0 ? ` · 另有${formatInt(snapshot.kpis.cohortLateWonCustomers)}个超窗成交` : ''
              }${
                snapshot.kpis.cohortIsMature ? '' : ` · ${formatInt(snapshot.kpis.cohortPendingCustomers)}个试用期未走完`
              }`}
              tone="good"
            />
            <KpiCard
              label="总预计成交金额"
              value={(Number(snapshot.kpis.expectedAmountWan) || 0).toFixed(2)}
              unit="万"
              helper={`${formatInt(snapshot.kpis.pricedForecastUserCount)}个本月到期用户按版本计价`}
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
              value={(Number(snapshot.kpis.averageTrialDays) || 0).toFixed(1)}
              unit="天"
              helper={`${formatInt(snapshot.kpis.averageTrialCustomerCount)}个本月成交用户 · 结束点为成交日`}
              tone="good"
            />
          </div>

          <TrialInventoryBar inventory={snapshot.trialInventory} asOfDate={snapshot.asOfDate} />

          <ComparisonBand
            rows={snapshot.comparisonSeries?.length ? snapshot.comparisonSeries : []}
            monthLabel={snapshot.monthLabel}
          />

          <Panel
            className="dlv-card--conversion-trend"
            title="每月试用转化趋势"
            subtitle="按试用开始月份分组，成交只认试用到期后 7 天内（含已批延期）；虚线段的队列尚未走完观察期"
          >
            {conversionTrendOption ? (
              <div className="dlv-trend-chart">
                <EChart option={conversionTrendOption} style={{ height: '100%' }} />
              </div>
            ) : (
              <div className="dlv-empty" role="status">暂无可对比的试用队列。</div>
            )}
          </Panel>

          <div className="dlv-overview-grid">
            <Panel
              className="dlv-card--distribution"
              title="当前试用用户分布"
              subtitle={snapshot.usesCurrentCustomerSnapshot
                ? `点击渠道查看下方客户明细 · 快照 ${snapshot.currentCustomerSnapshotDate}`
                : '点击渠道查看下方客户明细'}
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
                      const color = [tokens.accentMid, tokens.semanticCapacity, tokens.chartCyan, tokens.semanticGoal][index % 4];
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
              className="dlv-card--version-share"
              title="成交版本占比"
              subtitle={`${conversionScopeName} · ${conversionVersionMetricLabel} ${formatInt(conversionVersionTotal)}个`}
              actions={(
                <GlassSelect
                  value={conversionChannel}
                  onChange={setConversionChannel}
                  options={conversionChannelOptions}
                  aria-label="选择成交版本占比的渠道"
                />
              )}
            >
              <div id="delivery-conversion-version-card" aria-live="polite">
                {conversionVersionOption ? (
                  <div className="dlv-version-share-body">
                    <div className="dlv-ring-wrap">
                      <EChart option={conversionVersionOption} onEvents={versionChartEvents} style={{ height: '100%' }} />
                      <div className="dlv-ring-center" aria-label={`${conversionScopeName}本月成交${formatInt(conversionVersionTotal)}个`}>
                        <strong>{formatInt(conversionVersionTotal)}</strong>
                        <span>成交客户</span>
                      </div>
                    </div>
                    <div className="dlv-version-share-legend" aria-label={`${conversionScopeName}成交版本图例`}>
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
                          <span className={`dlv-version-share-swatch dlv-version-share-swatch--${index % 4}`} aria-hidden="true" />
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
                成交客户
              </button>
            </div>

            {detailMode === 'trial' ? (
              <ExtensionPanel
                snapshot={snapshot}
                canWriteBusinessData={canWriteBusinessData}
                statusFilter={extensionStatusFilter}
                onStatusFilterChange={setExtensionStatusFilter}
                channelFilter={distributionChannel}
                channelFilterName={distributionChannelName}
                onClearChannelFilter={() => setDistributionChannel(null)}
                extensionDrafts={extensionDrafts}
                extensionNotice={extensionNotice}
                onDraftChange={handleExtensionDraftChange}
                onExtend={handleExtendTrial}
                submittingTrialId={submittingTrialId}
              />
            ) : (
              <DealCustomersPanel
                key={dealVersion}
                customers={dealCustomers}
                versionKey={dealVersion}
                versionName={dealVersionName}
                onClearVersion={() => setDealVersion('')}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
