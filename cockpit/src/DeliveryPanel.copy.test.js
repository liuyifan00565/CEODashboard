import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

test('current-customer deal copy describes the opened-time metric', () => {
  assert.match(source, /title="成交版本占比"/);
  assert.match(source, /按当前客户开通时间统计本月成交/);
  assert.match(source, /暂无按开通时间统计的正式版成交/);
  assert.doesNotMatch(source, /各版本试用转化|当前客户开通成交版本/);
  assert.doesNotMatch(source, /当前客户快照另识别本月成交/);
  assert.doesNotMatch(source, /当前客户快照成交版本/);
  assert.doesNotMatch(source, /本月尚未识别到试用版转正式版成交/);
});
