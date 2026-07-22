import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { OWNERSHIP_BACKFILL_SQL, OWNERSHIP_LEVELS, backfillRevenueOrderOwnership } from './revenueOwnership.js';

test('归属分级枚举覆盖 个人/部门公共/公司公共/待归属 四类', () => {
  assert.deepEqual(OWNERSHIP_LEVELS, ['personal', 'dept_public', 'company_public', 'pending']);
});

test('回填只处理未标注行，不覆盖人工标注', () => {
  assert.match(OWNERSHIP_BACKFILL_SQL, /WHERE o\.ownership_level IS NULL/);
});

test('回填推导优先级与统一回款视图一致：事实渠道 → 渠道别名 → 人员部门', () => {
  // Postgres 用 UPDATE ... FROM (子查询) 保留 LEFT JOIN 语义，推导优先级仍逐字断言。
  assert.match(OWNERSHIP_BACKFILL_SQL, /COALESCE\(\s*channel_department\.department_id,\s*channel_department_alias\.department_id,\s*staff\.department_id\s*\) AS department_id/);
  assert.match(OWNERSHIP_BACKFILL_SQL, /SET department_id = src\.department_id/);
  assert.match(OWNERSHIP_BACKFILL_SQL, /CASE COALESCE\(channel_row\.channel_key, staff_channel\.channel_key\)/);
  assert.match(OWNERSHIP_BACKFILL_SQL, /WHEN 'online' THEN 'online-sales'/);
  assert.match(OWNERSHIP_BACKFILL_SQL, /WHEN 'south' THEN 'south-region'/);
  // 推不出部门 → pending；有人 → personal；只有部门 → dept_public。
  assert.match(OWNERSHIP_BACKFILL_SQL, /IS NULL THEN 'pending'[\s\S]*?WHEN o\.staff_id IS NOT NULL THEN 'personal'[\s\S]*?ELSE 'dept_public'/);
});

test('回填 SQL 与 20260721_revenue_ownership 迁移的存量回填保持同一映射', () => {
  const migration = readFileSync(new URL('../../scripts/migrations/20260721_revenue_ownership.sql', import.meta.url), 'utf8');
  // 两份 SQL 的渠道→部门映射与归属分级判定必须逐字对应，防止运行时与迁移漂移。
  for (const fragment of [
    "WHEN 'online' THEN 'online-sales'",
    "WHEN 'south' THEN 'south-sales'",
    "WHEN 'east' THEN 'east-sales'",
    "WHEN 'agent' THEN 'agent-sales'",
    "WHEN 'south' THEN 'south-region'",
    "WHEN 'east' THEN 'east-region'",
    "THEN 'pending'",
    "WHEN o.staff_id IS NOT NULL THEN 'personal'",
    "ELSE 'dept_public'",
  ]) {
    assert.ok(OWNERSHIP_BACKFILL_SQL.includes(fragment), `runtime SQL 缺少片段: ${fragment}`);
    assert.ok(migration.includes(fragment), `迁移 SQL 缺少片段: ${fragment}`);
  }
});

test('backfillRevenueOrderOwnership 执行回填并返回影响行数', async () => {
  const executed = [];
  const connection = {
    execute: async (sql) => {
      executed.push(sql);
      return [{ affectedRows: 7 }];
    },
  };
  const affected = await backfillRevenueOrderOwnership(connection);
  assert.equal(affected, 7);
  assert.equal(executed.length, 1);
  assert.match(executed[0], /UPDATE fact_revenue_order o/);
});
