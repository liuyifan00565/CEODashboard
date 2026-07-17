import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLOR, progressColor } from './lib/format.js';

const indexCss = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const themeSource = readFileSync(new URL('./lib/theme.js', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');

function darkThemeBlock() {
  const match = indexCss.match(/:root,\s*:root\[data-theme="dark"\]\{(?<body>[\s\S]*?)\n\}/);
  assert.ok(match?.groups?.body, 'dark theme block should exist');
  return match.groups.body;
}

test('uses flat logo-anchor accents on the graphite glass base', () => {
  const block = darkThemeBlock();

  assert.match(block, /--accent-start:#7C4DEF;/);
  assert.match(block, /--accent-mid:#9B7BFF;/);
  assert.match(block, /--accent-end:#C93FA5;/);
  assert.match(block, /--accent-line:#C9BAFF;/);
  assert.match(block, /--accent-gradient-x:#9B7BFF;/);
  assert.match(block, /--semantic-risk:#D6536E;/);
  assert.match(block, /--semantic-goal:#3BAE6E;/);
  assert.match(block, /--semantic-capacity:#38BDF8;/);
  assert.match(block, /--semantic-success-muted:#52B788;/);
  assert.match(block, /--brand-purple:#7C4DEF;/);
  assert.match(block, /--brand-purple-2:#9B7BFF;/);
  assert.match(block, /--brand-purple-3:#C93FA5;/);
  assert.match(block, /--brand-lavender:#C9BAFF;/);
  assert.match(block, /--brand-mist:#F8FAFC;/);
  assert.match(block, /--brand-ice:#38BDF8;/);
  assert.match(block, /--accent-gold:#3BAE6E;/);
  assert.match(block, /--up:#3BAE6E;/);
  assert.match(block, /--down:#D6536E;/);
  assert.match(block, /--good:#3BAE6E;/);
  assert.match(block, /--warn:#D6536E;/);
  assert.match(block, /--up-rgb:59,174,110;/);
  assert.match(block, /--down-rgb:214,83,110;/);
  assert.match(block, /--good-rgb:59,174,110;/);
  assert.match(block, /--warn-rgb:214,83,110;/);
  assert.match(block, /--bar-good:#7C4DEF;/);
  assert.match(block, /--bar-warn:#D6536E;/);
  assert.match(block, /--bar-gold:#3BAE6E;/);
  assert.doesNotMatch(block, /--bar-good:linear-gradient/);
  assert.doesNotMatch(block, /--accent-gradient-x:linear-gradient/);

  assert.equal(COLOR.up, '#3BAE6E');
  assert.equal(COLOR.down, '#D6536E');
  assert.equal(COLOR.good, '#3BAE6E');
  assert.equal(COLOR.warn, '#D6536E');
  assert.equal(COLOR.gold, '#3BAE6E');
});

test('maps completion progress to rose risk below 80, brand violet through 99, and amber at target', () => {
  const block = darkThemeBlock();

  assert.match(block, /--progress-mid:#9B7BFF;/);
  assert.match(block, /--progress-gold:#3BAE6E;/);
  assert.match(themeSource, /progressMid:\s*'#9B7BFF'/);
  assert.match(themeSource, /progressGold:\s*'#3BAE6E'/);
  assert.equal(progressColor(70, '#9B7BFF', '#3BAE6E'), '#D6536E');
  assert.equal(progressColor(80, '#9B7BFF', '#3BAE6E'), '#9B7BFF');
  assert.equal(progressColor(99.9, '#9B7BFF', '#3BAE6E'), '#9B7BFF');
  assert.equal(progressColor(100, '#9B7BFF', '#3BAE6E'), '#3BAE6E');
});

test('uses a static graphite grid and dot background instead of Color Bends', () => {
  // 不再使用动态渐变背景：Color Bends/Aurora 退场，回到克制网格与点阵。
  assert.doesNotMatch(appSource, /import ColorBends/);
  assert.doesNotMatch(appSource, /<ColorBends/);
  assert.doesNotMatch(appSource, /className="color-bends-layer"/);
  assert.doesNotMatch(appSource, /className="bg-shade"/);
  assert.doesNotMatch(appSource, /import DotField/);
  assert.doesNotMatch(appSource, /<DotField/);
  assert.doesNotMatch(indexCss, /\.bg \.dot-field-container/);
  assert.doesNotMatch(appSource, /import Silk/);
  assert.doesNotMatch(appSource, /<Silk/);
  assert.doesNotMatch(indexCss, /\n\.color-bends-layer/);
  assert.doesNotMatch(indexCss, /\n\.bg-shade/);

  // 深海蓝黑底：不能是纯黑，也不能让紫色成为主视觉。
  assert.match(darkThemeBlock(), /--bg:#08090A;/);
  assert.match(darkThemeBlock(), /--bg-base-1:#08090A;/);
  assert.match(darkThemeBlock(), /--bg-base-2:#08090A;/);
  assert.match(darkThemeBlock(), /--bg-base-3:#08090A;/);
  // 卡片：深蓝紫半玻璃 + 浅紫白低对比描边，不是纯白玻璃。
  assert.match(darkThemeBlock(), /--dashboard-card-bg:rgba\(255,255,255,\.045\);/);
  assert.match(darkThemeBlock(), /--dashboard-card-border:rgba\(255,255,255,\.10\);/);
  assert.match(darkThemeBlock(), /--card-hover-border:rgba\(255,255,255,\.34\);/);

  // 冷紫-蓝雾化渐变只做远处极轻环境光，透明更低、扩散更大，不能成为视觉主角。
  assert.match(darkThemeBlock(), /--bg-radial-a:transparent;/);
  assert.match(darkThemeBlock(), /--bg-radial-b:transparent;/);
  assert.match(darkThemeBlock(), /--bg-radial-c:transparent;/);
  assert.match(darkThemeBlock(), /--bg-radial-d:transparent;/);

  assert.match(indexCss, /\.bg\{[\s\S]*?linear-gradient\(180deg,var\(--bg-base-1\) 0%,var\(--bg-base-2\) 48%,var\(--bg-base-3\) 100%\);/);
  assert.match(indexCss, /\.bg::before\{[\s\S]*?linear-gradient\(var\(--bg-grid-line\) 1px,transparent 1px\)[\s\S]*?radial-gradient\(var\(--bg-dot\) 1px,transparent 1\.4px\)[\s\S]*?background-size:56px 56px,56px 56px,28px 28px;/);
  assert.match(indexCss, /\.bg::before\{[\s\S]*?mask-image:radial-gradient\(circle at center,#000 0%,transparent 78%\);/);
  assert.match(indexCss, /\.bg::after\{[\s\S]*?radial-gradient\(ellipse at 10% 78%,var\(--bg-radial-d\),transparent 48%\)/);
  assert.match(darkThemeBlock(), /--bg-grid-line:transparent;/);
  assert.match(darkThemeBlock(), /--bg-dot:transparent;/);
  assert.match(darkThemeBlock(), /--bg-noise-opacity:0;/);
  assert.match(indexCss, /\.bg::after\{[\s\S]*?feTurbulence[\s\S]*?fractalNoise[\s\S]*?mix-blend-mode:overlay;/);
});
