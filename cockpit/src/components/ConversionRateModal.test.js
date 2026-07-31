import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const cardSource = readFileSync(new URL('./ConversionRateCard.jsx', import.meta.url), 'utf8');
const modalSource = readFileSync(new URL('./ConversionRateModal.jsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./ConversionRateCard.css', import.meta.url), 'utf8');

test('opens the monthly comparison modal from the ready conversion card', () => {
  assert.match(cardSource, /<button[\s\S]*?aria-label="月度成交率，点击查看月度对比"/);
  assert.match(cardSource, /onClick=\{\(\) => setModalOpen\(true\)\}/);
  assert.match(cardSource, /disabled=\{!ready\}/);
  assert.match(cardSource, /modalOpen && \([\s\S]*?<ConversionRateModal trend=\{trend\}/);
});

test('monthly comparison keeps the card api series and exposes its numerator and denominator', () => {
  assert.match(modalSource, /同源账号\/API 数据/);
  assert.match(modalSource, /当月成交 ÷ 当月所有可能成交账号/);
  assert.match(modalSource, /data: trend\.map\(\(row\) => \(Number\.isFinite\(row\.rate\) \? row\.rate : null\)\)/);
  assert.match(modalSource, /selected\?\.convertedCustomers/);
  assert.match(modalSource, /selected\?\.conversionBase/);
  assert.match(modalSource, /coverageLabel\(selected\?\.coverage\)/);
  assert.match(modalSource, /onClick=\{\(\) => setSelectedIndex\(index\)\}/);
  assert.match(modalSource, /\$\{Math\.abs\(delta\)\.toFixed\(1\)\}%/);
  assert.doesNotMatch(modalSource, /toFixed\(1\)\}pp/);
});

test('monthly comparison uses the existing glass modal and remains responsive', () => {
  assert.match(modalSource, /className="km-card conversion-rate-modal"/);
  assert.match(cssSource, /\.conversion-rate-modal\s*\{[^}]*width:\s*min\(860px,/s);
  assert.match(cssSource, /@media \(max-width: 720px\)/);
  assert.doesNotMatch(cssSource, /gradient\(/);
});
