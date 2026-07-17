import assert from 'node:assert/strict';
import test from 'node:test';

import { buildUpdateMonitorSnapshot } from './maintenanceUpdateMonitor.js';

function makeConnection(responsesByTable = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, params = []) {
      const tableMatch = String(sql).match(/FROM\s+`?([a-zA-Z0-9_]+)`?/i);
      const table = tableMatch?.[1] || '';
      calls.push({ sql: String(sql), params, table });
      const response = responsesByTable[table];
      if (response instanceof Error) throw response;
      return [[response ?? { latest_value: null, row_count: 0 }]];
    },
  };
}

test('buildUpdateMonitorSnapshot follows the 12 live-schema business groups', async () => {
  const connection = makeConnection();
  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.deepEqual(snapshot.groups.map(({ key, name, structureLabel }) => ({ key, name, structureLabel })), [
    { key: 'revenue', name: '日级经营回款', structureLabel: '事实表 · 日级数据' },
    { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · 月度数据' },
    { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · 日级数据' },
    { key: 'target', name: '目标数据', structureLabel: '业务表 · 月度数据' },
    { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 月度数据' },
    { key: 'opening', name: '开户数', structureLabel: '事实表 · 日级数据' },
    { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · 日级数据' },
    { key: 'renewal', name: '续费数据', structureLabel: '事实表 · 日级数据' },
    { key: 'computeTarget', name: '算力目标', structureLabel: '业务表 · 月度数据' },
    { key: 'computeSync', name: '算力同步数据', structureLabel: '5 张事实表 · 日级数据' },
    { key: 'delivery', name: '交付订单', structureLabel: '事实表 · 日级数据' },
    { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 月度数据' },
  ]);

  const calledTables = new Set(connection.calls.map((call) => call.table));
  assert.equal(calledTables.size, 17);
  assert.equal(calledTables.has('fact_revenue_monthly_override'), false);
  assert.equal(calledTables.has('fact_sales_member_monthly'), false);
});

test('buildUpdateMonitorSnapshot merges multi-table groups by the weakest source', async () => {
  const connection = makeConnection({
    biz_channel_cost_monthly: { latest_value: '2026-07', row_count: 3 },
    biz_labor_cost_monthly: { latest_value: '2026-06', row_count: 4 },
    fact_compute_usage_daily: { latest_value: '2026-07-14', row_count: 10 },
    fact_compute_customer_snapshot: { latest_value: '2026-07-14', row_count: 8 },
    fact_compute_resource_health_daily: { latest_value: '2026-07-14', row_count: 6 },
    fact_compute_usage_distribution_daily: { latest_value: null, row_count: 0 },
    fact_compute_version_consumption_daily: { latest_value: '2026-07-14', row_count: 5 },
  });

  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });
  const cost = snapshot.groups.find((group) => group.key === 'cost');
  const compute = snapshot.groups.find((group) => group.key === 'computeSync');

  assert.equal(cost.rowCount, 7);
  assert.equal(cost.latestValue, '2026-06');
  assert.equal(cost.status, 'stale');
  assert.equal(compute.rowCount, 29);
  assert.equal(compute.latestValue, '');
  assert.equal(compute.status, 'empty');
  const customerSnapshotCall = connection.calls.find((call) => call.table === 'fact_compute_customer_snapshot');
  assert.match(customerSnapshotCall.sql, /MAX\(`snapshot_date`\)/);
});

test('buildUpdateMonitorSnapshot maps daily, monthly, empty and error groups', async () => {
  const connection = makeConnection({
    fact_revenue_daily: { latest_value: '2026-08-14', row_count: 12 },
    biz_target_monthly: { latest_value: '2026-08', row_count: 4 },
    fact_opening_account_daily: { latest_value: '2026-07-12', row_count: 8 },
    fact_delivery_order: { latest_value: null, row_count: 0 },
    fact_renewal_daily: Object.assign(new Error('table missing'), { code: 'ER_NO_SUCH_TABLE' }),
  });

  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.equal(snapshot.today, '2026-07-14');
  assert.equal(snapshot.currentMonth, '2026-07');
  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').lagDays, 0);
  assert.equal(snapshot.groups.find((group) => group.key === 'target').lagDays, 0);
  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').status, 'updated');
  assert.equal(snapshot.groups.find((group) => group.key === 'target').status, 'current_month');
  assert.equal(snapshot.groups.find((group) => group.key === 'opening').status, 'stale');
  assert.equal(snapshot.groups.find((group) => group.key === 'delivery').status, 'empty');
  assert.equal(snapshot.groups.find((group) => group.key === 'renewal').status, 'error');
  assert.equal(snapshot.summary.updated, 1);
  assert.equal(snapshot.summary.currentMonth, 1);
  assert.equal(snapshot.summary.stale, 1);
  assert.equal(snapshot.summary.empty, 8);
  assert.equal(snapshot.summary.error, 1);
});

test('buildUpdateMonitorSnapshot scopes row counts to the selected year', async () => {
  const connection = makeConnection({
    fact_revenue_daily: { latest_value: '2026-07-14', row_count: 12 },
  });

  await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  const revenueCall = connection.calls.find((call) => call.table === 'fact_revenue_daily');
  assert.deepEqual(revenueCall.params, ['2026-01-01', '2027-01-01']);
});
