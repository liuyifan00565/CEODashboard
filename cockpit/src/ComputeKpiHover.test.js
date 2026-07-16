import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const computePageCss = readFileSync(new URL('./components/ComputeUsagePage.css', import.meta.url), 'utf8');
const deliveryPanelCss = readFileSync(new URL('./components/DeliveryPanel.css', import.meta.url), 'utf8');

function cssRuleBody(source, selector) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`${escapedSelector}\\s*\\{(?<body>[\\s\\S]*?)\\n\\}`))?.groups.body ?? '';
}

test('keeps top compute KPI cards free of hover border flow', () => {
  assert.doesNotMatch(computePageCss, /@property --cpu-kpi-flow-angle/);
  assert.doesNotMatch(computePageCss, /--cpu-kpi-flow-angle/);
  assert.doesNotMatch(computePageCss, /\.cpu-kpi::after/);
  assert.doesNotMatch(computePageCss, /cpuKpiFlow/);
  assert.doesNotMatch(computePageCss, /conic-gradient\(\s*from var\(--cpu-kpi-flow-angle\)/);
});

test('only clickable compute KPI cards lift on hover', () => {
  assert.match(computePageCss, /\.cpu-kpi-slot--clickable:hover \.cpu-kpi,\s*[\s\S]*?\.cpu-kpi-slot--clickable:focus-within \.cpu-kpi\s*\{[\s\S]*?transform:\s*translateY\(-3px\);/);
  assert.doesNotMatch(computePageCss, /\.cpu-kpi:hover,\s*[\s\S]*?\.cpu-kpi:focus-within\s*\{[\s\S]*?transform:\s*translateY\(-3px\);/);
  assert.doesNotMatch(cssRuleBody(computePageCss, '.cpu-panel:hover,\n  .cpu-panel:focus-within'), /transform:/);
  assert.doesNotMatch(cssRuleBody(computePageCss, '.cpu-command:hover,\n  .cpu-command:focus-within'), /transform:/);
});

test('non-clickable delivery KPI cards do not lift on hover', () => {
  assert.doesNotMatch(cssRuleBody(deliveryPanelCss, '.dlv-kpi:hover'), /transform:\s*translateY/);
});
