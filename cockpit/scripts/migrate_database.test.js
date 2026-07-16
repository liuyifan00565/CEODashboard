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
