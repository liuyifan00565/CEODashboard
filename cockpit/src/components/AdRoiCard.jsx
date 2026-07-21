import { getAdRoiMetric } from '../data/mock';
import { fmtDelta } from '../lib/format';
import { matchesSearchTerm } from '../lib/searchMatch';
import SearchResultBorder from './SearchResultBorder';
import './ChannelExpenseRatioCards.css';

// 卡片版式已把 "x" 拆成独立单位标签（channel-cost-card__unit），数值本身不再带后缀，避免双重 x。
function formatRoiValue(value) {
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function AdRoiCard({ searchTerm = '', onOpen, costCard }) {
  const metric = getAdRoiMetric();

  return (
    <SearchResultBorder active={matchesSearchTerm(metric.keywords, searchTerm)}>
      <button
        className="channel-cost-card channel-cost-summary-card"
        type="button"
        onClick={() => onOpen?.(costCard)}
        aria-label={`${metric.title}，点击展开二级`}
      >
        <div className="channel-cost-card__title">{metric.title}</div>
        <div className="channel-cost-card__main">
          <span className="channel-cost-card__value">{formatRoiValue(metric.value)}</span>
          <span className="channel-cost-card__unit">x</span>
        </div>
        <div className="channel-cost-summary-card__sub">
          {metric.compareLabel} {fmtDelta(metric.delta)}
        </div>
      </button>
    </SearchResultBorder>
  );
}
