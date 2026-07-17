import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const migration = readFileSync(
  new URL('../../scripts/migrations/20260717_operating_maintenance_health.sql', import.meta.url),
  'utf8',
);
const fullInit = readFileSync(new URL('../../docker/db-init/ceo_dashboard_full.sql', import.meta.url), 'utf8');

test('operating maintenance migration distinguishes missing and explicit-zero manual refunds', () => {
  assert.match(migration, /refund_amount_yuan` decimal\(18,2\) NULL DEFAULT NULL/i);
  assert.match(migration, /SET `refund_amount_yuan` = NULL[\s\S]*WHERE `refund_amount_yuan` = 0[\s\S]*20260717_operating_maintenance_health/);
  assert.equal((migration.match(/`cost_row`\.`refund_amount_yuan` IS NOT NULL/g) ?? []).length, 2);
});

test('migration and full init both protect channel-source attribution', () => {
  assert.match(migration, /FOREIGN KEY \(`channel_source_id`\)[\s\S]*ON DELETE RESTRICT ON UPDATE CASCADE/);
  assert.match(fullInit, /refund_amount_yuan` decimal\(18,2\) DEFAULT NULL COMMENT '人工退款覆盖/);
  assert.match(fullInit, /fk_fact_revenue_order_channel_source_id[\s\S]*ON DELETE RESTRICT ON UPDATE CASCADE/);
  assert.equal((fullInit.match(/`cost_row`\.`refund_amount_yuan` IS NOT NULL/g) ?? []).length, 2);
});
