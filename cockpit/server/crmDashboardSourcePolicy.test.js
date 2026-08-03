import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertManualTargetMonthAllowed,
  isCrmDashboardMonth,
} from './crmDashboardSourcePolicy.js';

test('CRM owns dashboard months from August 2026', () => {
  assert.equal(isCrmDashboardMonth('2026-07'), false);
  assert.equal(isCrmDashboardMonth('2026-08'), true);
  assert.equal(isCrmDashboardMonth('2027-01'), true);
});

test('manual targets are rejected after the CRM cutover', () => {
  assert.doesNotThrow(() => assertManualTargetMonthAllowed('2026-07'));
  assert.throws(
    () => assertManualTargetMonthAllowed('2026-08'),
    (error) => error.code === 'CRM_TARGET_SOURCE_OWNED',
  );
});
