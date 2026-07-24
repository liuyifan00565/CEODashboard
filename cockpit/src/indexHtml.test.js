import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('declares the Chinese cockpit language and product title', () => {
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>福客经营驾驶舱<\/title>/);
});
