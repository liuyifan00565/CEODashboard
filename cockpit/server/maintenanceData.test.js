import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { reportingRangeForYear, reportingYearForNow } from './maintenanceData.js';

const source = readFileSync(new URL('./maintenanceData.js', import.meta.url), 'utf8');

test('target and cost maintenance read gross amounts from the canonical revenue view', () => {
  assert.equal((source.match(/FROM v_revenue_gross_canonical/g) ?? []).length, 2);
  assert.match(source, /FROM v_revenue_gross_canonical WHERE stat_date >= \? AND stat_date < \?/);
  assert.doesNotMatch(source, /stat_date BETWEEN \? AND \?/);
  assert.doesNotMatch(source, /FROM fact_revenue_daily/);
  assert.doesNotMatch(source, /FROM fact_sales_member_monthly/);
  assert.doesNotMatch(source, /async function tableHasColumn/);
});

test('cost maintenance full-key merges canonical refunds without coalescing labor configuration', () => {
  assert.match(source, /FROM v_revenue_refund_canonical/);
  assert.match(source, /cost_refund_keys AS \([\s\S]*?FROM biz_channel_cost_monthly[\s\S]*?UNION[\s\S]*?FROM refund_by_channel/);
  assert.match(source, /c\.labor_amount_yuan/);
  assert.match(source, /c\.channel_id <=> k\.channel_id/);
  assert.match(source, /r\.channel_id <=> k\.channel_id/);
  assert.doesNotMatch(source, /COALESCE\(c\.labor_amount_yuan/);
  assert.doesNotMatch(source, /operations_amount_yuan, labor_amount_yuan, refund_amount_yuan FROM biz_channel_cost_monthly/);
});

test('target maintenance reads actual openings and orders from their independent facts', () => {
  assert.match(source, /FROM fact_opening_account_daily o/);
  assert.match(source, /FROM fact_revenue_order o/);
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
  assert.match(source, /FROM fact_presale_trial_extension extension/);
  assert.match(source, /trial\.data_origin <> 'local_seed'/);
});
