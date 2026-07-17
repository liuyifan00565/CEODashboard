import { createDbConnection, queryRows } from './db.js';
import { WAN_TO_YUAN, readJsonBody, sendJson, resolveDepartmentChannelId } from './maintenanceImport.js';
import { buildDepartmentChannelKeyMap } from './departmentChannel.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { getRevenueActualWritePolicy } from './revenueActualWritePolicy.js';
import { chinaReportingMonth, isActualMonthDue } from './reportingCutoff.js';

function isTempId(value, prefix) {
  return String(value || '').startsWith(prefix);
}

function normalizeNullableId(value) {
  return value == null || value === '' ? null : String(value);
}

function requiredInsertId(result, tableName) {
  const id = String(result?.insertId ?? '');
  if (!/^[1-9]\d*$/.test(id)) throw new Error(`${tableName} 未返回有效自增主键`);
  return id;
}

async function insertChannelGroup(connection, { name, parentId, isEnabled }) {
  const [result] = await connection.execute(
    "INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (CONCAT('pending_', REPLACE(UUID(), '-', '')), ?, ?, ?)",
    [name, parentId, isEnabled],
  );
  const id = requiredInsertId(result, 'dim_channel');
  await connection.execute('UPDATE dim_channel SET channel_key = ? WHERE channel_id = ?', [`channel_${id}`, id]);
  return id;
}

async function saveNewChannelGroups(connection, groups = [], errors = []) {
  let written = 0;
  let skipped = 0;
  const newGroups = (Array.isArray(groups) ? groups : []).filter((group) => isTempId(group?.channel_id, 'new-channel-'));
  if (!newGroups.length) return { written, skipped, validChannelIds: new Set(), tempChannelIdMap: new Map() };
  const channelRows = await queryRows(connection, 'SELECT channel_id FROM dim_channel');
  const validChannelIds = new Set(channelRows.map((c) => String(c.channel_id)));
  const tempChannelIdMap = new Map();

  for (const group of newGroups) {
    const tempId = String(group.channel_id || '');
    if (!isTempId(tempId, 'new-channel-')) continue;
    const name = String(group.channel_name || '').trim();
    if (!name) {
      skipped += 1;
      errors.push({ field: 'channel_name', message: `新增渠道名称为空，跳过：${tempId}` });
      continue;
    }
    const rawParentId = normalizeNullableId(group.parent_id);
    const parentId = rawParentId == null ? null : (tempChannelIdMap.get(rawParentId) || rawParentId);
    if (parentId !== null && !validChannelIds.has(parentId)) {
      skipped += 1;
      errors.push({ field: 'parent_id', message: `上级渠道尚未落库（${parentId}），跳过新增渠道：${name}` });
      continue;
    }
    const id = await insertChannelGroup(connection, {
      name,
      parentId,
      isEnabled: group.is_enabled == null ? 1 : (group.is_enabled ? 1 : 0),
    });
    validChannelIds.add(String(id));
    tempChannelIdMap.set(tempId, String(id));
    written += 1;
  }

  return { written, skipped, validChannelIds, tempChannelIdMap };
}

/** 目标维护：按 (year_month, department_id, staff_id IS NULL) 部分列 upsert，仅写 target_amount_yuan。
 *  部门级目标：staff_id 置 NULL，channel_id 由部门解析。部门须存在于 dim_department 且启用。 */
function hasOwnValue(row, field) {
  return Object.prototype.hasOwnProperty.call(row || {}, field);
}

async function saveDepartmentTargetAmount(connection, { departmentId, yearMonth, channelId, amountWan }) {
  const amountYuan = WAN_TO_YUAN(amountWan);
  await connection.execute(
    `INSERT INTO biz_target_monthly
       (\`year_month\`, department_id, staff_id, channel_id, target_amount_yuan, target_opening_count, target_order_count)
     VALUES (?, ?, NULL, ?, ?, 0, 0)
     ON DUPLICATE KEY UPDATE
       channel_id = VALUES(channel_id),
       target_amount_yuan = VALUES(target_amount_yuan)`,
    [yearMonth, departmentId, channelId, amountYuan],
  );
}

