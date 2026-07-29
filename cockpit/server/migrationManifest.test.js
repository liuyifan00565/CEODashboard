import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MIGRATION_MANIFEST,
  MIGRATION_PHASES,
  REQUIRED_SCHEMA_VERSIONS,
  parseMigrationManifest,
} from './migrationManifest.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const localComposeSource = readFileSync(path.join(repositoryRoot, 'docker-compose.yml'), 'utf8');
const fullInitSource = readFileSync(path.join(repositoryRoot, 'docker/db-init/ceo_dashboard_full.sql'), 'utf8');
const aliyunPackageScriptSource = readFileSync(path.join(repositoryRoot, 'scripts/package_aliyun_amd64.sh'), 'utf8');
const maintenanceUpdateMonitorSource = readFileSync(path.join(repositoryRoot, 'cockpit/server/maintenanceUpdateMonitor.js'), 'utf8');
const adminDataSource = readFileSync(path.join(repositoryRoot, 'cockpit/server/adminData.js'), 'utf8');

test('keeps migrations in explicit dependency phase order and every source file exists', () => {
  const phaseRanks = new Map(MIGRATION_PHASES.map((phase, index) => [phase, index]));
  const ranks = MIGRATION_MANIFEST.map((migration) => phaseRanks.get(migration.phase));

  assert.deepEqual(ranks, [...ranks].sort((left, right) => left - right));
  for (const migration of MIGRATION_MANIFEST) {
    assert.equal(existsSync(path.join(repositoryRoot, migration.sourceFile)), true, migration.sourceFile);
  }
});

test('Aliyun package migration phases stay aligned with the shared JS manifest', () => {
  const phaseRankBody = aliyunPackageScriptSource.match(
    /phase_rank\(\) \{\s*case "\$1" in([\s\S]*?)\n\s*\*\) return 1 ;;/,
  )?.[1];
  assert.ok(phaseRankBody, 'phase_rank case body should exist in the package script');

  const packagePhases = [...phaseRankBody.matchAll(/^\s*([a-z][a-z0-9_]*)\)\s+echo\s+([0-9]+)\s+;;\s*$/gm)]
    .map(([, phase, rank]) => ({ phase, rank: Number(rank) }));

  assert.deepEqual(
    packagePhases,
    MIGRATION_PHASES.map((phase, rank) => ({ phase, rank })),
  );
});

test('Aliyun package carries the isolated backup rollback source assets without auto-starting it', () => {
  assert.match(aliyunPackageScriptSource, /cp "\$ROOT_DIR\/docker-compose\.aliyun\.yml" "\$WORK_DIR\/docker-compose\.aliyun\.yml"/);
  assert.match(aliyunPackageScriptSource, /cp "\$PACKAGE_DIR\/docker-compose\.aliyun\.yml" "\$DEPLOY_DIR\/docker-compose\.aliyun\.yml"/);
  assert.match(aliyunPackageScriptSource, /cp "\$ROOT_DIR\/docker-compose\.rollback\.yml" "\$WORK_DIR\/docker-compose\.rollback\.yml"/);
  assert.match(aliyunPackageScriptSource, /cp "\$ROOT_DIR\/scripts\/prepare_business_rollback_source\.sh" "\$WORK_DIR\/scripts\/prepare_business_rollback_source\.sh"/);
  assert.match(aliyunPackageScriptSource, /cp "\$ROOT_DIR\/cockpit\/server\/migration-manifest\.tsv" "\$WORK_DIR\/scripts\/rollback-migration-manifest\.tsv"/);
  assert.match(aliyunPackageScriptSource, /cp "\$ROOT_DIR\/doc\/business-data-rollback\.md" "\$WORK_DIR\/doc\/business-data-rollback\.md"/);
  assert.doesNotMatch(aliyunPackageScriptSource, /compose -f docker-compose\.rollback\.yml up/);
});

