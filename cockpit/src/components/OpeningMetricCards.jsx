import { getKpiSeries, OPENING_ACCOUNT_METRICS } from '../data/mock';
import { deltaColor, fmtDelta } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';

function formatNumber(value) {
  return Number(value).toLocaleString('zh-CN');
}

function getSparklinePoints(metric) {
  const dim = metric.metric === 'monthOpenings' ? 'month' : 'day';
  return getKpiSeries(metric.metric, { dim }).slice(-7);
}

function sparklinePath(points, width = 200, height = 32, padding = 3) {
  if (!points.length) return '';
  const values = points.map((point) => Number(point.value) || 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;

  return values.map((value, index) => {
    const x = padding + (points.length === 1 ? innerWidth : (innerWidth / (points.length - 1)) * index);
    const y = padding + innerHeight - ((value - min) / span) * innerHeight;
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}

function Sparkline({ metric }) {
  const points = getSparklinePoints(metric);
  const path = sparklinePath(points);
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
              <span className="opening-metric-card__delta" style={{ color: deltaColor(metric.delta) }}>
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
