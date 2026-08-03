import assert from 'node:assert/strict';
import test from 'node:test';

import { summarizeHealthDateCoverage } from './computeHealthDb.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function dates(from, to) {
  const result = [];
  for (let cursor = Date.parse(`${from}T00:00:00Z`); cursor <= Date.parse(`${to}T00:00:00Z`); cursor += DAY_MS) {
    result.push(new Date(cursor).toISOString().slice(0, 10));
  }
  return result;
}

test('detects every missing health date across the retained 180-day window', () => {
  const missing = new Set(['2026-07-30', '2026-07-31', '2026-08-01']);
  const coverage = summarizeHealthDateCoverage(
    dates('2026-02-04', '2026-08-02').filter((date) => !missing.has(date)),
    { now: new Date('2026-08-03T04:00:00Z') },
  );

  assert.equal(coverage.expectedAnchorDate, '2026-08-02');
  assert.equal(coverage.anchorDate, '2026-08-02');
  assert.equal(coverage.anomalyDays, 27);
  assert.equal(coverage.digestDays, 177);
  assert.equal(coverage.digestWindowDays, 180);
  assert.deepEqual(coverage.missingDates, ['2026-07-30', '2026-07-31', '2026-08-01']);
  assert.equal(coverage.windowComplete, false);
});

test('rejects a continuous 30-day database because the 180-day digest history is still missing', () => {
  const coverage = summarizeHealthDateCoverage(
    dates('2026-07-04', '2026-08-02'),
    { now: new Date('2026-08-03T04:00:00Z') },
  );

  assert.equal(coverage.digestWindowDays, 180);
  assert.equal(coverage.anomalyComplete, true);
  assert.equal(coverage.digestComplete, false);
  assert.equal(coverage.windowComplete, false);
  assert.equal(coverage.missingDates.length, 150);
  assert.equal(coverage.missingDates[0], '2026-02-04');
  assert.equal(coverage.missingDates.at(-1), '2026-07-03');
});

test('treats a stale tail as missing dates through Beijing D-1', () => {
  const coverage = summarizeHealthDateCoverage(
    dates('2026-02-04', '2026-07-29'),
    { now: new Date('2026-08-03T04:00:00Z') },
  );

  assert.deepEqual(coverage.missingDates.slice(-4), [
    '2026-07-30',
    '2026-07-31',
    '2026-08-01',
    '2026-08-02',
  ]);
  assert.equal(coverage.anchorDate, '2026-07-29');
  assert.equal(coverage.windowComplete, false);
});

test('detects an entire stale server tail instead of only known local gaps', () => {
  const coverage = summarizeHealthDateCoverage(
    dates('2026-02-04', '2026-06-30'),
    { now: new Date('2026-08-03T04:00:00Z') },
  );

  assert.equal(coverage.anchorDate, '2026-06-30');
  assert.equal(coverage.expectedAnchorDate, '2026-08-02');
  assert.equal(coverage.missingDates.length, 33);
  assert.equal(coverage.missingDates[0], '2026-07-01');
  assert.equal(coverage.missingDates.at(-1), '2026-08-02');
  assert.equal(coverage.windowComplete, false);
});

test('does not demand D-1 before the Beijing 06:00 sync is due', () => {
  const coverage = summarizeHealthDateCoverage(
    dates('2026-02-03', '2026-08-01'),
    { now: new Date('2026-08-02T20:00:00Z') },
  );

  assert.equal(coverage.expectedAnchorDate, '2026-08-01');
  assert.equal(coverage.anchorDate, '2026-08-01');
  assert.equal(coverage.windowComplete, true);
});
