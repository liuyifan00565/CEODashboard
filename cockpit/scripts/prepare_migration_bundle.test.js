import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { MIGRATION_MANIFEST } from '../server/migrationManifest.js';
import {
  BUNDLE_MANIFEST_FILE,
  prepareMigrationBundle,
  renderBundleManifest,
} from './prepare_migration_bundle.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('generates the exact ordered package migration list including runtime and presale', async (context) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ceodashboard-migrations-'));
  context.after(() => fs.rm(tempRoot, { recursive: true, force: true }));

  const files = await prepareMigrationBundle(tempRoot, { repositoryRoot });
  assert.deepEqual(files, MIGRATION_MANIFEST.map((migration) => migration.packageFile));
  assert.deepEqual(
    (await fs.readdir(tempRoot)).sort(),
    [...files, BUNDLE_MANIFEST_FILE].sort(),
  );
  assert.equal(
    await fs.readFile(path.join(tempRoot, BUNDLE_MANIFEST_FILE), 'utf8'),
    renderBundleManifest(),
  );
  assert.ok(files.includes('20260715_runtime_schema.sql'));
  assert.ok(files.includes('20260717_operating_maintenance_health.sql'));
  assert.ok(files.includes('20260717_revenue_reporting_cutoff.sql'));
  assert.ok(files.includes('20260716_presale_trial_tables.sql'));
  assert.ok(files.includes('20260717_presale_trial_customer_fields.sql'));
});

test('package runner bootstraps the migration ledger before reading the ordered manifest', async () => {
  const source = await fs.readFile(path.join(repositoryRoot, 'scripts/package_aliyun_amd64.sh'), 'utf8');
  const ensureMigrationTable = source.match(/ensure_migration_table\(\) \{([\s\S]*?)\n\}/)?.[1] || '';
  const runMigrations = source.match(/run_migrations\(\) \{([\s\S]*?)\n\}/)?.[1] || '';

  assert.match(source, /prepare_migration_bundle\.mjs/);
  assert.match(ensureMigrationTable, /CREATE TABLE IF NOT EXISTS schema_migrations/);
  assert.match(runMigrations, /manifest\.tsv/);
  assert.ok(runMigrations.indexOf('ensure_migration_table') < runMigrations.indexOf('while IFS='));
  assert.doesNotMatch(runMigrations, /integrity_migration/);
});
