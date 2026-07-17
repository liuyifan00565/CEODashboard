import { queryRows } from './db.js';

const DATA_GROUPS = [
  { key: 'revenue', name: '经营回款', table: 'v_revenue_gross_canonical', type: 'daily', dateColumn: 'stat_date', canonicalRevenue: true },
  { key: 'target', name: '目标数据', table: 'biz_target_monthly', type: 'monthly', dateColumn: 'year_month' },
  { key: 'cost', name: '渠道成本', table: 'biz_channel_cost_monthly', type: 'monthly', dateColumn: 'year_month' },
  { key: 'opening', name: '开户数', table: 'fact_opening_account_daily', type: 'daily', dateColumn: 'stat_date' },
  { key: 'versionSales', name: '版本销售', table: 'fact_version_sales_daily', type: 'daily', dateColumn: 'stat_date' },
  { key: 'renewal', name: '续费数据', table: 'fact_renewal_daily', type: 'daily', dateColumn: 'stat_date' },
  { key: 'computeUsage', name: '算力用量', table: 'fact_compute_usage_daily', type: 'daily', dateColumn: 'stat_date' },
  // 同步脚本写入的是 fact_compute_customer_snapshot（按 snapshot_date 每日快照），
  // 旧表 fact_compute_customer_daily 已无写入方，监控它会永远显示"延迟"。
  { key: 'computeCustomer', name: '算力客户', table: 'fact_compute_customer_snapshot', type: 'daily', dateColumn: 'snapshot_date' },
  { key: 'presaleTrial', name: '售前试用主记录', table: 'fact_presale_trial', type: 'freshness', dateColumn: 'updated_at', seedFilter: "`data_origin` <> 'local_seed'" },
  { key: 'presaleBehavior', name: '售前试用行为', table: 'fact_presale_trial_behavior', type: 'freshness', dateColumn: 'created_at', seedFilter: "`trial_id` IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" },
  { key: 'presaleAssignment', name: '售前人员归属', table: 'fact_presale_trial_assignment', type: 'freshness', dateColumn: 'created_at', seedFilter: "`trial_id` IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" },
  { key: 'presaleExtension', name: '售前延期流水', table: 'fact_presale_trial_extension', type: 'freshness', dateColumn: 'created_at', seedFilter: "`trial_id` IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> 'local_seed')" },
  { key: 'deliveryTarget', name: '交付目标', table: 'biz_delivery_target_monthly', type: 'monthly', dateColumn: 'year_month' },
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

async function readDailyGroup(connection, group, expectation) {
  const seedFilter = group.seedFilter ? `${group.seedFilter} AND ` : '';
  const rows = await queryRows(
    connection,
    `SELECT DATE_FORMAT(MAX(\`${group.dateColumn}\`), '%Y-%m-%d') AS latest_value, COUNT(*) AS row_count FROM \`${group.table}\` WHERE ${seedFilter}\`${group.dateColumn}\` >= ? AND \`${group.dateColumn}\` < ?`,
    [expectation.periodStart, expectation.periodEnd],
  );
  return rows[0] ?? {};
}

async function readCanonicalRevenueGroup(connection, expectation) {
  const [rows, aheadRows] = await Promise.all([
    queryRows(connection, `
      SELECT DATE_FORMAT(MAX(stat_date), '%Y-%m-%d') AS latest_value,
             COUNT(*) AS row_count,
             GROUP_CONCAT(DISTINCT source_kind ORDER BY source_kind SEPARATOR ',') AS source_kind
      FROM v_revenue_gross_canonical
      WHERE stat_date >= ? AND stat_date < ?
    `, [expectation.periodStart, expectation.periodEnd]),
    queryRows(connection, `
      SELECT
        (SELECT COUNT(*) FROM fact_revenue_daily WHERE stat_date >= ? AND stat_date < ?)
        + (SELECT COUNT(*) FROM fact_revenue_order WHERE stat_date >= ? AND stat_date < ?)
        + (SELECT COUNT(*) FROM fact_revenue_channel_monthly WHERE \`year_month\` >= ? AND \`year_month\` < ?)
        + (SELECT COUNT(*) FROM fact_revenue_monthly_override WHERE \`year_month\` >= ? AND \`year_month\` < ?)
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

async function readMonthlyGroup(connection, group, year, expectation) {
  const rows = await queryRows(
    connection,
    `SELECT MAX(\`${group.dateColumn}\`) AS latest_value,
            COUNT(*) AS row_count,
            SUM(\`${group.dateColumn}\` = ?) AS expected_count
     FROM \`${group.table}\`
     WHERE \`${group.dateColumn}\` LIKE ?`,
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
  try {
    const row = group.canonicalRevenue
      ? await readCanonicalRevenueGroup(connection, expectation)
      : group.type === 'monthly'
        ? await readMonthlyGroup(connection, group, year, expectation)
        : await readDailyGroup(connection, group, expectation);
    const latestValue = row.latest_value ? String(row.latest_value).slice(0, group.type === 'monthly' ? 7 : 10) : '';
    const rowCount = Number(row.row_count || 0);
    const expectedCount = Number(row.expected_count || 0);
    const aheadCount = Number(row.ahead_count || 0);
    const status = mapGroupStatus({ group, latestValue, rowCount, expectedCount, aheadCount, expectation, today });
    return {
      key: group.key,
      name: group.name,
      table: group.table,
      type: group.type,
      latestValue,
      rowCount,
      expectedCount,
      aheadCount,
      sourceKind: row.source_kind ? String(row.source_kind) : '',
      ...status,
    };
  } catch (err) {
    return {
      key: group.key,
      name: group.name,
      table: group.table,
      type: group.type,
      latestValue: '',
      rowCount: 0,
      status: 'error',
      statusLabel: STATUS_LABELS.error,
      lagDays: null,
      error: err.message,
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
