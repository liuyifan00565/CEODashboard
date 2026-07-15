import { CHANNEL_EXPENSE_RATIO } from '../data/mock';
import { matchesSearchTerm } from '../lib/searchMatch';
import SearchResultBorder from './SearchResultBorder';
import './ChannelExpenseRatioCards.css';

function formatWan(value) {
  return Number(value).toLocaleString('zh-CN');
}

function costBreakdown(row) {
  return row.basis === 'adLabor'
    ? `投流 ${formatWan(row.adCost)}万 + 人力 ${formatWan(row.laborCost)}万`
    : `人力 ${formatWan(row.laborCost)}万`;
}

function cardKeywords(row) {
  return [row.name, `${row.name}费比`, '费比', '投入产出比', 'ROI', '渠道费比', '各渠道费比', row.basis === 'adLabor' ? '投流' : '人力成本'];
}

function formatMainValue(card) {
  const value = Number(card?.displayValue ?? card?.value ?? 0);
  const decimals = card?.displayDecimals ?? 0;
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatMainUnit(card) {
  const unit = card?.displayUnit ?? card?.unit ?? '';
  return unit === '%' || unit === 'x' ? unit : ` ${unit}`;
}

export default function ChannelExpenseRatioCards({ searchTerm = '', costCard, onOpen }) {
  const keywords = [
    ...(costCard?.keywords ?? []),
    ...CHANNEL_EXPENSE_RATIO.flatMap((row) => cardKeywords(row)),
  ];

  return (
    <SearchResultBorder active={matchesSearchTerm(keywords, searchTerm)}>
      <section className="channel-cost-section" aria-label="各渠道费比">
        <div className="channel-cost-card channel-cost-card--combined">
          <button
            className="channel-cost-summary"
            type="button"
            onClick={() => onOpen?.(costCard)}
            aria-label={`${costCard?.title ?? '总投入 · 费比'}，点击展开二级`}
          >
            <div className="channel-cost-card__title">{costCard?.title ?? '总投入 · 费比'}</div>
            <div className="channel-cost-card__main">
              <span className="channel-cost-card__value">{formatMainValue(costCard)}</span>
              <span className="channel-cost-card__unit">{formatMainUnit(costCard)}</span>
            </div>
            {costCard?.sub && <div className="channel-cost-summary__sub">{costCard.sub}</div>}
          </button>

          <div className="channel-cost-divider" aria-hidden="true" />

          <div className="channel-cost-channel-grid" aria-label="四个渠道费比">
            {CHANNEL_EXPENSE_RATIO.map((row) => (
              <div className={`channel-cost-channel${row.warn ? ' channel-cost-channel--warn' : ''}`} key={row.key}>
                <div className="channel-cost-channel__head">
                  <span className="channel-cost-card__title">{row.name}费比</span>
                  <span className="channel-cost-channel__ratio">
                    <span className="channel-cost-card__value">{row.costRatio}</span>
                    <span className="channel-cost-card__unit">%</span>
                  </span>
                </div>
                <div className="channel-cost-card__meta">
                  <span>{costBreakdown(row)}</span>
                <span>回款 {formatWan(row.recovered)}万</span>
              </div>
              <div className="channel-cost-card__roi">
                投入产出比 <b>{row.roi}</b>x
              </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </SearchResultBorder>
  );
}
