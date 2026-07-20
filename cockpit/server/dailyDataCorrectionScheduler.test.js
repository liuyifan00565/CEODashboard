import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  startDailyDataCorrectionCleanupScheduler,
  stopDailyDataCorrectionCleanupScheduler,
} from './dailyDataCorrection.js';

async function flushCleanupMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

test('cleanup scheduler runs immediately and repeated starts keep one schedule', async (t) => {
  t.after(() => stopDailyDataCorrectionCleanupScheduler());
  let cleanupCalls = 0;
  const cleanup = async () => { cleanupCalls += 1; };

  const firstTimer = startDailyDataCorrectionCleanupScheduler({ cleanup });
  const secondTimer = startDailyDataCorrectionCleanupScheduler({
    cleanup: async () => { cleanupCalls += 100; },
  });

  assert.equal(secondTimer, firstTimer);
  await flushCleanupMicrotasks();
  assert.equal(cleanupCalls, 1);
  assert.equal(stopDailyDataCorrectionCleanupScheduler(), true);
  assert.equal(stopDailyDataCorrectionCleanupScheduler(), false);
});

test('cleanup scheduler never overlaps and coalesces interval ticks while a run is active', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => stopDailyDataCorrectionCleanupScheduler());
  const releases = [];
  let activeRuns = 0;
  let maximumActiveRuns = 0;
  let cleanupCalls = 0;
  const cleanup = () => new Promise((resolve) => {
    cleanupCalls += 1;
    activeRuns += 1;
    maximumActiveRuns = Math.max(maximumActiveRuns, activeRuns);
    releases.push(() => {
      activeRuns -= 1;
      resolve();
    });
  });

  startDailyDataCorrectionCleanupScheduler({ intervalMs: 60_000, cleanup });
  await flushCleanupMicrotasks();
  assert.equal(cleanupCalls, 1);

  t.mock.timers.tick(120_000);
  await flushCleanupMicrotasks();
  assert.equal(cleanupCalls, 1);
  assert.equal(maximumActiveRuns, 1);

  releases.shift()();
  await flushCleanupMicrotasks();
  assert.equal(cleanupCalls, 2);
  assert.equal(maximumActiveRuns, 1);

  stopDailyDataCorrectionCleanupScheduler();
  releases.shift()();
  await flushCleanupMicrotasks();
});

test('stopping and restarting waits for the active cleanup before the new immediate run', async (t) => {
  t.after(() => stopDailyDataCorrectionCleanupScheduler());
  const calls = [];
  const releases = new Map();
  let activeRuns = 0;
  let maximumActiveRuns = 0;
  const cleanupFor = (label) => () => new Promise((resolve) => {
    calls.push(label);
    activeRuns += 1;
    maximumActiveRuns = Math.max(maximumActiveRuns, activeRuns);
    releases.set(label, () => {
      activeRuns -= 1;
      resolve();
    });
  });

  startDailyDataCorrectionCleanupScheduler({ cleanup: cleanupFor('old schedule') });
  await flushCleanupMicrotasks();
  assert.deepEqual(calls, ['old schedule']);

  stopDailyDataCorrectionCleanupScheduler();
  startDailyDataCorrectionCleanupScheduler({ cleanup: cleanupFor('new schedule') });
  await flushCleanupMicrotasks();
  assert.deepEqual(calls, ['old schedule']);

  releases.get('old schedule')();
  await flushCleanupMicrotasks();
  assert.deepEqual(calls, ['old schedule', 'new schedule']);
  assert.equal(maximumActiveRuns, 1);

  stopDailyDataCorrectionCleanupScheduler();
  releases.get('new schedule')();
  await flushCleanupMicrotasks();
});

test('cleanup scheduler records synchronous and asynchronous failures without rejecting startup', async (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args));
  t.after(() => stopDailyDataCorrectionCleanupScheduler());

  startDailyDataCorrectionCleanupScheduler({
    cleanup: () => { throw new Error('immediate cleanup failed'); },
  });
  await flushCleanupMicrotasks();
  stopDailyDataCorrectionCleanupScheduler();

  startDailyDataCorrectionCleanupScheduler({
    cleanup: async () => { throw new Error('async cleanup failed'); },
  });
  await flushCleanupMicrotasks();

  assert.deepEqual(errors, [
    ['[daily-data-correction] cleanup failed:', 'immediate cleanup failed'],
    ['[daily-data-correction] cleanup failed:', 'async cleanup failed'],
  ]);
});