async function saveDepartmentTargetCount(connection, { departmentId, yearMonth, channelId, field, value }) {
  const allowedFields = new Set(['target_opening_count', 'target_order_count']);
  if (!allowedFields.has(field)) throw new Error(`目标计数字段非法：${field}`);
  const openingCount = field === 'target_opening_count' ? Math.round(Number(value || 0)) : 0;
  const orderCount = field === 'target_order_count' ? Math.round(Number(value || 0)) : 0;
  await connection.execute(
    `INSERT INTO biz_target_monthly
       (\`year_month\`, department_id, staff_id, channel_id, target_amount_yuan, target_opening_count, target_order_count)
     VALUES (?, ?, NULL, ?, 0, ?, ?)
     ON DUPLICATE KEY UPDATE
       channel_id = VALUES(channel_id),
       ${field} = VALUES(${field})`,
    [yearMonth, departmentId, channelId, openingCount, orderCount],
  );
}

async function saveDepartmentActualAmount(connection, { departmentId, yearMonth, channelId, amountWan }) {
  const amountYuan = WAN_TO_YUAN(amountWan);
  await connection.execute(
    `INSERT INTO fact_revenue_monthly_override
       (\`year_month\`, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
     VALUES (?, ?, ?, ?, 0, 0)
     ON DUPLICATE KEY UPDATE
       channel_id = VALUES(channel_id),
       recovered_amount_yuan = VALUES(recovered_amount_yuan)`,
    [yearMonth, departmentId, channelId, amountYuan],
  );
}

async function saveDepartmentActualCount(connection, { departmentId, yearMonth, channelId, field, value }) {
  const allowedFields = new Set(['actual_opening_count', 'order_count']);
  if (!allowedFields.has(field)) throw new Error(`实际计数字段非法：${field}`);
  const openingCount = field === 'actual_opening_count' ? Math.round(Number(value || 0)) : 0;
  const orderCount = field === 'order_count' ? Math.round(Number(value || 0)) : 0;
  await connection.execute(
    `INSERT INTO fact_revenue_monthly_override
       (\`year_month\`, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
     VALUES (?, ?, ?, 0, ?, ?)
     ON DUPLICATE KEY UPDATE
       channel_id = VALUES(channel_id),
       ${field} = VALUES(${field})`,
    [yearMonth, departmentId, channelId, openingCount, orderCount],
  );
}