test('manifest includes compute, runtime, maintenance, presale, account, and customer migrations as required schema versions', () => {
  assert.deepEqual(REQUIRED_SCHEMA_VERSIONS, [
    '20260709_compute_token_usage',
    '20260714_database_integrity',
    '20260715_runtime_schema',
    '20260717_operating_maintenance_health',
    '20260717_revenue_reporting_cutoff',
    '20260717_target_effective_nonzero_ancestor',
    '20260717_remove_staff_targets',
    '20260721_revenue_fact_attribution',
    '20260721_revenue_ownership',
    '20260721_revenue_ownership_annotation',
    '20260716_compute_usage_daily_upsert_key',
    '20260716_compute_customer_snapshot_level_key',
    '20260727_compute_customer_health',
    '20260728_compute_year_windows',
    '20260728_compute_quota_reset',
    '20260728_compute_customer_lifecycle',
    '20260729_compute_points_unit',
    '20260716_presale_trial_lifecycle',
    '20260717_presale_trial_customer_fields',
    '20260717_account_system',
    '20260721_user_staff_identity',
    '20260722_ceo_role',
    '20260722_ceo_admin_parity',
    '20260717_customer_name_matching',
    '20260721_customer_master_identity',
    '20260720_daily_data_correction',
    '20260721_drop_dead_tables',
    '20260721_drop_legacy_compute_tables',
    '20260721_data_maintenance_integrity',
    '20260722_drop_compute_target_table',
  ]);
});

test('retires the unused compute monthly target table from current schema and runtime sources', () => {
  const migrationVersion = '20260722_drop_compute_target_table';
  const retiredTable = 'biz_compute_target_monthly';
  const migration = MIGRATION_MANIFEST.find((entry) => entry.version === migrationVersion);
  const migrationSource = migration && existsSync(path.join(repositoryRoot, migration.sourceFile))
    ? readFileSync(path.join(repositoryRoot, migration.sourceFile), 'utf8')
    : '';

  assert.deepEqual({
    migrationIsRequired: migration?.required === true,
    requiredSchemaVersion: REQUIRED_SCHEMA_VERSIONS.includes(migrationVersion),
    migrationDropsRetiredTable: new RegExp(`DROP TABLE IF EXISTS\\s+[\\x60]?${retiredTable}[\\x60]?\\b`, 'i').test(migrationSource),
    fullInitializationDoesNotCreateOrSeedRetiredTable: !new RegExp(`(?:CREATE TABLE|INSERT INTO)\\s+(?:IF NOT EXISTS\\s+)?[\\x60]?${retiredTable}[\\x60]?\\b`, 'i').test(fullInitSource),
    updateMonitorDoesNotConfigureRetiredTable: !new RegExp(`\\{\\s*key:\\s*'computeTarget'[\\s\\S]*?sources:\\s*\\[[\\s\\S]*?table:\\s*'${retiredTable}'`, 'i').test(maintenanceUpdateMonitorSource),
    adminPreservedTablesDoNotContainRetiredTable: !new RegExp(`const CLEAR_ALL_EXTERNAL_COMPUTE_TABLES\\s*=\\s*Object\\.freeze\\(\\[[\\s\\S]*?'${retiredTable}'[\\s\\S]*?\\]\\);`, 'i').test(adminDataSource),
  }, {
    migrationIsRequired: true,
    requiredSchemaVersion: true,
    migrationDropsRetiredTable: true,
    fullInitializationDoesNotCreateOrSeedRetiredTable: true,
    updateMonitorDoesNotConfigureRetiredTable: true,
    adminPreservedTablesDoNotContainRetiredTable: true,
  });
});

test('rejects a manifest whose phases regress', () => {
  assert.throws(
    () => parseMigrationManifest(`
      20260715_runtime_schema|scripts/runtime.sql|runtime.sql|runtime|required
      20260714_database_integrity|scripts/integrity.sql|integrity.sql|integrity|required
    `),
    /phase order regressed/,
  );
});

