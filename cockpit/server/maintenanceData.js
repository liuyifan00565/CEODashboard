/*
 Update time: 2026-07-15 16:18 CST
 Update content: Removed request-time cost migration; reads now require the explicit database migration baseline.
*/
import { createDbConnection, queryRows } from './db.js';
import { buildUpdateMonitorSnapshot } from './maintenanceUpdateMonitor.js';
import {
  buildTargetSnapshot,
  buildCostSnapshot,
  buildOrgSnapshot,
  buildChannelSnapshot,
} from './maintenanceMappers.js';

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function parseYear(yearStr) {
  const y = Number(yearStr);
  if (Number.isInteger(y) && y >= 2000 && y <= 2100) return y;
  return 2026;
}

async function readTarget(connection, year) {
  const [departments, staff, targets, revenue] = await Promise.all([
    queryRows(connection, 'SELECT department_id, department_name, parent_id, is_enabled FROM dim_department'),
    queryRows(connection, 'SELECT staff_id, staff_name, department_id, is_sales, is_delivery, is_success, is_enabled, external_bi_user_id FROM dim_staff WHERE is_sales = 1 AND department_id IS NOT NULL AND is_enabled = 1'),
    queryRows(connection, "SELECT `year_month`, department_id, staff_id, target_amount_yuan, target_opening_count, target_order_count FROM v_target_monthly_effective WHERE `year_month` LIKE ?", [`${year}-%`]),
    queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS ym,
             r.source_kind,
             r.department_id,
             r.staff_id,
             SUM(r.recovered_amount_yuan) AS amt,
             SUM(r.order_count) AS deals,
             SUM(COALESCE(r.actual_opening_count, 0)) AS openings
      FROM v_revenue_gross_canonical r
      WHERE r.stat_date BETWEEN ? AND ?
      GROUP BY r.source_kind, r.department_id, r.staff_id, ym
    `, [`${year}-01-01`, `${year}-12-31`]),
  ]);
  return buildTargetSnapshot({ departments, staff, targets, revenue });
}

async function readCost(connection, year) {
  const [channels, costs, revenue, labor] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_name, parent_id, is_enabled FROM dim_channel WHERE is_enabled = 1'),
    queryRows(connection, `
      WITH refund_by_channel AS (
        SELECT \`year_month\`, channel_id, SUM(refund_amount_yuan) AS refund_amount_yuan
        FROM v_revenue_refund_canonical
        WHERE \`year_month\` LIKE ?
        GROUP BY \`year_month\`, channel_id
      ), cost_refund_keys AS (
        SELECT \`year_month\`, channel_id
        FROM biz_channel_cost_monthly
        WHERE \`year_month\` LIKE ?
        UNION
        SELECT \`year_month\`, channel_id
        FROM refund_by_channel
      )
      SELECT k.\`year_month\`, k.channel_id,
             c.operations_amount_yuan,
             c.labor_amount_yuan,
             COALESCE(r.refund_amount_yuan, 0) AS refund_amount_yuan
      FROM cost_refund_keys k
      LEFT JOIN biz_channel_cost_monthly c
        ON c.\`year_month\` = k.\`year_month\` AND c.channel_id <=> k.channel_id
      LEFT JOIN refund_by_channel r
        ON r.\`year_month\` = k.\`year_month\` AND r.channel_id <=> k.channel_id
    `, [`${year}-%`, `${year}-%`]),
    queryRows(connection, "SELECT DATE_FORMAT(stat_date, '%Y-%m') AS ym, channel_id, SUM(recovered_amount_yuan) AS amt, SUM(order_count) AS deals FROM v_revenue_gross_canonical WHERE stat_date BETWEEN ? AND ? GROUP BY channel_id, ym", [`${year}-01-01`, `${year}-12-31`]),
    queryRows(connection, "SELECT `year_month`, cost_type, amount_yuan FROM biz_labor_cost_monthly WHERE `year_month` LIKE ? AND cost_type = 'marketing'", [`${year}-%`]),
  ]);
  return buildCostSnapshot({ channels, costs, revenue, labor });
}

async function readOrg(connection) {
  const [departments, staff] = await Promise.all([
    queryRows(connection, 'SELECT department_id, department_name, parent_id, is_enabled FROM dim_department'),
    queryRows(connection, 'SELECT staff_id, staff_name, department_id, is_sales, is_delivery, is_success, is_enabled, external_bi_user_id FROM dim_staff'),
  ]);
  return buildOrgSnapshot({ departments, staff });
}

async function readChannel(connection) {
  const [channels, sources] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_name, parent_id, is_enabled FROM dim_channel WHERE is_enabled = 1'),
    queryRows(connection, 'SELECT source_id, source_code, source_name, channel_id, is_excluded FROM dim_channel_source'),
  ]);
  return buildChannelSnapshot({ channels, sources });
}

const READERS = {
  'update-monitor-maintenance': (conn, year) => buildUpdateMonitorSnapshot(conn, { year }),
  'target-maintenance': (conn, year) => readTarget(conn, year),
  'cost-maintenance': (conn, year) => readCost(conn, year),
  'org-maintenance': (conn) => readOrg(conn),
  'channel-maintenance': (conn) => readChannel(conn),
};

/** GET /api/maintenance/data?page=<pageKey>&year=<YYYY> */
export async function handleMaintenanceDataRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const page = url.searchParams.get('page');
  const year = parseYear(url.searchParams.get('year'));
  const reader = page ? READERS[page] : null;
  if (!reader) {
    sendJson(res, 400, { error: `未配置的维护页：${page || '(空)'}` });
    return;
  }

  let connection;
  try {
    connection = await createDbConnection();
    const data = await reader(connection, year);
    sendJson(res, 200, { page, year, data });
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: `数据维护读接口异常：${err.message}` });
    }
  } finally {
    await connection?.end();
  }
}
