import { createDbConnection, queryRows } from './db.js';
import { REQUIRED_SCHEMA_VERSIONS } from './migrationManifest.js';

export { REQUIRED_SCHEMA_VERSIONS };

const RECOVERY_GUIDANCE = '源码/开发环境执行 npm run db:migrate；阿里云生产环境在交付包目录执行 bash update.sh /opt/ceodashboard';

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
    throw new Error(`数据库迁移台账不可用；${RECOVERY_GUIDANCE}：${err.message}`);
  }

  const applied = new Set(rows.map((row) => row.version));
  const missing = REQUIRED_SCHEMA_VERSIONS.filter((version) => !applied.has(version));
  if (missing.length) {
    throw new Error(`数据库结构版本落后；${RECOVERY_GUIDANCE}；缺少：${missing.join(', ')}`);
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
