import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readBusinessCategories, readDeliveryMaintenance, reportingRangeForYear, reportingYearForNow } from './maintenanceData.js';

const source = readFileSync(new URL('./maintenanceData.js', import.meta.url), 'utf8');

test('target and cost maintenance read gross amounts from the canonical revenue view', () => {
  assert.equal((source.match(/FROM v_revenue_gross_canonical/g) ?? []).length, 2);
  assert.match(source, /FROM v_revenue_gross_canonical WHERE stat_date >= \? AND stat_date < \?/);
  assert.doesNotMatch(source, /stat_date BETWEEN \? AND \?/);
  assert.doesNotMatch(source, /FROM fact_revenue_daily/);
  assert.doesNotMatch(source, /FROM fact_sales_member_monthly/);
  assert.doesNotMatch(source, /async function tableHasColumn/);
});

test('target maintenance reads each department monthly target and omits reconciliation data', () => {
  assert.match(source, /FROM biz_target_monthly WHERE staff_id IS NULL AND year_month LIKE \?/);
  assert.doesNotMatch(source, /FROM v_target_monthly_effective WHERE year_month LIKE \?/);
  assert.doesNotMatch(source, /financeReconciliation|financeTotals|detailTotals/);
});

test('cost maintenance full-key merges canonical refunds without coalescing labor configuration', () => {
  assert.match(source, /FROM v_revenue_refund_canonical/);
  assert.match(source, /cost_refund_keys AS \([\s\S]*?FROM biz_channel_cost_monthly[\s\S]*?UNION[\s\S]*?FROM refund_by_channel/);
  assert.match(source, /c\.labor_amount_yuan/);
  assert.match(source, /c\.channel_id IS NOT DISTINCT FROM k\.channel_id/);
  assert.match(source, /r\.channel_id IS NOT DISTINCT FROM k\.channel_id/);
  assert.doesNotMatch(source, /COALESCE\(c\.labor_amount_yuan/);
  assert.doesNotMatch(source, /operations_amount_yuan, labor_amount_yuan, refund_amount_yuan FROM biz_channel_cost_monthly/);
});

test('target maintenance reads actual openings and orders from their independent facts', () => {
  assert.match(source, /FROM fact_opening_account_daily o/);
  assert.match(source, /FROM fact_revenue_order o/);
  assert.match(source, /COALESCE\(channel_department\.department_id, channel_department_alias\.department_id, staff\.department_id\) AS department_id/);
  assert.match(source, /SUM\(o\.sales_amount_yuan\) AS amt/);
  assert.match(source, /amt: orderFacts\.length && row\.source_kind === 'order' \? 0 : row\.amt/);
  assert.match(source, /amt: hasCanonicalOrderRevenue \? row\.amt : 0/);
  assert.match(source, /openings: openingFacts\.length \? 0 : row\.openings/);
  assert.match(source, /deals: orderFacts\.length \? 0 : row\.deals/);
});

test('current-year target actuals use Beijing D-1 as the exclusive end boundary', () => {
  const beijingJuly17 = Date.UTC(2026, 6, 17, 9, 0) - 8 * 3600 * 1000;
  assert.deepEqual(reportingRangeForYear(2026, beijingJuly17), {
    start: '2026-01-01',
    endExclusive: '2026-07-17',
  });
  assert.deepEqual(reportingRangeForYear(2025, beijingJuly17), {
    start: '2025-01-01',
    endExclusive: '2026-01-01',
  });
  assert.deepEqual(reportingRangeForYear(2027, beijingJuly17), {
    start: '2027-01-01',
    endExclusive: '2027-01-01',
  });
});

test('target maintenance returns the server reporting date used for fact windows', () => {
  assert.match(source, /async function readTarget\(connection, year, now = Date\.now\(\)\)/);
  assert.match(source, /reportingDate: chinaReportingDate\(now\)/);
  assert.match(source, /'target-maintenance': \(conn, year, now\) => readTarget\(conn, year, now\)/);
});

test('maintenance defaults to the D-1 reporting year at New Year', () => {
  assert.equal(reportingYearForNow(Date.parse('2026-12-31T16:00:00.000Z')), 2026);
  assert.equal(reportingYearForNow(Date.parse('2027-01-01T16:00:00.000Z')), 2027);
});

test('presale maintenance summary reads the actual lifecycle and child tables', () => {
  assert.match(source, /'presale-trial-maintenance': \(conn\) => readPresaleTrialMaintenance\(conn\)/);
  assert.match(source, /FROM fact_presale_trial\r?\n/);
  assert.match(source, /FROM fact_presale_trial_behavior behavior/);
  assert.match(source, /FROM fact_presale_trial_assignment assignment/);
  // 试用延期已下线，维护页不再统计延期流水。
  assert.doesNotMatch(source, /fact_presale_trial_extension/);
  assert.match(source, /trial\.data_origin <> 'local_seed'/);
});

test('organization maintenance returns read-only yearly sales and delivery fact performance', () => {
  assert.match(source, /async function readOrg\(connection, year\)/);
  assert.match(source, /COUNT\(\*\) AS sales_order_count/);
  assert.match(source, /SUM\(sales_amount_yuan\) AS sales_recovered_yuan/);
  assert.match(source, /COUNT\(\*\) AS delivery_order_count/);
  assert.match(source, /SUM\(order_price_yuan\) AS delivery_value_yuan/);
  assert.match(source, /performanceYear: year/);
  assert.match(source, /'org-maintenance': \(conn, year\) => readOrg\(conn, year\)/);
});

test('business category maintenance reads categories without loading channel sources', async () => {
  const calls = [];
  const connection = {
    async execute(sql) {
      calls.push(String(sql));
      return [[
        { channel_id: 3013, channel_key: 'online', channel_name: '线上', parent_id: null, is_enabled: 1 },
        { channel_id: 3014, channel_key: 'agent', channel_name: '代理', parent_id: 3013, is_enabled: 0 },
      ]];
    },
  };
  const data = await readBusinessCategories(connection);
  assert.deepEqual(data.categories, [
    { id: '3013', key: 'online', name: '线上', parentId: '', enabled: true },
    { id: '3014', key: 'agent', name: '代理', parentId: '3013', enabled: false },
  ]);
  assert.match(calls[0], /FROM dim_channel ORDER BY channel_id/);
  assert.doesNotMatch(calls[0], /dim_channel_source/);
  assert.match(source, /'channel-maintenance': \(conn\) => readBusinessCategories\(conn\)/);
});

test('readDeliveryMaintenance returns the fixed page summary contract for one year', async () => {
  const calls = [];
  const connection = {
    async execute(sql, params = []) {
      const normalized = String(sql).trim();
      calls.push({ sql: normalized, params });
      if (normalized.includes('FROM fact_delivery_order delivery')) {
        return [[{
          delivery_order_id: 9,
          delivery_order_code: 'DEL-9',
          delivery_date: '2026-06-18',
          engineer_id: 2101,
          engineer_name: '陈晨',
          customer_name: '甲客户',
          order_price_yuan: 50000,
          knowledge_base_configured: 0,
        }]];
      }
      if (normalized.includes('FROM biz_delivery_target_monthly target')) {
        return [[{ delivery_target_id: 7001, year_month: '2026-06', engineer_id: 2101, engineer_name: '陈晨', target_count: 18 }]];
      }
      if (normalized.includes('FROM dim_staff')) return [[{ staff_id: 2101, staff_name: '陈晨' }]];
      return [[]];
    },
  };

  const data = await readDeliveryMaintenance(connection, 2026);
  assert.deepEqual(data.summary.engineers, [{ staffId: '2101', staffName: '陈晨' }]);
  assert.equal(data.summary.orders[0].deliveryCode, 'DEL-9');
  assert.equal(data.summary.orders[0].orderValueWan, 5);
  assert.equal(data.summary.targets[0].targetOrders, 18);
  assert.equal(data.summary.targets[0].deliveryTargetId, '7001');
  assert.match(calls.find((call) => call.sql.includes('FROM biz_delivery_target_monthly target')).sql, /target\.delivery_target_id/);
  assert.deepEqual(calls.find((call) => call.sql.includes('FROM fact_delivery_order delivery')).params, ['2026-01-01', '2027-01-01']);
  assert.deepEqual(calls.find((call) => call.sql.includes('FROM biz_delivery_target_monthly target')).params, ['2026-%']);
});
