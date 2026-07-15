/*
 Update time: 2026-07-15 14:45 CST
 Update content: Removed a superseded layout assertion while retaining annual-summary interaction coverage.
*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./components/OperatingOverview.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./components/OperatingOverview.css', import.meta.url), 'utf8');

test('uses one thick progress bar with a percentage and animates the annual detail reveal', () => {
  assert.match(css, /grid-template-areas:\s*"annual"\s*"progress";/);
  assert.match(css, /\.op-annual-summary\s*\{[\s\S]*?grid-template-columns:\s*max-content minmax\(140px, 1fr\) 32px;/);
  assert.match(source, /className="op-annual-progress-track"[\s\S]*?<strong>\{formatPct\(KPI_DERIVED\.yearCompletion\)\}<\/strong>/);
  assert.match(css, /\.op-annual-summary-progress\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) auto;/);
  assert.match(css, /\.op-annual-progress-track\s*\{[\s\S]*?height:\s*14px;/);
  assert.match(css, /\.op-annual-details\s*\{[\s\S]*?grid-template-rows:\s*0fr;[\s\S]*?opacity:\s*0;/);
  assert.match(css, /\.op-panel--annual\.is-expanded \.op-annual-details\s*\{[\s\S]*?grid-template-rows:\s*1fr;[\s\S]*?opacity:\s*1;/);
  assert.match(css, /\.op-panel--annual\.is-expanded \.op-annual-toggle-icon\s*\{[\s\S]*?rotate\(225deg\);/);
});
