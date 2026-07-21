import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const migration = readFileSync(
  new URL('../../scripts/migrations/20260717_revenue_reporting_cutoff.sql', import.meta.url),
  'utf8',
);
const revenueAttributionMigration = readFileSync(
  new URL('../../scripts/migrations/20260721_revenue_fact_attribution.sql', import.meta.url),
  'utf8',
);
const fullInit = readFileSync(
  new URL('../../docker/db-init/ceo_dashboard_full.sql', import.meta.url),
  'utf8',
);

function viewBody(source, viewName) {
  const pattern = new RegExp(`CREATE(?: OR REPLACE)? SQL SECURITY INVOKER VIEW \`${viewName}\` AS\\r?\\n([\\s\\S]*?);\\r?\\n`);
  const match = source.match(pattern);
  assert.ok(match, `missing ${viewName}`);
  return match[1].replace(/\s+/g, ' ').trim();
}

test('canonical revenue migration uses Beijing D-1 boundaries before source-year selection and output', () => {
  const gross = viewBody(migration, 'v_revenue_gross_canonical');

  assert.match(gross, /DATE\(DATE_ADD\(UTC_TIMESTAMP\(\), INTERVAL 8 HOUR\)\) AS `today`/);
  assert.match(gross, /DATE_FORMAT\(DATE_SUB\(`today`, INTERVAL 1 DAY\), '%Y-%m'\) AS `report_month`/);
  assert.equal((gross.match(/`monthly_row`\.`year_month` <= `boundary`\.`report_month`/g) || []).length, 2);
  assert.equal((gross.match(/`order_row`\.`stat_date` < `boundary`\.`today`/g) || []).length, 2);
  assert.match(gross, /`daily_row`\.`stat_date` < `boundary`\.`today`/);
  assert.match(gross, /FROM `v_revenue_monthly_effective_override` `override_row` CROSS JOIN `reporting_boundary` `boundary`[\s\S]*`override_row`\.`year_month` <= `boundary`\.`report_month`/);
});

test('canonical refund migration excludes ahead monthly, order, and manual refund overrides', () => {
  const refund = viewBody(migration, 'v_revenue_refund_canonical');

  assert.equal((refund.match(/`monthly_row`\.`year_month` <= `boundary`\.`report_month`/g) || []).length, 2);
  assert.match(refund, /`order_row`\.`stat_date` < `boundary`\.`today`/);
  assert.match(refund, /`cost_row`\.`year_month` <= `boundary`\.`report_month`/);
  assert.match(migration, /VALUES \('20260717_revenue_reporting_cutoff'/);
});

test('full init carries the latest canonical view bodies and immutable migration versions', () => {
  assert.equal(
    viewBody(fullInit, 'v_revenue_gross_canonical'),
    viewBody(revenueAttributionMigration, 'v_revenue_gross_canonical'),
  );
  assert.equal(
    viewBody(fullInit, 'v_revenue_refund_canonical'),
    viewBody(migration, 'v_revenue_refund_canonical'),
  );
  assert.match(fullInit, /VALUES \('20260717_revenue_reporting_cutoff'/);
  assert.match(fullInit, /VALUES \('20260721_revenue_fact_attribution'/);
});
