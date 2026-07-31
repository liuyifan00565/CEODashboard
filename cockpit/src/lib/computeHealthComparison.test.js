import assert from 'node:assert/strict';
import test from 'node:test';

import { formatComputeHealthComparison } from './computeHealthComparison.js';

test('formats positive, negative and flat health-score comparisons with semantic tones', () => {
  assert.deepEqual(formatComputeHealthComparison(51, 48), {
    delta: 3,
    tone: 'is-up',
    value: '+3 分',
  });
  assert.deepEqual(formatComputeHealthComparison(51, 55), {
    delta: -4,
    tone: 'is-down',
    value: '-4 分',
  });
  assert.deepEqual(formatComputeHealthComparison(51, 51), {
    delta: 0,
    tone: 'is-flat',
    value: '持平',
  });
});

test('refuses to invent a comparison when either score is missing', () => {
  assert.equal(formatComputeHealthComparison(undefined, 48), null);
  assert.equal(formatComputeHealthComparison(51, undefined), null);
});
