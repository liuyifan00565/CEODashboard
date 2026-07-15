import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const componentSource = readFileSync(new URL('./ChannelExpenseRatioCards.jsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./ChannelExpenseRatioCards.css', import.meta.url), 'utf8');
const openingMetricCss = readFileSync(new URL('./OpeningMetricCards.css', import.meta.url), 'utf8');
const channelSourceCss = readFileSync(new URL('./ChannelSourcePanel.css', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');

test('renders channel expense ratios inside one large split card with a divider', () => {
  assert.match(componentSource, /channel-cost-card--combined/);
  assert.match(componentSource, /channel-cost-summary/);
  assert.match(componentSource, /channel-cost-divider/);
  assert.match(componentSource, /channel-cost-channel-grid/);
  assert.match(componentSource, /channel-cost-channel__head/);
  assert.match(componentSource, /channel-cost-channel__ratio/);
  assert.doesNotMatch(componentSource, /<div className="channel-cost-card__roi">点击展开二级/);

  assert.match(cssSource, /\.channel-cost-card--combined\s*{[^}]*grid-template-columns:\s*minmax\(140px,\s*\.72fr\)\s+1px\s+minmax\(0,\s*1\.68fr\)/s);
  assert.match(cssSource, /\.channel-cost-divider\s*{[^}]*width:\s*1px/s);
  assert.match(cssSource, /\.channel-cost-channel-grid\s*{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(cssSource, /\.channel-cost-channel__head\s*{[^}]*justify-content:\s*space-between/s);
  assert.match(cssSource, /\.channel-cost-channel__head\s*{[^}]*align-items:\s*center/s);
  assert.match(cssSource, /\.channel-cost-summary\s*{[^}]*grid-template-rows:\s*auto\s+1\.45fr\s+auto/s);
  assert.match(cssSource, /\.channel-cost-summary\s+\.channel-cost-card__title\s*{[^}]*justify-self:\s*start/s);
  assert.match(cssSource, /\.channel-cost-channel__head\s+\.channel-cost-card__title\s*{[^}]*font-size:\s*clamp\(15px,\s*1\.15vw,\s*17px\)/s);
  assert.match(cssSource, /\.channel-cost-channel__ratio\s+\.channel-cost-card__value\s*{[^}]*font-size:\s*clamp\(22px,\s*1\.8vw,\s*28px\)/s);
  assert.match(cssSource, /\.channel-cost-summary\s+\.channel-cost-card__value\s*{[^}]*font-size:\s*clamp\(38px,\s*3\.5vw,\s*52px\)/s);
});

test('keeps the cost card with channel ratios and restores the separate ad ROI tile', () => {
  assert.match(appSource, /<ChannelExpenseRatioCards[^>]*costCard={card}/);
  assert.match(appSource, /<AdRoiCard[^>]*costCard={card}/);
  assert.ok(appSource.indexOf('<AdRoiCard') < appSource.indexOf('<ChannelExpenseRatioCards'));
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s*{[^}]*grid-template-rows:\s*auto\s+1\.45fr\s+auto/s);
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s+\.opening-metric-card__main\s*{[^}]*transform:\s*translateY\(-15px\)/s);
  assert.match(openingMetricCss, /\.opening-metric-card--roi\s+\.opening-metric-card__trend\s*{[^}]*flex-direction:\s*row/s);
});

test('stacks opening metric cards vertically beside fee ratio and ad ROI columns', () => {
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*{[^}]*grid-template-columns:\s*minmax\(188px,\s*\.38fr\)\s+minmax\(132px,\s*\.3fr\)\s+minmax\(0,\s*1\.32fr\)/s);
  assert.match(channelSourceCss, /\.dash-overview-kpis\s*>\s*\.opening-metric-cards\s*{[^}]*grid-template-columns:\s*1fr[^}]*grid-template-rows:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
});
