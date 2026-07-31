import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

test('current-customer deal copy describes the conversion-date metric', () => {
  assert.match(source, /title=\{usesOpeningFallback \? '本月开户账号版本构成' : '成交版本占比'\}/);
  assert.match(source, /按试用转正式的成交日期统计/);
  assert.match(source, /本月暂无试用转正式的成交/);
  // 口径已从开通时间改为成交日期，页面上不得再出现旧说法
  assert.doesNotMatch(source, /按当前客户开通时间统计本月成交|暂无按开通时间统计的正式版成交/);
  assert.doesNotMatch(source, /各版本试用转化|当前客户开通成交版本/);
  assert.doesNotMatch(source, /当前客户快照另识别本月成交/);
  assert.doesNotMatch(source, /当前客户快照成交版本/);
  assert.doesNotMatch(source, /本月尚未识别到试用版转正式版成交/);
});
