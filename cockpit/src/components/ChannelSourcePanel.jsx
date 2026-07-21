import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CHANNEL_SOURCE_BREAKDOWN } from '../data/mock';
import { buildChannelSourceBreakdown, channelSourcePeriodLabel } from '../lib/channelSourceBreakdown';
import EChart from './EChart';
import { CATEGORICAL, CATEGORICAL_LIGHT, useThemeTokens } from '../lib/theme';
import './ChannelSourcePanel.css';

// 平涂系列色：品牌紫/青/品红/靛蓝/琥珀/蓝，尾部两档中性灰收纳长尾与"其他"（固定顺序，取自 lib/theme.js 统一分类色板）
const SOURCE_RING_COLORS = [
  CATEGORICAL.violet,
  CATEGORICAL.cyan,
  CATEGORICAL.magenta,
  CATEGORICAL.indigo,
  CATEGORICAL.amber,
  CATEGORICAL.blue,
  CATEGORICAL.slate,
  CATEGORICAL.slateDim,
];
const SOURCE_RING_COLORS_LIGHT = [
  CATEGORICAL_LIGHT.violet,
  CATEGORICAL_LIGHT.cyan,
  CATEGORICAL_LIGHT.magenta,
  CATEGORICAL_LIGHT.indigo,
  CATEGORICAL_LIGHT.amber,
  CATEGORICAL_LIGHT.blue,
  CATEGORICAL_LIGHT.slate,
  CATEGORICAL_LIGHT.slateDim,
];

