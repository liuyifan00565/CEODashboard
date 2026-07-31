import { useEffect, useRef, useState } from 'react';

import echarts from '../lib/echarts';
import { useThemeTokens } from '../lib/theme';
import AppIcon from './AppIcon';
import './KpiModal.css';
import './ConversionRateCard.css';

function formatRate(value) {
  return Number.isFinite(value) ? `${Number(value).toFixed(1)}%` : '—';
}

function formatCount(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}

function coverageLabel(coverage) {
  if (coverage === 'untracked') return '成交追踪未覆盖';
  if (coverage === 'partial') return '追踪覆盖不完整';
  return '完整覆盖';
}

function comparisonLabel(current, previous) {
  if (!Number.isFinite(current?.rate) || !Number.isFinite(previous?.rate)) return '上月暂无可比率';
  const delta = Number((current.rate - previous.rate).toFixed(1));
  const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
  return `较上月 ${arrow}${Math.abs(delta).toFixed(1)}pp`;
}

export default function ConversionRateModal({ trend, onClose }) {
  const tokens = useThemeTokens();
  const chartElRef = useRef(null);
  const chartRef = useRef(null);
  const [selectedIndex, setSelectedIndex] = useState(() => Math.max(trend.length - 1, 0));
  const selected = trend[selectedIndex] || trend.at(-1);
  const previous = trend[selectedIndex - 1];

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!chartElRef.current) return undefined;
    const chart = echarts.init(chartElRef.current, null, { renderer: 'canvas' });
    chartRef.current = chart;
    const handleResize = () => chart.resize();
    const handleSelect = (params) => setSelectedIndex(params.dataIndex);
    window.addEventListener('resize', handleResize);
    chart.on('click', handleSelect);
    return () => {
      window.removeEventListener('resize', handleResize);
      chart.off('click', handleSelect);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption({
      grid: { left: 14, right: 18, top: 28, bottom: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: tokens.chartTooltipBg,
        borderColor: tokens.chartTooltipBorder,
        textStyle: { color: tokens.chartText, fontSize: 12 },
        formatter: (params) => {
          const index = params[0]?.dataIndex ?? 0;
          const row = trend[index];
          return [
            row?.label || '',
            `成交率：${formatRate(row?.rate)}`,
            `当月成交：${formatCount(row?.convertedCustomers)} 个`,
            `所有可能成交：${formatCount(row?.conversionBase)} 个`,
            coverageLabel(row?.coverage),
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: trend.map((row) => row.label),
        axisLine: { lineStyle: { color: tokens.chartAxis } },
        axisTick: { show: false },
        axisLabel: { color: tokens.chartMuted, fontSize: 11, margin: 10 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLine: { show: false },
        axisLabel: { color: tokens.chartMuted, fontSize: 11, formatter: '{value}%' },
        splitLine: { lineStyle: { color: tokens.chartGrid, type: 'dashed' } },
      },
      series: [{
        name: '月度成交率',
        type: 'line',
        connectNulls: false,
        smooth: 0.24,
        symbol: 'circle',
        symbolSize: (_value, params) => (params.dataIndex === selectedIndex ? 11 : 7),
        lineStyle: { color: tokens.chartRateLine, width: 3 },
        itemStyle: {
          color: tokens.chartBarCurrent,
          borderColor: tokens.chartPointBorder,
          borderWidth: 2,
        },
        data: trend.map((row) => (Number.isFinite(row.rate) ? row.rate : null)),
      }],
    }, true);
  }, [selectedIndex, tokens, trend]);

  return (
    <div className="km-overlay" role="dialog" aria-modal="true" aria-labelledby="conversion-rate-modal-title">
      <div className="km-mask" onClick={onClose} />
      <div className="km-card conversion-rate-modal">
        <div className="km-head">
          <div className="km-title-wrap">
            <h3 className="km-title" id="conversion-rate-modal-title">月度成交率对比</h3>
            <p className="km-subtitle">同源账号/API 数据 · 当月成交 ÷ 当月所有可能成交账号</p>
          </div>
          <button type="button" className="km-close" aria-label="关闭月度成交率对比" onClick={onClose}>
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="km-metric-section conversion-rate-modal__metric">
          <div className="km-metric-main">
            <span className="km-time-tag">{selected?.label || '—'}</span>
            <div className="km-metric-copy">
              <span className="km-hl-value">
                {Number.isFinite(selected?.rate) ? Number(selected.rate).toFixed(1) : '—'}
                <span className="km-hl-unit">%</span>
              </span>
              <span className="km-hl-label">月度成交率</span>
              <span className="km-scope-line">
                当月成交 {formatCount(selected?.convertedCustomers)} 个 ÷ 所有可能成交 {formatCount(selected?.conversionBase)} 个
              </span>
              <span className="km-hl-insight">{coverageLabel(selected?.coverage)}</span>
            </div>
          </div>
          <div className="km-trend-card">
            <span className="km-trend-label">月度变化</span>
            <span className={`km-trend-value ${
              Number.isFinite(selected?.rate) && Number.isFinite(previous?.rate)
                ? selected.rate >= previous.rate ? 'up' : 'down'
                : ''
            }`}>
              {comparisonLabel(selected, previous)}
            </span>
            <span className="km-trend-desc">点击折线点或下方月份查看明细</span>
          </div>
        </div>

        <div className="conversion-rate-modal__chart" ref={chartElRef} role="img" aria-label="近六个月月度成交率折线对比" />

        <div className="conversion-rate-modal__series" aria-label="月度成交率明细">
          <div className="conversion-rate-modal__row conversion-rate-modal__row--head">
            <span>月份</span>
            <span>成交率</span>
            <span>当月成交</span>
            <span>所有可能成交</span>
            <span>追踪覆盖</span>
          </div>
          {trend.map((row, index) => (
            <button
              type="button"
              className={`conversion-rate-modal__row${index === selectedIndex ? ' is-selected' : ''}`}
              aria-label={`${row.label}，成交率${formatRate(row.rate)}，当月成交${formatCount(row.convertedCustomers)}个，所有可能成交${formatCount(row.conversionBase)}个`}
              onClick={() => setSelectedIndex(index)}
              key={row.monthKey}
            >
              <span>{row.label}</span>
              <strong>{formatRate(row.rate)}</strong>
              <span>{formatCount(row.convertedCustomers)} 个</span>
              <span>{formatCount(row.conversionBase)} 个</span>
              <span>{coverageLabel(row.coverage)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
