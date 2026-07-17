import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COLOR, progressColor, progressFill } from './lib/format.js';

const indexCss = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const themeSource = readFileSync(new URL('./lib/theme.js', import.meta.url), 'utf8');
const monthlyTrendSource = readFileSync(new URL('./components/MonthlyTrend.jsx', import.meta.url), 'utf8');
const computeSource = readFileSync(new URL('./components/ComputeUsagePage.jsx', import.meta.url), 'utf8');
const maintenanceCss = readFileSync(new URL('./components/MaintenancePage.css', import.meta.url), 'utf8');
const versionSource = readFileSync(new URL('./components/VersionFinancePanel.jsx', import.meta.url), 'utf8');
const aiSource = readFileSync(new URL('./components/AIAnalysisWidget.jsx', import.meta.url), 'utf8');

function darkThemeBlock() {
  const match = indexCss.match(/:root,\s*:root\[data-theme="dark"\]\{(?<body>[\s\S]*?)\n\}/);
  assert.ok(match?.groups?.body, 'dark theme block should exist');
  return match.groups.body;
}

test('defines high-fruit palette tokens by usage instead of raw color names', () => {
  const block = darkThemeBlock();

  assert.match(block, /--accent-start:#7C4DEF;/);
  assert.match(block, /--accent-mid:#9B7BFF;/);
  assert.match(block, /--accent-end:#C93FA5;/);
  assert.match(block, /--accent-line:#C9BAFF;/);
  assert.match(block, /--accent-gradient-x:#9B7BFF;/);
  assert.match(block, /--accent-gradient-y:#9B7BFF;/);
  assert.match(block, /--semantic-risk:#F06A8B;/);
  assert.match(block, /--semantic-goal:#E0A45C;/);
  assert.match(block, /--semantic-capacity:#47BFFF;/);
  assert.match(block, /--semantic-success-muted:#82BD9E;/);
  assert.match(block, /--chart-actual-bar-top:#8A63F5;/);
  assert.match(block, /--chart-actual-bar-bottom:#8A63F5;/);
  assert.match(block, /--chart-target-bar:rgba\(255,255,255,0\.13\);/);
  assert.match(block, /--chart-rate-line:#C9BAFF;/);
  assert.match(block, /--chart-risk-point:#F06A8B;/);
  assert.match(block, /--chart-goal-line:#E0A45C;/);
  assert.match(block, /--chart-grid:rgba\(247,243,255,0\.08\);/);
  assert.match(block, /--control-solid:#7C4DEF;/);
});

test('keeps progress colors restrained to flat violet, rose risk, and amber goal', () => {
  assert.equal(COLOR.good, '#5BC08A');
  assert.equal(COLOR.up, '#5BC08A');
  assert.equal(COLOR.warn, '#F06A8B');
  assert.equal(COLOR.gold, '#E0A45C');
  assert.equal(progressColor(70, '#9B7BFF', '#E0A45C'), '#F06A8B');
  assert.equal(progressColor(80, '#9B7BFF', '#E0A45C'), '#9B7BFF');
  assert.equal(progressColor(100, '#9B7BFF', '#E0A45C'), '#E0A45C');
  assert.equal(progressFill(88, '#C9BAFF'), '#7C4DEF');
  assert.equal(progressFill(72, '#C9BAFF'), '#F06A8B');
  assert.equal(progressFill(108, '#C9BAFF'), '#C9822E');
});

test('exposes chart and semantic tokens through the theme reader', () => {
  assert.match(themeSource, /accentStart:\s*'#7C4DEF'/);
  assert.match(themeSource, /accentMid:\s*'#9B7BFF'/);
  assert.match(themeSource, /accentEnd:\s*'#C93FA5'/);
  assert.match(themeSource, /semanticRisk:\s*'#F06A8B'/);
  assert.match(themeSource, /semanticGoal:\s*'#E0A45C'/);
  assert.match(themeSource, /semanticCapacity:\s*'#47BFFF'/);
  assert.match(themeSource, /chartActualBarTop:\s*'#8A63F5'/);
  assert.match(themeSource, /chartTargetBar:\s*'rgba\(255,255,255,0\.13\)'/);
  assert.match(themeSource, /chartRateLine:\s*'#C9BAFF'/);
});

test('monthly trend gives actual values the highest weight and pushes references back', () => {
  assert.match(monthlyTrendSource, /actualBarColor\(tokens\)/);
  assert.match(monthlyTrendSource, /targetBarColor\(tokens\)/);
  assert.match(monthlyTrendSource, /lineStyle:\s*\{[\s\S]*?color: tokens\.chartRateLine,[\s\S]*?width: 2\.8,[\s\S]*?opacity: 0\.9,[\s\S]*?shadowBlur: 6,[\s\S]*?shadowColor: 'rgba\(155, 123, 255, 0\.30\)'/);
  assert.match(monthlyTrendSource, /isRiskCompletion\(value\) \? tokens\.chartRiskPoint/);
  assert.doesNotMatch(monthlyTrendSource, /COLOR\.warn/);
  assert.doesNotMatch(monthlyTrendSource, /tokens\.chartBarMuted/);
});

test('keeps capacity blue only in compute capacity semantics and removes teal as a main visual color', () => {
  assert.match(computeSource, /const capacityColor = tokens\.semanticCapacity;/);
  assert.doesNotMatch(computeSource, /#6DD6D2/);
  assert.doesNotMatch(computeSource, /#74A7FF/);
  assert.doesNotMatch(versionSource, /#6DD6D2|#74A7FF/);
  assert.doesNotMatch(aiSource, /'#74A7FF'/);
});

test('maintenance selected and focus states stay glassy without pure violet overlays', () => {
  assert.match(maintenanceCss, /--glass-cell-hover:\s*rgba\(155,\s*123,\s*255,\s*\.12\);/);
  assert.match(maintenanceCss, /--mnt-selected-bg:\s*rgba\(155,\s*123,\s*255,\s*\.10\);/);
  assert.match(maintenanceCss, /--mnt-selected-border:\s*rgba\(155,\s*123,\s*255,\s*\.24\);/);
  assert.doesNotMatch(maintenanceCss, /rgba\(96,\s*0,\s*255/);
});
