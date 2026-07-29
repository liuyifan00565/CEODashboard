import { getKpiSeries, OPENING_ACCOUNT_METRICS } from '../data/mock';
import { deltaArrow } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import { sparklinePath } from '../lib/sparkline';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';

const SPARKLINE_DAYS = 15;

function formatNumber(value) {
  return Number(value).toLocaleString('zh-CN');
}

/** 开户卡比的是户数增减，不是百分比：基数常常只有个位数，环比会放大成 ±700%。 */
function formatDeltaCount(value) {
  const count = Math.round(Number(value) || 0);
  return `${deltaArrow(count)}${Math.abs(count)}`;
}

/**
 * 事实表只存当天有开户的日子，缺行代表 0 户。直接取最后 N 行会把空白日整个跳过，
 * 「近 15 日」就变成了「最近有开户的 15 天」，趋势被压缩。这里按自然日补零。
 */
function getSparklinePoints(metric) {
  const series = getKpiSeries(metric.metric, { dim: 'day' });
  const lastLabel = series.at(-1)?.label;
  if (!lastLabel) return [];

  const valueByDate = new Map(series.map((point) => [point.label, Number(point.value) || 0]));
  const lastDay = Date.parse(`${lastLabel}T00:00:00Z`);
  const points = [];
  for (let offset = SPARKLINE_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(lastDay - (offset * 86400000)).toISOString().slice(0, 10);
    points.push({ label: date, value: valueByDate.get(date) ?? 0 });
  }
  return points;
}

function Sparkline({ metric }) {
  const points = getSparklinePoints(metric);
  const path = sparklinePath(points.map((point) => point.value));
  const periodLabel = `近 ${SPARKLINE_DAYS} 日`;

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
                {formatDeltaCount(metric.delta)}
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