test('local empty-volume initialization records every required schema phase', () => {
  assert.match(fullInitSource, /20260714_database_integrity/);
  assert.match(fullInitSource, /20260715_runtime_schema/);
  assert.match(fullInitSource, /20260717_revenue_reporting_cutoff/);
  assert.match(fullInitSource, /20260721_revenue_fact_attribution/);
  assert.match(localComposeSource, /20260717_operating_maintenance_health\.sql:\/docker-entrypoint-initdb\.d\/80_/);
  assert.match(localComposeSource, /20260717_revenue_reporting_cutoff\.sql:\/docker-entrypoint-initdb\.d\/81_/);
  assert.match(localComposeSource, /create_presale_trial_tables\.sql:\/docker-entrypoint-initdb\.d\/90_/);
  assert.match(localComposeSource, /migrate_presale_trial_customer_fields\.sql:\/docker-entrypoint-initdb\.d\/91_/);
  assert.match(fullInitSource, /20260717_account_system/);
  assert.match(fullInitSource, /20260721_user_staff_identity/);
  assert.match(fullInitSource, /20260717_customer_name_matching/);
  assert.match(fullInitSource, /20260721_customer_master_identity/);
  assert.match(fullInitSource, /20260720_daily_data_correction/);
  assert.match(fullInitSource, /20260721_drop_dead_tables/);
  assert.match(fullInitSource, /20260721_drop_legacy_compute_tables/);
  assert.match(fullInitSource, /20260721_data_maintenance_integrity/);
  assert.match(fullInitSource, /20260722_drop_compute_target_table/);
  assert.doesNotMatch(fullInitSource, /CREATE TABLE `fact_sales_member_monthly`/);
  assert.match(fullInitSource, /DELETE FROM `biz_target_monthly`\s+WHERE `staff_id` IS NOT NULL;[\s\S]*20260717_remove_staff_targets/);
  assert.match(fullInitSource, /`delivery_target_id` bigint NOT NULL AUTO_INCREMENT/);
  assert.match(fullInitSource, /UNIQUE KEY `uq_delivery_target_month_engineer` \(`year_month`,`engineer_id`\)/);
  assert.match(fullInitSource, /CREATE TABLE IF NOT EXISTS `dim_customer`/);
  assert.match(fullInitSource, /`normalized_name` varchar\(255\) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL/);
  assert.match(fullInitSource, /UNIQUE KEY `uq_dim_customer_alias_normalized_name` \(`normalized_name`\)/);
  assert.match(fullInitSource, /CREATE TABLE IF NOT EXISTS `fact_revenue_order`[\s\S]*`customer_id` bigint DEFAULT NULL/);
  assert.match(fullInitSource, /CREATE TABLE IF NOT EXISTS `fact_customer_refund`[\s\S]*`customer_id` bigint DEFAULT NULL/);
  assert.match(fullInitSource, /CREATE TABLE IF NOT EXISTS `fact_presale_trial`[\s\S]*`customer_id` bigint DEFAULT NULL/);
  assert.match(fullInitSource, /CREATE TABLE IF NOT EXISTS `dim_user`[\s\S]*`staff_id` bigint DEFAULT NULL/);
  assert.match(fullInitSource, /UNIQUE KEY `uq_dim_user_staff_id` \(`staff_id`\)/);
  assert.match(fullInitSource, /COALESCE\(\s*`channel_department`\.`department_id`,\s*`channel_department_alias`\.`department_id`,\s*`staff`\.`department_id`\s*\) AS `department_id`/);
  assert.match(fullInitSource, /uq_fact_revenue_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_revenue_order_order_no/);
  assert.match(fullInitSource, /uq_fact_opening_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_version_sales_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_renewal_daily_business_key/);
  assert.match(fullInitSource, /idx_daily_change_item_pending/);
  assert.match(fullInitSource, /FROM `fact_revenue_order`[\s\S]*`import_batch_id` IS NOT NULL/);
});
