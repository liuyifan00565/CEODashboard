import assert from 'node:assert/strict';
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
    ],
  );
});

test('uses the shared dependency order and includes both presale migrations', () => {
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
      'compute:20260716_compute_usage_daily_upsert_key',
      'compute:20260716_compute_customer_snapshot_level_key',
      'presale:20260716_presale_trial_lifecycle',
      'presale:20260717_presale_trial_customer_fields',
    ],
  );
});
