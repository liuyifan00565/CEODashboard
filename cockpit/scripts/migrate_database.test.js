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
      '20260731_compute_health_daily',
      '20260723_compute_customer_identity',
      '20260721_drop_legacy_compute_tables',
      '20260722_drop_compute_target_table',
      '20260728_drop_superseded_compute_tables',
      '20260729_compute_points_unit',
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
      'maintenance:20260721_revenue_fact_attribution',
      'maintenance:20260721_revenue_ownership',
      'maintenance:20260721_revenue_ownership_annotation',
      'maintenance:20260729_revenue_structure_unallocated',
      'compute:20260716_compute_usage_daily_upsert_key',
      'compute:20260716_compute_customer_snapshot_level_key',
      'compute:20260728_platform_account',
      'compute:20260728_platform_account_refresh',
      'compute:20260731_compute_health_daily',
      'presale:20260716_presale_trial_lifecycle',
      'presale:20260717_presale_trial_customer_fields',
      'account:20260717_account_system',
      'account:20260721_user_staff_identity',
      'account:20260722_ceo_role',
      'account:20260722_ceo_admin_parity',
      'account:20260724_super_admin_totp',
      'account:20260727_totp_purge_pending_devices',
      'customer:20260717_customer_name_matching',
      'customer:20260721_customer_master_identity',
      'customer:20260723_compute_customer_identity',
      'customer:20260723_crm_fxiaoke_sync',
      'customer:20260724_crm_manual_sync_progress',
      'customer:20260728_current_customer_snapshot',
      'customer:20260728_sales_roster_channels',
      'customer:20260731_presale_conversion_identity_channels',
      'customer:20260803_crm_authoritative_dashboard_source',
      'daily:20260720_daily_data_correction',
      'cleanup:20260721_drop_dead_tables',
      'cleanup:20260721_drop_legacy_compute_tables',
      'cleanup:20260721_data_maintenance_integrity',
      'cleanup:20260722_drop_compute_target_table',
      'cleanup:20260728_drop_superseded_compute_tables',
      'cleanup:20260728_usage_daily_include_components',
      'cleanup:20260728_reconcile_account_level_history',
      'cleanup:20260729_compute_points_unit',
      'cleanup:20260729_retire_upstream_dropped_fields',
      'cleanup:20260729_openings_from_account_list',
      'cleanup:20260730_account_page_access',
      'cleanup:20260730_custom_role',
      'cleanup:20260731_drop_trial_extension',
      'cleanup:20260731_drop_ai_user_profile',
    ],
  );
});

test('registers sales roster channels immediately after the current-customer snapshot', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260728_sales_roster_channels');
  assert.equal(migration?.phase, 'customer');
  assert.equal(MIGRATIONS[MIGRATIONS.indexOf(migration) - 1]?.version, '20260728_current_customer_snapshot');

  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');
  assert.match(source, /WITH roster\(alias_name, channel_key\) AS/);
  assert.match(source, /ON CONFLICT \(alias_name\) DO UPDATE SET/);
  assert.match(source, /销售花名册 2026-07-28/);
});

test('registers CRM manual sync progress columns in the migration and fresh PostgreSQL schema', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260724_crm_manual_sync_progress');
  assert.equal(migration?.phase, 'customer');
  assert.equal(MIGRATIONS[MIGRATIONS.indexOf(migration) - 1]?.version, '20260723_crm_fxiaoke_sync');
  assert.equal(MIGRATIONS[MIGRATIONS.indexOf(migration) + 1]?.version, '20260728_current_customer_snapshot');

  const migrationSql = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');
  assert.match(migrationSql, /actor_user_id BIGINT/);
  assert.match(migrationSql, /current_object TEXT/);
  assert.match(migrationSql, /completed_object_count INTEGER/);
  assert.match(migrationSql, /failed_object_count INTEGER/);
  assert.match(migrationSql, /result JSONB/);

  const fullInit = readFileSync(new URL('../../docker/db-init-pg/ceo_dashboard_full.sql', import.meta.url), 'utf8');
  const crmSyncRun = fullInit.slice(
    fullInit.indexOf('CREATE TABLE IF NOT EXISTS public.crm_sync_run'),
    fullInit.indexOf('CREATE TABLE IF NOT EXISTS public.crm_object_record'),
  );
  assert.match(crmSyncRun, /actor_user_id bigint/);
  assert.match(crmSyncRun, /total_object_count integer DEFAULT 0 NOT NULL/);
  assert.match(crmSyncRun, /completed_object_count integer DEFAULT 0 NOT NULL/);
  assert.match(crmSyncRun, /failed_object_count integer DEFAULT 0 NOT NULL/);
  assert.match(crmSyncRun, /current_object text/);
  assert.match(crmSyncRun, /result jsonb/);
  assert.match(fullInit, /CREATE INDEX IF NOT EXISTS idx_crm_sync_run_started_at[\s\S]*ON public\.crm_sync_run \(started_at DESC\)/);
});

