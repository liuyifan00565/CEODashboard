/*
 Update time: 2026-07-15 16:05 CST
 Update content: Added query-only database version verification for production and development startup.
*/
import { createDbConnection, queryRows } from './db.js';

export const REQUIRED_SCHEMA_VERSIONS = Object.freeze([
  '20260714_database_integrity',
  '20260715_runtime_schema',
]);

export async function assertRequiredSchemaVersions(connection) {
  let rows;
  try {
    rows = await queryRows(
      connection,
      `SELECT version
       FROM schema_migrations
       WHERE version IN (${REQUIRED_SCHEMA_VERSIONS.map(() => '?').join(', ')})`,
      REQUIRED_SCHEMA_VERSIONS,
    );
  } catch (err) {
    throw new Error(`数据库迁移台账不可用，请先执行 npm run db:migrate：${err.message}`);
  }

  const applied = new Set(rows.map((row) => row.version));
  const missing = REQUIRED_SCHEMA_VERSIONS.filter((version) => !applied.has(version));
  if (missing.length) {
    throw new Error(`数据库结构版本落后，请先执行 npm run db:migrate；缺少：${missing.join(', ')}`);
  }
}

export async function verifyDatabaseSchema() {
  const connection = await createDbConnection();
  try {
    await assertRequiredSchemaVersions(connection);
  } finally {
    await connection.end();
  }
}
