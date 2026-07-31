import assert from 'node:assert/strict';
import test from 'node:test';

import { buildUpdateMonitorSnapshot, reportingExpectationForYear } from './maintenanceUpdateMonitor.js';

function makeConnection(responsesByTable = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, params = []) {
      const sqlText = String(sql);
      const tableMatch = sqlText.match(/FROM\s+`?([a-zA-Z0-9_]+)`?/i);
      const table = tableMatch?.[1] || '';
      calls.push({ sql: sqlText, params, table });
      const response = sqlText.includes('AS ahead_count')
        ? (responsesByTable.__revenueAhead ?? { ahead_count: 0 })
        : responsesByTable[table];
      if (response instanceof Error) throw response;
      return [[response ?? { latest_value: null, row_count: 0 }]];
    },
  };
}

test('buildUpdateMonitorSnapshot follows the live-schema business and presale health groups', async () => {
  const connection = makeConnection();
  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.deepEqual(snapshot.groups.map(({ key, name, structureLabel }) => ({ key, name, structureLabel })), [
    { key: 'revenue', name: '日级经营回款', structureLabel: '3 张经营事实表 · Excel 维护' },
    { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · Excel 维护' },
    { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · Excel 维护' },
    { key: 'target', name: '目标数据', structureLabel: '业务表 · 人工维护' },
    { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 人工维护' },
    { key: 'opening', name: '手工开户数据', structureLabel: '事实表 · Excel 维护' },
    { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · Excel 维护' },
    { key: 'renewal', name: '续费数据', structureLabel: '事实表 · Excel 维护' },
    { key: 'computeSync', name: '积分用量同步', structureLabel: '3 张事实表 · 平台 API' },
    { key: 'platformAccounts', name: '客户账号与转化识别', structureLabel: '1 张维度表 + 4 张事实表 · 平台 API' },
    { key: 'crmTest', name: 'CRM 测试数据', structureLabel: '3 张测试表 · 不进入经营收入' },
    { key: 'delivery', name: '交付订单', structureLabel: '事实表 · Excel 维护' },
    { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 人工维护' },
    { key: 'presaleTrial', name: '售前试用主记录', structureLabel: '事实表 · Excel 导入' },
    { key: 'presaleBehavior', name: '售前试用行为', structureLabel: '事实表 · Excel 导入' },
    { key: 'presaleAssignment', name: '售前人员归属', structureLabel: '事实表 · Excel 导入' },
    { key: 'presaleExtension', name: '售前延期流水', structureLabel: '事实表 · 人工维护' },
  ]);

  const calledTables = new Set(connection.calls.map((call) => call.table));
  assert.equal(calledTables.has('fact_compute_usage_daily'), true);
  assert.equal(calledTables.has('fact_platform_account_daily'), true);
  assert.equal(calledTables.has('fact_account_level_daily'), true);
  assert.equal(calledTables.has('crm_object_record'), true);
  assert.equal(calledTables.has('crm_object_schema'), true);
  assert.equal(calledTables.has('crm_sync_run'), true);
  assert.equal(calledTables.has('fact_sales_member_monthly'), false);
  assert.deepEqual(
    [...new Set(snapshot.groups.map((group) => group.updateLabel))].sort(),
    ['同步', '导入', '成本', '测试', '目标'].sort(),
  );
  assert.equal(snapshot.groups.every((group) => [...group.updateLabel].length === 2), true);
  assert.deepEqual(
    snapshot.groups.find((group) => group.key === 'platformAccounts').tables,
    [
      'fact_platform_account_daily',
      'fact_account_level_daily',
      'dim_platform_account',
      'fact_current_customer_deal',
      'fact_opening_account_daily',
    ],
  );
  const crmTest = snapshot.groups.find((group) => group.key === 'crmTest');
  assert.deepEqual(
    {
      updateKind: crmTest.updateKind,
      updateTarget: crmTest.updateTarget,
      updateLabel: crmTest.updateLabel,
      syncKey: crmTest.syncKey,
    },
    {
      updateKind: 'test_sync',
      updateTarget: '',
      updateLabel: '测试',
      syncKey: 'crm_test',
    },
  );
});

test('buildUpdateMonitorSnapshot uses required sources for status while counting optional cost rows', async () => {
  const connection = makeConnection({
    biz_channel_cost_monthly: { latest_value: '2026-07', row_count: 3, expected_count: 1 },
    biz_labor_cost_monthly: { latest_value: '2026-06', row_count: 4, expected_count: 0 },
    fact_compute_usage_daily: { latest_value: '2026-07-14', row_count: 10 },
    fact_platform_account_daily: { latest_value: '2026-07-14', row_count: 10 },
    fact_account_level_daily: { latest_value: null, row_count: 0 },
  });

  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });
  const cost = snapshot.groups.find((group) => group.key === 'cost');
  const platform = snapshot.groups.find((group) => group.key === 'platformAccounts');

  assert.equal(cost.rowCount, 7);
  assert.equal(cost.latestValue, '2026-07');
  assert.equal(cost.status, 'current_month');
  assert.equal(platform.rowCount, 10);
  assert.equal(platform.latestValue, '');
  assert.equal(platform.status, 'empty');
  const levelSnapshotCall = connection.calls.find((call) => call.table === 'fact_account_level_daily');
  assert.match(levelSnapshotCall.sql, /MAX\(stat_date\)/);
});

test('empty optional department labor data does not erase valid channel costs', async () => {
  const snapshot = await buildUpdateMonitorSnapshot(makeConnection({
    biz_channel_cost_monthly: { latest_value: '2026-06', row_count: 8, expected_count: 0 },
    biz_labor_cost_monthly: { latest_value: null, row_count: 0, expected_count: 0 },
  }), {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });
  const cost = snapshot.groups.find((group) => group.key === 'cost');

  assert.equal(cost.rowCount, 8);
  assert.equal(cost.latestValue, '2026-06');
  assert.equal(cost.status, 'stale');
});

test('buildUpdateMonitorSnapshot maps daily, monthly, empty and error groups', async () => {
  const connection = makeConnection({
    v_revenue_gross_canonical: { latest_value: '2026-07-13', row_count: 12, source_kind: 'daily' },
    biz_target_monthly: { latest_value: '2026-12', row_count: 4, expected_count: 1 },
    fact_opening_account_daily: { latest_value: '2026-07-12', row_count: 8 },
    fact_presale_trial: { latest_value: null, row_count: 0 },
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
  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').sourceKind, 'daily');
  assert.equal(snapshot.groups.find((group) => group.key === 'opening').status, 'stale');
  assert.equal(snapshot.expectedDailyDate, '2026-07-13');
  assert.equal(snapshot.groups.find((group) => group.key === 'presaleTrial').status, 'empty');
  assert.equal(snapshot.groups.find((group) => group.key === 'delivery').table, 'fact_delivery_order');
  assert.match(connection.calls.find((call) => call.table === 'fact_presale_trial').sql, /data_origin <> 'local_seed'/);
  assert.match(connection.calls.find((call) => call.table === 'fact_presale_trial_behavior').sql, /SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed'/);
  assert.equal(snapshot.groups.find((group) => group.key === 'renewal').status, 'error');
  assert.equal(snapshot.summary.updated, 1);
  assert.equal(snapshot.summary.currentMonth, 1);
  assert.equal(snapshot.summary.stale, 1);
  assert.equal(snapshot.summary.empty, 13);
  assert.equal(snapshot.summary.error, 1);
});

test('daily freshness accepts yesterday as complete and measures lag from D-1', async () => {
  const snapshot = await buildUpdateMonitorSnapshot(makeConnection({
    v_revenue_gross_canonical: { latest_value: '2026-07-13', row_count: 12 },
    fact_opening_account_daily: { latest_value: '2026-07-12', row_count: 8 },
    fact_presale_trial: { latest_value: '2026-07-14', row_count: 1 },
  }), {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').status, 'updated');
  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').statusLabel, '已更新至 D-1');
  assert.equal(snapshot.groups.find((group) => group.key === 'opening').status, 'stale');
  assert.equal(snapshot.groups.find((group) => group.key === 'opening').lagDays, 1);
  assert.equal(snapshot.groups.find((group) => group.key === 'presaleTrial').status, 'updated');
  assert.equal(snapshot.groups.find((group) => group.key === 'presaleTrial').statusLabel, '同步正常');
});

test('buildUpdateMonitorSnapshot scopes row counts to the selected year', async () => {
  const connection = makeConnection({
    v_revenue_gross_canonical: { latest_value: '2026-07-13', row_count: 12 },
  });

  await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  const revenueCall = connection.calls.find((call) => call.table === 'v_revenue_gross_canonical');
  assert.deepEqual(revenueCall.params, ['2026-01-01', '2027-01-01']);
});

test('D0 and future actual rows are anomalies instead of updated data', async () => {
  const snapshot = await buildUpdateMonitorSnapshot(makeConnection({
    v_revenue_gross_canonical: { latest_value: '2026-07-13', row_count: 12 },
    __revenueAhead: { ahead_count: 2 },
    fact_opening_account_daily: { latest_value: '2026-07-14', row_count: 8 },
  }), {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').status, 'ahead');
  assert.equal(snapshot.groups.find((group) => group.key === 'revenue').aheadCount, 2);
  assert.equal(snapshot.groups.find((group) => group.key === 'opening').status, 'ahead');
  assert.equal(snapshot.summary.ahead, 2);
});

test('monthly plans must contain the required report month instead of relying on a future MAX month', async () => {
  const snapshot = await buildUpdateMonitorSnapshot(makeConnection({
    biz_target_monthly: { latest_value: '2026-12', row_count: 12, expected_count: 0 },
  }), {
    year: 2026,
    now: new Date('2026-08-01T02:00:00Z'),
  });

  assert.equal(snapshot.expectedDailyDate, '2026-07-31');
  assert.equal(snapshot.reportMonth, '2026-07');
  assert.equal(snapshot.groups.find((group) => group.key === 'target').status, 'stale');
});

test('reporting expectations keep month-start and year-start on D-1', () => {
  assert.deepEqual(reportingExpectationForYear(2026, '2026-08-01'), {
    reportingDate: '2026-07-31',
    expectedDailyDate: '2026-07-31',
    expectedMonth: '2026-07',
    periodStart: '2026-01-01',
    periodEnd: '2027-01-01',
    aheadDailyStart: '2026-08-01',
    aheadMonthStart: '2026-08',
    notDue: false,
  });
  assert.equal(reportingExpectationForYear(2026, '2027-01-01').expectedDailyDate, '2026-12-31');
  assert.equal(reportingExpectationForYear(2026, '2027-01-01').expectedMonth, '2026-12');
});

test('monitor defaults to the D-1 year at New Year', async () => {
  const snapshot = await buildUpdateMonitorSnapshot(makeConnection(), {
    now: new Date('2026-12-31T16:00:00.000Z'),
  });

  assert.equal(snapshot.year, 2026);
  assert.equal(snapshot.expectedDailyDate, '2026-12-31');
  assert.equal(snapshot.reportMonth, '2026-12');
});

test('future years are not due unless actual rows already exist', async () => {
  const emptySnapshot = await buildUpdateMonitorSnapshot(makeConnection(), {
    year: 2027,
    now: new Date('2026-07-14T02:00:00Z'),
  });
  const aheadSnapshot = await buildUpdateMonitorSnapshot(makeConnection({
    fact_opening_account_daily: { latest_value: '2027-01-02', row_count: 1 },
  }), {
    year: 2027,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.equal(emptySnapshot.groups.find((group) => group.key === 'target').status, 'not_due');
  assert.equal(emptySnapshot.groups.find((group) => group.key === 'opening').status, 'not_due');
  assert.equal(aheadSnapshot.groups.find((group) => group.key === 'opening').status, 'ahead');
});