test('revenue attribution migration prefers fact channel department before mutable staff department', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260721_revenue_fact_attribution');
  assert.ok(migration, 'revenue fact attribution migration should be registered');
  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');

  assert.match(source, /CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_revenue_gross_canonical`/);
  assert.match(source, /COALESCE\(\s*`channel_department`\.`department_id`,\s*`channel_department_alias`\.`department_id`,\s*`staff`\.`department_id`\s*\) AS `department_id`/);
  assert.match(source, /CASE COALESCE\(`channel_row`\.`channel_key`, `staff_channel`\.`channel_key`\)/);
  assert.match(source, /COALESCE\(`daily_row`\.`department_id`, `staff`\.`department_id`\) AS `department_id`/);
  assert.doesNotMatch(source, /COALESCE\(\s*`staff`\.`department_id`,\s*`channel_department`/);
});

test('revenue ownership migration freezes explicit attribution and keeps the same derivation order', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260721_revenue_ownership');
  assert.ok(migration, 'revenue ownership migration should be registered');
  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');

  // 新增列与回填只处理未标注行，保证幂等且不覆盖人工标注。
  assert.match(source, /ADD COLUMN ownership_level VARCHAR\(20\) NULL DEFAULT NULL/);
  assert.match(source, /ADD COLUMN department_id BIGINT NULL DEFAULT NULL/);
  assert.match(source, /WHERE o\.ownership_level IS NULL/);
  // 回填与视图同一优先级：事实渠道 → 渠道别名 → 人员部门；无法推导标记 pending。
  assert.match(source, /SET o\.department_id = COALESCE\(\s*channel_department\.department_id,\s*channel_department_alias\.department_id,\s*staff\.department_id\s*\)/);
  assert.match(source, /THEN 'pending'[\s\S]*?WHEN o\.staff_id IS NOT NULL THEN 'personal'[\s\S]*?ELSE 'dept_public'/);
  // 视图订单分支优先采用显式落库归属，且输出 ownership_level 末尾列。
  assert.match(source, /CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_revenue_gross_canonical`/);
  assert.match(source, /COALESCE\(\s*`order_row`\.`department_id`,\s*`channel_department`\.`department_id`,\s*`channel_department_alias`\.`department_id`,\s*`staff`\.`department_id`\s*\) AS `department_id`/);
  assert.match(source, /COALESCE\(\s*`order_row`\.`ownership_level`,/);
  assert.equal((source.match(/AS `ownership_level`/g) ?? []).length, 4, 'all four union branches expose ownership_level');
});

test('customer identity migration backfills only stable codes or unique exact normalized names', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260721_customer_master_identity');
  assert.ok(migration, 'customer master identity migration should be registered');
  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');

  assert.match(source, /CREATE TABLE IF NOT EXISTS dim_customer \(/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS dim_customer_alias \(/);
  assert.match(source, /normalized_name VARCHAR\(255\) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL/);
  assert.match(source, /UNIQUE KEY uq_dim_customer_alias_normalized_name \(normalized_name\)/);
  assert.match(source, /PARTITION BY BINARY TRIM\(trial\.customer_code\)/);
  assert.match(source, /COLLATE utf8mb4_bin\) AS normalized_name/);
  assert.match(source, /CREATE TEMPORARY TABLE tmp_customer_ambiguous_name/);
  assert.match(source, /HAVING COUNT\(DISTINCT customer\.customer_id\) > 1/);
  assert.match(source, /HAVING COUNT\(DISTINCT candidate\.customer_id\) = 1/);
  assert.match(source, /WHERE revenue\.customer_id IS NULL/);
  assert.match(source, /WHERE refund\.customer_id IS NULL/);
  assert.match(source, /FOREIGN KEY \(customer_id\) REFERENCES dim_customer \(customer_id\)/);
  assert.doesNotMatch(source, /LIKE\s|LEVENSHTEIN|SOUNDEX/i);
});

test('user staff identity migration adds an optional unique foreign key without name guessing', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260721_user_staff_identity');
  assert.ok(migration, 'user staff identity migration should be registered');
  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');

  assert.match(source, /ADD COLUMN staff_id BIGINT NULL/);
  assert.match(source, /ADD UNIQUE KEY uq_dim_user_staff_id \(staff_id\)/);
  assert.match(source, /FOREIGN KEY \(staff_id\) REFERENCES dim_staff \(staff_id\)/);
  assert.match(source, /ON DELETE SET NULL ON UPDATE CASCADE/);
  assert.doesNotMatch(source, /display_name\s*=/i);
});

test('data-maintenance integrity migration removes legacy staff facts and hardens delivery targets', () => {
  const migration = MIGRATIONS.find((item) => item.version === '20260721_data_maintenance_integrity');
  assert.ok(migration, 'data-maintenance integrity migration should be registered');
  const source = readFileSync(new URL(`../../${migration.file}`, import.meta.url), 'utf8');
  const firstWrite = source.indexOf('DELETE FROM biz_target_monthly');

  assert.ok(firstWrite > 0);
  assert.ok(source.indexOf('engineer_id IS NULL') < firstWrite);
  assert.ok(source.indexOf('HAVING COUNT(*) > 1') < firstWrite);
  assert.match(source, /DROP TABLE IF EXISTS fact_sales_member_monthly/);
  assert.match(source, /delivery_target_id BIGINT NOT NULL AUTO_INCREMENT/);
  assert.match(source, /ADD UNIQUE KEY uq_delivery_target_month_engineer \(`year_month`, engineer_id\)/);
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