export async function saveTarget(connection, rows, { now = Date.now() } = {}) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  const actualWritePolicyByYear = new Map();
  for (const row of rows) {
    const departmentId = Number(row.department_id);
    const yearMonth = String(row.year_month || '');
    if (!Number.isInteger(departmentId) || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      skipped += 1;
      errors.push({ field: 'department_id|year_month', message: `目标行键非法，跳过：department_id=${row.department_id} year_month=${yearMonth}` });
      continue;
    }
    // 部门级目标：部门须存在且启用，staff_id 置 NULL，channel_id 由部门解析（与导入口径一致）
    const deptRows = await queryRows(connection, 'SELECT department_id, is_enabled FROM dim_department WHERE department_id = ? LIMIT 1', [departmentId]);
    const dept = deptRows[0];
    if (!dept) {
      skipped += 1;
      errors.push({ field: 'department_id', message: `组织不存在，跳过：department_id=${departmentId}` });
      continue;
    }
    if (Number(dept.is_enabled) !== 1) {
      skipped += 1;
      errors.push({ field: 'department_id', message: `department_id=${departmentId} 已停用，无法保存目标` });
      continue;
    }
    const channelId = await resolveDepartmentChannelId(connection, departmentId);
    let rowWritten = false;
    if (hasOwnValue(row, 'target_amount_wan')) {
      await saveDepartmentTargetAmount(connection, {
        departmentId,
        yearMonth,
        channelId,
        amountWan: row.target_amount_wan,
      });
      rowWritten = true;
    }
    if (hasOwnValue(row, 'target_opening_count')) {
      await saveDepartmentTargetCount(connection, {
        departmentId,
        yearMonth,
        channelId,
        field: 'target_opening_count',
        value: row.target_opening_count,
      });
      rowWritten = true;
    }
    if (hasOwnValue(row, 'target_order_count')) {
      await saveDepartmentTargetCount(connection, {
        departmentId,
        yearMonth,
        channelId,
        field: 'target_order_count',
        value: row.target_order_count,
      });
      rowWritten = true;
    }

    const hasActualFields = ['actual_amount_wan', 'actual_opening_count', 'order_count']
      .some((field) => hasOwnValue(row, field));
    if (hasActualFields) {
      if (!isActualMonthDue(yearMonth, now)) {
        skipped += 1;
        errors.push({
          field: 'actual',
          message: `实际完成月份 ${yearMonth} 晚于 D-1 报告月 ${chinaReportingMonth(now)}，未保存；未来月份仍可维护目标计划。`,
        });
        if (rowWritten) written += 1;
        continue;
      }
      const year = yearMonth.slice(0, 4);
      if (!actualWritePolicyByYear.has(year)) {
        actualWritePolicyByYear.set(year, await getRevenueActualWritePolicy(connection, year));
      }
      const writePolicy = actualWritePolicyByYear.get(year);
      const requestedActualFields = [
        { rowField: 'actual_amount_wan', policyField: 'amount' },
        { rowField: 'actual_opening_count', policyField: 'openings' },
        { rowField: 'order_count', policyField: 'orders' },
      ].filter(({ rowField }) => hasOwnValue(row, rowField));
      const blockedActualFields = requestedActualFields.filter(({ policyField }) => (
        (writePolicy.fields?.[policyField] ?? writePolicy).writable === false
      ));
      const writableActualFields = requestedActualFields.filter(({ policyField }) => (
        (writePolicy.fields?.[policyField] ?? writePolicy).writable !== false
      ));
      if (blockedActualFields.length) {
        skipped += 1;
        const messages = blockedActualFields.map(({ policyField }) => (
          (writePolicy.fields?.[policyField] ?? writePolicy).message
        ));
        errors.push({ field: 'actual', message: [...new Set(messages)].join('；') });
      }
      if (writableActualFields.length && channelId == null) {
        skipped += 1;
        errors.push({
          field: 'actual',
          message: `department_id=${departmentId} 无法唯一映射到启用经营渠道，实际完成未保存`,
        });
      } else if (writableActualFields.length) {
        if (writableActualFields.some(({ rowField }) => rowField === 'actual_amount_wan')) {
          await saveDepartmentActualAmount(connection, {
            departmentId,
            yearMonth,
            channelId,
            amountWan: row.actual_amount_wan,
          });
          rowWritten = true;
        }
        if (writableActualFields.some(({ rowField }) => rowField === 'actual_opening_count')) {
          await saveDepartmentActualCount(connection, {
            departmentId,
            yearMonth,
            channelId,
            field: 'actual_opening_count',
            value: row.actual_opening_count,
          });
          rowWritten = true;
        }
        if (writableActualFields.some(({ rowField }) => rowField === 'order_count')) {
          await saveDepartmentActualCount(connection, {
            departmentId,
            yearMonth,
            channelId,
            field: 'order_count',
            value: row.order_count,
          });
          rowWritten = true;
        }
      }
    }
    if (rowWritten) written += 1;
  }
  return { written, skipped, errors };
}

async function deleteCostChannels(connection, deletions = [], year) {
  let deleted = 0;
  let skipped = 0;
  const errors = [];
  const deleteIds = Array.from(new Set((Array.isArray(deletions) ? deletions : []).filter(Boolean).map((id) => String(id))));
  const yearText = String(year || '');
  for (const idText of deleteIds) {
    const channelId = Number(idText);
    if (!Number.isInteger(channelId)) {
      skipped += 1;
      errors.push({ field: 'channel_id', message: `删除渠道 ID 非法，跳过：${idText}` });
      continue;
    }
    if (await channelHasFactReferences(connection, channelId)) {
      skipped += 1;
      errors.push({ field: 'channel_id', message: `渠道仍被经营事实引用，禁止删除并保留历史归因：${idText}` });
      continue;
    }
    const [updateResult] = await connection.execute('UPDATE dim_channel SET is_enabled = 0 WHERE channel_id = ?', [channelId]);
    deleted += Number(updateResult?.affectedRows || 0);
    if (/^\d{4}$/.test(yearText)) {
      const [costResult] = await connection.execute('DELETE FROM biz_channel_cost_monthly WHERE channel_id = ? AND `year_month` LIKE ?', [channelId, `${yearText}-%`]);
      deleted += Number(costResult?.affectedRows || 0);
    }
  }
  return { deleted, skipped, errors };
}

