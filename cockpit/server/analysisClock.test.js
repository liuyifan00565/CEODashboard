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
  assert.equal(clock.数据覆盖.入库截止位置百分比, 38.7);
  assert.match(clock.数据覆盖.说明, /不是完整记录日覆盖率/);
  assert.equal(clock.数据覆盖.滞后天数, 11);
  assert.match(clock.达标判断前置条件, /零补录压力情景/);
  assert.match(clock.达标判断前置条件, /不是预测或无条件的上下限/);
  assert.match(clock.达标判断前置条件, /月目标不变且没有新增退款或冲正/);
});

test('future report months start at zero calendar progress', () => {
  const clock = buildAnalysisClock(
    { month: '2026-08', asOfDate: null },
    new Date('2026-07-24T04:00:00Z'),
  );
  assert.equal(clock.日历进度.今天是本月第几天, null);
  assert.equal(clock.日历进度.日历进度百分比, 0);
  assert.equal(clock.日历进度.剩余自然日, 31);
  assert.match(clock.日历进度.说明, /尚未开始/);
});
