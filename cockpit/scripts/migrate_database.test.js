/*
 Update time: 2026-07-15 16:05 CST
 Update content: Added delimiter parsing coverage for ordinary statements and stored-procedure migrations.
*/
import assert from 'node:assert/strict';
import test from 'node:test';

import { splitSqlStatements } from './migrate_database.mjs';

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