async function channelHasFactReferences(connection, channelId) {
  const rows = await queryRows(connection, `
    SELECT (
      EXISTS(SELECT 1 FROM fact_opening_account_daily WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_renewal_daily WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_revenue_daily WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_sales_member_monthly WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_version_sales_daily WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_revenue_monthly_override WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_revenue_channel_monthly WHERE channel_id = ? LIMIT 1)
      OR EXISTS(SELECT 1 FROM fact_revenue_order WHERE channel_id = ? LIMIT 1)
      OR EXISTS(
        SELECT 1
        FROM fact_revenue_order revenue_order
        JOIN dim_channel_source source ON source.source_id = revenue_order.channel_source_id
        WHERE source.channel_id = ?
        LIMIT 1
      )
    ) AS is_referenced
  `, Array(9).fill(channelId));
  return Number(rows[0]?.is_referenced || 0) === 1;
}

async function sourceHasFactReferences(connection, sourceCode) {
  const rows = await queryRows(connection, `
    SELECT EXISTS(
      SELECT 1
      FROM fact_revenue_order revenue_order
      JOIN dim_channel_source source ON source.source_id = revenue_order.channel_source_id
      WHERE source.source_code = ?
      LIMIT 1
    ) AS is_referenced
  `, [sourceCode]);
  return Number(rows[0]?.is_referenced || 0) === 1;
}

/** 成本维护：可先新增 dim_channel，再按 (year_month, channel_id) 原子 upsert 运营与人力成本，最后处理渠道删除。 */
export async function saveCost(connection, rows, groups = [], deletions = [], year) {
  const errors = [];
  const channelRes = await saveNewChannelGroups(connection, groups, errors);
  let written = channelRes.written;
  let skipped = channelRes.skipped;
  const deletingIds = new Set((Array.isArray(deletions) ? deletions : []).filter(Boolean).map((id) => String(id)));
  for (const row of rows) {
    const rawChannelId = normalizeNullableId(row.channel_id);
    if (rawChannelId && deletingIds.has(rawChannelId)) continue;
    const mappedChannelId = rawChannelId == null ? null : (channelRes.tempChannelIdMap.get(rawChannelId) || rawChannelId);
    const channelId = Number(mappedChannelId);
    const yearMonth = String(row.year_month || '');
    if (!Number.isInteger(channelId) || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      skipped += 1;
      errors.push({ field: 'channel_id|year_month', message: `成本行键非法，跳过：channel_id=${row.channel_id} year_month=${yearMonth}` });
      continue;
    }
    const amountYuan = WAN_TO_YUAN(row.operations_amount_wan);
    const laborYuan = row.labor_amount_wan == null ? null : WAN_TO_YUAN(row.labor_amount_wan);
    const refundYuan = row.refund_amount_wan == null ? null : WAN_TO_YUAN(row.refund_amount_wan);
    await connection.execute(
      `INSERT INTO biz_channel_cost_monthly (\`year_month\`, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE operations_amount_yuan = VALUES(operations_amount_yuan), labor_amount_yuan = VALUES(labor_amount_yuan), refund_amount_yuan = VALUES(refund_amount_yuan)`,
      [yearMonth, channelId, amountYuan, laborYuan, refundYuan],
    );
    written += 1;
  }
  const deletionRes = await deleteCostChannels(connection, deletions, year);
  return { written, skipped: skipped + deletionRes.skipped, deleted: deletionRes.deleted, errors: [...errors, ...deletionRes.errors] };
}

