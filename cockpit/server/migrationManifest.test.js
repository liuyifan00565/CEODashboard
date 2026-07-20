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
    '20260716_compute_usage_daily_upsert_key',
    '20260716_compute_customer_snapshot_level_key',
    '20260716_presale_trial_lifecycle',
    '20260717_presale_trial_customer_fields',
    '20260717_account_system',
    '20260717_customer_name_matching',
    '20260720_daily_data_correction',
    '20260721_drop_dead_tables',
    '20260721_drop_legacy_compute_tables',
  ]);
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
  assert.match(localComposeSource, /20260717_operating_maintenance_health\.sql:\/docker-entrypoint-initdb\.d\/80_/);
  assert.match(localComposeSource, /20260717_revenue_reporting_cutoff\.sql:\/docker-entrypoint-initdb\.d\/81_/);
  assert.match(localComposeSource, /create_presale_trial_tables\.sql:\/docker-entrypoint-initdb\.d\/90_/);
  assert.match(localComposeSource, /migrate_presale_trial_customer_fields\.sql:\/docker-entrypoint-initdb\.d\/91_/);
  assert.match(fullInitSource, /20260717_account_system/);
  assert.match(fullInitSource, /20260717_customer_name_matching/);
  assert.match(fullInitSource, /20260720_daily_data_correction/);
  assert.match(fullInitSource, /20260721_drop_dead_tables/);
  assert.match(fullInitSource, /20260721_drop_legacy_compute_tables/);
  assert.match(fullInitSource, /uq_fact_revenue_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_revenue_order_order_no/);
  assert.match(fullInitSource, /uq_fact_opening_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_version_sales_daily_business_key/);
  assert.match(fullInitSource, /uq_fact_renewal_daily_business_key/);
  assert.match(fullInitSource, /idx_daily_change_item_pending/);
  assert.match(fullInitSource, /FROM `fact_revenue_order`[\s\S]*`import_batch_id` IS NOT NULL/);
});
