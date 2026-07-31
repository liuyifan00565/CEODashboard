/*
 * 更新时间: 2026-07-28 CST
 * 更新内容: 锁定渠道费比卡主数字固定一位小数，且卡内不再展示产出比明细。
 */
/*
 * 更新时间: 2026-07-27 CST
 * 更新内容: 广告 ROI 卡替换为试用转化率卡，锁定总投入卡与转化率卡的相邻顺序。
 */
/*
 * 更新时间: 2026-07-16 23:59:00 CST
 * 更新内容: 锁定总投入可点击卡有上移反馈，普通费比展示卡不使用上移反馈。
 */
/*
 * 更新时间: 2026-07-16 14:56:43 CST
 * 更新内容: 锁定 main 同步后仍保留趋势图右侧四张费比卡、卡内左右布局、无顶部标题以及下方独立总投入和广告 ROI 卡。
 */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const componentSource = readFileSync(new URL('./ChannelExpenseRatioCards.jsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./ChannelExpenseRatioCards.css', import.meta.url), 'utf8');
const conversionRateSource = readFileSync(new URL('./ConversionRateCard.jsx', import.meta.url), 'utf8');
const channelSourceCss = readFileSync(new URL('./ChannelSourcePanel.css', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');

function cssRuleBody(source, selector) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`${escapedSelector}\\s*\\{(?<body>[\\s\\S]*?)\\n\\}`))?.groups.body ?? '';
}

test('renders four independent expense ratio cards beside the trend without a visible section heading', () => {
  assert.match(appSource, /className="dash-source-cell dash-channel-cost-cell"[^>]*>[\s\S]*?<ChannelExpenseRatioCards searchTerm={searchTerm} \/>/);
  assert.doesNotMatch(appSource, /import ChannelSourcePanel from/);
  assert.match(appSource, /import '\.\/components\/ChannelSourcePanel\.css';/);

  assert.match(componentSource, /CHANNEL_EXPENSE_RATIO\.map/);
  assert.match(componentSource, /channel-cost-card__body/);
  assert.match(componentSource, />费用<\/span>/);
  assert.match(componentSource, /row\.cost/);
  assert.match(componentSource, /row\.recovered/);
  // 费比与产出比互为倒数，卡内只保留费比，不再重复展示产出比（搜索关键词仍保留“投入产出比”）。
  assert.doesNotMatch(componentSource, /<span>产出比<\/span>|row\.roi/);
  assert.doesNotMatch(cssSource, /channel-cost-card__detail--roi/);
  // 主数字固定一位小数，整数补 .0。
  assert.match(componentSource, /formatRatio\(row\.costRatio\)/);
  assert.match(componentSource, /minimumFractionDigits:\s*1/);
  assert.doesNotMatch(componentSource, /channel-cost-card--combined/);
  assert.doesNotMatch(componentSource, /channel-cost-divider|channel-cost-section__head/);
  assert.doesNotMatch(componentSource, /<h2|线上 =|线下 =/);

  assert.match(cssSource, /\.dash-channel-cost-cell \.channel-cost-cards\s*{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)[^}]*grid-template-rows:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
  // 明细列按内容收窄，主数字在剩余空间居中，右侧不再留空档。
  assert.match(cssSource, /\.channel-cost-card__body\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+max-content/s);
  assert.match(cssSource, /\.channel-cost-card__main\s*{[^}]*justify-content:\s*center/s);
  assert.match(cssSource, /\.channel-cost-card__details\s*{[^}]*padding-left:\s*18px[^}]*border-left:\s*1px solid var\(--line-2\)/s);
  // 标签左对齐、数值右对齐；明细列为 max-content，space-between 只在内容宽度内展开。
  assert.match(cssSource, /\.channel-cost-card__detail\s*{[^}]*justify-content:\s*space-between[^}]*gap:\s*24px/s);
  // 主数字加大后仍由 clamp 控制上下限。
  assert.match(cssSource, /\.channel-cost-card__value\s*{[^}]*font-size:\s*clamp\(30px,\s*2\.3vw,\s*36px\)/s);
});

test('keeps separate total cost and conversion rate cards after moving channel ratios', () => {
  assert.match(appSource, /import ChannelExpenseRatioCards, { ChannelCostSummaryCard } from '\.\/components\/ChannelExpenseRatioCards';/);
  assert.match(appSource, /<ChannelCostSummaryCard[^>]*costCard={card}/);
  assert.doesNotMatch(appSource, /AdRoiCard/);
  // 转化率卡取代原 ROI 卡的位置，仍排在总投入卡之前。
  assert.ok(appSource.indexOf('<ConversionRateCard') < appSource.indexOf('<ChannelCostSummaryCard'));
  assert.equal(appSource.match(/<ChannelExpenseRatioCards/g)?.length, 1);
  assert.doesNotMatch(appSource, /dash-cost-overview-card/);
  assert.match(componentSource, /export function ChannelCostSummaryCard/);
  assert.match(cssSource, /\.channel-cost-summary-card\s*{[^}]*display:\s*grid/s);
  assert.match(cssSource, /\.channel-cost-summary-card:hover,\s*[\s\S]*?\.channel-cost-summary-card:focus-visible\s*\{[\s\S]*?transform:\s*translateY\(-2px\)/);
  assert.doesNotMatch(cssRuleBody(cssSource, '.channel-cost-card:hover'), /transform:/);
  // 转化率卡复用开户卡版式（含 sparkline），与相邻卡片保持一致。
  assert.match(conversionRateSource, /className="opening-metric-card conversion-rate-card"/);
  assert.match(conversionRateSource, /opening-metric-card__title">月度成交率/);
  assert.match(conversionRateSource, /<span className="opening-metric-card__unit">%<\/span>/);
  assert.match(conversionRateSource, /formatRateDelta/);
  assert.doesNotMatch(conversionRateSource, /toFixed\(1\)\}pp/);
  assert.match(conversionRateSource, /<Sparkline trend=\{trend\} \/>/);
  assert.match(conversionRateSource, /所有可能成交/);
  assert.doesNotMatch(conversionRateSource, /\/ 试用池/);
});

test('lays out two opening cards, total cost and conversion rate as four equal overview columns', () => {
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*>\s*\.opening-metric-cards\s*{[^}]*display:\s*contents/s);
  assert.doesNotMatch(channelSourceCss, /\.dash-overview-kpis\s*>\s*\.dash-cost-overview-card/);
});
