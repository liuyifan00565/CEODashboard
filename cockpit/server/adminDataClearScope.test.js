import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeAdminDataClearScope } from '../src/lib/adminDataClearSchema.js';
import {
  deleteAdminDataClearScope,
  previewAdminDataClearScope,
} from './adminDataClearScope.js';

function mockScopeConnection() {
  return {
    calls: [],
    async execute(sql, params = []) {
      this.calls.push({ sql, params });
      if (sql.startsWith('SELECT COUNT(*)')) return [[{ row_count: 1 }]];
      return [{ affectedRows: 1 }];
    },
  };
}

function tableFromSql(sql) {
  return /(?:FROM|DELETE FROM) `([^`]+)`/.exec(sql)?.[1] || '';
}

function deleteTables(connection) {
  return connection.calls
    .filter((call) => call.sql.startsWith('DELETE FROM'))
    .map((call) => tableFromSql(call.sql));
}

function assertCall(connection, table, predicate, params) {
  const call = connection.calls.find((entry) => tableFromSql(entry.sql) === table);
  assert.ok(call, `missing query for ${table}`);
  assert.match(call.sql, new RegExp(predicate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.deepEqual(call.params, params);
}

test('preview uses inclusive daily and whole-month predicates without compute tables', async () => {
  const connection = mockScopeConnection();
  const result = await previewAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-06-28', endDate: '2026-07-03',
    groupKeys: ['revenue', 'target'],
  }));
  assertCall(connection, 'fact_revenue_daily', '`stat_date` >= ? AND `stat_date` < ?', ['2026-06-28', '2026-07-04']);
  assertCall(connection, 'fact_revenue_channel_monthly', '`year_month` >= ? AND `year_month` <= ?', ['2026-06', '2026-07']);
  assertCall(connection, 'biz_target_monthly', '`year_month` >= ? AND `year_month` <= ?', ['2026-06', '2026-07']);
  assert.deepEqual(result.scope, {
    startDate: '2026-06-28', endDate: '2026-07-03', groupKeys: ['revenue', 'target'],
  });
  assert.deepEqual(result.months, ['2026-06', '2026-07']);
  assert.deepEqual(result.groups, [{ key: 'revenue', rows: 5 }, { key: 'target', rows: 2 }]);
  assert.equal(result.cleared.length, 7);
  assert.equal(result.totalRows, 7);
  assert.equal(JSON.stringify(connection.calls).includes('biz_compute_target_monthly'), false);
});

test('opening scope always excludes the protected external compute slice', async () => {
  const connection = mockScopeConnection();
  await deleteAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['opening'],
  }));
  assertCall(
    connection,
    'fact_opening_account_daily',
    '(`opening_metric_type` IS NULL OR `opening_metric_type` <> ?)',
    ['2026-07-01', '2026-07-16', 'external_compute_new_customer'],
  );
});

test('presale preview and delete include children before the selected trial roots', async () => {
  const connection = mockScopeConnection();
  const scope = normalizeAdminDataClearScope({
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['presaleTrial'],
  });
  await deleteAdminDataClearScope(connection, scope);
  const tables = deleteTables(connection);
  assert.deepEqual(tables, [
    'fact_presale_trial_extension', 'fact_presale_trial_assignment',
    'fact_presale_trial_behavior', 'fact_presale_trial',
  ]);
  assert.match(connection.calls[0].sql, /trial_start_date/);
});

test('only selected fixed groups are queried and preserved tables never appear', async () => {
  const connection = mockScopeConnection();
  await deleteAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-07-01', endDate: '2026-07-31', groupKeys: ['cost'],
  }));
  assert.deepEqual(deleteTables(connection), ['biz_channel_cost_monthly', 'biz_labor_cost_monthly']);
  assert.equal(JSON.stringify(connection.calls).includes('dim_user'), false);
  assert.equal(JSON.stringify(connection.calls).includes('dim_staff'), false);
  assert.equal(JSON.stringify(connection.calls).includes('fact_ai_interaction'), false);
});

test('every allowed clear group excludes external compute facts and targets', async () => {
  const connection = mockScopeConnection();
  await deleteAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-07-01',
    endDate: '2026-07-31',
    groupKeys: ['revenue', 'target', 'cost', 'opening', 'versionSales', 'renewal', 'delivery', 'presaleTrial'],
  }));
  const sql = JSON.stringify(connection.calls);
  assert.equal(sql.includes('fact_compute_'), false);
  assert.equal(sql.includes('biz_compute_target_monthly'), false);
  assert.equal(sql.includes('`opening_metric_type` = ?'), false);
  assert.match(sql, /external_compute_new_customer/);
});
