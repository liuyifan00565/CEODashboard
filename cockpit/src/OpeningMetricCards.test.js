import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getKpiSeries, OPENING_ACCOUNT_METRICS } from './data/mock.js';

const mockSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');
const componentPath = fileURLToPath(new URL('./components/OpeningMetricCards.jsx', import.meta.url));
const cssPath = fileURLToPath(new URL('./components/OpeningMetricCards.css', import.meta.url));

test('exports month and yesterday opening-account metrics with trend deltas', () => {
  assert.match(mockSource, /export const OPENING_ACCOUNT_METRICS = \[/);
  assert.match(mockSource, /title:\s*'本月开户数'/);
  assert.match(mockSource, /title:\s*'昨日开户数'/);
  assert.match(mockSource, /metric:\s*'monthOpenings'/);
  assert.match(mockSource, /metric:\s*'yesterdayOpenings'/);
  assert.match(mockSource, /delta:\s*8\.2/);

  const monthMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings');
  const yesterdayMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings');
  assert.deepEqual(monthMetric?.keywords, ['开户', '本月开户数']);
  assert.deepEqual(yesterdayMetric?.keywords, ['开户', '昨日开户数']);
});

test('keeps opening-account secondary series empty before live detail rows load', () => {
  const monthMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings');
  const yesterdayMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings');

  assert.equal(monthMetric?.metric, 'monthOpenings');
  assert.equal(yesterdayMetric?.metric, 'yesterdayOpenings');
  assert.deepEqual(getKpiSeries(monthMetric.metric, { dim: 'month' }), []);
  assert.deepEqual(getKpiSeries(yesterdayMetric.metric, { dim: 'day' }), []);
});

test('implements compact horizontal opening-account cards', () => {
  assert.equal(existsSync(componentPath), true, 'OpeningMetricCards.jsx should exist');
  assert.equal(existsSync(cssPath), true, 'OpeningMetricCards.css should exist');

  const componentSource = readFileSync(componentPath, 'utf8');
  const cssSource = readFileSync(cssPath, 'utf8');

  assert.match(componentSource, /import \{ getKpiSeries, OPENING_ACCOUNT_METRICS \} from '\.\.\/data\/mock';/);
  assert.match(componentSource, /import \{ deltaColor, fmtDelta \} from '\.\.\/lib\/format';/);
  assert.match(componentSource, /import \{ matchesSearchTerm \} from '\.\.\/lib\/searchMatch';/);
  assert.match(componentSource, /import SearchResultBorder from '\.\/SearchResultBorder';/);
  assert.match(componentSource, /function getSparklinePoints\(metric\)/);
  assert.match(componentSource, /metric\.metric === 'monthOpenings' \? 'month' : 'day'/);
  assert.match(componentSource, /getKpiSeries\(metric\.metric, \{ dim \}\)\.slice\(-7\)/);
  assert.match(componentSource, /function Sparkline\(\{ metric \}\)/);
  assert.match(componentSource, /className="opening-metric-cards"/);
  assert.match(componentSource, /export default function OpeningMetricCards\(\{ searchTerm = '', onOpenSecondary \}\)/);
  assert.match(componentSource, /<SearchResultBorder active=\{matchesSearchTerm\(metric\.keywords,\s*searchTerm\)\} key=\{metric\.key\}>[\s\S]*?<button/);
  assert.match(componentSource, /type="button"/);
  assert.match(componentSource, /onClick=\{\(\) => onOpenSecondary\?\.\(metric\)\}/);
  assert.match(componentSource, /<\/button>\s*<\/SearchResultBorder>/);
  assert.match(componentSource, /className="opening-metric-card__delta"/);
  assert.match(componentSource, /style=\{\{ color: deltaColor\(metric\.delta\) \}\}/);
  assert.match(componentSource, /<Sparkline metric=\{metric\} \/>/);
  assert.match(componentSource, /className="opening-metric-card__sparkline"/);
  assert.match(componentSource, /aria-label=\{`\$\{metric\.title\}\$\{periodLabel\}开户趋势`\}/);
  assert.match(componentSource, /<div className="opening-metric-card__hint">点击展开二级 ▸<\/div>/);
  assert.match(componentSource, /\{fmtDelta\(metric\.delta\)\}/);
  assert.doesNotMatch(componentSource, /▲ \{formatDelta\(metric\.delta\)\}/);
  assert.match(cssSource, /\.opening-metric-cards\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(cssSource, /\.opening-metric-card\s*\{[\s\S]*?min-height:\s*132px;[\s\S]*?border:\s*1px solid var\(--dashboard-card-border\);[\s\S]*?background:\s*var\(--dashboard-card-bg\);[\s\S]*?backdrop-filter:\s*var\(--dashboard-card-blur\);[\s\S]*?box-shadow:\s*var\(--dashboard-card-shadow\);/);
  assert.match(cssSource, /\.opening-metric-card__sparkline\s*\{[\s\S]*?grid-column:\s*1 \/ -1;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*32px;/);
  assert.match(cssSource, /\.opening-metric-card__sparkline-path\s*\{[\s\S]*?stroke:\s*var\(--brand-lavender\);/);
  assert.match(cssSource, /\.opening-metric-card__hint\s*\{[\s\S]*?grid-column:\s*1 \/ -1;[\s\S]*?color:\s*var\(--faint\);/);
  assert.doesNotMatch(cssSource, /\.opening-metric-card::before/);
  assert.doesNotMatch(cssSource, /rgba\(var\(--warn-rgb\), \.24\)/);
  assert.match(cssSource, /@media \(max-width:760px\) \{[\s\S]*?grid-template-columns:\s*1fr;/);
});
