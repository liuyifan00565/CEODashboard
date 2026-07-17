import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDbConnection, queryRows } from '../server/db.js';
import { loadLocalEnv } from '../server/env.js';

const cockpitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(cockpitRoot, '..');

export const MIGRATIONS = Object.freeze([
  { version: '20260709_compute_token_usage', file: 'scripts/create_compute_token_usage_tables.sql' },
  { version: '20260713_cost_components', file: 'scripts/migrate_cost_components.sql' },
  { version: '20260714_self_operated_revenue', file: 'scripts/create_self_operated_revenue_tables.sql' },
  { version: '20260714_revenue_monthly', file: 'scripts/create_revenue_monthly_tables.sql' },
  { version: '20260714_database_integrity', file: 'scripts/migrate_database_integrity.sql' },
  { version: '20260715_runtime_schema', file: 'scripts/migrations/20260715_runtime_schema.sql' },
  { version: '20260716_compute_usage_daily_upsert_key', file: 'scripts/migrations/20260716_compute_usage_daily_upsert_key.sql' },
  { version: '20260716_compute_customer_snapshot_level_key', file: 'scripts/migrations/20260716_compute_customer_snapshot_level_key.sql' },
  { version: '20260716_presale_trial_lifecycle', file: 'scripts/create_presale_trial_tables.sql' },
  { version: '20260717_presale_trial_customer_fields', file: 'scripts/migrate_presale_trial_customer_fields.sql' },
  { version: '20260717_account_system', file: 'scripts/migrations/20260717_account_system.sql' },
]);

const MIGRATION_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) NOT NULL COMMENT '迁移版本；发布后不可复用',
    description VARCHAR(255) NOT NULL COMMENT '迁移说明',
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '应用时间',
    PRIMARY KEY (version)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='数据库迁移台账；记录已应用的结构版本'
`;

export function splitSqlStatements(source) {
  const statements = [];
  let delimiter = ';';
  let buffer = '';

  for (const line of source.split(/\r?\n/)) {
    const directive = line.trim().match(/^DELIMITER\s+(.+)$/i);
    if (directive) {
      delimiter = directive[1];
      continue;
    }

    buffer += `${line}\n`;
    const trimmed = buffer.trimEnd();
    if (!trimmed.endsWith(delimiter)) continue;

    const statement = trimmed.slice(0, -delimiter.length).trim();
    if (statement) statements.push(statement);
    buffer = '';
  }

  if (buffer.trim()) statements.push(buffer.trim());
  return statements;
}

export async function runMigrations(connection, migrations = MIGRATIONS) {
  await connection.query(MIGRATION_TABLE_SQL);
  const appliedRows = await queryRows(connection, 'SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((row) => row.version));
  const completed = [];

  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    const source = await fs.readFile(path.join(repositoryRoot, migration.file), 'utf8');
    for (const statement of splitSqlStatements(source)) {
      await connection.query(statement);
    }
    await connection.execute(
      `INSERT INTO schema_migrations (version, description)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE description = VALUES(description)`,
      [migration.version, path.basename(migration.file)],
    );
    completed.push(migration.version);
  }
  return completed;
}

async function main() {
  loadLocalEnv(cockpitRoot);
  const connection = await createDbConnection();
  try {
    const completed = await runMigrations(connection);
    console.log(completed.length ? `Applied migrations: ${completed.join(', ')}` : 'Database schema is current.');
  } finally {
    await connection.end();
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().catch((err) => {
    console.error(`Database migration failed: ${err.message}`);
    process.exitCode = 1;
  });
}
