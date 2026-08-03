/*
 更新时间: 2026-07-27 CST
 更新内容: 新增默认触发点回归测试——不传 hour/minute 时锁定北京时间 06:00，
          防止 DAILY_HOUR/DAILY_MINUTE 被改动后测试仍然全绿。
 更新时间: 2026-07-17 10:32:43 CST
 更新内容: 新增积分同步定时器的北京时间触发点计算回归测试。
*/
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  hasPersistedComputeSyncWindow,
  msUntilNextBeijingTime,
  repairMissingPlatformAccountDaily,
  startComputeSyncScheduler,
} from './computeSyncScheduler.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function captureTimers() {
  const timers = [];
  return {
    timers,
    setTimeoutFn(callback, delay) {
      const timer = { callback, delay, unref() {} };
      timers.push(timer);
      return timer;
    },
  };
}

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

test('跨北京时间月界启动时，检查的是 D-1 往前 30 天那个滚动窗口有没有落过库', async () => {
  const calls = [];
  let ended = 0;
  const exists = await hasPersistedComputeSyncWindow({
    now: new Date('2026-07-31T16:20:00Z'),
    connectionFactory: async () => ({
      async execute(sql, params) {
        calls.push({ sql, params });
        return [[{ compute_exists: false, account_snapshot_exists: false }], []];
      },
      async end() {
        ended += 1;
      },
    }),
    loadIntegrity: async () => ({ windowComplete: true }),
  });

  assert.equal(exists, false);
  assert.match(calls[0].sql, /fact_compute_platform_period/);
  assert.match(calls[0].sql, /fact_account_level_daily/);
  // 统计窗口已由「本月 1 日至昨天」改为滚动 30 天，所以跨月启动时要检查的
  // 是「D-1 往前数 30 个完整日」这个窗口，而不是整个 7 月。
  // 这条测试守的是**跨月漏跑自愈**（8/1 00:20 启动要发现 7/31 那次没落库），
  // 与窗口宽度无关——所以断言改成按新口径算边界，意图不变。
  const end = Date.parse('2026-07-31T23:59:59+08:00') / 1000;
  assert.deepEqual(calls[0].params, [end + 1 - 30 * 86400, end, '2026-07-31']);
  assert.equal(ended, 1);
});

test('nightly completion requires both compute facts and the D-1 account-level snapshot', async () => {
  async function markerFor(row) {
    return hasPersistedComputeSyncWindow({
      now: new Date('2026-07-31T22:30:00Z'),
      connectionFactory: async () => ({
        async execute() {
          return [[row], []];
        },
        async end() {},
      }),
      loadIntegrity: async () => ({ windowComplete: true }),
    });
  }

  assert.equal(await markerFor({ compute_exists: true, account_snapshot_exists: false }), false);
  assert.equal(await markerFor({ compute_exists: false, account_snapshot_exists: true }), false);
  assert.equal(await markerFor({ compute_exists: true, account_snapshot_exists: true }), true);
});

test('nightly completion rejects a marked window when health dates still have gaps', async () => {
  const exists = await hasPersistedComputeSyncWindow({
    now: new Date('2026-08-03T04:00:00Z'),
    connectionFactory: async () => ({
      async execute() {
        return [[{ compute_exists: true, account_snapshot_exists: true }], []];
      },
      async end() {},
    }),
    loadIntegrity: async () => ({
      windowComplete: false,
      missingDates: ['2026-07-30', '2026-07-31', '2026-08-01'],
    }),
  });

  assert.equal(exists, false);
});

test('automatically reloads and persists every missing platform-account day', async () => {
  const loaded = [];
  const persisted = [];
  let integrityChecks = 0;
  const result = await repairMissingPlatformAccountDaily({
    connection: { name: 'test-connection' },
    config: { baseUrl: 'https://example.test', token: 'secret' },
    now: new Date('2026-08-03T04:00:00Z'),
    loadIntegrity: async () => {
      integrityChecks += 1;
      return integrityChecks === 1
        ? { windowComplete: false, missingDates: ['2026-07-30', '2026-07-31', '2026-08-01'] }
        : { windowComplete: true, missingDates: [] };
    },
    loadDaily: async ({ statDate }) => {
      loaded.push(statDate);
      return { statDate, rows: [{ accountId: statDate }] };
    },
    persistDaily: async (connection, daily) => {
      assert.equal(connection.name, 'test-connection');
      persisted.push(daily.statDate);
      return { statDate: daily.statDate, dailyRows: daily.rows.length };
    },
  });

  assert.deepEqual(loaded, ['2026-07-30', '2026-07-31', '2026-08-01']);
  assert.deepEqual(persisted, loaded);
  assert.deepEqual(result, {
    detectedDates: loaded,
    repairedDates: loaded,
    repairedRows: 3,
  });
  assert.equal(integrityChecks, 2);
});

