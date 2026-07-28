import { useEffect, useState } from 'react';

import { CONVERSION_TREND_MONTHS, loadPresaleConversionTrend } from '../data/presaleTrialDelivery';
import { deltaArrow } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import { sparklinePath } from '../lib/sparkline';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';
import './ConversionRateCard.css';

const CARD_KEYWORDS = ['试用转化率', '转化率', '成交', '试用池', '交付'];
const DEFAULT_LOADER = loadPresaleConversionTrend;

function formatPpDelta(value) {
  return `${deltaArrow(value)}${Math.abs(Math.round(value * 10) / 10).toFixed(1)}pp`;
}

function Sparkline({ trend }) {
  const path = sparklinePath(trend.map((row) => row.rate));

  return (
    <svg
      className="opening-metric-card__sparkline"
      viewBox="0 0 200 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={`试用转化率近 ${CONVERSION_TREND_MONTHS} 个月趋势`}
      focusable="false"
    >
      <path className="opening-metric-card__sparkline-base" d={path} />
      <path className="opening-metric-card__sparkline-path" d={path} />
    </svg>
  );
}

export default function ConversionRateCard({ searchTerm = '', monthKey = '', dataLoader = DEFAULT_LOADER }) {
  const [state, setState] = useState({ status: 'loading', trend: [], error: '' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', trend: [], error: '' });

    Promise.resolve()
      .then(() => dataLoader(monthKey || undefined))
      .then((trend) => {
        if (cancelled) return;
        setState({ status: 'ready', trend: trend ?? [], error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({ status: 'error', trend: [], error: error?.message || '未知数据异常' });
      });

    return () => {
      cancelled = true;
    };
  }, [dataLoader, monthKey]);

  const { trend } = state;
  const current = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const ready = state.status === 'ready' && Boolean(current);

  return (
    <SearchResultBorder active={matchesSearchTerm(CARD_KEYWORDS, searchTerm)}>
      <div className="opening-metric-card conversion-rate-card" aria-label="试用转化率">
        <div className="opening-metric-card__title">试用转化率</div>
        <div className="opening-metric-card__main">
          <span className="opening-metric-card__value">{ready ? current.rate.toFixed(1) : '—'}</span>
          <span className="opening-metric-card__unit">%</span>
        </div>
        {ready && previous && (
          <div className="opening-metric-card__trend">
            <span className="opening-metric-card__compare">较上月</span>
            <span className={`opening-metric-card__delta ${current.rate >= previous.rate ? 'up' : 'down'}`}>
              {formatPpDelta(current.rate - previous.rate)}
            </span>
          </div>
        )}
        {ready && <Sparkline trend={trend} />}
        <div className="opening-metric-card__hint">
          {state.status === 'loading' && '试用转化数据加载中…'}
          {state.status === 'error' && state.error}
          {ready && `本月成交 ${current.convertedCustomers} / 试用池 ${current.conversionBase} 个`}
        </div>
      </div>
    </SearchResultBorder>
  );
}
