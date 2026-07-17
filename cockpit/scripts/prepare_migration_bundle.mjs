import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MIGRATION_MANIFEST } from '../server/migrationManifest.js';

const cockpitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultRepositoryRoot = path.resolve(cockpitRoot, '..');

export const BUNDLE_MANIFEST_FILE = 'manifest.tsv';

export function renderBundleManifest(migrations = MIGRATION_MANIFEST) {
  const rows = migrations.map((migration) => [
    migration.version,
    migration.packageFile,
    migration.phase,
    migration.required ? 'required' : 'optional',
  ].join('|'));
  return `# version|package_file|phase|required\n${rows.join('\n')}\n`;
}

export async function prepareMigrationBundle(targetDir, options = {}) {
  const repositoryRoot = options.repositoryRoot || defaultRepositoryRoot;
  const migrations = options.migrations || MIGRATION_MANIFEST;

  await fs.mkdir(targetDir, { recursive: true });
  await Promise.all(migrations.map((migration) => fs.copyFile(
    path.join(repositoryRoot, migration.sourceFile),
    path.join(targetDir, migration.packageFile),
  )));
  await fs.writeFile(path.join(targetDir, BUNDLE_MANIFEST_FILE), renderBundleManifest(migrations), 'utf8');
  return migrations.map((migration) => migration.packageFile);
}

async function main() {
  const targetDir = process.argv[2];
  if (!targetDir) throw new Error('Usage: node cockpit/scripts/prepare_migration_bundle.mjs TARGET_DIR');
  const files = await prepareMigrationBundle(path.resolve(targetDir));
  console.log(`Prepared ${files.length} ordered database migrations.`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().catch((err) => {
    console.error(`Migration bundle preparation failed: ${err.message}`);
    process.exitCode = 1;
  });
}