/** 市场部人力成本维护：按 (year_month, marketing) upsert；销售部由四个渠道汇总，不单独写。 */
export async function saveLabor(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (const row of rows) {
    const costType = String(row.cost_type || '');
    const yearMonth = String(row.year_month || '');
    if (costType !== 'marketing' || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      skipped += 1;
      errors.push({ field: 'cost_type|year_month', message: `仅市场部人力成本可独立维护，跳过：cost_type=${costType} year_month=${yearMonth}` });
      continue;
    }
    const amountYuan = WAN_TO_YUAN(row.amount_wan);
    await connection.execute(
      `INSERT INTO biz_labor_cost_monthly (\`year_month\`, cost_type, amount_yuan)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE amount_yuan = VALUES(amount_yuan)`,
      [yearMonth, costType, amountYuan],
    );
    written += 1;
  }
  return { written, skipped, errors };
}

/** 组织维护：先新增 dim_department，再按 staff_id 更新 dim_staff 的 department_id/is_sales/is_enabled。 */
export async function saveOrg(connection, rows, departments = []) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  const deptRows = await queryRows(connection, 'SELECT department_id, department_code, parent_id FROM dim_department');
  const departmentRecords = [...deptRows];
  const validDeptIds = new Set(deptRows.map((d) => String(d.department_id)));
  const tempDeptIdMap = new Map();

  for (const dept of departments) {
    const tempId = String(dept.department_id || '');
    if (!isTempId(tempId, 'new-dept-')) continue;
    const name = String(dept.department_name || '').trim();
    if (!name) {
      skipped += 1;
      errors.push({ field: 'department_name', message: `新增组织名称为空，跳过：${tempId}` });
      continue;
    }
    const rawParentId = normalizeNullableId(dept.parent_id);
    const parentId = rawParentId == null ? null : (tempDeptIdMap.get(rawParentId) || rawParentId);
    if (parentId !== null && !validDeptIds.has(parentId)) {
      skipped += 1;
      errors.push({ field: 'parent_id', message: `上级组织尚未落库（${parentId}），跳过新增组织：${name}` });
      continue;
    }
    const [insertResult] = await connection.execute(
      "INSERT INTO dim_department (department_code, department_name, parent_id, sort_order, is_enabled) VALUES (CONCAT('pending_', REPLACE(UUID(), '-', '')), ?, ?, 0, ?)",
      [name, parentId, dept.is_enabled == null ? 1 : (dept.is_enabled ? 1 : 0)],
    );
    const id = requiredInsertId(insertResult, 'dim_department');
    await connection.execute('UPDATE dim_department SET department_code = ? WHERE department_id = ?', [`dept_${id}`, id]);
    departmentRecords.push({ department_id: id, department_code: `dept_${id}`, parent_id: parentId });
    validDeptIds.add(String(id));
    tempDeptIdMap.set(tempId, String(id));
    written += 1;
  }

  const departmentChannelKeys = buildDepartmentChannelKeyMap(departmentRecords);

  for (const row of rows) {
    const staffId = Number(row.staff_id);
    if (!Number.isInteger(staffId)) {
      skipped += 1;
      errors.push({ field: 'staff_id', message: `人员 staff_id 非法，跳过：${row.staff_id}` });
      continue;
    }
    const rawDeptId = normalizeNullableId(row.department_id);
    const deptId = rawDeptId == null ? null : (tempDeptIdMap.get(rawDeptId) || rawDeptId);
    if (deptId !== null && !validDeptIds.has(deptId)) {
      skipped += 1;
      errors.push({ field: 'department_id', message: `组织尚未落库（${deptId}），跳过该人员：staff_id=${staffId}` });
      continue;
    }
    const isSales = row.is_sales ? 1 : 0;
    const isEnabled = row.is_enabled == null ? 1 : (row.is_enabled ? 1 : 0);
    const channelKey = isSales && deptId !== null ? (departmentChannelKeys.get(String(deptId)) ?? null) : null;
    await connection.execute(
      'UPDATE dim_staff SET department_id = ?, channel_key = ?, is_sales = ?, is_enabled = ? WHERE staff_id = ?',
      [deptId, channelKey, isSales, isEnabled, staffId],
    );
    written += 1;
  }
  return { written, skipped, errors };
}

