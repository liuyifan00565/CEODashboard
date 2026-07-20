import { EXTERNAL_COMPUTE_OPENING } from '../src/lib/businessDataProtection.js';

function daily(table, column, { extraWhere = '', extraParams = [] } = {}) {
  return Object.freeze({
    table,
    where: `\`${column}\` >= ? AND \`${column}\` < ?${extraWhere ? ` AND ${extraWhere}` : ''}`,
    params: (scope) => [scope.startDate, scope.endExclusive, ...extraParams],
  });
}

function monthly(table) {
  return Object.freeze({
    table,
    where: '`year_month` >= ? AND `year_month` <= ?',
    params: (scope) => [scope.months[0], scope.months[scope.months.length - 1]],
  });
}

function period(table) {
  return Object.freeze({
    table,
    where: '`start_time` < ? AND `end_time` >= ?',
    params: (scope) => [scope.endExclusiveEpoch, scope.startEpoch],
  });
}

function presaleChild(table) {
  return Object.freeze({
    table,
    where: '`trial_id` IN (SELECT `trial_id` FROM `fact_presale_trial` WHERE `trial_start_date` >= ? AND `trial_start_date` < ?)',
    params: (scope) => [scope.startDate, scope.endExclusive],
  });
}

const GROUP_SPECS = Object.freeze({
  revenue: [
    daily('fact_customer_refund', 'refund_at'),
    daily('fact_revenue_order', 'stat_date'),
    daily('fact_revenue_daily', 'stat_date'),
    monthly('fact_revenue_channel_monthly'),
    monthly('fact_revenue_monthly_override'),
    monthly('fact_sales_member_monthly'),
  ],
  target: [
    monthly('biz_delivery_target_monthly'),
    monthly('biz_target_monthly'),
    monthly('biz_compute_target_monthly'),
  ],
  cost: [monthly('biz_channel_cost_monthly'), monthly('biz_labor_cost_monthly')],
  opening: [daily('fact_opening_account_daily', 'stat_date', {
    extraWhere: '(`opening_metric_type` IS NULL OR `opening_metric_type` <> ?)',
    extraParams: [EXTERNAL_COMPUTE_OPENING],
  })],
  versionSales: [daily('fact_version_sales_daily', 'stat_date')],
  renewal: [daily('fact_renewal_daily', 'stat_date')],
  compute: [
    daily('fact_opening_account_daily', 'stat_date', {
      extraWhere: '`opening_metric_type` = ?',
      extraParams: [EXTERNAL_COMPUTE_OPENING],
    }),
    daily('fact_compute_customer_snapshot', 'snapshot_date'),
    period('fact_compute_customer_summary_period'),
    period('fact_compute_level_deduct_period'),
    period('fact_compute_platform_period'),
    period('fact_compute_usage_range_period'),
    daily('fact_compute_customer_daily', 'stat_date'),
    daily('fact_compute_resource_health_daily', 'stat_date'),
    daily('fact_compute_usage_daily', 'stat_date'),
    daily('fact_compute_usage_distribution_daily', 'stat_date'),
    daily('fact_compute_version_consumption_daily', 'stat_date'),
  ],
  delivery: [daily('fact_delivery_order', 'delivery_date')],
  presaleTrial: [
    presaleChild('fact_presale_trial_extension'),
    presaleChild('fact_presale_trial_assignment'),
    presaleChild('fact_presale_trial_behavior'),
    daily('fact_presale_trial', 'trial_start_date'),
  ],
});

async function runScope(connection, scope, mode) {
  const groups = [];
  const cleared = [];
  for (const groupKey of scope.groupKeys) {
    let rows = 0;
    for (const spec of GROUP_SPECS[groupKey]) {
      const params = spec.params(scope);
      const sql = mode === 'preview'
        ? `SELECT COUNT(*) AS row_count FROM \`${spec.table}\` WHERE ${spec.where}`
        : `DELETE FROM \`${spec.table}\` WHERE ${spec.where}`;
      const [result] = await connection.execute(sql, params);
      const count = mode === 'preview'
        ? Number(result?.[0]?.row_count || 0)
        : Number(result?.affectedRows || 0);
      rows += count;
      cleared.push({ groupKey, table: spec.table, rows: count });
    }
    groups.push({ key: groupKey, rows });
  }
  return {
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: scope.months,
    groups,
    cleared,
    totalRows: groups.reduce((sum, group) => sum + group.rows, 0),
  };
}

export function previewAdminDataClearScope(connection, scope) {
  return runScope(connection, scope, 'preview');
}

export function deleteAdminDataClearScope(connection, scope) {
  return runScope(connection, scope, 'delete');
}
