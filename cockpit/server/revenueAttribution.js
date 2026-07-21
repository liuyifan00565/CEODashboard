// 更新时间: 2026-07-21
// 更新内容: 待归属回款人工标注 API：列出 ownership_level=pending 的回款明细，
// 支持逐笔标注为 个人/部门公共/公司公共（可附说明，如"领导转介绍"）。
// 人工标注写入事实表显式列，统一回款视图显式归属优先，导入回填不会覆盖。
import { createDbConnection, queryRows } from './db.js';
import { readJsonBody, sendJson } from './maintenanceImport.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { OWNERSHIP_LEVELS } from './revenueOwnership.js';

const ASSIGNABLE_LEVELS = Object.freeze(['personal', 'dept_public', 'company_public']);
const SOURCE_TABLES = Object.freeze({
  order: { table: 'fact_revenue_order', idColumn: 'order_id' },
  daily: { table: 'fact_revenue_daily', idColumn: 'id' },
});

function attributionError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export async function listPendingRevenue(connection, year) {
  const range = [`${year}-01-01`, `${Number(year) + 1}-01-01`];
  const [items, departments, staff] = await Promise.all([
    queryRows(connection, `
      SELECT v.source_kind, v.source_id, v.stat_date, v.order_type,
             ROUND(v.recovered_amount_yuan, 2) AS recovered_amount_yuan,
             o.customer_name, o.order_no, o.remark AS order_remark,
             COALESCE(o.attribution_note, d.attribution_note) AS attribution_note
      FROM v_revenue_gross_canonical v
      LEFT JOIN fact_revenue_order o
        ON v.source_kind COLLATE utf8mb4_0900_ai_ci = 'order' AND o.order_id = v.source_id
      LEFT JOIN fact_revenue_daily d
        ON v.source_kind COLLATE utf8mb4_0900_ai_ci = 'daily' AND d.id = v.source_id
      WHERE v.ownership_level COLLATE utf8mb4_0900_ai_ci = 'pending'
        AND v.source_kind COLLATE utf8mb4_0900_ai_ci IN ('order', 'daily')
        AND v.stat_date >= ? AND v.stat_date < ?
      ORDER BY v.stat_date, v.source_kind, v.source_id
    `, range),
    queryRows(connection, 'SELECT department_id, department_name FROM dim_department WHERE is_enabled = 1 ORDER BY department_name'),
    queryRows(connection, `
      SELECT s.staff_id, s.staff_name, s.department_id, d.department_name
      FROM dim_staff s
      LEFT JOIN dim_department d ON d.department_id = s.department_id
      WHERE s.is_enabled = 1 AND s.department_id IS NOT NULL
      ORDER BY d.department_name, s.staff_name
    `),
  ]);
  return {
    items: items.map((row) => ({
      sourceKind: row.source_kind,
      sourceId: String(row.source_id),
      statDate: row.stat_date instanceof Date
        ? row.stat_date.toISOString().slice(0, 10)
        : String(row.stat_date).slice(0, 10),
      amountYuan: Number(row.recovered_amount_yuan || 0),
      orderType: row.order_type,
      customerName: row.customer_name || '',
      orderNo: row.order_no || '',
      remark: row.order_remark || '',
      attributionNote: row.attribution_note || '',
    })),
    departments: departments.map((row) => ({ id: String(row.department_id), name: row.department_name })),
    staff: staff.map((row) => ({
      id: String(row.staff_id),
      name: row.staff_name,
      departmentId: String(row.department_id),
      departmentName: row.department_name || '',
    })),
  };
}

