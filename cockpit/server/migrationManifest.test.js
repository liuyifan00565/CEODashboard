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

test('keeps migrations in explicit dependency phase order and every source file exists', () => {
  const phaseRanks = new Map(MIGRATION_PHASES.map((phase, index) => [phase, index]));
  const ranks = MIGRATION_MANIFEST.map((migration) => phaseRanks.get(migration.phase));

  assert.deepEqual(ranks, [...ranks].sort((left, right) => left - right));
  for (const migration of MIGRATION_MANIFEST) {
    assert.equal(existsSync(path.join(repositoryRoot, migration.sourceFile)), true, migration.sourceFile);
  }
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
});
