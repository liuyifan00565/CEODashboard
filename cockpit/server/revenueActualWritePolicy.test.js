import assert from 'node:assert/strict';
import test from 'node:test';

import { getRevenueActualWritePolicy } from './revenueActualWritePolicy.js';

function connectionWith(rows, { opening = false, orders = false } = {}) {
  return {
    async execute(sql, params) {
      assert.deepEqual(params, ['2026-01-01', '2027-01-01']);
      if (/FROM v_revenue_gross_canonical/.test(sql)) return [rows];
      if (/FROM fact_opening_account_daily/.test(sql)) return [[{ has_facts: opening ? 1 : 0 }]];
      if (/FROM fact_revenue_order/.test(sql)) return [[{ has_facts: orders ? 1 : 0 }]];
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

test('company monthly source disables ineffective actual overrides', async () => {
  const policy = await getRevenueActualWritePolicy(connectionWith([
    { source_kind: 'monthly_override' },
    { source_kind: 'company_monthly' },
  ]), '2026-07');
  assert.equal(policy.writable, false);
  assert.equal(policy.sourceKind, 'company_monthly');
  assert.equal(policy.fields.amount.writable, false);
  assert.match(policy.message, /不会被看板采用/);
});

test('order source disables ineffective actual overrides', async () => {
  const policy = await getRevenueActualWritePolicy(connectionWith([{ source_kind: 'order' }], { orders: true }), '2026');
  assert.equal(policy.writable, false);
  assert.equal(policy.sourceKind, 'order');
});

test('independent opening/order facts disable only their own manual fields', async () => {
  const policy = await getRevenueActualWritePolicy(connectionWith([{ source_kind: 'daily' }], { opening: true, orders: true }), '2026');
  assert.equal(policy.fields.amount.writable, true);
  assert.equal(policy.fields.openings.writable, false);
  assert.equal(policy.fields.orders.writable, false);
  assert.equal(policy.writable, false);
  assert.equal(policy.fields.openings.sourceKind, 'opening_fact');
  assert.equal(policy.fields.orders.sourceKind, 'order_fact');
});

test('daily or empty source keeps manual actual maintenance writable', async () => {
  assert.equal((await getRevenueActualWritePolicy(connectionWith([{ source_kind: 'daily' }]), '2026')).writable, true);
  assert.equal((await getRevenueActualWritePolicy(connectionWith([]), '2026')).writable, true);
});

test('invalid year fails before querying', async () => {
  await assert.rejects(() => getRevenueActualWritePolicy(connectionWith([]), 'bad'), /年份非法/);
});
