/*
 Update time: 2026-07-15 16:05 CST
 Update content: Added coverage for complete, missing, and unavailable migration-version checks.
*/
import assert from 'node:assert/strict';
import test from 'node:test';

import { assertRequiredSchemaVersions, REQUIRED_SCHEMA_VERSIONS } from './schemaVersion.js';

function connectionReturning(rows) {
  return {
    async execute(sql, params) {
      assert.match(sql, /FROM schema_migrations/);
      assert.deepEqual(params, REQUIRED_SCHEMA_VERSIONS);
      return [rows];
    },
  };
}

test('accepts a database with every required migration', async () => {
  const rows = REQUIRED_SCHEMA_VERSIONS.map((version) => ({ version }));
  await assert.doesNotReject(assertRequiredSchemaVersions(connectionReturning(rows)));
});

test('reports exactly which required migrations are missing', async () => {
  await assert.rejects(
    assertRequiredSchemaVersions(connectionReturning([{ version: REQUIRED_SCHEMA_VERSIONS[0] }])),
    new RegExp(REQUIRED_SCHEMA_VERSIONS[1]),
  );
});

test('turns a missing migration table into an actionable error', async () => {
  const connection = {
    async execute() {
      throw new Error("Table 'schema_migrations' doesn't exist");
    },
  };
  await assert.rejects(assertRequiredSchemaVersions(connection), /npm run db:migrate/);
});
