import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  REFERENCE_TABLES,
  SEED_FILE_PATTERN,
  findSeedDataViolations,
} from './check_seed_business_data.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('flags a Postgres COPY block that carries customer rows', () => {
  const sql = [
    'COPY public.dim_customer (customer_id, customer_code, canonical_name) FROM stdin;',
    '1\tjune-customer-00f751\t郑州草本臣供应链管理有限公司',
    '2\tjune-customer-11a882\t广州芳沐化妆品有限公司',
    '\\.',
    '',
  ].join('\n');

  assert.deepEqual(findSeedDataViolations(sql), [
    { table: 'dim_customer', rows: 2, format: 'COPY' },
  ]);
});

test('allows reference tables and empty business tables', () => {
  const sql = [
    'COPY public.dim_product_version (version_id, version_name) FROM stdin;',
    '1\t启航版',
    '\\.',
    '',
    'COPY public.dim_customer (customer_id, canonical_name) FROM stdin;',
    '\\.',
    '',
  ].join('\n');

  assert.deepEqual(findSeedDataViolations(sql), []);
});

test('flags phone-bearing snapshots and credential tables together, worst first', () => {
  const sql = [
    'COPY public.dim_user (user_id, username, password_hash) FROM stdin;',
    '1\tadmin\tca6e0bc',
    '\\.',
    '',
    'COPY public.fact_compute_customer_snapshot (id, snapshot_date, phone) FROM stdin;',
    '1\t2026-07-01\t13800000001',
    '2\t2026-07-01\t13800000002',
    '3\t2026-07-01\t13800000003',
    '\\.',
    '',
  ].join('\n');

  assert.deepEqual(findSeedDataViolations(sql), [
    { table: 'fact_compute_customer_snapshot', rows: 3, format: 'COPY' },
    { table: 'dim_user', rows: 1, format: 'COPY' },
  ]);
});

test('counts MySQL INSERT tuples without being fooled by parentheses inside strings', () => {
  const sql = "INSERT INTO `dim_staff` VALUES (2001,'王丽英(华南)',1002),(2002,'李思雨',1002);";

  assert.deepEqual(findSeedDataViolations(sql), [
    { table: 'dim_staff', rows: 2, format: 'INSERT' },
  ]);
});

test('ignores INSERT statements for reference tables', () => {
  const sql = "INSERT INTO `schema_migrations` VALUES ('20260722','pg baseline'),('20260723','crm');";

  assert.deepEqual(findSeedDataViolations(sql), []);
});

test('matches the tracked seed paths and nothing else', () => {
  assert.ok(SEED_FILE_PATTERN.test('docker/db-init-pg/ceo_dashboard_full.sql'));
  assert.ok(SEED_FILE_PATTERN.test('docker/db-init/ceo_dashboard_full.sql'));
  assert.ok(!SEED_FILE_PATTERN.test('scripts/migrations/20260722_pg.sql'));
  assert.ok(!SEED_FILE_PATTERN.test('scripts/postgres/baseline.sql'));
});

test('the committed Postgres seed stays free of business data', async () => {
  const seed = path.join(repositoryRoot, 'docker/db-init-pg/ceo_dashboard_full.sql');
  const sql = await fs.readFile(seed, 'utf8');

  assert.deepEqual(findSeedDataViolations(sql), []);
});

test('reference allowlist carries no table that can hold customers, money or credentials', () => {
  for (const table of REFERENCE_TABLES) {
    assert.ok(
      !/^fact_|customer|user|session|staff|revenue|target|audit/.test(table),
      `${table} 不应出现在参考表白名单里`,
    );
  }
});
