/*
 * 更新时间: 2026-07-29
 * 更新内容: 校验公司月度回款视图不再按比例摊回渠道，结构行与无渠道退款进入未归属桶。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMigrationManifest } from './migrationManifest.js';

const MIGRATION_VERSION = '20260729_revenue_structure_unallocated';
const migration = readFileSync(
  new URL(`../../scripts/migrations/${MIGRATION_VERSION}.sql`, import.meta.url),
  'utf8',
);
const baseline = readFileSync(new URL('../../scripts/postgres/baseline.sql', import.meta.url), 'utf8');
const manifest = readFileSync(new URL('./migration-manifest.tsv', import.meta.url), 'utf8');

function allocatedViewBody(source) {
  const match = source.match(/CREATE(?: OR REPLACE)? VIEW v_revenue_company_monthly_allocated AS([\s\S]*?);\s*$/m);
  assert.ok(match, 'missing v_revenue_company_monthly_allocated');
  return match[1].replace(/\s+/g, ' ').trim();
}

test('migration drops proportional allocation and routes the remainder to an unassigned bucket', () => {
  const view = allocatedViewBody(migration);

  // 旧视图用 total × 渠道占比 把整月总额放大摊回渠道，这正是把结构金额混进渠道的原因。
  assert.doesNotMatch(view, /total_gross_amount_yuan \* /);
  assert.doesNotMatch(view, /total_refund_amount_yuan \* /);
  assert.doesNotMatch(view, /channel_rank|channel_count/);
  // 渠道行只保留自己的金额，差额进入 channel_id IS NULL 的未归属桶。
  assert.match(view, /NULL::bigint AS channel_id/);
  assert.match(view, /'未归属'::text AS source_name_raw/);
  assert.match(view, /total_row\.total_gross_amount_yuan - COALESCE\(channel_total\.gross_amount_yuan/);
  assert.match(view, /total_row\.total_refund_amount_yuan - COALESCE\(channel_total\.refund_amount_yuan/);
  // 全零的月份不产生空的未归属行。
  assert.match(view, /WHERE gross_amount_yuan <> 0::numeric OR refund_amount_yuan <> 0::numeric/);
});

test('baseline carries the same unallocated view so a fresh database matches a migrated one', () => {
  assert.equal(allocatedViewBody(baseline), allocatedViewBody(migration));
});

test('migration is registered in the manifest within the maintenance phase', () => {
  const entry = parseMigrationManifest(manifest).find((row) => row.version === MIGRATION_VERSION);
  assert.ok(entry, `${MIGRATION_VERSION} missing from migration manifest`);
  assert.equal(entry.phase, 'maintenance');
  assert.equal(entry.required, true);
  assert.equal(entry.sourceFile, `scripts/migrations/${MIGRATION_VERSION}.sql`);
});

test('migration records itself in schema_migrations with postgres upsert syntax', () => {
  assert.match(migration, /INSERT INTO schema_migrations \(version, description\)/);
  assert.match(migration, /ON CONFLICT \(version\) DO UPDATE SET description = EXCLUDED\.description;/);
  // 迁移执行器按分号切分语句，DO $$ 块会被切坏；只检查语句本身，不检查注释。
  const statements = migration.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(statements, /DO \$\$/);
});
