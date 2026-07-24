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
  assert.match(modalSource, /analysisTargetFor\('summary', isMonthlyRevenue\)/);
  assert.match(modalSource, /analysisTargetFor\('gap', false\)/);
  assert.match(modalSource, /analysisTargetFor\('trend', isMonthlyRevenue\)/);
  assert.match(modalSource, /analysisTargetFor\('benchmark', true\)/);
  assert.match(modalSource, /analysisTargetFor\('orders', false\)/);
  assert.match(modalSource, /webSearch: false,[\s\S]*?intent: 'question'/);
  assert.match(panelSource, /runPrompt\(quickPrompts\[0\]\)/);
  assert.match(panelSource, /\[autoRunFirst, analysisTarget\?\.kind, analysisTarget\?\.month\]/);
  assert.doesNotMatch(panelSource, /lastAutoRunKeyRef/);
  assert.match(panelSource, /中止、空流和接口错误都不能在面板里遗留一个没有正文的 AI 气泡/);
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
  assert.match(factsSource, /日历进度 \/ 入库截止/);
  assert.match(factsSource, /calendarProgressPercent/);
  assert.match(factsSource, /asOfDate/);
  assert.match(factsSource, /累计截止未知/);
  assert.match(factsSource, /revenueFactsAvailable/);
  assert.match(factsSource, /报告月未开始/);
  assert.match(factsSource, /“暂无”不代表实际回款为 0/);
  assert.match(modalSource, /context\?\.revenueFactsAvailable !== true/);
  assert.match(modalSource, /authoritative\s*\?\s*canonicalGoalSummary/);
  assert.doesNotMatch(factsSource, /filter\(\(c\) => c\.channel !== '未归类'\)/);
});

test('monthly revenue loading and dated evidence stay visible and structured', () => {
  assert.match(panelSource, /关键事实已就绪，正在联网核验并生成分析/);
  assert.match(panelSource, /aria-busy=\{loading\}/);
  assert.match(panelSource, /parseEvidenceItem/);
  assert.match(panelSource, /\(发布日期\|官网路径日期\)/);
  assert.match(panelSource, /dateLabel: match\[1\]/);
  assert.match(panelSource, /<time dateTime=\{evidence\.date\}>\{evidence\.dateLabel\}/);
  assert.match(panelSource, /target="_blank" rel="noreferrer"/);
  assert.match(panelSource, /\(\?:联网\|官方\)来源/);
  assert.match(panelSource, /setActiveAnalysisTarget\(requestTarget\)/);
  assert.match(panelSource, /activeAnalysisTarget\?\.webSearch/);
  assert.match(panelSource, /分析已停止。可重新选择分析项，或在下方继续提问。/);
  assert.match(panelSource, /className="aip-error" role="alert"/);
  assert.match(factsSource, /阶段ROI/);
  assert.match(factsSource, /回款补录后复核/);
  assert.match(factsSource, /退款或冲正倒挂/);
  assert.match(factsSource, /warningLabel/);
  assert.match(modalSource, /权威数据判断 · \$\{modalTitle\}/);
  assert.doesNotMatch(modalSource, /权威数据判断 · 通义联网核验/);
  assert.match(modalSource, /window\.matchMedia\('\(max-width: 760px\)'\)\.matches/);
  assert.match(modalSource, /focusable = \[[\s\S]*?aiPaneRef\.current\.contains\(node\)/);
  assert.match(modalSource, /closeButton\?\.focus\(\{ preventScroll: true \}\)/);
});
