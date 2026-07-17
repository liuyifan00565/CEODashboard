import { queryRows } from './db.js';

const DATA_GROUPS = [
  { key: 'revenue', name: '日级经营回款', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_revenue_daily', dateColumn: 'stat_date' }] },
  { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · 月度数据', type: 'monthly', sources: [{ table: 'fact_revenue_channel_monthly', dateColumn: 'year_month' }] },
  { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_revenue_order', dateColumn: 'stat_date' }] },
  { key: 'target', name: '目标数据', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_target_monthly', dateColumn: 'year_month' }] },
  { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 月度数据', type: 'monthly', sources: [
    { table: 'biz_channel_cost_monthly', dateColumn: 'year_month' },
    { table: 'biz_labor_cost_monthly', dateColumn: 'year_month' },
  ] },
  { key: 'opening', name: '开户数', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_opening_account_daily', dateColumn: 'stat_date' }] },
  { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_version_sales_daily', dateColumn: 'stat_date' }] },
  { key: 'renewal', name: '续费数据', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_renewal_daily', dateColumn: 'stat_date' }] },
  { key: 'computeTarget', name: '算力目标', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_compute_target_monthly', dateColumn: 'year_month' }] },
  { key: 'computeSync', name: '算力同步数据', structureLabel: '5 张事实表 · 日级数据', type: 'daily', sources: [
    { table: 'fact_compute_usage_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_customer_snapshot', dateColumn: 'snapshot_date' },
    { table: 'fact_compute_resource_health_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_usage_distribution_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_version_consumption_daily', dateColumn: 'stat_date' },
  ] },
  { key: 'delivery', name: '交付订单', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_delivery_order', dateColumn: 'delivery_date' }] },
  { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_delivery_target_monthly', dateColumn: 'year_month' }] },
];

const STATUS_LABELS = {
  updated: '今日已更新',
  current_month: '本月有数据',
  stale: '延迟',
  empty: '无数据',
  error: '异常',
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

function addOneYear(year) {
  return `${Number(year) + 1}-01-01`;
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

async function readDailySource(connection, source, year) {
  const start = `${year}-01-01`;
  const end = addOneYear(year);
  const rows = await queryRows(
    connection,
    `SELECT DATE_FORMAT(MAX(\`${source.dateColumn}\`), '%Y-%m-%d') AS latest_value, COUNT(*) AS row_count FROM \`${source.table}\` WHERE \`${source.dateColumn}\` >= ? AND \`${source.dateColumn}\` < ?`,
    [start, end],
  );
  return rows[0] ?? {};
}

async function readMonthlySource(connection, source, year) {
  const rows = await queryRows(
    connection,
    `SELECT MAX(\`${source.dateColumn}\`) AS latest_value, COUNT(*) AS row_count FROM \`${source.table}\` WHERE \`${source.dateColumn}\` LIKE ?`,
    [`${year}-%`],
  );
  return rows[0] ?? {};
}

function mapGroupStatus({ group, latestValue, rowCount, today, currentMonth }) {
  if (!rowCount || !latestValue) {
    return {
      status: 'empty',
      statusLabel: STATUS_LABELS.empty,
      lagDays: null,
    };
  }

  if (group.type === 'monthly') {
    const latestMonth = monthOf(latestValue);
    const current = latestMonth >= currentMonth;
    return {
      status: current ? 'current_month' : 'stale',
      statusLabel: current ? STATUS_LABELS.current_month : STATUS_LABELS.stale,
      lagDays: current ? 0 : diffMonthStartDays(latestMonth, currentMonth),
    };
  }

  const current = String(latestValue) >= today;
  return {
    status: current ? 'updated' : 'stale',
    statusLabel: current ? STATUS_LABELS.updated : STATUS_LABELS.stale,
    lagDays: current ? 0 : diffDays(String(latestValue), today),
  };
}

async function buildGroupSnapshot(connection, group, { year, today, currentMonth }) {
  const tables = group.sources.map((source) => source.table);
  try {
    const rows = await Promise.all(group.sources.map((source) => (
      group.type === 'monthly'
        ? readMonthlySource(connection, source, year)
        : readDailySource(connection, source, year)
    )));
    const sourceSnapshots = rows.map((row) => ({
      latestValue: row.latest_value ? String(row.latest_value).slice(0, group.type === 'monthly' ? 7 : 10) : '',
      rowCount: Number(row.row_count || 0),
    }));
    const hasEmptySource = sourceSnapshots.some((source) => !source.rowCount || !source.latestValue);
    const rowCount = sourceSnapshots.reduce((sum, source) => sum + source.rowCount, 0);
    const latestValue = hasEmptySource
      ? ''
      : sourceSnapshots.map((source) => source.latestValue).sort()[0];
    const status = mapGroupStatus({
      group,
      latestValue,
      rowCount: hasEmptySource ? 0 : rowCount,
      today,
      currentMonth,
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
  }, { total: 0, updated: 0, currentMonth: 0, stale: 0, empty: 0, error: 0 });
}

export async function buildUpdateMonitorSnapshot(connection, { year = 2026, now = new Date() } = {}) {
  const today = formatChinaDate(now);
  const currentMonth = monthOf(today);
  const groups = await Promise.all(DATA_GROUPS.map((group) => buildGroupSnapshot(connection, group, {
    year,
    today,
    currentMonth,
  })));
  return {
    checkedAt: now.toISOString(),
    today,
    currentMonth,
    summary: makeSummary(groups),
    groups,
  };
}
