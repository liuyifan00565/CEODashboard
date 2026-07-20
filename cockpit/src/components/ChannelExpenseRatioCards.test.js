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
const openingMetricCss = readFileSync(new URL('./OpeningMetricCards.css', import.meta.url), 'utf8');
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
  assert.match(componentSource, /row\.basis === 'adLabor'/);
  assert.match(componentSource, /row\.laborCost/);
  assert.match(componentSource, /row\.recovered/);
  assert.match(componentSource, /row\.roi/);
  assert.doesNotMatch(componentSource, /channel-cost-card--combined/);
  assert.doesNotMatch(componentSource, /channel-cost-divider|channel-cost-section__head/);
  assert.doesNotMatch(componentSource, /<h2|线上 =|线下 =/);

  assert.match(cssSource, /\.dash-channel-cost-cell \.channel-cost-cards\s*{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)[^}]*grid-template-rows:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(cssSource, /\.channel-cost-card__body\s*{[^}]*grid-template-columns:\s*minmax\(54px,\s*\.8fr\)\s+minmax\(0,\s*1\.35fr\)/s);
  assert.match(cssSource, /\.channel-cost-card__details\s*{[^}]*border-left:\s*1px solid var\(--line-2\)/s);
  assert.match(cssSource, /\.channel-cost-card__detail\s*{[^}]*justify-content:\s*space-between/s);
});

test('keeps separate total cost and ad ROI cards after moving channel ratios', () => {
  assert.match(appSource, /import ChannelExpenseRatioCards, { ChannelCostSummaryCard } from '\.\/components\/ChannelExpenseRatioCards';/);
  assert.match(appSource, /<ChannelCostSummaryCard[^>]*costCard={card}/);
  assert.match(appSource, /<AdRoiCard[^>]*costCard={card}/);
  // ROI 卡和总投入卡互换了位置：ROI 卡先渲染。
  assert.ok(appSource.indexOf('<AdRoiCard') < appSource.indexOf('<ChannelCostSummaryCard'));
  assert.equal(appSource.match(/<ChannelExpenseRatioCards/g)?.length, 1);
  assert.doesNotMatch(appSource, /dash-cost-overview-card/);
  assert.match(componentSource, /export function ChannelCostSummaryCard/);
  assert.match(cssSource, /\.channel-cost-summary-card\s*{[^}]*display:\s*grid/s);
  assert.match(cssSource, /\.channel-cost-summary-card:hover,\s*[\s\S]*?\.channel-cost-summary-card:focus-visible\s*\{[\s\S]*?transform:\s*translateY\(-2px\)/);
  assert.doesNotMatch(cssRuleBody(cssSource, '.channel-cost-card:hover'), /transform:/);
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s*{[^}]*grid-template-rows:\s*auto\s+1\.45fr\s+auto/s);
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s+\.opening-metric-card__main\s*{[^}]*transform:\s*translateY\(-15px\)/s);
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s+\.opening-metric-card__trend\s*{[^}]*flex-direction:\s*row/s);
});

test('lays out two opening cards, total cost and ad ROI as four equal overview columns', () => {
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*>\s*\.opening-metric-cards\s*{[^}]*display:\s*contents/s);
  assert.doesNotMatch(channelSourceCss, /\.dash-overview-kpis\s*>\s*\.dash-cost-overview-card/);
});
