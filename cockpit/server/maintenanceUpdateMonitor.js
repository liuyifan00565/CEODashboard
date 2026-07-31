import { queryRows } from './db.js';

const adminDataImport = { updateKind: 'navigate', updateTarget: 'admin-data', updateLabel: '导入' };
const targetMaintenance = { updateKind: 'navigate', updateTarget: 'target-maintenance', updateLabel: '目标' };
const costMaintenance = { updateKind: 'navigate', updateTarget: 'cost-maintenance', updateLabel: '成本' };
const presaleMaintenance = { updateKind: 'navigate', updateTarget: 'presale-trial-maintenance', updateLabel: '导入' };
const platformSync = { updateKind: 'sync', syncKey: 'platform', updateLabel: '同步' };
const crmTestSync = { updateKind: 'test_sync', syncKey: 'crm_test', updateLabel: '测试' };

const DATA_GROUPS = [
  { key: 'revenue', name: '日级经营回款', structureLabel: '3 张经营事实表 · Excel 维护', type: 'daily', canonicalRevenue: true, sources: [{ table: 'fact_revenue_daily', dateColumn: 'stat_date' }], relatedTables: ['fact_revenue_monthly_override', 'fact_customer_refund'], ...adminDataImport },
  { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · Excel 维护', type: 'monthly', sources: [{ table: 'fact_revenue_channel_monthly', dateColumn: 'year_month' }], ...adminDataImport },
  { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · Excel 维护', type: 'daily', sources: [{ table: 'fact_revenue_order', dateColumn: 'stat_date' }], ...adminDataImport },
  { key: 'target', name: '目标数据', structureLabel: '业务表 · 人工维护', type: 'monthly', sources: [{ table: 'biz_target_monthly', dateColumn: 'year_month' }], ...targetMaintenance },
  { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 人工维护', type: 'monthly', sources: [
    { table: 'biz_channel_cost_monthly', dateColumn: 'year_month' },
    { table: 'biz_labor_cost_monthly', dateColumn: 'year_month', optional: true },
  ], ...costMaintenance },
  { key: 'opening', name: '手工开户数据', structureLabel: '事实表 · Excel 维护', type: 'daily', sources: [{
    table: 'fact_opening_account_daily',
    dateColumn: 'stat_date',
    seedFilter: "(opening_metric_type IS NULL OR opening_metric_type NOT IN ('platform_opening_trial', 'platform_opening_official', 'platform_opening_other', 'external_compute_new_customer'))",
  }], ...adminDataImport },
  { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · Excel 维护', type: 'daily', sources: [{ table: 'fact_version_sales_daily', dateColumn: 'stat_date' }], ...adminDataImport },
  { key: 'renewal', name: '续费数据', structureLabel: '事实表 · Excel 维护', type: 'daily', sources: [{ table: 'fact_renewal_daily', dateColumn: 'stat_date' }], ...adminDataImport },
  { key: 'computeSync', name: '积分用量同步', structureLabel: '3 张事实表 · 平台 API', type: 'daily', sources: [
    { table: 'fact_compute_usage_daily', dateColumn: 'stat_date' },
  ], relatedTables: [
    'fact_compute_platform_period',
    'fact_compute_customer_summary_period',
  ], ...platformSync },
  { key: 'platformAccounts', name: '客户账号与转化识别', structureLabel: '1 张维度表 + 4 张事实表 · 平台 API', type: 'daily', sources: [
    { table: 'fact_platform_account_daily', dateColumn: 'stat_date' },
    { table: 'fact_account_level_daily', dateColumn: 'stat_date' },
  ], relatedTables: [
    'dim_platform_account',
    'fact_current_customer_deal',
    'fact_opening_account_daily',
  ], ...platformSync },
  { key: 'crmTest', name: 'CRM 测试数据', structureLabel: '3 张测试表 · 不进入经营收入', type: 'freshness', sources: [
    { table: 'crm_object_record', dateColumn: 'synced_at' },
    { table: 'crm_object_schema', dateColumn: 'captured_at' },
    { table: 'crm_sync_run', dateColumn: 'finished_at' },
  ], ...crmTestSync },
  { key: 'delivery', name: '交付订单', structureLabel: '事实表 · Excel 维护', type: 'daily', sources: [{ table: 'fact_delivery_order', dateColumn: 'delivery_date' }], ...adminDataImport },
  { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 人工维护', type: 'monthly', sources: [{ table: 'biz_delivery_target_monthly', dateColumn: 'year_month' }], ...adminDataImport },
  { key: 'presaleTrial', name: '售前试用主记录', structureLabel: '事实表 · Excel 导入', type: 'freshness', sources: [{ table: 'fact_presale_trial', dateColumn: 'updated_at', seedFilter: "data_origin <> 'local_seed'" }], ...presaleMaintenance },
  { key: 'presaleBehavior', name: '售前试用行为', structureLabel: '事实表 · Excel 导入', type: 'freshness', sources: [{ table: 'fact_presale_trial_behavior', dateColumn: 'created_at', seedFilter: "trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" }], ...presaleMaintenance },
  { key: 'presaleAssignment', name: '售前人员归属', structureLabel: '事实表 · Excel 导入', type: 'freshness', sources: [{ table: 'fact_presale_trial_assignment', dateColumn: 'created_at', seedFilter: "trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" }], ...presaleMaintenance },
  { key: 'presaleExtension', name: '售前延期流水', structureLabel: '事实表 · 人工维护', type: 'freshness', sources: [{ table: 'fact_presale_trial_extension', dateColumn: 'created_at', seedFilter: "trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" }], ...presaleMaintenance },
];

const STATUS_LABELS = {
  updated: '已更新至 D-1',
  current_month: '要求月有数据',
  stale: '延迟',
  empty: '无数据',
  error: '异常',
  ahead: '超前数据异常',
  not_due: '未到统计期',
  freshness: '同步正常',
};

function formatChinaDate(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function monthOf(dateText) {
  return String(dateText || '').slice(0, 7);
}

function addDays(dateText, days) {
  const [year, month, day] = String(dateText).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addOneYear(year) {
  return `${Number(year) + 1}-01-01`;
}

function addOneMonth(yearMonth) {
  const [year, month] = String(yearMonth).split('-').map(Number);
  if (month === 12) return `${year + 1}-01`;
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

export function reportingExpectationForYear(year, today) {
  const selectedYear = Number(year);
  const reportingDate = addDays(today, -1);
  const reportingYear = Number(reportingDate.slice(0, 4));
  const periodStart = `${selectedYear}-01-01`;
  const periodEnd = addOneYear(selectedYear);
  if (selectedYear > reportingYear) {
    return {
      reportingDate,
      expectedDailyDate: '',
      expectedMonth: '',
      periodStart,
      periodEnd,
      aheadDailyStart: periodStart,
      aheadMonthStart: `${selectedYear}-01`,
      notDue: true,
    };
  }
  const expectedDailyDate = selectedYear < reportingYear ? `${selectedYear}-12-31` : reportingDate;
  const expectedMonth = monthOf(expectedDailyDate);
  return {
    reportingDate,
    expectedDailyDate,
    expectedMonth,
    periodStart,
    periodEnd,
    aheadDailyStart: addDays(expectedDailyDate, 1),
    aheadMonthStart: addOneMonth(expectedMonth),
    notDue: false,
  };
}

function diffDays(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const from = new Date(`${fromDate}T00:00:00+08:00`).getTime();
  const to = new Date(`${toDate}T00:00:00+08:00`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.max(0, Math.floor((to - from) / 86400000));
}

function diffMonthStartDays(fromMonth, toMonth) {
  if (!fromMonth || !toMonth) return null;
  return diffDays(`${fromMonth}-01`, `${toMonth}-01`);
}

async function readDailySource(connection, source, expectation) {
  const seedFilter = source.seedFilter ? `${source.seedFilter} AND ` : '';
  const rows = await queryRows(
    connection,
    `SELECT to_char(MAX(${source.dateColumn}), 'YYYY-MM-DD') AS latest_value, COUNT(*) AS row_count FROM ${source.table} WHERE ${seedFilter}${source.dateColumn} >= ? AND ${source.dateColumn} < ?`,
    [expectation.periodStart, expectation.periodEnd],
  );
  return rows[0] ?? {};
}

async function readCanonicalRevenueGroup(connection, expectation) {
  const [rows, aheadRows] = await Promise.all([
    queryRows(connection, `
      SELECT to_char(MAX(stat_date), 'YYYY-MM-DD') AS latest_value,
             COUNT(*) AS row_count,
             string_agg(DISTINCT source_kind, ',' ORDER BY source_kind) AS source_kind
      FROM v_revenue_gross_canonical
      WHERE stat_date >= ? AND stat_date < ?
    `, [expectation.periodStart, expectation.periodEnd]),
    queryRows(connection, `
      SELECT
        (SELECT COUNT(*) FROM fact_revenue_daily WHERE stat_date >= ? AND stat_date < ?)
        + (SELECT COUNT(*) FROM fact_revenue_order WHERE stat_date >= ? AND stat_date < ?)
        + (SELECT COUNT(*) FROM fact_revenue_channel_monthly WHERE year_month >= ? AND year_month < ?)
        + (SELECT COUNT(*) FROM fact_revenue_monthly_override WHERE year_month >= ? AND year_month < ?)
        AS ahead_count
    `, [
      expectation.aheadDailyStart,
      expectation.periodEnd,
      expectation.aheadDailyStart,
      expectation.periodEnd,
      expectation.aheadMonthStart,
      expectation.periodEnd.slice(0, 7),
      expectation.aheadMonthStart,
      expectation.periodEnd.slice(0, 7),
    ]),
  ]);
  return { ...(rows[0] ?? {}), ahead_count: Number(aheadRows[0]?.ahead_count || 0) };
}

async function readMonthlySource(connection, source, year, expectation) {
  const rows = await queryRows(
    connection,
    `SELECT MAX(${source.dateColumn}) AS latest_value,
            COUNT(*) AS row_count,
            SUM(CASE WHEN ${source.dateColumn} = ? THEN 1 ELSE 0 END) AS expected_count
     FROM ${source.table}
     WHERE ${source.dateColumn} LIKE ?`,
    [expectation.expectedMonth || `${year}-01`, `${year}-%`],
  );
  return rows[0] ?? {};
}

function mapGroupStatus({ group, latestValue, rowCount, expectedCount, aheadCount, expectation, today }) {
  if (aheadCount > 0) {
    return {
      status: 'ahead',
      statusLabel: STATUS_LABELS.ahead,
      lagDays: 0,
    };
  }

  if (expectation.notDue) {
    if (group.type !== 'monthly' && rowCount > 0) {
      return {
        status: 'ahead',
        statusLabel: STATUS_LABELS.ahead,
        lagDays: 0,
      };
    }
    return {
      status: 'not_due',
      statusLabel: STATUS_LABELS.not_due,
      lagDays: null,
    };
  }

  if (!rowCount || !latestValue) {
    return {
      status: 'empty',
      statusLabel: STATUS_LABELS.empty,
      lagDays: null,
    };
  }

  if (group.type === 'monthly') {
    const current = expectedCount > 0;
    return {
      status: current ? 'current_month' : 'stale',
      statusLabel: current ? STATUS_LABELS.current_month : STATUS_LABELS.stale,
      lagDays: current ? 0 : diffMonthStartDays(monthOf(latestValue), expectation.expectedMonth),
    };
  }

  if (group.type === 'freshness') {
    const ahead = String(latestValue) > today;
    const current = String(latestValue) >= expectation.expectedDailyDate;
    return {
      status: ahead ? 'ahead' : current ? 'updated' : 'stale',
      statusLabel: ahead ? STATUS_LABELS.ahead : current ? STATUS_LABELS.freshness : STATUS_LABELS.stale,
      lagDays: ahead || current ? 0 : diffDays(String(latestValue), expectation.expectedDailyDate),
    };
  }

  const ahead = String(latestValue) > expectation.expectedDailyDate;
  const current = String(latestValue) === expectation.expectedDailyDate;
  return {
    status: ahead ? 'ahead' : current ? 'updated' : 'stale',
    statusLabel: ahead ? STATUS_LABELS.ahead : current ? STATUS_LABELS.updated : STATUS_LABELS.stale,
    lagDays: ahead || current ? 0 : diffDays(String(latestValue), expectation.expectedDailyDate),
  };
}

async function buildGroupSnapshot(connection, group, { year, expectation, today }) {
  const tables = [...new Set([
    ...group.sources.map((source) => source.table),
    ...(group.relatedTables ?? []),
  ])];
  try {
    const rows = group.canonicalRevenue
      ? [await readCanonicalRevenueGroup(connection, expectation)]
      : await Promise.all(group.sources.map((source) => (
        group.type === 'monthly'
          ? readMonthlySource(connection, source, year, expectation)
          : readDailySource(connection, source, expectation)
      )));
    const sourceSnapshots = rows.map((row, index) => ({
      latestValue: row.latest_value ? String(row.latest_value).slice(0, group.type === 'monthly' ? 7 : 10) : '',
      rowCount: Number(row.row_count || 0),
      expectedCount: Number(row.expected_count || 0),
      aheadCount: Number(row.ahead_count || 0),
      optional: group.sources[index]?.optional === true,
    }));
    const requiredSources = sourceSnapshots.filter((source) => !source.optional);
    const hasEmptySource = requiredSources.some((source) => !source.rowCount || !source.latestValue);
    const rowCount = sourceSnapshots.reduce((sum, source) => sum + source.rowCount, 0);
    const latestValue = hasEmptySource
      ? ''
      : requiredSources.map((source) => source.latestValue).sort()[0];
    const hasMissingExpectedSource = group.type === 'monthly'
      && requiredSources.some((source) => source.expectedCount === 0);
    const expectedCount = hasMissingExpectedSource
      ? 0
      : requiredSources.reduce((sum, source) => sum + source.expectedCount, 0);
    const aheadCount = sourceSnapshots.reduce((sum, source) => sum + source.aheadCount, 0);
    const sourceKind = rows.map((row) => row.source_kind).filter(Boolean).join(',');
    const status = mapGroupStatus({
      group,
      latestValue,
      rowCount: hasEmptySource ? 0 : rowCount,
      expectedCount,
      aheadCount,
      expectation,
      today,
    });
    return {
      key: group.key,
      name: group.name,
      structureLabel: group.structureLabel,
      table: tables.join(', '),
      tables,
      type: group.type,
      latestValue,
      rowCount,
      expectedCount,
      aheadCount,
      sourceKind: String(sourceKind),
      updateKind: group.updateKind,
      updateTarget: group.updateTarget ?? '',
      updateLabel: group.updateLabel,
      syncKey: group.syncKey ?? '',
      ...status,
    };
  } catch (err) {
    return {
      key: group.key,
      name: group.name,
      structureLabel: group.structureLabel,
      table: tables.join(', '),
      tables,
      type: group.type,
      latestValue: '',
      rowCount: 0,
      status: 'error',
      statusLabel: STATUS_LABELS.error,
      lagDays: null,
      error: err.message,
      updateKind: group.updateKind,
      updateTarget: group.updateTarget ?? '',
      updateLabel: group.updateLabel,
      syncKey: group.syncKey ?? '',
    };
  }
}

function makeSummary(groups) {
  return groups.reduce((summary, group) => {
    summary.total += 1;
    if (group.status === 'current_month') {
      summary.currentMonth += 1;
    } else if (group.status in summary) {
      summary[group.status] += 1;
    }
    return summary;
  }, { total: 0, updated: 0, currentMonth: 0, stale: 0, empty: 0, error: 0, ahead: 0, notDue: 0 });
}

export async function buildUpdateMonitorSnapshot(connection, { year, now = new Date() } = {}) {
  const today = formatChinaDate(now);
  const selectedYear = Number.isInteger(Number(year))
    ? Number(year)
    : Number(addDays(today, -1).slice(0, 4));
  const expectation = reportingExpectationForYear(selectedYear, today);
  const groups = await Promise.all(DATA_GROUPS.map((group) => buildGroupSnapshot(connection, group, {
    year: selectedYear,
    expectation,
    today,
  })));
  return {
    checkedAt: now.toISOString(),
    year: selectedYear,
    today,
    expectedDailyDate: expectation.expectedDailyDate,
    currentMonth: expectation.expectedMonth,
    reportMonth: expectation.expectedMonth,
    notDue: expectation.notDue,
    summary: makeSummary(groups),
    groups,
  };
}
