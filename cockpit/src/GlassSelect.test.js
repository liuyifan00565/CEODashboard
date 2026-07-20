import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const selectSource = readFileSync(new URL('./components/GlassSelect.jsx', import.meta.url), 'utf8');
const selectCss = readFileSync(new URL('./components/GlassSelect.css', import.meta.url), 'utf8');
const themeCss = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const adminAccountsSource = readFileSync(new URL('./components/AdminAccountsPage.jsx', import.meta.url), 'utf8');
const dailyCorrectionSource = readFileSync(new URL('./components/DailyDataCorrectionPage.jsx', import.meta.url), 'utf8');
const computeCss = readFileSync(new URL('./components/ComputeUsagePage.css', import.meta.url), 'utf8');

test('GlassSelect never falls back to a native <select> or <option>', () => {
  // no JSX select/option elements are rendered — only a trigger button + portalled listbox
  assert.doesNotMatch(selectSource, /return[\s\S]*?<select[\s>]/);
  assert.doesNotMatch(selectSource, /return[\s\S]*?<option[\s>]/);
  assert.match(selectSource, /export default function GlassSelect/);
});

test('GlassSelect renders a glass trigger button and a portalled listbox panel', () => {
  assert.match(selectSource, /import \{ createPortal \} from 'react-dom';/);
  assert.match(selectSource, /role="listbox"/);
  assert.match(selectSource, /role="option"/);
  assert.match(selectSource, /aria-haspopup="listbox"/);
  assert.match(selectSource, /aria-expanded=\{open\}/);
  assert.match(selectSource, /aria-selected=\{isSelected\}/);
  assert.match(selectSource, /createPortal\(/);
});

test('GlassSelect supports keyboard navigation and outside-click close', () => {
  assert.match(selectSource, /= 'ArrowDown'/);
  assert.match(selectSource, /= 'ArrowUp'/);
  assert.match(selectSource, /= 'Enter'/);
  assert.match(selectSource, /= 'Escape'/);
  assert.match(selectSource, /document\.addEventListener\('mousedown', handlePointerDown\)/);
});

test('GlassSelect marks the selected option with a check and stays in sync with value', () => {
  assert.match(selectSource, /\{isSelected \? '✓' : ''\}/);
  assert.match(selectSource, /opts\.find\(\(option\) => option\.value === value\)/);
});

test('GlassSelect trigger and panel use the shared light and dark theme tokens', () => {
  assert.match(selectCss, /\.glass-select__trigger[\s\S]*?background:\s*var\(--select-trigger-bg\);/);
  assert.match(selectCss, /\.glass-select__panel[\s\S]*?background:\s*var\(--select-panel-bg\);/);
  assert.match(selectCss, /\.is-active:not\(\.is-selected\)[\s\S]*?background:\s*var\(--select-option-hover-bg\);/);
  assert.match(selectCss, /\.is-selected[\s\S]*?background:\s*var\(--select-option-selected-bg\);/);
  assert.equal((themeCss.match(/--select-panel-bg:/g) ?? []).length, 2);
  assert.match(themeCss, /:root,[\s\S]*?--select-panel-bg:rgba\(15,16,19,\.98\);/);
  assert.match(themeCss, /:root\[data-theme="light"\][\s\S]*?--select-panel-bg:rgba\(255,255,255,\.98\);/);
  assert.doesNotMatch(selectCss, /\[data-theme=['"]light['"]\]/);
});

test('account and daily correction dropdowns use GlassSelect instead of native selects', () => {
  for (const source of [adminAccountsSource, dailyCorrectionSource]) {
    assert.match(source, /import GlassSelect from '\.\/GlassSelect';/);
    assert.doesNotMatch(source, /<select[\s>]|<option[\s>]/);
  }
  assert.match(adminAccountsSource, /options=\{ROLE_OPTIONS\}/);
  assert.match(dailyCorrectionSource, /onChange=\{\(nextValue\) => onChange\(nextValue === 'true'\)\}/);
});

test('compute page dropdown menus use the same theme tokens', () => {
  assert.match(computeCss, /\.cpu-column-filter__menu \{[\s\S]*?background: var\(--select-panel-bg\);/);
  assert.match(computeCss, /\.cpu-page-size-menu \{[\s\S]*?background: var\(--select-panel-bg\);/);
  assert.match(computeCss, /\.cpu-page-size-select \{[\s\S]*?background: var\(--select-trigger-bg\);/);
  assert.doesNotMatch(computeCss, /rgba\(20,20,26|rgba\(10,10,14/);
});
