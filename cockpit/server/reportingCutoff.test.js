import assert from 'node:assert/strict';
import test from 'node:test';

import {
  chinaReportingDate,
  chinaReportingMonth,
  chinaToday,
  isActualMonthDue,
} from './reportingCutoff.js';

test('operational cutoff follows Beijing today across the UTC day boundary', () => {
  assert.equal(chinaToday(Date.parse('2026-07-20T15:59:59.000Z')), '2026-07-20');
  assert.equal(chinaToday(Date.parse('2026-07-20T16:00:00.000Z')), '2026-07-21');
});

test('reporting cutoff follows Beijing D-1 on normal, month-start and year-start dates', () => {
  assert.equal(chinaReportingDate(Date.parse('2026-07-17T04:00:00.000Z')), '2026-07-16');
  assert.equal(chinaReportingMonth(Date.parse('2026-07-31T16:00:00.000Z')), '2026-07');
  assert.equal(chinaReportingDate(Date.parse('2026-12-31T16:00:00.000Z')), '2026-12-31');
});

test('actual months after the D-1 report month are rejected', () => {
  const augustFirst = Date.parse('2026-07-31T16:00:00.000Z');
  assert.equal(isActualMonthDue('2026-07', augustFirst), true);
  assert.equal(isActualMonthDue('2026-08', augustFirst), false);
});
