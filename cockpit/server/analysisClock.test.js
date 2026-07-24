import test from 'node:test';
import assert from 'node:assert/strict';

import { buildAnalysisClock } from './analysisClock.js';

test('separates Beijing calendar progress from D-1 data coverage', () => {
  const clock = buildAnalysisClock(
    { month: '2026-07', asOfDate: '2026-07-12' },
    new Date('2026-07-24T04:00:00Z'),
  );

  assert.equal(clock.今天, '2026-07-24');
  assert.equal(clock.日级经营数据应更新至, '2026-07-23');
  assert.equal(clock.日历进度.剩余自然日, 7);
  assert.equal(clock.日历进度.日历进度百分比, 77.4);
  assert.equal(clock.数据覆盖.数据覆盖百分比, 38.7);
  assert.equal(clock.数据覆盖.滞后天数, 11);
  assert.match(clock.达标判断前置条件, /保守压力上限/);
  assert.match(clock.达标判断前置条件, /补录后所需日均只会下降/);
});
