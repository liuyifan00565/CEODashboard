// 更新时间: 2026-07-17 19:20:00 CST
// 更新内容: 锁定经营月份回看、历史数据提示与独立算力口径的紧凑侧边栏交互。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('./AnalysisMonthSwitch.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./AnalysisMonthSwitch.css', import.meta.url), 'utf8');

test('offers latest and previous business month choices with non-destructive history copy', () => {
  assert.match(source, /aria-label="经营分析月份"/);
  assert.match(source, /aria-busy=\{loading\}/);
  assert.match(source, /aria-pressed=\{isLatest\}/);
  assert.match(source, /aria-pressed=\{isPrevious\}/);
  assert.match(source, />\s*最新月\s*</);
  assert.match(source, />\s*上月\s*</);
  assert.match(source, /历史回看 · 数据未删除/);
  assert.match(source, /onSelectPeriod\?\.\('latest'\)/);
  assert.match(source, /onSelectPeriod\?\.\('previous'\)/);
});

test('shows compute as latest external sync instead of a historical selector', () => {
  assert.match(source, /mode === 'compute'/);
  assert.match(source, /算力口径/);
  assert.match(source, /最新同步/);
  assert.match(source, /外部接口数据，不随经营月份切换/);
  assert.match(css, /\.analysis-period\s*\{[\s\S]*?box-sizing:\s*border-box;[\s\S]*?min-height:\s*88px;/);
});

test('uses existing glass tokens and reduced-motion behavior', () => {
  assert.match(css, /background:\s*var\(--glass-cell\)/);
  assert.match(css, /border:\s*1px solid var\(--line-2\)/);
  assert.match(css, /background:\s*var\(--glass-cell-hover\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(css, /linear-gradient|radial-gradient|box-shadow:\s*0 0/);
});
