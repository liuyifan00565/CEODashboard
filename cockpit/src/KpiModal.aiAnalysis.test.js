import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const modalSource = readFileSync(new URL('./components/KpiModal.jsx', import.meta.url), 'utf8');
const panelSource = readFileSync(new URL('./components/AiAnalysisPanel.jsx', import.meta.url), 'utf8');
const factsSource = readFileSync(new URL('./components/AnalysisFacts.jsx', import.meta.url), 'utf8');
const dataSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');

test('monthly revenue auto-analysis uses the selected month and explicitly enables web evidence', () => {
  assert.match(dataSource, /periodKey: key/);
  assert.match(modalSource, /resolveAnalysisMonth\(sel, dimForSeries, META\.businessMonth\)/);
  assert.match(modalSource, /params\.set\('month', analysisMonth\)/);
  assert.match(modalSource, /\{ kind: 'revenue', month: analysisMonth, webSearch: true \}/);
  assert.match(panelSource, /analysisTarget\?\.kind \|\| 'snapshot'/);
  assert.match(panelSource, /\[autoRunFirst, analysisTarget\?\.kind, analysisTarget\?\.month\]/);
});

test('annual revenue does not reuse the monthly revenue authoritative context', () => {
  assert.match(modalSource, /card\.metric === 'recovered' && card\.key === 'month'/);
  assert.match(modalSource, /const kind = isMonthlyRevenue \? 'revenue'/);
});

test('monthly revenue prompt does not pre-decide a post-618 seasonal explanation', () => {
  assert.doesNotMatch(modalSource, /6月为618高峰|7月.*自然回落|符合电商季节性规律/);
  assert.match(modalSource, /不能反向解释已经发生的环比/);
  assert.match(modalSource, /禁止把“618后回落”等常识当成已证实原因/);
});

test('revenue facts distinguish calendar progress from data coverage and retain unassigned revenue', () => {
  assert.match(factsSource, /日历 \/ 数据覆盖/);
  assert.match(factsSource, /calendarProgressPercent/);
  assert.match(factsSource, /dataCoveragePercent/);
  assert.doesNotMatch(factsSource, /filter\(\(c\) => c\.channel !== '未归类'\)/);
});
