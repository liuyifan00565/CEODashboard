import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDbConnection, isPostgres, queryRows } from '../server/db.js';
import { loadLocalEnv } from '../server/env.js';
import { MIGRATION_MANIFEST } from '../server/migrationManifest.js';

const cockpitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(cockpitRoot, '..');

export const MIGRATIONS = Object.freeze(MIGRATION_MANIFEST.map((migration) => Object.freeze({
  version: migration.version,
  file: migration.sourceFile,
  packageFile: migration.packageFile,
  phase: migration.phase,
  required: migration.required,
})));

const MIGRATION_TABLE_SQL_MYSQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) NOT NULL COMMENT '迁移版本；发布后不可复用',
    description VARCHAR(255) NOT NULL COMMENT '迁移说明',
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '应用时间',
    PRIMARY KEY (version)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='数据库迁移台账；记录已应用的结构版本'
`;

const MIGRATION_TABLE_SQL_PG = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) NOT NULL,
    description VARCHAR(255) NOT NULL,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (version)
  )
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
  const postgres = isPostgres();
  await connection.query(postgres ? MIGRATION_TABLE_SQL_PG : MIGRATION_TABLE_SQL_MYSQL);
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
      postgres
        ? `INSERT INTO schema_migrations (version, description)
           VALUES (?, ?)
           ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description`
        : `INSERT INTO schema_migrations (version, description)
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
