/*
 Update time: 2026-07-15 17:55 CST
 Update content: Removed palette assertions for the retired standalone channel panel.
*/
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

test('uses silver-rose fruit semantic accents on the graphite glass base', () => {
  const block = darkThemeBlock();

  assert.match(block, /--accent-start:#8E86FF;/);
  assert.match(block, /--accent-mid:#B89CFF;/);
  assert.match(block, /--accent-end:#E4B8D7;/);
  assert.match(block, /--accent-line:#D9D1FF;/);
  assert.match(block, /--accent-gradient-x:linear-gradient\(90deg,#8E86FF 0%,#B89CFF 46%,#E4B8D7 100%\);/);
  assert.match(block, /--semantic-risk:#F06A8B;/);
  assert.match(block, /--semantic-goal:#C9A96B;/);
  assert.match(block, /--semantic-capacity:#7EA7FF;/);
  assert.match(block, /--semantic-success-muted:#A6C878;/);
  assert.match(block, /--brand-purple:#8E86FF;/);
  assert.match(block, /--brand-purple-2:#B89CFF;/);
  assert.match(block, /--brand-purple-3:#E4B8D7;/);
  assert.match(block, /--brand-lavender:#D9D1FF;/);
  assert.match(block, /--brand-mist:#F7F8FC;/);
  assert.match(block, /--brand-ice:#7EA7FF;/);
  assert.match(block, /--accent-gold:#C9A96B;/);
  assert.match(block, /--up:#B89CFF;/);
  assert.match(block, /--down:#F06A8B;/);
  assert.match(block, /--good:#8E86FF;/);
  assert.match(block, /--warn:#F06A8B;/);
  assert.match(block, /--up-rgb:184,156,255;/);
  assert.match(block, /--down-rgb:240,106,139;/);
  assert.match(block, /--good-rgb:142,134,255;/);
  assert.match(block, /--warn-rgb:240,106,139;/);
  assert.match(block, /--bar-good:linear-gradient\(90deg,#8E86FF 0%,#B89CFF 46%,#E4B8D7 100%\);/);
  assert.match(block, /--bar-warn:linear-gradient\(90deg,#B84E68 0%,#F06A8B 58%,#FF9EB4 100%\);/);
  assert.match(block, /--bar-gold:linear-gradient\(90deg,#8E7040 0%,#C9A96B 58%,#E3D2A4 100%\);/);

  assert.equal(COLOR.up, '#B89CFF');
  assert.equal(COLOR.down, '#F06A8B');
  assert.equal(COLOR.good, '#8E86FF');
  assert.equal(COLOR.warn, '#F06A8B');
  assert.equal(COLOR.gold, '#C9A96B');
});

test('maps completion progress to rose risk below 80, silver rose through 99, and champagne at target', () => {
  const block = darkThemeBlock();

  assert.match(block, /--progress-mid:#8E86FF;/);
  assert.match(block, /--progress-gold:#C9A96B;/);
  assert.match(themeSource, /progressMid:\s*'#8E86FF'/);
  assert.match(themeSource, /progressGold:\s*'#C9A96B'/);
  assert.equal(progressColor(70, '#8E86FF', '#C9A96B'), '#F06A8B');
  assert.equal(progressColor(80, '#8E86FF', '#C9A96B'), '#8E86FF');
  assert.equal(progressColor(99.9, '#8E86FF', '#C9A96B'), '#8E86FF');
  assert.equal(progressColor(100, '#8E86FF', '#C9A96B'), '#C9A96B');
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
  assert.match(darkThemeBlock(), /--bg:#0B1020;/);
  assert.match(darkThemeBlock(), /--bg-base-1:#0D1324;/);
  assert.match(darkThemeBlock(), /--bg-base-2:#0B1020;/);
  assert.match(darkThemeBlock(), /--bg-base-3:#070B14;/);
  // 卡片：深蓝紫半玻璃 + 浅紫白低对比描边，不是纯白玻璃。
  assert.match(darkThemeBlock(), /--dashboard-card-bg:rgba\(152,\s*160,\s*220,\s*0\.05\);/);
  assert.match(darkThemeBlock(), /--dashboard-card-border:rgba\(217,\s*209,\s*255,\s*0\.10\);/);

  // 冷紫-蓝雾化渐变只做远处极轻环境光，透明更低、扩散更大，不能成为视觉主角。
  assert.match(darkThemeBlock(), /--bg-radial-a:rgba\(142,134,255,\.11\);/);
  assert.match(darkThemeBlock(), /--bg-radial-b:rgba\(126,167,255,\.075\);/);
  assert.match(darkThemeBlock(), /--bg-radial-c:rgba\(118,154,206,\.05\);/);
  assert.match(darkThemeBlock(), /--bg-radial-d:rgba\(184,156,255,\.04\);/);

  assert.match(indexCss, /\.bg\{[\s\S]*?linear-gradient\(180deg,var\(--bg-base-1\) 0%,var\(--bg-base-2\) 48%,var\(--bg-base-3\) 100%\);/);
  assert.match(indexCss, /\.bg::before\{[\s\S]*?linear-gradient\(var\(--bg-grid-line\) 1px,transparent 1px\)[\s\S]*?radial-gradient\(var\(--bg-dot\) 1px,transparent 1\.4px\)[\s\S]*?background-size:56px 56px,56px 56px,28px 28px;/);
  assert.match(indexCss, /\.bg::before\{[\s\S]*?mask-image:radial-gradient\(circle at center,#000 0%,transparent 78%\);/);
  assert.match(indexCss, /\.bg::after\{[\s\S]*?radial-gradient\(ellipse at 10% 78%,var\(--bg-radial-d\),transparent 48%\)/);
  assert.match(darkThemeBlock(), /--bg-grid-line:rgba\(255,255,255,\.030\);/);
  assert.match(darkThemeBlock(), /--bg-dot:rgba\(255,255,255,\.028\);/);
  assert.match(darkThemeBlock(), /--bg-noise-opacity:\.03;/);
  assert.match(indexCss, /\.bg::after\{[\s\S]*?feTurbulence[\s\S]*?fractalNoise[\s\S]*?mix-blend-mode:overlay;/);
});