async function deleteChannelGroups(connection, groupDeletions = [], errors = []) {
  let deleted = 0;
  let skipped = 0;
  const deleteIds = Array.from(new Set((Array.isArray(groupDeletions) ? groupDeletions : []).filter(Boolean).map((id) => String(id))));
  for (const idText of deleteIds) {
    const channelId = Number(idText);
    if (!Number.isInteger(channelId)) {
      skipped += 1;
      errors.push({ field: 'channel_id', message: `删除渠道大类 ID 非法，跳过：${idText}` });
      continue;
    }
    if (await channelHasFactReferences(connection, channelId)) {
      skipped += 1;
      errors.push({ field: 'channel_id', message: `渠道大类仍被经营事实引用，禁止删除并保留历史归因：${idText}` });
      continue;
    }
    const [sourceResult] = await connection.execute('UPDATE dim_channel_source SET channel_id = NULL, is_excluded = 1 WHERE channel_id = ?', [channelId]);
    const [channelResult] = await connection.execute('UPDATE dim_channel SET is_enabled = 0 WHERE channel_id = ?', [channelId]);
    deleted += Number(sourceResult?.affectedRows || 0) + Number(channelResult?.affectedRows || 0);
  }
  return { deleted, skipped };
}

/** 渠道维护：先新增 dim_channel，再按 source_code upsert dim_channel_source，支持来源删除和渠道大类软删除。 */
export async function saveChannel(connection, rows, deletions = [], groups = [], groupDeletions = []) {
  let written = 0;
  let skipped = 0;
  let deleted = 0;
  const errors = [];
  const channelRows = await queryRows(connection, 'SELECT channel_id FROM dim_channel');
  const validChannelIds = new Set(channelRows.map((c) => String(c.channel_id)));
  const tempChannelIdMap = new Map();

  for (const group of groups) {
    const tempId = String(group.channel_id || '');
    if (!isTempId(tempId, 'new-channel-')) continue;
    const name = String(group.channel_name || '').trim();
    if (!name) {
      skipped += 1;
      errors.push({ field: 'channel_name', message: `新增渠道大类名称为空，跳过：${tempId}` });
      continue;
    }
    const rawParentId = normalizeNullableId(group.parent_id);
    const parentId = rawParentId == null ? null : (tempChannelIdMap.get(rawParentId) || rawParentId);
    if (parentId !== null && !validChannelIds.has(parentId)) {
      skipped += 1;
      errors.push({ field: 'parent_id', message: `上级渠道大类尚未落库（${parentId}），跳过新增大类：${name}` });
      continue;
    }
    const id = await insertChannelGroup(connection, {
      name,
      parentId,
      isEnabled: group.is_enabled == null ? 1 : (group.is_enabled ? 1 : 0),
    });
    validChannelIds.add(String(id));
    tempChannelIdMap.set(tempId, String(id));
    written += 1;
  }

  for (const row of rows) {
    const sourceCode = String(row.source_code || '');
    if (!sourceCode) {
      skipped += 1;
      errors.push({ field: 'source_code', message: '来源编码为空，跳过' });
      continue;
    }
    const rawChannelId = normalizeNullableId(row.channel_id);
    const channelId = rawChannelId == null ? null : (tempChannelIdMap.get(rawChannelId) || rawChannelId);
    if (channelId !== null && !validChannelIds.has(channelId)) {
      skipped += 1;
      errors.push({ field: 'channel_id', message: `渠道大类尚未落库（${channelId}），跳过该来源：${sourceCode}` });
      continue;
    }
    const excluded = row.is_excluded ? 1 : 0;
    await connection.execute(
      `INSERT INTO dim_channel_source (source_code, source_name, channel_id, is_excluded)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         source_name = VALUES(source_name),
         channel_id = VALUES(channel_id),
         is_excluded = VALUES(is_excluded)`,
      [sourceCode, row.source_name, channelId, excluded],
    );
    written += 1;
  }

  for (const code of deletions) {
    const sourceCode = String(code || '');
    if (!sourceCode) continue;
    if (await sourceHasFactReferences(connection, sourceCode)) {
      skipped += 1;
      errors.push({ field: 'source_code', message: `渠道来源仍被收入事实引用，禁止删除并保留历史归因：${sourceCode}` });
      continue;
    }
    const [result] = await connection.execute('DELETE FROM dim_channel_source WHERE source_code = ?', [sourceCode]);
    deleted += Number(result?.affectedRows || 0);
  }

  const groupDeleteRes = await deleteChannelGroups(connection, groupDeletions, errors);
  deleted += groupDeleteRes.deleted;
  skipped += groupDeleteRes.skipped;

  return { written, skipped, deleted, errors };
}

