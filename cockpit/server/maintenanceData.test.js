import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./maintenanceData.js', import.meta.url), 'utf8');

test('target and cost maintenance read only the canonical gross revenue view', () => {
  assert.equal((source.match(/FROM v_revenue_gross_canonical/g) ?? []).length, 2);
  assert.doesNotMatch(source, /FROM fact_revenue_daily/);
  assert.doesNotMatch(source, /FROM fact_sales_member_monthly/);
  assert.doesNotMatch(source, /async function tableHasColumn/);
});

test('cost maintenance full-key merges canonical refunds without coalescing labor configuration', () => {
  assert.match(source, /FROM v_revenue_refund_canonical/);
  assert.match(source, /cost_refund_keys AS \([\s\S]*?FROM biz_channel_cost_monthly[\s\S]*?UNION[\s\S]*?FROM refund_by_channel/);
  assert.match(source, /c\.labor_amount_yuan/);
  assert.match(source, /c\.channel_id <=> k\.channel_id/);
  assert.match(source, /r\.channel_id <=> k\.channel_id/);
  assert.doesNotMatch(source, /COALESCE\(c\.labor_amount_yuan/);
  assert.doesNotMatch(source, /operations_amount_yuan, labor_amount_yuan, refund_amount_yuan FROM biz_channel_cost_monthly/);
});
