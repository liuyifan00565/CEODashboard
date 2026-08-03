import assert from 'node:assert/strict';
import test from 'node:test';

import {
  loadComputeHealthComparison,
  persistCurrentComputeHealthSnapshot,
  previousMonthComparableDate,
} from './computeHealthSnapshot.js';

test('resolves the exact previous-month date and clamps short months', () => {
  assert.equal(previousMonthComparableDate('2026-07-15'), '2026-06-15');
  assert.equal(previousMonthComparableDate('2026-07-31'), '2026-06-30');
  assert.equal(previousMonthComparableDate('2026-03-31'), '2026-02-28');
  assert.equal(previousMonthComparableDate('2024-03-31'), '2024-02-29');
  assert.equal(previousMonthComparableDate('2026-01-10'), '2025-12-10');
});

test('writes an idempotent snapshot with the current algorithm version', async () => {
  const calls = [];
  const connection = {
    async execute(sql, params) {
      calls.push({ sql, params });
      return [[], []];
    },
  };
  const result = await persistCurrentComputeHealthSnapshot(connection, {
    loadRows: async () => ({
      rows: [{ balance: 700 }, { balance: 300 }],
      integrity: {
        anchorDate: '2026-07-30',
        anomalyComplete: true,
        windowComplete: true,
        digestWindowDays: 180,
      },
    }),
    buildHealth: (rows, context) => {
      assert.equal(rows.length, 2);
      assert.equal(context.now.toISOString(), '2026-07-30T15:59:59.000Z');
      assert.equal(context.digestWindowDays, 180);
      return {
        powerWeightedScore: 51,
        scoredCount: 1,
        rows: [
          { balance: 700, health: { scoreable: true } },
          { balance: 300, health: { scoreable: false } },
        ],
      };
    },
  });

  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /ON CONFLICT \(stat_date\) DO UPDATE/);
  assert.deepEqual(calls[0].params, ['2026-07-30', 51, 1, 700, 2]);
  assert.deepEqual(result, {
    status: 'written',
    statDate: '2026-07-30',
    powerWeightedScore: 51,
    scoredCount: 1,
    weightedBalancePoints: 700,
    scoreVersion: 2,
  });
});

test('skips snapshot creation when the scoring window is incomplete', async () => {
  let built = 0;
  const result = await persistCurrentComputeHealthSnapshot(
    { async execute() { throw new Error('must not write'); } },
    {
      loadRows: async () => ({
        rows: [],
        integrity: { anchorDate: '2026-07-30', anomalyComplete: false, windowComplete: false },
      }),
      buildHealth: () => {
        built += 1;
      },
    },
  );

  assert.equal(built, 0);
  assert.deepEqual(result, {
    status: 'skipped',
    reason: 'incomplete-window',
    statDate: '2026-07-30',
  });
});

test('skips snapshot creation when there are no scored customers', async () => {
  const result = await persistCurrentComputeHealthSnapshot(
    { async execute() { throw new Error('must not write'); } },
    {
      loadRows: async () => ({
        rows: [],
        integrity: {
          anchorDate: '2026-07-30',
          anomalyComplete: true,
          windowComplete: true,
          digestWindowDays: 30,
        },
      }),
      buildHealth: () => ({ powerWeightedScore: 0, scoredCount: 0, rows: [] }),
    },
  );

  assert.deepEqual(result, {
    status: 'skipped',
    reason: 'no-scored-customers',
    statDate: '2026-07-30',
  });
});

test('returns an exact same-version baseline and no estimated fallback', async () => {
  const calls = [];
  const comparison = await loadComputeHealthComparison({
    async execute(sql, params) {
      calls.push({ sql, params });
      return [[{
        baselineDate: '2026-06-30',
        baselineScore: '47',
        scoreVersion: '2',
      }], []];
    },
  }, { asOfDate: '2026-07-31' });

  assert.deepEqual(calls[0].params, ['2026-06-30', 2]);
  assert.deepEqual(comparison, {
    asOfDate: '2026-07-31',
    baselineDate: '2026-06-30',
    baselineScore: 47,
    scoreVersion: 2,
  });

  const missing = await loadComputeHealthComparison({
    async execute(_sql, params) {
      assert.deepEqual(params, ['2026-06-30', 3]);
      return [[], []];
    },
  }, { asOfDate: '2026-07-31', scoreVersion: 3 });
  assert.equal(missing, null);
});
