import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getKpiSeries, OPENING_ACCOUNT_METRICS } from './data/mock.js';

const mockSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');
const componentPath = fileURLToPath(new URL('./components/OpeningMetricCards.jsx', import.meta.url));
const cssPath = fileURLToPath(new URL('./components/OpeningMetricCards.css', import.meta.url));

test('exports trial and official opening metrics with count-based deltas', () => {
  assert.match(mockSource, /export const OPENING_ACCOUNT_METRICS = \[/);
  assert.match(mockSource, /title:\s*'新增试用版'/);
  assert.match(mockSource, /title:\s*'新增正式版'/);
  assert.match(mockSource, /metric:\s*'trialOpenings'/);
  assert.match(mockSource, /metric:\s*'officialOpenings'/);
  // 户数增减，不是百分比。
  assert.match(mockSource, /delta:\s*-1/);

  const trialMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'trial-openings');
  const officialMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'official-openings');
  assert.deepEqual(trialMetric?.keywords, ['开户', '试用版', '新增试用版']);
  assert.deepEqual(officialMetric?.keywords, ['开户', '正式版', '新增正式版']);
  // 免费版与个人版不进这两张卡。
  assert.equal(OPENING_ACCOUNT_METRICS.length, 2);
});

test('keeps opening-account secondary series empty before live detail rows load', () => {
  const trialMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'trial-openings');
  const officialMetric = OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'official-openings');

  assert.equal(trialMetric?.metric, 'trialOpenings');
  assert.equal(officialMetric?.metric, 'officialOpenings');
  assert.deepEqual(getKpiSeries(trialMetric.metric, { dim: 'day' }), []);
  assert.deepEqual(getKpiSeries(officialMetric.metric, { dim: 'day' }), []);
});

test('implements compact horizontal opening-account cards', () => {
  assert.equal(existsSync(componentPath), true, 'OpeningMetricCards.jsx should exist');
  assert.equal(existsSync(cssPath), true, 'OpeningMetricCards.css should exist');

  const componentSource = readFileSync(componentPath, 'utf8');
  const cssSource = readFileSync(cssPath, 'utf8');

  assert.match(componentSource, /import \{ getKpiSeries, OPENING_ACCOUNT_METRICS \} from '\.\.\/data\/mock';/);
  assert.match(componentSource, /import \{ deltaArrow \} from '\.\.\/lib\/format';/);
  assert.match(componentSource, /import \{ matchesSearchTerm \} from '\.\.\/lib\/searchMatch';/);
  assert.match(componentSource, /import SearchResultBorder from '\.\/SearchResultBorder';/);
  assert.match(componentSource, /function getSparklinePoints\(metric\)/);
  assert.match(componentSource, /const SPARKLINE_DAYS = 15;/);
  // 缺行代表当天 0 户，必须补零，否则「近 15 日」会变成「最近有开户的 15 天」。
  assert.match(componentSource, /valueByDate\.get\(date\) \?\? 0/);
  assert.match(componentSource, /function Sparkline\(\{ metric \}\)/);
  assert.match(componentSource, /className="opening-metric-cards"/);
  assert.match(componentSource, /export default function OpeningMetricCards\(\{ searchTerm = '', onOpenSecondary \}\)/);
  assert.match(componentSource, /<SearchResultBorder active=\{matchesSearchTerm\(metric\.keywords,\s*searchTerm\)\} key=\{metric\.key\}>[\s\S]*?<button/);
  assert.match(componentSource, /type="button"/);
  assert.match(componentSource, /onClick=\{\(\) => onOpenSecondary\?\.\(metric\)\}/);
  assert.match(componentSource, /<\/button>\s*<\/SearchResultBorder>/);
  assert.match(componentSource, /className=\{`opening-metric-card__delta \$\{Number\(metric\.delta\) >= 0 \? 'up' : 'down'\}`\}/);
  assert.match(componentSource, /<Sparkline metric=\{metric\} \/>/);
  assert.match(componentSource, /className="opening-metric-card__sparkline"/);
  assert.match(componentSource, /aria-label=\{`\$\{metric\.title\}\$\{periodLabel\}开户趋势`\}/);
  assert.match(componentSource, /<div className="opening-metric-card__hint">点击展开二级 ▸<\/div>/);
  assert.match(componentSource, /\{formatDeltaCount\(metric\.delta\)\}/);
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
