/*
 * 更新时间: 2026-07-16 14:56:43 CST
 * 更新内容: 同步最新 main 时保留四张独立渠道费比卡、左侧主数字与右侧明细，并继续隐藏顶部标题和计算说明。
 */
import { CHANNEL_EXPENSE_RATIO } from '../data/mock';
import { matchesSearchTerm } from '../lib/searchMatch';
import SearchResultBorder from './SearchResultBorder';
import './ChannelExpenseRatioCards.css';

function formatWan(value) {
  return Number(value).toLocaleString('zh-CN');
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

export function ChannelCostSummaryCard({ searchTerm = '', costCard, onOpen }) {
  return (
    <SearchResultBorder active={matchesSearchTerm(costCard?.keywords ?? [], searchTerm)}>
      <button
        className="channel-cost-card channel-cost-summary-card"
        type="button"
        onClick={() => onOpen?.(costCard)}
        aria-label={`${costCard?.title ?? '总投入 · 费比'}，点击展开二级`}
      >
        <div className="channel-cost-card__title">{costCard?.title ?? '总投入 · 费比'}</div>
        <div className="channel-cost-card__main">
          <span className="channel-cost-card__value">{formatMainValue(costCard)}</span>
          <span className="channel-cost-card__unit">{formatMainUnit(costCard)}</span>
        </div>
        {costCard?.sub && <div className="channel-cost-summary-card__sub">{costCard.sub}</div>}
      </button>
    </SearchResultBorder>
  );
}

export default function ChannelExpenseRatioCards({ searchTerm = '' }) {
  return (
    <section className="channel-cost-section" aria-label="各渠道费比">
      <div className="channel-cost-cards">
        {CHANNEL_EXPENSE_RATIO.map((row) => (
          <SearchResultBorder active={matchesSearchTerm(cardKeywords(row), searchTerm)} key={row.key}>
            <div className={`channel-cost-card${row.warn ? ' channel-cost-card--warn' : ''}`}>
              <div className="channel-cost-card__title">{row.name}费比</div>
              <div className="channel-cost-card__body">
                <div className="channel-cost-card__main">
                  <span className="channel-cost-card__value">{row.costRatio}</span>
                  <span className="channel-cost-card__unit">%</span>
                </div>
                <div className="channel-cost-card__details">
                  {row.basis === 'adLabor' ? (
                    <div className="channel-cost-card__detail">
                      <span>投流</span>
                      <b>{formatWan(row.adCost)}万</b>
                    </div>
                  ) : null}
                  <div className="channel-cost-card__detail">
                    <span>人力</span>
                    <b>{formatWan(row.laborCost)}万</b>
                  </div>
                  <div className="channel-cost-card__detail">
                    <span>回款</span>
                    <b>{formatWan(row.recovered)}万</b>
                  </div>
                  <div className="channel-cost-card__detail channel-cost-card__detail--roi">
                    <span>产出比</span>
                    <b>{row.roi}x</b>
                  </div>
                </div>
              </div>
            </div>
          </SearchResultBorder>
        ))}
      </div>
    </section>
  );
}
