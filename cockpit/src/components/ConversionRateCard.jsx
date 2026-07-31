import { useEffect, useState } from 'react';

import {
  CONVERSION_TREND_MONTHS,
  DEFAULT_PRESALE_TRIAL_MONTH,
  loadPresaleConversionTrend,
} from '../data/presaleTrialDelivery';
import { deltaArrow } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import { sparklinePath } from '../lib/sparkline';
import ConversionRateModal from './ConversionRateModal';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';
import './ConversionRateCard.css';

const CARD_KEYWORDS = ['月度成交率', '试用转化率', '转化率', '成交', '所有可能成交', '交付'];
const DEFAULT_LOADER = loadPresaleConversionTrend;

function formatRateDelta(value) {
  return `${deltaArrow(value)}${Math.abs(Math.round(value * 10) / 10).toFixed(1)}%`;
}

function Sparkline({ trend }) {
  const path = sparklinePath(trend.map((row) => row.rate).filter(Number.isFinite));

  return (
    <svg
      className="opening-metric-card__sparkline"
      viewBox="0 0 200 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={`月度成交率近 ${CONVERSION_TREND_MONTHS} 个月趋势`}
      focusable="false"
    >
      <path className="opening-metric-card__sparkline-base" d={path} />
      <path className="opening-metric-card__sparkline-path" d={path} />
    </svg>
  );
}

export default function ConversionRateCard({ searchTerm = '', dataLoader = DEFAULT_LOADER }) {
  const [state, setState] = useState({ status: 'loading', trend: [], error: '' });
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', trend: [], error: '' });

    Promise.resolve()
      .then(() => dataLoader(DEFAULT_PRESALE_TRIAL_MONTH))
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
  }, [dataLoader]);

  const { trend } = state;
  const current = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const ready = state.status === 'ready' && Number.isFinite(current?.rate);
  const helper = current?.coverage === 'untracked'
    ? '成交追踪未覆盖本月'
    : current
      ? `本月成交 ${current.convertedCustomers} / 所有可能成交 ${current.conversionBase} 个${
        current.coverage === 'partial' ? ' · 追踪覆盖不完整' : ''
      }`
      : '当前客户成交追踪暂无数据';

  return (
    <>
      <SearchResultBorder active={matchesSearchTerm(CARD_KEYWORDS, searchTerm)}>
        <button
          className="opening-metric-card conversion-rate-card"
          type="button"
          aria-label="月度成交率，点击查看月度对比"
          onClick={() => setModalOpen(true)}
          disabled={!ready}
        >
          <div className="opening-metric-card__title">月度成交率</div>
          <div className="opening-metric-card__main">
            <span className="opening-metric-card__value">{ready ? current.rate.toFixed(1) : '—'}</span>
            <span className="opening-metric-card__unit">%</span>
          </div>
          {ready && Number.isFinite(previous?.rate) && (
            <div className="opening-metric-card__trend">
              <span className="opening-metric-card__compare">较上月</span>
              <span className={`opening-metric-card__delta ${current.rate >= previous.rate ? 'up' : 'down'}`}>
                {formatRateDelta(current.rate - previous.rate)}
              </span>
            </div>
          )}
          {ready && <Sparkline trend={trend} />}
          <div className="opening-metric-card__hint">
            {state.status === 'loading' && '月度成交数据加载中…'}
            {state.status === 'error' && state.error}
            {state.status === 'ready' && helper}
          </div>
        </button>
      </SearchResultBorder>
      {modalOpen && (
        <ConversionRateModal trend={trend} onClose={() => setModalOpen(false)} />
      )}
    </>
  );
}
