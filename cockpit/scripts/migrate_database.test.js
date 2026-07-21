import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MIGRATIONS, splitSqlStatements } from './migrate_database.mjs';

test('splits regular SQL statements', () => {
  assert.deepEqual(splitSqlStatements('CREATE TABLE sample (id INT);\nINSERT INTO sample VALUES (1);\n'), [
    'CREATE TABLE sample (id INT)',
    'INSERT INTO sample VALUES (1)',
  ]);
});

test('keeps stored procedure bodies together across delimiter changes', () => {
  const statements = splitSqlStatements(`
    DELIMITER $$
    CREATE PROCEDURE migrate_sample()
    BEGIN
      SELECT 1;
      SELECT 2;
    END$$
    DELIMITER ;
    CALL migrate_sample();
  `);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /CREATE PROCEDURE[\s\S]*SELECT 2;[\s\S]*END/);
  assert.equal(statements[1], 'CALL migrate_sample()');
});

test('includes compute token usage tables and level-aware snapshot dedup migration', () => {
  assert.deepEqual(
    MIGRATIONS.filter((migration) => migration.version.includes('compute')).map((migration) => migration.version),
    [
      '20260709_compute_token_usage',
      '20260716_compute_usage_daily_upsert_key',
      '20260716_compute_customer_snapshot_level_key',
      '20260721_drop_legacy_compute_tables',
    ],
  );
});

test('uses the shared dependency order and includes account and customer-name migrations', () => {
  assert.deepEqual(
    MIGRATIONS.map(({ version, phase }) => `${phase}:${version}`),
    [
      'base:20260709_compute_token_usage',
      'base:20260713_cost_components',
      'base:20260714_self_operated_revenue',
      'base:20260714_revenue_monthly',
      'integrity:20260714_database_integrity',
      'runtime:20260715_runtime_schema',
      'maintenance:20260717_operating_maintenance_health',
      'maintenance:20260717_revenue_reporting_cutoff',
      'maintenance:20260717_target_effective_nonzero_ancestor',
      'maintenance:20260717_remove_staff_targets',
      'compute:20260716_compute_usage_daily_upsert_key',
      'compute:20260716_compute_customer_snapshot_level_key',
      'presale:20260716_presale_trial_lifecycle',
      'presale:20260717_presale_trial_customer_fields',
      'account:20260717_account_system',
      'customer:20260717_customer_name_matching',
      'daily:20260720_daily_data_correction',
      'cleanup:20260721_drop_dead_tables',
      'cleanup:20260721_drop_legacy_compute_tables',
    ],
  );
});

test('account-system migration defines roles, forced password changes, foreign keys, and audit logs', () => {
  const source = readFileSync(
    new URL('../../scripts/migrations/20260717_account_system.sql', import.meta.url),
    'utf8',
  );
  assert.match(source, /'super_admin',[\s\S]*'admin',[\s\S]*'employee'/);
  assert.match(source, /must_change_password/);
  assert.match(source, /FOREIGN KEY \(role\) REFERENCES dim_role/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS admin_audit_log/);
});

test('daily correction migration refuses ambiguous natural keys before changing real data', () => {
  const source = readFileSync(
    new URL('../../scripts/migrations/20260720_daily_data_correction.sql', import.meta.url),
    'utf8',
  );
  const firstWrite = source.indexOf('ALTER TABLE `fact_revenue_daily` ADD COLUMN `record_uid`');
  const duplicateSignals = [
    'Missing business key: fact_revenue_order.order_no',
    'Duplicate business key: fact_revenue_order.order_no',
    'Duplicate business key: fact_revenue_daily',
    'Duplicate business key: fact_opening_account_daily',
    'Duplicate business key: fact_version_sales_daily',
    'Duplicate business key: fact_renewal_daily',
  ];

  assert.ok(firstWrite > 0);
  assert.ok((source.match(/HAVING COUNT\(\*\) > 1/g) || []).length >= 5);
  assert.match(source, /`order_no` IS NULL OR CHAR_LENGTH\(TRIM\(`order_no`\)\) = 0/);
  for (const message of duplicateSignals) {
    const signalAt = source.indexOf(message);
    assert.ok(signalAt > 0 && signalAt < firstWrite, `${message} must be checked before the first write`);
  }
});

test('daily correction migration installs NULL-safe functional unique keys and item-level supersede coverage', () => {
  const source = readFileSync(
    new URL('../../scripts/migrations/20260720_daily_data_correction.sql', import.meta.url),
    'utf8',
  );

  assert.match(source, /uq_fact_revenue_daily_business_key/);
  assert.match(source, /uq_fact_revenue_order_order_no/);
  assert.match(source, /uq_fact_opening_daily_business_key/);
  assert.match(source, /uq_fact_version_sales_daily_business_key/);
  assert.match(source, /uq_fact_renewal_daily_business_key/);
  assert.match(source, /\(`channel_id` IS NULL\), \(COALESCE\(`channel_id`, 0\)\)/);
  assert.match(source, /\(`opening_metric_type` IS NULL\), \(COALESCE\(`opening_metric_type`, ''\)\)/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS `business_daily_change_item`[\s\S]*`superseded_at` datetime\(6\)/);
  assert.match(source, /idx_daily_change_item_pending/);
  assert.match(source, /fk_daily_change_item_superseded_actor/);
  assert.match(source, /FROM `fact_revenue_order`[\s\S]*`import_batch_id` IS NOT NULL/);
});

test('registers the non-zero ancestor target view migration with meaningful override guard', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260717_target_effective_nonzero_ancestor');
  assert.ok(migration, 'migration should be registered');
  const sql = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');
  // 只有金额/开户/订单目标任一非 0 的父组织行才覆盖后代目标
  assert.match(sql, /CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_target_monthly_effective/);
  assert.match(sql, /ancestor_target\.target_amount_yuan <> 0/);
  assert.match(sql, /ancestor_target\.target_opening_count <> 0/);
  assert.match(sql, /ancestor_target\.target_order_count <> 0/);
});