function normalizeAssignment(item, index, { departmentIds, staffById }) {
  const label = `第 ${index + 1} 笔`;
  const sourceKind = String(item?.sourceKind || '');
  if (!Object.hasOwn(SOURCE_TABLES, sourceKind)) throw attributionError(`${label}：来源类型非法`);
  const sourceId = String(item?.sourceId || '');
  if (!/^[1-9]\d*$/.test(sourceId)) throw attributionError(`${label}：记录标识非法`);
  const ownershipLevel = String(item?.ownershipLevel || '');
  if (!ASSIGNABLE_LEVELS.includes(ownershipLevel)) {
    throw attributionError(`${label}：归属类型必须是 个人/部门公共/公司公共 之一`);
  }
  const note = String(item?.note || '').trim().slice(0, 255) || null;

  if (ownershipLevel === 'personal') {
    const staffId = String(item?.staffId || '');
    const staffRow = staffById.get(staffId);
    if (!staffRow) throw attributionError(`${label}：归个人时必须选择有效人员`);
    return { sourceKind, sourceId, ownershipLevel, departmentId: staffRow.departmentId, staffId, note };
  }
  if (ownershipLevel === 'dept_public') {
    const departmentId = String(item?.departmentId || '');
    if (!departmentIds.has(departmentId)) throw attributionError(`${label}：部门公共时必须选择有效部门`);
    return { sourceKind, sourceId, ownershipLevel, departmentId, staffId: null, note };
  }
  // company_public：不落部门、不落人员，只计入公司合计。
  return { sourceKind, sourceId, ownershipLevel, departmentId: null, staffId: null, note };
}

export async function assignPendingRevenue(connection, items) {
  if (!Array.isArray(items) || !items.length) throw attributionError('没有需要标注的记录');
  if (items.length > 500) throw attributionError('单次最多标注 500 笔');

  const [departments, staff] = await Promise.all([
    queryRows(connection, 'SELECT department_id FROM dim_department WHERE is_enabled = 1'),
    queryRows(connection, 'SELECT staff_id, department_id FROM dim_staff WHERE is_enabled = 1 AND department_id IS NOT NULL'),
  ]);
  const departmentIds = new Set(departments.map((row) => String(row.department_id)));
  const staffById = new Map(staff.map((row) => [String(row.staff_id), { departmentId: String(row.department_id) }]));

  const normalized = items.map((item, index) => normalizeAssignment(item, index, { departmentIds, staffById }));

  let updated = 0;
  await connection.beginTransaction();
  try {
    for (const assignment of normalized) {
      const { table, idColumn } = SOURCE_TABLES[assignment.sourceKind];
      // 只允许标注仍处于待归属状态的行（显式 pending 或从未标注），不改动已有明确归属的记录。
      const [result] = await connection.execute(`
        UPDATE ${table}
        SET ownership_level = ?, department_id = ?, staff_id = COALESCE(?, staff_id), attribution_note = ?
        WHERE ${idColumn} = ?
          AND (ownership_level = 'pending' OR ownership_level IS NULL)
      `, [
        assignment.ownershipLevel,
        assignment.departmentId,
        assignment.staffId,
        assignment.note,
        assignment.sourceId,
      ]);
      updated += result?.affectedRows ?? 0;
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
  return { updated, requested: normalized.length };
}

export async function handlePendingRevenueListRequest(req, res, { connectionFactory = createDbConnection } = {}) {
  const url = new URL(req.url, 'http://localhost');
  const year = String(url.searchParams.get('year') || '');
  if (!/^\d{4}$/.test(year)) {
    sendJson(res, 400, { error: 'year 必须是四位年份' });
    return;
  }
  let connection;
  try {
    connection = await connectionFactory();
    const data = await listPendingRevenue(connection, year);
    sendJson(res, 200, { data });
  } catch (error) {
    sendJson(res, Number(error?.statusCode) === 400 ? 400 : 500, { error: `待归属明细加载失败：${error.message}` });
  } finally {
    await connection?.end?.();
  }
}

export async function handlePendingRevenueAssignRequest(req, res, { connectionFactory = createDbConnection } = {}) {
  let connection;
  try {
    const body = await readJsonBody(req);
    connection = await connectionFactory();
    const result = await withBusinessWriteLock(connection, () => assignPendingRevenue(connection, body?.items));
    sendJson(res, 200, { data: result });
  } catch (error) {
    sendJson(res, Number(error?.statusCode) === 400 ? 400 : 500, { error: error.message });
  } finally {
    await connection?.end?.();
  }
}

export { ASSIGNABLE_LEVELS, OWNERSHIP_LEVELS };
