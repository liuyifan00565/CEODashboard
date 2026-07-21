import { readFileSync } from 'node:fs';

export const MIGRATION_PHASES = Object.freeze(['base', 'integrity', 'runtime', 'maintenance', 'compute', 'presale', 'account', 'customer', 'daily', 'cleanup']);

const VERSION_PATTERN = /^\d{8}_[a-z0-9_]+$/;
const SOURCE_FILE_PATTERN = /^scripts\/[A-Za-z0-9_./-]+\.sql$/;
const PACKAGE_FILE_PATTERN = /^[A-Za-z0-9_.-]+\.sql$/;

export function parseMigrationManifest(source) {
  const phaseRanks = new Map(MIGRATION_PHASES.map((phase, index) => [phase, index]));
  const versions = new Set();
  const packageFiles = new Set();
  const entries = [];
  let previousPhaseRank = -1;

  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const fields = line.split('|').map((value) => value.trim());
    if (fields.length !== 5) {
      throw new Error(`Invalid migration manifest row ${index + 1}: expected 5 fields`);
    }

    const [version, sourceFile, packageFile, phase, requirement] = fields;
    if (!VERSION_PATTERN.test(version)) throw new Error(`Invalid migration version: ${version}`);
    if (!SOURCE_FILE_PATTERN.test(sourceFile)) throw new Error(`Invalid migration source file: ${sourceFile}`);
    if (!PACKAGE_FILE_PATTERN.test(packageFile)) throw new Error(`Invalid migration package file: ${packageFile}`);
    if (!phaseRanks.has(phase)) throw new Error(`Invalid migration phase: ${phase}`);
    if (!['required', 'optional'].includes(requirement)) {
      throw new Error(`Invalid migration requirement for ${version}: ${requirement}`);
    }
    if (versions.has(version)) throw new Error(`Duplicate migration version: ${version}`);
    if (packageFiles.has(packageFile)) throw new Error(`Duplicate migration package file: ${packageFile}`);

    const phaseRank = phaseRanks.get(phase);
    if (phaseRank < previousPhaseRank) {
      throw new Error(`Migration phase order regressed at ${version}: ${phase}`);
    }

    versions.add(version);
    packageFiles.add(packageFile);
    previousPhaseRank = phaseRank;
    entries.push(Object.freeze({
      version,
      sourceFile,
      packageFile,
      phase,
      required: requirement === 'required',
    }));
  }

  if (!entries.length) throw new Error('Migration manifest is empty');
  return entries;
}

const manifestSource = readFileSync(new URL('./migration-manifest.tsv', import.meta.url), 'utf8');

export const MIGRATION_MANIFEST = Object.freeze(parseMigrationManifest(manifestSource));
export const REQUIRED_SCHEMA_VERSIONS = Object.freeze(
  MIGRATION_MANIFEST.filter((migration) => migration.required).map((migration) => migration.version),
);
