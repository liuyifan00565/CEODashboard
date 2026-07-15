import { getAdRoiMetric } from '../data/mock';
import { deltaColor, fmtDelta } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import SearchResultBorder from './SearchResultBorder';
import './OpeningMetricCards.css';

function formatRoiValue(value) {
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function AdRoiCard({ searchTerm = '', onOpen, costCard }) {
  const metric = getAdRoiMetric();

  return (
    <SearchResultBorder active={matchesSearchTerm(metric.keywords, searchTerm)}>
      <button
        className="opening-metric-card opening-metric-card--roi"
        type="button"
        onClick={() => onOpen?.(costCard)}
        aria-label={`${metric.title}，点击展开二级`}
      >
        <div className="opening-metric-card__title">{metric.title}</div>
        <div className="opening-metric-card__main">
          <span className="opening-metric-card__value">{formatRoiValue(metric.value)}</span>
        </div>
        <div className="opening-metric-card__trend">
          <span className="opening-metric-card__compare">{metric.compareLabel}</span>
          <span className="opening-metric-card__delta" style={{ color: deltaColor(metric.delta) }}>
            {fmtDelta(metric.delta)}
          </span>
        </div>
        <div className="opening-metric-card__hint">点击展开二级 ▸</div>
      </button>
    </SearchResultBorder>
  );
}