function formatWan(value) {
  return Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

function buildDonutRows(rows) {
  if (rows.length <= 7) return rows;
  const primary = rows.slice(0, 7);
  const other = rows.slice(7).reduce((acc, row) => ({
    ...acc,
    recovered: acc.recovered + row.recovered,
    dealCount: acc.dealCount + row.dealCount,
    customerCount: acc.customerCount + row.customerCount,
  }), { key: 'other', name: '其他来源', recovered: 0, dealCount: 0, customerCount: 0 });
  return [...primary, other];
}

function SourceRanking({ rows }) {
  return (
    <div className="channel-source-panel__list">
      {rows.map((row, index) => (
        <article className="channel-source-row" key={`${row.key}-${row.name}`}>
          <div className="channel-source-row__rank">{String(index + 1).padStart(2, '0')}</div>
          <div className="channel-source-row__body">
            <div className="channel-source-row__topline">
              <strong title={row.name}>{row.name}</strong>
              <span>{formatWan(row.recovered)} 万</span>
            </div>
            <div className="channel-source-row__track" aria-hidden="true">
              <span style={{ width: `${Math.max(2, row.share)}%` }} />
            </div>
            <div className="channel-source-row__meta">
              <span>{row.dealCount} 笔成交</span>
              <span>{row.customerCount} 个客户</span>
              <b>{row.share.toFixed(1)}%</b>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function ChannelSourcePanel({ channelKey = 'all' }) {
  const tokens = useThemeTokens();
  const [detailOpen, setDetailOpen] = useState(false);
  const rows = buildChannelSourceBreakdown(CHANNEL_SOURCE_BREAKDOWN, channelKey);
  const periodLabel = channelSourcePeriodLabel(rows);
  const totalRecovered = rows.reduce((sum, row) => sum + row.recovered, 0);
  const donutRows = buildDonutRows(rows);

  useEffect(() => {
    if (!detailOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setDetailOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailOpen]);

  const option = useMemo(() => ({
    animationDuration: 650,
    color: tokens.theme === 'light' ? SOURCE_RING_COLORS_LIGHT : SOURCE_RING_COLORS,
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      borderWidth: 0,
      padding: 0,
      formatter: ({ name, value, percent, data }) => `
        <div class="source-ring-tooltip">
          <div class="source-ring-tooltip__name">成交来源 · ${name}</div>
          <div class="source-ring-tooltip__value">净回款 <strong>${formatWan(value)} 万</strong></div>
          <div class="source-ring-tooltip__meta">${data.dealCount} 笔成交 · 占比 <strong>${percent}%</strong></div>
        </div>
      `,
      extraCssText: 'padding:0;border:0;background:transparent;box-shadow:none;pointer-events:none;',
    },
    title: {
      text: formatWan(totalRecovered),
      subtext: '净回款（万）',
      left: '50%',
      top: '41%',
      textAlign: 'center',
      textStyle: { color: tokens.chartText, fontSize: 22, fontWeight: 750 },
      subtextStyle: { color: tokens.faint, fontSize: 11, lineHeight: 20 },
    },
    series: [{
      name: '成交来源',
      type: 'pie',
      radius: ['58%', '92%'],
      center: ['50%', '52%'],
      avoidLabelOverlap: true,
      minAngle: 2,
      padAngle: 1,
      itemStyle: {
        borderRadius: 8,
        borderColor: 'rgba(255,255,255,.12)',
        borderWidth: 2,
        shadowBlur: 22,
        shadowColor: 'rgba(0,0,0,.32)',
      },
      emphasis: { scaleSize: 4, itemStyle: { shadowBlur: 24, shadowColor: 'rgba(155,123,255,.20)' } },
      label: {
        show: true,
        position: 'outside',
        alignTo: 'edge',
        edgeDistance: 8,
        bleedMargin: 0,
        distanceToLabelLine: 2,
        formatter: ({ name, percent }) => `{name|${name}}\n{percent|${percent}%}`,
        rich: {
          name: { color: tokens.chartMuted, fontSize: 11, fontWeight: 700, lineHeight: 15 },
          percent: { color: tokens.faint, fontSize: 10, fontWeight: 650, lineHeight: 14 },
        },
      },
      labelLine: {
        show: true,
        length: 10,
        length2: 8,
        smooth: 0.2,
        lineStyle: { color: tokens.chartAxis, width: 1 },
      },
      labelLayout: (params) => ({
        dy: params.dataIndex === 1 ? 10 : params.dataIndex === 5 ? -8 : 0,
        hideOverlap: true,
        moveOverlap: 'shiftY',
      }),
      data: donutRows.map((row) => ({
        name: row.name,
        value: row.recovered,
        dealCount: row.dealCount,
      })),
    }],
  }), [donutRows, totalRecovered, tokens]);

  const modal = detailOpen ? (
    <div className="source-detail-overlay" role="dialog" aria-modal="true" aria-labelledby="source-detail-title">
      <button className="source-detail-mask" type="button" aria-label="关闭成交来源明细" onClick={() => setDetailOpen(false)} />
      <section className="source-detail-card">
        <header className="source-detail-head">
          <div>
            <h2 id="source-detail-title">成交来源明细</h2>
            <p>{periodLabel} · 净回款口径 · {rows.length} 个来源</p>
          </div>
          <button className="source-detail-close" type="button" aria-label="关闭" onClick={() => setDetailOpen(false)}>×</button>
        </header>
        {rows.length ? <SourceRanking rows={rows} /> : <div className="channel-source-panel__empty">当前渠道暂无来源数据</div>}
      </section>
    </div>
  ) : null;

  return (
    <>
      <section
        className="channel-source-panel"
        aria-label="打开成交来源明细"
        role="button"
        tabIndex={0}
        onClick={() => rows.length && setDetailOpen(true)}
        onKeyDown={(event) => {
          if (rows.length && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            setDetailOpen(true);
          }
        }}
      >
        <header className="channel-source-panel__head">
          <div>
            <h2>成交来源</h2>
            <p>{periodLabel} · 净回款口径</p>
          </div>
          <span>{rows.length} 个来源</span>
        </header>
        {rows.length ? (
          <div className="channel-source-panel__chart-button">
            <EChart option={option} className="channel-source-panel__chart" onEvents={{ click: () => setDetailOpen(true) }} />
          </div>
        ) : (
          <div className="channel-source-panel__empty">当前渠道暂无来源数据</div>
        )}
      </section>
      {modal && createPortal(modal, document.body)}
    </>
  );
}
