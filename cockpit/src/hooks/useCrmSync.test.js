import assert from 'node:assert/strict';
import test from 'node:test';

import { createCrmSyncPollingController } from './useCrmSync.js';

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => { resolve = nextResolve; });
  return { promise, resolve };
}

function createHarness(overrides = {}) {
  const snapshots = [];
  const timers = [];
  const clearedTimers = [];
  const completions = [];
  const controller = createCrmSyncPollingController({
    enabled: true,
    fetchStatus: async () => ({ runId: 1, status: 'idle' }),
    startSync: async () => ({ runId: 1, status: 'running' }),
    onChange: (snapshot) => snapshots.push(snapshot),
    onComplete: (sync) => completions.push(sync),
    schedule: (callback, delay) => {
      const timer = { callback, delay };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => clearedTimers.push(timer),
    ...overrides,
  });
  return { controller, snapshots, timers, clearedTimers, completions };
}

test('loads status when enabled and polls exactly every two seconds only while running', async () => {
  const statusCalls = [];
  const harness = createHarness({
    fetchStatus: async () => {
      statusCalls.push('status');
      return { runId: 7, status: 'running' };
    },
  });

  await harness.controller.start();
  assert.deepEqual(statusCalls, ['status']);
  assert.equal(harness.controller.getSnapshot().sync.status, 'running');
  assert.deepEqual(harness.timers.map((timer) => timer.delay), [2000]);

  await harness.timers[0].callback();
  assert.deepEqual(statusCalls, ['status', 'status']);
  assert.deepEqual(harness.timers.map((timer) => timer.delay), [2000, 2000]);
});

test('retries after a transient poll error while the last accepted sync is running', async () => {
  let statusCall = 0;
  const harness = createHarness({
    fetchStatus: async () => {
      statusCall += 1;
      if (statusCall === 2) throw new Error('temporary network failure');
      return { runId: 7, status: 'running' };
    },
  });

  await harness.controller.start();
  await harness.timers[0].callback();

  assert.equal(harness.controller.getSnapshot().sync.status, 'running');
  assert.match(harness.controller.getSnapshot().error.message, /temporary network failure/);
  assert.deepEqual(harness.timers.map((timer) => timer.delay), [2000, 2000]);
});

test('stops polling at terminal statuses and deduplicates completion by run ID', async () => {
  const status = { runId: 8, status: 'success' };
  const harness = createHarness({ fetchStatus: async () => status });

  await harness.controller.start();
  await harness.controller.refresh();

  assert.equal(harness.timers.length, 0);
  assert.deepEqual(harness.completions, [status]);
});

test('shared completion ledger prevents a terminal callback after controller remount', async () => {
  const status = { runId: 18, status: 'partial' };
  const completedRunIds = new Set();
  const completions = [];

  for (let mount = 0; mount < 2; mount += 1) {
    const controller = createCrmSyncPollingController({
      fetchStatus: async () => status,
      completedRunIds,
      onComplete: (sync) => completions.push(sync),
    });
    await controller.start();
    controller.dispose();
  }

  assert.deepEqual(completions, [status]);
  assert.deepEqual([...completedRunIds], [status.runId]);
});

test('keeps confirmation open and exposes the start error', async () => {
  const failure = Object.assign(new Error('CRM sync is not configured.'), { code: 'CRM_SYNC_NOT_CONFIGURED' });
  const harness = createHarness({ startSync: async () => { throw failure; } });

  harness.controller.openConfirmation();
  await harness.controller.confirmStart();

  assert.equal(harness.controller.getSnapshot().confirmationOpen, true);
  assert.equal(harness.controller.getSnapshot().error, failure);
  assert.equal(harness.controller.getSnapshot().starting, false);
});

test('adopts the current run from a 409 start response and begins polling it', async () => {
  const running = { runId: 9, status: 'running' };
  const conflict = Object.assign(new Error('CRM sync is already running.'), {
    status: 409,
    details: { ok: false, code: 'CRM_SYNC_CONFLICT', sync: running },
  });
  const harness = createHarness({ startSync: async () => { throw conflict; } });

  harness.controller.openConfirmation();
  await harness.controller.confirmStart();

  assert.equal(harness.controller.getSnapshot().confirmationOpen, false);
  assert.equal(harness.controller.getSnapshot().sync, running);
  assert.deepEqual(harness.timers.map((timer) => timer.delay), [2000]);
});

test('ignores a stale status response after a newer start run is accepted', async () => {
  const staleStatus = deferred();
  const running = { runId: 12, status: 'running' };
  const harness = createHarness({
    fetchStatus: () => staleStatus.promise,
    startSync: async () => running,
  });

  const loading = harness.controller.start();
  harness.controller.openConfirmation();
  await harness.controller.confirmStart();
  staleStatus.resolve({ runId: 11, status: 'success' });
  await loading;

  assert.equal(harness.controller.getSnapshot().sync, running);
  assert.deepEqual(harness.completions, []);
  assert.deepEqual(harness.timers.map((timer) => timer.delay), [2000]);
});

test('dispose clears scheduled polls and ignores late status responses', async () => {
  const timerHarness = createHarness({ fetchStatus: async () => ({ runId: 10, status: 'running' }) });
  await timerHarness.controller.start();
  const scheduledTimer = timerHarness.timers[0];
  timerHarness.controller.dispose();

  assert.deepEqual(timerHarness.clearedTimers, [scheduledTimer]);

  const pending = deferred();
  const lateHarness = createHarness({ fetchStatus: () => pending.promise });

  const loading = lateHarness.controller.start();
  lateHarness.controller.dispose();
  pending.resolve({ runId: 10, status: 'running' });
  await loading;

  assert.equal(lateHarness.controller.getSnapshot().sync, null);
  assert.equal(lateHarness.timers.length, 0);
});
