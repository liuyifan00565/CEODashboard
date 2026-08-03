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
const fullInitSource = readFileSync(path.join(repositoryRoot, 'docker/db-init-pg/ceo_dashboard_full.sql'), 'utf8');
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
    '20260729_revenue_structure_unallocated',
    '20260716_compute_usage_daily_upsert_key',
    '20260716_compute_customer_snapshot_level_key',
    '20260728_platform_account',
    '20260728_platform_account_refresh',
    '20260731_compute_health_daily',
    '20260716_presale_trial_lifecycle',
    '20260717_presale_trial_customer_fields',
    '20260717_account_system',
    '20260721_user_staff_identity',
    '20260722_ceo_role',
    '20260722_ceo_admin_parity',
    '20260724_super_admin_totp',
    '20260727_totp_purge_pending_devices',
    '20260717_customer_name_matching',
    '20260721_customer_master_identity',
    '20260723_compute_customer_identity',
    '20260723_crm_fxiaoke_sync',
    '20260724_crm_manual_sync_progress',
    '20260728_current_customer_snapshot',
    '20260728_sales_roster_channels',
    '20260731_presale_conversion_identity_channels',
    '20260803_crm_authoritative_dashboard_source',
    '20260720_daily_data_correction',
    '20260721_drop_dead_tables',
    '20260721_drop_legacy_compute_tables',
    '20260721_data_maintenance_integrity',
    '20260722_drop_compute_target_table',
    '20260728_drop_superseded_compute_tables',
    '20260728_usage_daily_include_components',
    '20260728_reconcile_account_level_history',
    '20260729_compute_points_unit',
    '20260729_retire_upstream_dropped_fields',
    '20260730_account_page_access',
    '20260730_custom_role',
    '20260731_drop_trial_extension',
    '20260731_drop_ai_user_profile',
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
  // Postgres 初始化改为单份 pg_dump 全量种子：结构与 schema_migrations 台账一并落库，
  // 不再逐个挂载增量迁移文件。断言口径同步为「种子自身覆盖全部必需阶段」。
  for (const version of REQUIRED_SCHEMA_VERSIONS) {
    assert.ok(fullInitSource.includes(version), `种子缺少必需迁移阶段: ${version}`);
  }
  assert.match(localComposeSource, /db-init-pg\/ceo_dashboard_full\.sql:\/docker-entrypoint-initdb\.d\//);

  // 客户主数据身份链路
  assert.match(fullInitSource, /CREATE TABLE public\.dim_customer/);
  assert.match(fullInitSource, /CREATE TABLE public\.dim_customer_alias/);
  assert.match(fullInitSource, /uq_dim_customer_alias_normalized_name/);
  for (const table of ['fact_revenue_order', 'fact_customer_refund', 'fact_presale_trial']) {
    assert.match(fullInitSource, new RegExp(`CREATE TABLE public\\.${table}[\\s\\S]*?customer_id bigint`));
  }
  // 账号可见页面（替代已下线的账号-人员绑定）
  assert.match(fullInitSource, /CREATE TABLE public\.dim_user[\s\S]*?visible_pages text/);
  assert.doesNotMatch(fullInitSource, /uq_dim_user_staff_id/);
  // 日级事实业务键唯一索引（Postgres 下为表名前缀的表达式唯一索引）
  assert.match(fullInitSource, /fact_revenue_daily_uq_fact_revenue_daily_business_key/);
  assert.match(fullInitSource, /fact_opening_account_daily_uq_fact_opening_daily_business_key/);
  assert.match(fullInitSource, /fact_renewal_daily_uq_fact_renewal_daily_business_key/);
  assert.match(fullInitSource, /fact_version_sales_daily_uq_business_key/);
  assert.match(fullInitSource, /idx_daily_change_item_pending/);
  // 归属推导优先级（视图内）：事实渠道 → 渠道别名 → 人员部门
  // pg_dump 会重排 COALESCE 的括号，这里只锁定推导优先级的先后顺序。
  assert.match(fullInitSource, /channel_department\.department_id[\s\S]{0,120}channel_department_alias\.department_id[\s\S]{0,120}staff\.department_id/);
});

test('sales roster migration and full seed keep the exact-name channel mapping together', () => {
  const migration = MIGRATION_MANIFEST.find((entry) => entry.version === '20260728_sales_roster_channels');
  assert.ok(migration, 'sales roster migration should be registered');
  assert.equal(migration.phase, 'customer');
  assert.equal(migration.required, true);

  const migrationSource = readFileSync(path.join(repositoryRoot, migration.sourceFile), 'utf8');
  const rosterRows = migrationSource.match(/\('[^']+', '(?:online|agent|south|east)'\)/g) ?? [];
  assert.equal(rosterRows.length, 71);
  assert.match(migrationSource, /\('刘炳钦', 'online'\)/);
  assert.match(migrationSource, /\('南棠', 'agent'\)/);
  assert.match(migrationSource, /\('ken志华', 'south'\)/);
  assert.match(migrationSource, /\('杨磊', 'east'\)/);
  assert.match(migrationSource, /销售花名册 2026-07-28/);

  assert.match(fullInitSource, /20260728_sales_roster_channels/);
  assert.match(fullInitSource, /\('刘炳钦', 'online'\)/);
  assert.match(fullInitSource, /\('南棠', 'agent'\)/);
  assert.match(fullInitSource, /销售花名册 2026-07-28/);
});

test('presale conversion repair keeps explicit customer aliases in a required migration', () => {
  const version = '20260731_presale_conversion_identity_channels';
  const migration = MIGRATION_MANIFEST.find((entry) => entry.version === version);
  assert.ok(migration, 'presale conversion repair migration should be registered');
  assert.equal(migration.phase, 'customer');
  assert.equal(migration.required, true);

  const migrationSource = readFileSync(path.join(repositoryRoot, migration.sourceFile), 'utf8');
  assert.match(migrationSource, /广水乐尧纺织有限公司-主账号/);
  assert.match(migrationSource, /杭州市第一人民医院&福客/);
  assert.match(migrationSource, /UPDATE dim_platform_account AS account/);
  assert.match(fullInitSource, new RegExp(version));
});

test('full PostgreSQL seed keeps one newline convention so COPY blocks remain importable', () => {
  const crlfCount = fullInitSource.match(/\r\n/g)?.length ?? 0;
  const bareLfCount = fullInitSource.match(/(?<!\r)\n/g)?.length ?? 0;

  assert.ok(
    crlfCount === 0 || bareLfCount === 0,
    `seed mixes ${crlfCount} CRLF and ${bareLfCount} LF line endings`,
  );
});
