import test from 'node:test';
import assert from 'node:assert/strict';

import { fmtNullableDelta } from './format.js';

test('formats missing comparison as an em dash without inventing zero growth', () => {
  assert.equal(fmtNullableDelta(null), '—');
  assert.equal(fmtNullableDelta(undefined), '—');
  assert.equal(fmtNullableDelta(0), '↑0%');
});
