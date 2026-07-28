import { getKpiSeries, OPENING_ACCOUNT_METRICS } from '../data/mock';
import { fmtDelta } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import { sparklinePath } from '../lib/sparkline';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';

function formatNumber(value) {
  return Number(value).toLocaleString('zh-CN');
}

function getSparklinePoints(metric) {
  const dim = metric.metric === 'monthOpenings' ? 'month' : 'day';
  return getKpiSeries(metric.metric, { dim }).slice(-7);
}

function Sparkline({ metric }) {
  const points = getSparklinePoints(metric);
  const path = sparklinePath(points.map((point) => point.value));
  const periodLabel = metric.metric === 'monthOpenings' ? '近 7 月' : '近 7 日';

  return (
    <svg
      className="opening-metric-card__sparkline"
      viewBox="0 0 200 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={`${metric.title}${periodLabel}开户趋势`}
      focusable="false"
    >
      <path className="opening-metric-card__sparkline-base" d={path} />
      <path className="opening-metric-card__sparkline-path" d={path} />
    </svg>
  );
}

export default function OpeningMetricCards({ searchTerm = '', onOpenSecondary }) {
  return (
    <section className="opening-metric-cards" aria-label="开户数趋势" data-anim>
      {OPENING_ACCOUNT_METRICS.map((metric) => (
        <SearchResultBorder active={matchesSearchTerm(metric.keywords, searchTerm)} key={metric.key}>
          <button
            className="opening-metric-card"
            type="button"
            onClick={() => onOpenSecondary?.(metric)}
            aria-label={`${metric.title}，点击展开二级`}
          >
            <div className="opening-metric-card__title">{metric.title}</div>
            <div className="opening-metric-card__main">
              <span className="opening-metric-card__value">{formatNumber(metric.value)}</span>
              <span className="opening-metric-card__unit">{metric.unit}</span>
            </div>
            <div className="opening-metric-card__trend">
              <span className="opening-metric-card__compare">{metric.compareLabel}</span>
              <span className={`opening-metric-card__delta ${Number(metric.delta) >= 0 ? 'up' : 'down'}`}>
                {fmtDelta(metric.delta)}
              </span>
            </div>
            <Sparkline metric={metric} />
            <div className="opening-metric-card__hint">点击展开二级 ▸</div>
          </button>
        </SearchResultBorder>
      ))}
    </section>
  );
}
