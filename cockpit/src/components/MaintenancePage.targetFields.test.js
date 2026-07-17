import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');

test('target maintenance exposes amount, opening and order target/actual fields', () => {
  assert.match(source, /'targetOpenings'/);
  assert.match(source, /'actualOpenings'/);
  assert.match(source, /'targetOrders'/);
  assert.match(source, /'actualOrders'/);
  assert.match(source, /label="开户"/);
  assert.match(source, /label="订单"/);
  assert.match(source, /\$\{label\}：目标 \/ 完成/);
});

test('authoritative actual source is visible and disables ineffective edits', () => {
  assert.match(source, /实际来源：回款 \$\{actualWritePolicy\.fields\.amount\.sourceLabel\}/);
  assert.match(source, /actualFieldPolicy\(actualWritePolicy, 'amount'\)/);
  assert.match(source, /actualDisabled=\{openingPolicy\.writable === false\}/);
  assert.match(source, /actualDisabled=\{orderPolicy\.writable === false\}/);
  assert.match(source, /actualWritePolicy: d\.actualWritePolicy/);
});
