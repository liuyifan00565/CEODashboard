import { createDbConnection, queryRows } from './db.js';
import { buildUpdateMonitorSnapshot } from './maintenanceUpdateMonitor.js';
import {
  buildTargetSnapshot,
  buildCostSnapshot,
  buildOrgSnapshot,
  buildChannelSnapshot,
  buildDeliverySnapshot,
} from './maintenanceMappers.js';
import { getRevenueActualWritePolicy } from './revenueActualWritePolicy.js';
import { chinaReportingDate } from './reportingCutoff.js';
import { CEO_RESTRICTED_MAINTENANCE_PAGES } from '../src/lib/permissions.js';

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function parseYear(yearStr, now = Date.now()) {
  const y = Number(yearStr);
  if (Number.isInteger(y) && y >= 2000 && y <= 2100) return y;
  return reportingYearForNow(now);
}

export function reportingYearForNow(now = Date.now()) {
  return new Date(now + 8 * 3600 * 1000 - 86400000).getUTCFullYear();
}

export function reportingRangeForYear(year, now = Date.now()) {
  const shifted = new Date(now + 8 * 3600 * 1000);
  const todayYear = shifted.getUTCFullYear();
  const today = `${todayYear}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
  const start = `${year}-01-01`;
  if (year < todayYear) return { start, endExclusive: `${year + 1}-01-01` };
  if (year > todayYear) return { start, endExclusive: start };
  return { start, endExclusive: today };
}

async function readTarget(connection, year, now = Date.now()) {
  const reportingRange = reportingRangeForYear(year, now);
  const [departments, staff, targets, revenue, openingFacts, orderFacts, actualWritePolicy, financeTotals, detailTotals] = await Promise.all([
    queryRows(connection, 'SELECT department_id, department_name, parent_id, is_enabled FROM dim_department'),
    queryRows(connection, 'SELECT staff_id, staff_name, department_id, is_sales, is_delivery, is_success, is_enabled, external_bi_user_id FROM dim_staff WHERE is_sales = 1 AND department_id IS NOT NULL AND is_enabled = 1'),
    queryRows(connection, 'SELECT year_month, department_id, staff_id, target_amount_yuan, target_opening_count, target_order_count FROM v_target_monthly_effective WHERE year_month LIKE ?', [`${year}-%`]),
    queryRows(connection, `
      SELECT to_char(r.stat_date, 'YYYY-MM') AS ym,
             r.source_kind,
             r.department_id,
             r.staff_id,
             r.ownership_level,
             SUM(r.recovered_amount_yuan) AS amt,
             SUM(r.order_count) AS deals,
             SUM(COALESCE(r.actual_opening_count, 0)) AS openings
      FROM v_revenue_gross_canonical r
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY r.source_kind, r.department_id, r.staff_id, r.ownership_level, ym
    `, [reportingRange.start, reportingRange.endExclusive]),
    queryRows(connection, `
      SELECT to_char(o.stat_date, 'YYYY-MM') AS ym,
             'opening_fact' AS source_kind,
             COALESCE(channel_department.department_id, channel_department_alias.department_id, staff.department_id) AS department_id,
             o.staff_id,
             0 AS amt,
             0 AS deals,
             SUM(o.opening_count) AS openings
      FROM fact_opening_account_daily o
      LEFT JOIN dim_staff staff ON staff.staff_id = o.staff_id
      LEFT JOIN dim_channel staff_channel ON staff_channel.channel_key = staff.channel_key
      LEFT JOIN dim_channel channel_row ON channel_row.channel_id = COALESCE(o.channel_id, staff_channel.channel_id)
      LEFT JOIN dim_department channel_department
        ON channel_department.department_code = CASE channel_row.channel_key
          WHEN 'online' THEN 'online-sales'
          WHEN 'south' THEN 'south-sales'
          WHEN 'east' THEN 'east-sales'
          WHEN 'agent' THEN 'agent-sales'
          ELSE NULL
        END
      LEFT JOIN dim_department channel_department_alias
        ON channel_department_alias.department_code = CASE channel_row.channel_key
          WHEN 'south' THEN 'south-region'
          WHEN 'east' THEN 'east-region'
          ELSE NULL
        END
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY ym, COALESCE(channel_department.department_id, channel_department_alias.department_id, staff.department_id), o.staff_id
    `, [reportingRange.start, reportingRange.endExclusive]),
    queryRows(connection, `
      SELECT to_char(o.stat_date, 'YYYY-MM') AS ym,
             'order_fact' AS source_kind,
             COALESCE(o.department_id, channel_department.department_id, channel_department_alias.department_id, staff.department_id) AS department_id,
             o.staff_id,
             SUM(o.sales_amount_yuan) AS amt,
             COUNT(*) AS deals,
             0 AS openings
      FROM fact_revenue_order o
      LEFT JOIN dim_staff staff ON staff.staff_id = o.staff_id
      LEFT JOIN dim_channel staff_channel ON staff_channel.channel_key = staff.channel_key
      LEFT JOIN dim_channel channel_row ON channel_row.channel_id = COALESCE(o.channel_id, staff_channel.channel_id)
      LEFT JOIN dim_department channel_department
        ON channel_department.department_code = CASE channel_row.channel_key
          WHEN 'online' THEN 'online-sales'
          WHEN 'south' THEN 'south-sales'
          WHEN 'east' THEN 'east-sales'
          WHEN 'agent' THEN 'agent-sales'
          ELSE NULL
        END
      LEFT JOIN dim_department channel_department_alias
        ON channel_department_alias.department_code = CASE channel_row.channel_key
          WHEN 'south' THEN 'south-region'
          WHEN 'east' THEN 'east-region'
          ELSE NULL
        END
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY ym, COALESCE(o.department_id, channel_department.department_id, channel_department_alias.department_id, staff.department_id), o.staff_id
    `, [reportingRange.start, reportingRange.endExclusive]),
    getRevenueActualWritePolicy(connection, year),
    // 财务对账基准：公司月度业绩导入的财务确认总额（record_level='total'），只对账、不覆盖明细。
    queryRows(connection, `
      SELECT year_month AS ym, ROUND(SUM(gross_amount_yuan), 2) AS finance_total_yuan
      FROM fact_revenue_channel_monthly
      WHERE record_level = 'total' AND year_month LIKE ?
      GROUP BY year_month
      ORDER BY year_month
    `, [`${year}-%`]),
    // 已登记回款明细：订单明细 + 日报事实的逐笔登记合计（不含部门月度手填），用于计算待解释差额。
    queryRows(connection, `
      SELECT to_char(t.stat_date, 'YYYY-MM') AS ym, ROUND(SUM(t.amount_yuan), 2) AS detail_total_yuan
      FROM (
        SELECT stat_date, sales_amount_yuan AS amount_yuan FROM fact_revenue_order
        WHERE stat_date >= ? AND stat_date < ?
        UNION ALL
        SELECT stat_date, recovered_amount_yuan FROM fact_revenue_daily
        WHERE stat_date >= ? AND stat_date < ? AND order_type <> 'manual_department'
      ) t
      GROUP BY to_char(t.stat_date, 'YYYY-MM')
    `, [reportingRange.start, reportingRange.endExclusive, reportingRange.start, reportingRange.endExclusive]),
  ]);
  const hasCanonicalOrderRevenue = revenue.some((row) => row.source_kind === 'order');
  const normalizedRevenue = revenue.map((row) => ({
    ...row,
    amt: orderFacts.length && row.source_kind === 'order' ? 0 : row.amt,
    openings: openingFacts.length ? 0 : row.openings,
    deals: orderFacts.length ? 0 : row.deals,
  }));
  const normalizedOrderFacts = orderFacts.map((row) => ({
    ...row,
    amt: hasCanonicalOrderRevenue ? row.amt : 0,
  }));
  // 财务确认总额 − 已登记回款明细 = 待解释差额；只在导入过财务总额的月份产出对账行。
  const detailByMonth = new Map(detailTotals.map((row) => [row.ym, Number(row.detail_total_yuan) || 0]));
  const financeReconciliation = financeTotals.map((row) => {
    const financeTotalYuan = Number(row.finance_total_yuan) || 0;
    const detailTotalYuan = detailByMonth.get(row.ym) ?? 0;
    return {
      yearMonth: row.ym,
      financeTotalYuan,
      detailTotalYuan,
      gapYuan: Math.round((financeTotalYuan - detailTotalYuan) * 100) / 100,
    };
  });
  return {
    ...buildTargetSnapshot({
      departments,
      staff,
      targets,
      revenue: [...normalizedRevenue, ...openingFacts, ...normalizedOrderFacts],
    }),
    actualWritePolicy,
    reportingDate: chinaReportingDate(now),
    financeReconciliation,
  };
}

async function readCost(connection, year) {
  const reportingRange = reportingRangeForYear(year);
  const [channels, costs, revenue, labor] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_name, parent_id, is_enabled FROM dim_channel WHERE is_enabled = 1'),
    queryRows(connection, `
      WITH refund_by_channel AS (
        SELECT year_month, channel_id, SUM(refund_amount_yuan) AS refund_amount_yuan
        FROM v_revenue_refund_canonical
        WHERE year_month LIKE ?
        GROUP BY year_month, channel_id
      ), cost_refund_keys AS (
        SELECT year_month, channel_id
        FROM biz_channel_cost_monthly
        WHERE year_month LIKE ?
        UNION
        SELECT year_month, channel_id
        FROM refund_by_channel
      )
      SELECT k.year_month, k.channel_id,
             c.operations_amount_yuan,
             c.labor_amount_yuan,
             (c.refund_amount_yuan IS NOT NULL)::int AS refund_configured,
             COALESCE(r.refund_amount_yuan, 0) AS refund_amount_yuan
      FROM cost_refund_keys k
      LEFT JOIN biz_channel_cost_monthly c
        ON c.year_month = k.year_month AND c.channel_id IS NOT DISTINCT FROM k.channel_id
      LEFT JOIN refund_by_channel r
        ON r.year_month = k.year_month AND r.channel_id IS NOT DISTINCT FROM k.channel_id
    `, [`${year}-%`, `${year}-%`]),
    queryRows(connection, "SELECT to_char(stat_date, 'YYYY-MM') AS ym, channel_id, SUM(recovered_amount_yuan) AS amt, SUM(order_count) AS deals FROM v_revenue_gross_canonical WHERE stat_date >= ? AND stat_date < ? GROUP BY channel_id, ym", [reportingRange.start, reportingRange.endExclusive]),
    queryRows(connection, "SELECT year_month, cost_type, amount_yuan FROM biz_labor_cost_monthly WHERE year_month LIKE ? AND cost_type IN ('sales', 'marketing', 'delivery')", [`${year}-%`]),
  ]);
  return buildCostSnapshot({ channels, costs, revenue, labor });
}

async function readOrg(connection, year) {
  const [departments, staff, salesPerformance, deliveryPerformance] = await Promise.all([
    queryRows(connection, 'SELECT department_id, department_code, department_name, parent_id, is_enabled FROM dim_department'),
    queryRows(connection, 'SELECT staff_id, staff_code, staff_name, department_id, is_sales, is_delivery, is_success, is_enabled, external_bi_user_id FROM dim_staff'),
    queryRows(connection, `
      SELECT staff_id,
             COUNT(*) AS sales_order_count,
             SUM(sales_amount_yuan) AS sales_recovered_yuan
      FROM fact_revenue_order
      WHERE staff_id IS NOT NULL AND stat_date >= ? AND stat_date < ?
      GROUP BY staff_id
    `, [`${year}-01-01`, `${year + 1}-01-01`]),
    queryRows(connection, `
      SELECT engineer_id AS staff_id,
             COUNT(*) AS delivery_order_count,
             SUM(order_price_yuan) AS delivery_value_yuan
      FROM fact_delivery_order
      WHERE delivery_date >= ? AND delivery_date < ?
      GROUP BY engineer_id
    `, [`${year}-01-01`, `${year + 1}-01-01`]),
  ]);
  return buildOrgSnapshot({ departments, staff, salesPerformance, deliveryPerformance, performanceYear: year });
}

export async function readDeliveryMaintenance(connection, year) {
  const [orders, targets, engineers] = await Promise.all([
    queryRows(connection, `
      SELECT delivery.delivery_order_id,
             delivery.delivery_order_code,
             delivery.delivery_date,
             delivery.engineer_id,
             staff.staff_name AS engineer_name,
             delivery.customer_name,
             delivery.order_price_yuan,
             delivery.knowledge_base_configured
      FROM fact_delivery_order delivery
      LEFT JOIN dim_staff staff ON staff.staff_id = delivery.engineer_id
      WHERE delivery.delivery_date >= ? AND delivery.delivery_date < ?
      ORDER BY delivery.delivery_date DESC, delivery.delivery_order_id DESC
    `, [`${year}-01-01`, `${year + 1}-01-01`]),
    queryRows(connection, `
      SELECT target.delivery_target_id,
             target.year_month,
             target.engineer_id,
             staff.staff_name AS engineer_name,
             target.target_count
      FROM biz_delivery_target_monthly target
      LEFT JOIN dim_staff staff ON staff.staff_id = target.engineer_id
      WHERE target.year_month LIKE ?
      ORDER BY target.year_month DESC, target.engineer_id
    `, [`${year}-%`]),
    queryRows(connection, `
      SELECT staff_id, staff_name
      FROM dim_staff
      WHERE is_delivery = 1 AND is_enabled = 1
      ORDER BY staff_name, staff_id
    `),
  ]);
  return buildDeliverySnapshot({ orders, targets, engineers });
}

async function readChannel(connection) {
  const [channels, sources] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_name, parent_id, is_enabled FROM dim_channel WHERE is_enabled = 1'),
    queryRows(connection, 'SELECT source_id, source_code, source_name, channel_id, is_excluded FROM dim_channel_source'),
  ]);
  return buildChannelSnapshot({ channels, sources });
}

async function readPresaleTrialMaintenance(connection) {
  const [trialRows, behaviorRows, assignmentRows, extensionRows] = await Promise.all([
    queryRows(connection, `
      SELECT COUNT(*) AS row_count,
             SUM(CASE WHEN data_origin <> 'local_seed' THEN 1 ELSE 0 END) AS business_count,
             SUM(CASE WHEN data_origin = 'local_seed' THEN 1 ELSE 0 END) AS seed_count,
             MAX(updated_at) AS latest_value
      FROM fact_presale_trial
    `),
    queryRows(connection, `
      SELECT COUNT(*) AS row_count, MAX(behavior.created_at) AS latest_value
      FROM fact_presale_trial_behavior behavior
      JOIN fact_presale_trial trial ON trial.trial_id = behavior.trial_id
      WHERE trial.data_origin <> 'local_seed'
    `),
    queryRows(connection, `
      SELECT COUNT(*) AS row_count, MAX(assignment.created_at) AS latest_value
      FROM fact_presale_trial_assignment assignment
      JOIN fact_presale_trial trial ON trial.trial_id = assignment.trial_id
      WHERE trial.data_origin <> 'local_seed'
    `),
    queryRows(connection, `
      SELECT COUNT(*) AS row_count, MAX(extension.created_at) AS latest_value
      FROM fact_presale_trial_extension extension
      JOIN fact_presale_trial trial ON trial.trial_id = extension.trial_id
      WHERE trial.data_origin <> 'local_seed'
    `),
  ]);
  const main = trialRows[0] || {};
  const countRow = (key, name, table, row) => ({
    key,
    name,
    table,
    rowCount: Number(row?.row_count || 0),
    latestValue: row?.latest_value ? String(row.latest_value).slice(0, 19) : '',
  });
  return {
    businessTrials: Number(main.business_count || 0),
    seedTrials: Number(main.seed_count || 0),
    counts: [
      countRow('trials', '试用主记录（全部）', 'fact_presale_trial', main),
      countRow('behaviors', '真实试用行为', 'fact_presale_trial_behavior', behaviorRows[0]),
      countRow('assignments', '真实人员归属', 'fact_presale_trial_assignment', assignmentRows[0]),
      countRow('extensions', '真实延期流水', 'fact_presale_trial_extension', extensionRows[0]),
    ],
  };
}

const READERS = {
  'update-monitor-maintenance': (conn, year) => buildUpdateMonitorSnapshot(conn, { year }),
  'target-maintenance': (conn, year, now) => readTarget(conn, year, now),
  'cost-maintenance': (conn, year) => readCost(conn, year),
  'org-maintenance': (conn, year) => readOrg(conn, year),
  'channel-maintenance': (conn) => readChannel(conn),
  'delivery-maintenance': (conn, year) => readDeliveryMaintenance(conn, year),
  'presale-trial-maintenance': (conn) => readPresaleTrialMaintenance(conn),
};

/** GET /api/maintenance/data?page=<pageKey>&year=<YYYY> */
export async function handleMaintenanceDataRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const page = url.searchParams.get('page');
  const now = Date.now();
  const year = parseYear(url.searchParams.get('year'), now);
  const reader = page ? READERS[page] : null;
  if (!reader) {
    sendJson(res, 400, { error: `未配置的维护页：${page || '(空)'}` });
    return;
  }
  // CEO 是经营视角：主数据与业务导入页在菜单隐藏之外，数据接口同样拒绝，防止绕过前端直连。
  if (req.user?.role === 'ceo' && CEO_RESTRICTED_MAINTENANCE_PAGES.includes(page)) {
    sendJson(res, 403, { error: 'CEO 账号无权访问该维护页' });
    return;
  }

  let connection;
  try {
    connection = await createDbConnection();
    const data = await reader(connection, year, now);
    sendJson(res, 200, { page, year, data });
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: `数据维护读接口异常：${err.message}` });
    }
  } finally {
    await connection?.end();
  }
}
