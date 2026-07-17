/*
 更新时间: 2026-07-17 10:32:43 CST
 更新内容: 新增算力同步定时器的北京时间触发点计算回归测试。
*/
import test from 'node:test';
import assert from 'node:assert/strict';

import { msUntilNextBeijingTime } from './computeSyncScheduler.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test('schedules later the same Beijing day when the target time is still ahead', () => {
  // 2026-07-17 23:00 北京时间 = 2026-07-17T15:00:00Z，目标 00:10 → 次日凌晨，1 小时 10 分钟后
  const now = new Date('2026-07-17T15:00:00Z');
  assert.equal(msUntilNextBeijingTime(0, 10, now), 1 * HOUR + 10 * MINUTE);
});

test('rolls over to the next Beijing day when the target time already passed', () => {
  // 2026-07-17 00:20 北京时间 = 2026-07-16T16:20:00Z，目标 00:10 已过 → 23 小时 50 分钟后
  const now = new Date('2026-07-16T16:20:00Z');
  assert.equal(msUntilNextBeijingTime(0, 10, now), DAY - 10 * MINUTE);
});

test('fires exactly one day later when now equals the target instant', () => {
  // 2026-07-17 00:10:00 北京时间整点触发时，下一次应是 24 小时后
  const now = new Date('2026-07-16T16:10:00Z');
  assert.equal(msUntilNextBeijingTime(0, 10, now), DAY);
});

test('crosses UTC date boundary correctly for early-morning Beijing targets', () => {
  // 2026-07-31 23:59 北京时间 → 目标 00:10 落在 8 月 1 日，跨月也跨 UTC 日期
  const now = new Date('2026-07-31T15:59:00Z');
  assert.equal(msUntilNextBeijingTime(0, 10, now), 11 * MINUTE);
});
