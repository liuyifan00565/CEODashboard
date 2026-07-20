import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const migration = readFileSync(new URL('../../scripts/migrations/20260717_customer_name_matching.sql', import.meta.url), 'utf8');
const fullInit = readFileSync(new URL('../../docker/db-init/ceo_dashboard_full.sql', import.meta.url), 'utf8');

test('customer-name matching migration keeps refunds as independent positive-value events', () => {
  for (const source of [migration, fullInit]) {
    assert.match(source, /CREATE TABLE IF NOT EXISTS `?fact_customer_refund`?/i);
    assert.match(source, /customer_name_normalized/i);
    assert.match(source, /refund_amount_yuan[^\n]+NOT NULL/i);
    assert.match(source, /refund_amount_yuan`?\s*>\s*0/i);
    assert.match(source, /source_row_hash/i);
    assert.match(source, /FOREIGN KEY \(`?sales_staff_id`?\)[\s\S]*REFERENCES `?dim_staff`?/i);
  }
  assert.match(migration, /20260717_customer_name_matching/);
  assert.match(fullInit, /20260717_customer_name_matching/);
});