test('fails automatic repair when a date is still missing after persistence', async () => {
  await assert.rejects(
    repairMissingPlatformAccountDaily({
      connection: {},
      config: {},
      loadIntegrity: async () => ({
        windowComplete: false,
        expectedAnchorDate: '2026-08-02',
        missingDates: ['2026-08-01'],
      }),
      loadDaily: async ({ statDate }) => ({ statDate, rows: [] }),
      persistDaily: async (_connection, daily) => ({ statDate: daily.statDate, dailyRows: 0 }),
    }),
    /健康分日表仍缺少：2026-08-01/,
  );
});

test('waits until today target before checking the completion marker', () => {
  const clock = captureTimers();
  startComputeSyncScheduler({
    hour: 0,
    minute: 10,
    now: () => new Date('2026-07-16T16:09:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => ({}),
    setTimeoutFn: clock.setTimeoutFn,
  });

  assert.equal(clock.timers[0].delay, MINUTE);
});

test('runs immediately after target when the expected window marker is missing', async () => {
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    hour: 0,
    minute: 10,
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => {
      syncCount += 1;
      return {};
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  assert.equal(clock.timers[0].delay, 0);
  await clock.timers[0].callback();
  assert.equal(syncCount, 1);
  assert.equal(clock.timers[1].delay, DAY - 10 * MINUTE);
});

test('skips an already committed window after target', async () => {
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    hour: 0,
    minute: 10,
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => true,
    runSync: async () => {
      syncCount += 1;
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  await clock.timers[0].callback();
  assert.equal(syncCount, 0);
  assert.equal(clock.timers[1].delay, DAY - 10 * MINUTE);
});

test('does not touch timers or mysql without external compute config', () => {
  const clock = captureTimers();
  let markerChecks = 0;
  const result = startComputeSyncScheduler({
    hasConfig: () => false,
    markerExists: async () => {
      markerChecks += 1;
      return false;
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  assert.equal(result, null);
  assert.equal(markerChecks, 0);
  assert.equal(clock.timers.length, 0);
});

test('defaults the first run to Beijing 06:00 when no hour/minute is provided', () => {
  // 2026-07-17 05:00 北京时间 = 2026-07-16T21:00:00Z，默认目标 06:00 → 1 小时后
  const clock = captureTimers();
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T21:00:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => ({}),
    setTimeoutFn: clock.setTimeoutFn,
  });

  assert.equal(clock.timers[0].delay, HOUR);
});

test('reschedules the default daily run at Beijing 06:00', async () => {
  // 2026-07-17 06:30 北京时间 = 2026-07-16T22:30:00Z，默认目标已过 → 立即补跑，下一次 23 小时 30 分钟后
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T22:30:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => {
      syncCount += 1;
      return {};
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  assert.equal(clock.timers[0].delay, 0);
  await clock.timers[0].callback();
  assert.equal(syncCount, 1);
  assert.equal(clock.timers[1].delay, DAY - 30 * MINUTE);
});

test('keeps exactly one thirty-minute retry and rechecks the marker after a catch-up failure', async () => {
  const clock = captureTimers();
  let markerChecks = 0;
  let syncCount = 0;
  startComputeSyncScheduler({
    hour: 0,
    minute: 10,
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => {
      markerChecks += 1;
      return false;
    },
    runSync: async () => {
      syncCount += 1;
      throw new Error('forced sync failure');
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  await clock.timers[0].callback();
  assert.equal(clock.timers[1].delay, 30 * MINUTE);
  await clock.timers[1].callback();
  assert.equal(clock.timers[2].delay, DAY - 10 * MINUTE);
  assert.equal(markerChecks, 2);
  assert.equal(syncCount, 2);
});

test('retries when compute facts succeed but the nightly customer snapshot fails', async () => {
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    hour: 6,
    minute: 0,
    now: () => new Date('2026-07-31T22:30:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => {
      syncCount += 1;
      return { platformAccountError: 'upstream unavailable' };
    },
    setTimeoutFn: clock.setTimeoutFn,
  });

  await clock.timers[0].callback();
  assert.equal(syncCount, 1);
  assert.equal(clock.timers[1].delay, 30 * MINUTE);
});