const SAVERS = {
  'target-maintenance': (conn, body) => saveTarget(conn, body.rows || []),
  'cost-maintenance': async (conn, body) => {
    const costRes = await saveCost(conn, body.rows || [], body.groups || [], body.deletions || [], body.year);
    const laborRes = await saveLabor(conn, body.laborRows || []);
    return {
      written: costRes.written + laborRes.written,
      skipped: costRes.skipped + laborRes.skipped,
      deleted: costRes.deleted || 0,
      errors: [...costRes.errors, ...laborRes.errors],
    };
  },
  'org-maintenance': (conn, body) => saveOrg(conn, body.rows || [], body.departments || []),
  'channel-maintenance': (conn, body) => saveChannel(conn, body.rows || [], body.deletions || [], body.groups || [], body.groupDeletions || []),
};

/**
 * 真写库：单事务执行页专属部分列 upsert，FK 不满足的行跳过不中断。
 * @param {string} pageKey
 * @param {object} body { rows, laborRows?, departments?, groups?, deletions?, groupDeletions? }
 * @returns {Promise<{written:number, skipped:number, deleted:number, errors:object[], summary:string}>}
 */
export async function persistSave(pageKey, body) {
  const saver = SAVERS[pageKey];
  if (!saver) {
    return { failed: true, statusCode: 400, written: 0, skipped: 0, deleted: 0, errors: [{ field: '', message: `未配置的保存页：${pageKey}` }], summary: `未配置的保存页：${pageKey}` };
  }
  const connection = await createDbConnection();
  try {
    return await withBusinessWriteLock(connection, async () => {
      try {
        await connection.beginTransaction();
        const result = await saver(connection, body || {});
        await connection.commit();
        return {
          written: result.written,
          skipped: result.skipped,
          deleted: result.deleted || 0,
          errors: result.errors,
          summary: `已写入 ${result.written} 行，跳过 ${result.skipped} 行，删除 ${result.deleted || 0} 行。`,
        };
      } catch (err) {
        try {
          await connection.rollback();
        } catch {
          // 原始写库错误优先返回；连接异常时 rollback 也可能失败。
        }
        return {
          failed: true,
          statusCode: 500,
          written: 0,
          skipped: 0,
          deleted: 0,
          errors: [{ field: '', message: `保存失败已回滚：${err.message}` }],
          summary: `保存失败已回滚：${err.message}`,
        };
      }
    });
  } finally {
    await connection.end();
  }
}

export function maintenanceWriteStatus(result) {
  if (result?.failed) return Number(result.statusCode) || 500;
  if (Number(result?.written || 0) + Number(result?.deleted || 0) === 0) return 422;
  return 200;
}

/**
 * POST /api/maintenance/save
 * 请求体：{ pageKey, year, rows, laborRows?, departments?, groups?, deletions?, groupDeletions? }
 * 响应：{ pageKey, year, written, skipped, deleted, errors, summary }
 */
export async function handleMaintenanceSaveRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const { pageKey, year } = body || {};
  if (!pageKey) {
    sendJson(res, 400, { error: '缺少 pageKey' });
    return;
  }
  if (!SAVERS[pageKey]) {
    sendJson(res, 400, { error: `未配置的保存页：${pageKey}` });
    return;
  }

  let result;
  try {
    result = await persistSave(pageKey, body);
  } catch (error) {
    if (error?.statusCode === 409) {
      sendJson(res, 409, { error: error.message, code: error.code });
      return;
    }
    throw error;
  }
  const status = maintenanceWriteStatus(result);
  sendJson(res, status, {
    ...(status >= 400 ? { error: result.failed ? result.summary : (result.errors?.[0]?.message || '保存未产生任何写入') } : {}),
    pageKey,
    year: year ?? null,
    written: result.written,
    skipped: result.skipped,
    deleted: result.deleted,
    errors: result.errors,
    summary: result.summary,
  });
}
