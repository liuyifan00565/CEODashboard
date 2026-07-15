/*
 更新时间: 2026-07-15 12:08:00 CST
 更新内容: 回归覆盖登录权限角色表 dim_role 的幂等建表与默认角色初始化。
*/
import assert from 'node:assert/strict';
import test from 'node:test';

import { ensureAuthSchema } from './authSchema.js';

test('ensureAuthSchema creates a role table and seeds admin and lyf permissions', async () => {
  const statements = [];
  const connection = {
    async execute(sql, params = []) {
      const normalized = String(sql).trim();
      if (/INFORMATION_SCHEMA\.TABLES/i.test(normalized)) return [[]];
      statements.push({ sql: normalized, params });
      return [[]];
    },
  };

  await ensureAuthSchema(connection);

  assert(statements.some((entry) => /CREATE TABLE dim_role/i.test(entry.sql)));
  assert(statements.some((entry) => /can_access_maintenance TINYINT\(1\) NOT NULL DEFAULT 1/i.test(entry.sql)));
  assert(statements.some((entry) => /INSERT INTO dim_role/i.test(entry.sql) && entry.params.includes('admin') && entry.params.includes(1)));
  assert(statements.some((entry) => /INSERT INTO dim_role/i.test(entry.sql) && entry.params.includes('lyf') && entry.params.includes(0)));
});
