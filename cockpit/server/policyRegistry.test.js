import test from 'node:test';
import assert from 'node:assert/strict';

import { activePolicies } from './policyRegistry.js';

test('historical analysis never sees policies that had not been published yet', () => {
  const policies = activePolicies(new Date('2026-01-31T00:00:00Z'));
  const all = [
    ...(policies?.生效中 || []),
    ...(policies?.即将生效 || []),
  ];
  assert.equal(all.some((policy) => policy.id === 'gbt-47746-2026'), false);
  assert.equal(all.every((policy) => policy.发布日期 <= '2026-01-31'), true);
});
