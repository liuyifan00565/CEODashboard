import { createDbConnection, queryRows } from './db.js';
import {
  WAN_TO_YUAN,
  readJsonBody,
  sendJson,
  resolveDepartmentChannelId,
  upsertDepartmentMonthlyActual,
} from './maintenanceImport.js';
import { buildDepartmentChannelKeyMap } from './departmentChannel.js';
import { canSeePage } from './auth.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { getRevenueActualWritePolicy } from './revenueActualWritePolicy.js';
import { chinaReportingMonth, chinaToday, isActualMonthDue } from './reportingCutoff.js';
import { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { isCrmDashboardMonth } from './crmDashboardSourcePolicy.js';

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
    "INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (CONCAT('pending_', REPLACE(gen_random_uuid()::text, '-', '')), ?, ?, ?)",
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

function firstOwnValue(row, ...fields) {
  for (const field of fields) {
    if (hasOwnValue(row, field)) return row[field];
  }
  return undefined;
}

function normalizeBoolean(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  return null;
}

function isPositiveId(value) {
  return /^[1-9]\d*$/.test(String(value ?? ''));
}

function normalizedDepartmentCode(value) {
  return String(value ?? '').trim().toLowerCase();
}

function isValidDepartmentCode(value) {
  return /^[a-z0-9][a-z0-9_-]{0,49}$/i.test(String(value ?? ''));
}

function isValidDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

async function saveDepartmentTargetAmount(connection, { departmentId, yearMonth, channelId, amountWan }) {
  const amountYuan = WAN_TO_YUAN(amountWan);
  await connection.execute(
    `INSERT INTO biz_target_monthly
       (year_month, department_id, staff_id, channel_id, target_amount_yuan, target_opening_count, target_order_count)
     VALUES (?, ?, NULL, ?, ?, 0, 0)
     ON CONFLICT (year_month, department_target_scope_id) DO UPDATE SET
       channel_id = EXCLUDED.channel_id,
       target_amount_yuan = EXCLUDED.target_amount_yuan`,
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
       (year_month, department_id, staff_id, channel_id, target_amount_yuan, target_opening_count, target_order_count)
     VALUES (?, ?, NULL, ?, 0, ?, ?)
     ON CONFLICT (year_month, department_target_scope_id) DO UPDATE SET
       channel_id = EXCLUDED.channel_id,
       ${field} = EXCLUDED.${field}`,
    [yearMonth, departmentId, channelId, openingCount, orderCount],
  );
}

export async function saveTarget(connection, rows, { now = Date.now() } = {}) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  const actualWritePolicyByYear = new Map();
  let wroteRevenueActual = false;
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
    const targetFields = ['target_amount_wan', 'target_opening_count', 'target_order_count']
      .filter((field) => hasOwnValue(row, field));
    const crmTargetOwned = targetFields.length > 0 && isCrmDashboardMonth(yearMonth);
    if (crmTargetOwned) {
      skipped += 1;
      errors.push({
        field: targetFields.join('|'),
        message: `${yearMonth} 起经营目标由纷享销客 CRM 统一提供，请在 CRM 中维护后重新同步。`,
      });
    }
    if (!crmTargetOwned && hasOwnValue(row, 'target_amount_wan')) {
      await saveDepartmentTargetAmount(connection, {
        departmentId,
        yearMonth,
        channelId,
        amountWan: row.target_amount_wan,
      });
      rowWritten = true;
    }
    if (!crmTargetOwned && hasOwnValue(row, 'target_opening_count')) {
      await saveDepartmentTargetCount(connection, {
        departmentId,
        yearMonth,
        channelId,
        field: 'target_opening_count',
        value: row.target_opening_count,
      });
      rowWritten = true;
    }
    if (!crmTargetOwned && hasOwnValue(row, 'target_order_count')) {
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
        const actualValues = {};
        for (const { rowField } of writableActualFields) {
          if (rowField === 'actual_amount_wan') {
            actualValues.recovered_amount_yuan = WAN_TO_YUAN(row.actual_amount_wan);
          } else if (rowField === 'actual_opening_count') {
            actualValues.actual_opening_count = Math.round(Number(row.actual_opening_count || 0));
          } else if (rowField === 'order_count') {
            actualValues.order_count = Math.round(Number(row.order_count || 0));
          }
        }
        try {
          await upsertDepartmentMonthlyActual(connection, {
            departmentId,
            yearMonth,
            channelId,
            values: actualValues,
          });
          rowWritten = true;
          wroteRevenueActual = true;
        } catch (error) {
          if (!['MONTHLY_ACTUAL_BASELINE_MISSING', 'ACTUAL_AMOUNT_BELOW_CHANNEL_SALES'].includes(error?.code)) throw error;
          skipped += 1;
          errors.push({ field: 'actual', message: error.message });
        }
      }
    }
    if (rowWritten) written += 1;
  }
  if (wroteRevenueActual) {
    await invalidateDailyDatasetPreviews(connection, { datasets: ['revenue_daily'] });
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
      const [costResult] = await connection.execute('DELETE FROM biz_channel_cost_monthly WHERE channel_id = ? AND year_month LIKE ?', [channelId, `${yearText}-%`]);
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
  `, Array(8).fill(channelId));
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
    // 退款冲减改由统一退款事实（v_revenue_refund_canonical）驱动，成本保存不再写 refund_amount_yuan，
    // 也不清除历史值——该列已不参与展示与计算。
    await connection.execute(
      `INSERT INTO biz_channel_cost_monthly (year_month, channel_id, operations_amount_yuan, labor_amount_yuan)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (year_month, channel_id) DO UPDATE SET operations_amount_yuan = EXCLUDED.operations_amount_yuan, labor_amount_yuan = EXCLUDED.labor_amount_yuan`,
      [yearMonth, channelId, amountYuan, laborYuan],
    );
    written += 1;
  }
  const deletionRes = await deleteCostChannels(connection, deletions, year);
  return { written, skipped: skipped + deletionRes.skipped, deleted: deletionRes.deleted, errors: [...errors, ...deletionRes.errors] };
}

/** 市场部、交付部人力成本维护；销售部由渠道汇总，只读且不单独写。 */
export async function saveLabor(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (const row of rows) {
    const costType = String(row.cost_type || '');
    const yearMonth = String(row.year_month || '');
    if (!['marketing', 'delivery'].includes(costType) || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      skipped += 1;
      errors.push({ field: 'cost_type|year_month', message: `仅市场部、交付部人力成本可独立维护，销售汇总只读，跳过：cost_type=${costType} year_month=${yearMonth}` });
      continue;
    }
    const amountYuan = WAN_TO_YUAN(row.amount_wan);
    await connection.execute(
      `INSERT INTO biz_labor_cost_monthly (year_month, cost_type, amount_yuan)
       VALUES (?, ?, ?)
       ON CONFLICT (year_month, cost_type) DO UPDATE SET amount_yuan = EXCLUDED.amount_yuan`,
      [yearMonth, costType, amountYuan],
    );
    written += 1;
  }
  return { written, skipped, errors };
}

function departmentCreatesCycle(departmentId, parentId, parentById) {
  if (parentId == null) return false;
  const seen = new Set([String(departmentId)]);
  let current = String(parentId);
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = parentById.get(current) || '';
  }
  return false;
}

/** 组织维护：部门和人员均以稳定主键原位新增/更新，不改写任何历史事实表。 */
export async function saveOrg(connection, rows, departments = []) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  const deptRows = await queryRows(connection, 'SELECT department_id, department_code, parent_id FROM dim_department');
  const staffRows = await queryRows(
    connection,
    'SELECT staff_id, staff_code, staff_name, department_id, channel_key, is_sales, is_delivery, is_success, is_enabled FROM dim_staff',
  );
  const departmentRecordsById = new Map(deptRows.map((row) => [String(row.department_id), { ...row }]));
  const validDeptIds = new Set(deptRows.map((d) => String(d.department_id)));
  const departmentParentById = new Map(deptRows.map((d) => [String(d.department_id), normalizeNullableId(d.parent_id)]));
  const departmentCodeOwners = new Map(deptRows
    .filter((row) => String(row.department_code || '').trim())
    .map((row) => [normalizedDepartmentCode(row.department_code), String(row.department_id)]));
  const tempDeptIdMap = new Map();

  let pendingDepartments = (Array.isArray(departments) ? departments : [])
    .filter((dept) => isTempId(firstOwnValue(dept, 'department_id', 'id'), 'new-dept-'));
  while (pendingDepartments.length) {
    const nextPending = [];
    let progressed = false;
    for (const dept of pendingDepartments) {
      const tempId = String(firstOwnValue(dept, 'department_id', 'id') || '');
      const name = String(firstOwnValue(dept, 'department_name', 'name') || '').trim();
      if (!name || name.length > 100) {
        skipped += 1;
        errors.push({ field: 'department_name', message: `新增组织名称为空或超过 100 字，跳过：${tempId}` });
        continue;
      }
      const rawParentId = normalizeNullableId(firstOwnValue(dept, 'parent_id', 'parentId'));
      if (rawParentId != null && isTempId(rawParentId, 'new-dept-') && !tempDeptIdMap.has(rawParentId)) {
        nextPending.push(dept);
        continue;
      }
      const parentId = rawParentId == null ? null : (tempDeptIdMap.get(rawParentId) || rawParentId);
      if (parentId !== null && !validDeptIds.has(parentId)) {
        skipped += 1;
        errors.push({ field: 'parent_id', message: `上级组织不存在（${parentId}），跳过新增组织：${name}` });
        continue;
      }
      const enabledValue = firstOwnValue(dept, 'is_enabled', 'enabled');
      const isEnabled = enabledValue == null ? 1 : normalizeBoolean(enabledValue);
      if (isEnabled == null) {
        skipped += 1;
        errors.push({ field: 'is_enabled', message: `新增组织启用状态非法，跳过：${name}` });
        continue;
      }
      const requestedCode = String(firstOwnValue(dept, 'department_code', 'code') || '').trim();
      if (requestedCode && !isValidDepartmentCode(requestedCode)) {
        skipped += 1;
        errors.push({ field: 'department_code', message: `组织编码只能包含字母、数字、下划线或连字符，且不超过 50 字符，跳过：${requestedCode}` });
        continue;
      }
      if (requestedCode && departmentCodeOwners.has(normalizedDepartmentCode(requestedCode))) {
        skipped += 1;
        errors.push({ field: 'department_code', message: `组织编码已存在，跳过：${requestedCode}` });
        continue;
      }
      const [insertResult] = requestedCode
        ? await connection.execute(
          'INSERT INTO dim_department (department_code, department_name, parent_id, sort_order, is_enabled) VALUES (?, ?, ?, 0, ?)',
          [requestedCode, name, parentId, isEnabled],
        )
        : await connection.execute(
          "INSERT INTO dim_department (department_code, department_name, parent_id, sort_order, is_enabled) VALUES (CONCAT('pending_', REPLACE(gen_random_uuid()::text, '-', '')), ?, ?, 0, ?)",
          [name, parentId, isEnabled],
        );
      const id = requiredInsertId(insertResult, 'dim_department');
      const departmentCode = requestedCode || `dept_${id}`;
      if (!requestedCode) {
        await connection.execute('UPDATE dim_department SET department_code = ? WHERE department_id = ?', [departmentCode, id]);
      }
      departmentRecordsById.set(String(id), { department_id: id, department_code: departmentCode, parent_id: parentId });
      departmentCodeOwners.set(normalizedDepartmentCode(departmentCode), String(id));
      validDeptIds.add(String(id));
      departmentParentById.set(String(id), parentId);
      tempDeptIdMap.set(tempId, String(id));
      written += 1;
      progressed = true;
    }
    if (!progressed && nextPending.length) {
      for (const dept of nextPending) {
        skipped += 1;
        errors.push({
          field: 'parent_id',
          message: `新增组织的上级组织未落库或存在循环：${firstOwnValue(dept, 'department_name', 'name') || firstOwnValue(dept, 'department_id', 'id')}`,
        });
      }
      break;
    }
    pendingDepartments = nextPending;
  }

  for (const dept of (Array.isArray(departments) ? departments : [])) {
    const rawDepartmentId = firstOwnValue(dept, 'department_id', 'id');
    if (isTempId(rawDepartmentId, 'new-dept-')) continue;
    if (!isPositiveId(rawDepartmentId) || !validDeptIds.has(String(rawDepartmentId))) {
      skipped += 1;
      errors.push({ field: 'department_id', message: `组织不存在，跳过编辑：${rawDepartmentId}` });
      continue;
    }
    const departmentId = String(rawDepartmentId);
    const sets = [];
    const params = [];
    const nameValue = firstOwnValue(dept, 'department_name', 'name');
    if (nameValue !== undefined) {
      const name = String(nameValue || '').trim();
      if (!name || name.length > 100) {
        skipped += 1;
        errors.push({ field: 'department_name', message: `组织名称为空或超过 100 字，跳过：department_id=${departmentId}` });
        continue;
      }
      sets.push('department_name = ?');
      params.push(name);
    }
    const hasParent = hasOwnValue(dept, 'parent_id') || hasOwnValue(dept, 'parentId');
    let nextParentId = null;
    if (hasParent) {
      const rawParentId = normalizeNullableId(firstOwnValue(dept, 'parent_id', 'parentId'));
      const parentId = rawParentId == null ? null : (tempDeptIdMap.get(rawParentId) || rawParentId);
      if (parentId !== null && !validDeptIds.has(parentId)) {
        skipped += 1;
        errors.push({ field: 'parent_id', message: `上级组织不存在（${parentId}），跳过编辑：department_id=${departmentId}` });
        continue;
      }
      if (departmentCreatesCycle(departmentId, parentId, departmentParentById)) {
        skipped += 1;
        errors.push({ field: 'parent_id', message: `组织层级不能形成循环，跳过：department_id=${departmentId}` });
        continue;
      }
      sets.push('parent_id = ?');
      params.push(parentId);
      nextParentId = parentId;
    }
    const enabledValue = firstOwnValue(dept, 'is_enabled', 'enabled');
    if (enabledValue !== undefined) {
      const isEnabled = normalizeBoolean(enabledValue);
      if (isEnabled == null) {
        skipped += 1;
        errors.push({ field: 'is_enabled', message: `组织启用状态非法，跳过：department_id=${departmentId}` });
        continue;
      }
      sets.push('is_enabled = ?');
      params.push(isEnabled);
    }
    if (!sets.length) continue;
    await connection.execute(`UPDATE dim_department SET ${sets.join(', ')} WHERE department_id = ?`, [...params, rawDepartmentId]);
    if (hasParent) {
      departmentParentById.set(departmentId, nextParentId);
      departmentRecordsById.get(departmentId).parent_id = nextParentId;
    }
    written += 1;
  }

  const departmentChannelKeys = buildDepartmentChannelKeyMap([...departmentRecordsById.values()]);
  const staffById = new Map(staffRows.filter((row) => row.staff_id != null).map((row) => [String(row.staff_id), row]));
  const staffCodeOwners = new Map(staffRows.filter((row) => row.staff_code).map((row) => [String(row.staff_code), String(row.staff_id)]));

  for (const row of rows) {
    const rawStaffId = firstOwnValue(row, 'staff_id', 'staffId', 'id');
    const isNewStaff = isTempId(rawStaffId, 'new-staff-');
    if (!isNewStaff && !isPositiveId(rawStaffId)) {
      skipped += 1;
      errors.push({ field: 'staff_id', message: `人员 staff_id 非法，跳过：${rawStaffId}` });
      continue;
    }
    const current = isNewStaff ? null : staffById.get(String(rawStaffId));
    if (!isNewStaff && !current) {
      skipped += 1;
      errors.push({ field: 'staff_id', message: `人员不存在，跳过编辑：staff_id=${rawStaffId}` });
      continue;
    }
    const hasDepartment = hasOwnValue(row, 'department_id') || hasOwnValue(row, 'departmentId') || hasOwnValue(row, 'deptId');
    const rawDeptId = normalizeNullableId(firstOwnValue(row, 'department_id', 'departmentId', 'deptId'));
    const deptId = hasDepartment
      ? (rawDeptId == null ? null : (tempDeptIdMap.get(rawDeptId) || rawDeptId))
      : normalizeNullableId(current?.department_id);
    if (deptId !== null && !validDeptIds.has(deptId)) {
      skipped += 1;
      errors.push({ field: 'department_id', message: `组织不存在（${deptId}），跳过该人员：staff_id=${rawStaffId}` });
      continue;
    }

    const nameValue = firstOwnValue(row, 'staff_name', 'staffName', 'name');
    const codeValue = firstOwnValue(row, 'staff_code', 'staffCode');
    const staffName = nameValue === undefined ? current?.staff_name : String(nameValue || '').trim();
    const staffCode = codeValue === undefined ? current?.staff_code : String(codeValue || '').trim();
    if ((isNewStaff || nameValue !== undefined) && (!staffName || staffName.length > 100)) {
      skipped += 1;
      errors.push({ field: 'staff_name', message: `人员姓名为空或超过 100 字，跳过：staff_id=${rawStaffId}` });
      continue;
    }
    // 人员编码由系统维护：新增未提供时自动生成（staff_<自增ID>），页面不再要求填写。
    const autoGenerateCode = isNewStaff && !staffCode;
    if (!autoGenerateCode && (isNewStaff || codeValue !== undefined) && (!staffCode || staffCode.length > 50)) {
      skipped += 1;
      errors.push({ field: 'staff_code', message: `人员工号为空或超过 50 字，跳过：staff_id=${rawStaffId}` });
      continue;
    }
    const codeOwner = staffCode ? staffCodeOwners.get(staffCode) : null;
    if (codeOwner && (isNewStaff || codeOwner !== String(rawStaffId))) {
      skipped += 1;
      errors.push({ field: 'staff_code', message: `人员工号已存在，跳过：${staffCode}` });
      continue;
    }

    const roleFields = [
      ['is_sales', 'isSales'],
      ['is_delivery', 'isDelivery'],
      ['is_success', 'isSuccess'],
      ['is_enabled', 'enabled'],
    ];
    const roleValues = {};
    let invalidRole = '';
    for (const [snake, camel] of roleFields) {
      const value = firstOwnValue(row, snake, camel);
      if (value === undefined) {
        roleValues[snake] = current == null ? (snake === 'is_enabled' ? 1 : 0) : Number(current[snake]);
        continue;
      }
      const normalized = normalizeBoolean(value);
      if (normalized == null) invalidRole = snake;
      roleValues[snake] = normalized;
    }
    if (invalidRole) {
      skipped += 1;
      errors.push({ field: invalidRole, message: `人员角色或启用状态非法，跳过：staff_id=${rawStaffId}` });
      continue;
    }
    const hasSalesRole = hasOwnValue(row, 'is_sales') || hasOwnValue(row, 'isSales');
    const departmentChanged = current != null && hasDepartment
      && normalizeNullableId(current.department_id) !== deptId;
    const salesRoleChanged = current != null && hasSalesRole
      && Number(current.is_sales) !== roleValues.is_sales;
    const attributionChanged = isNewStaff || departmentChanged || salesRoleChanged;
    const channelKey = attributionChanged
      ? (roleValues.is_sales && deptId !== null
        ? (departmentChannelKeys.get(String(deptId)) ?? null)
        : null)
      : (current?.channel_key ?? null);

    if (isNewStaff) {
      if (deptId == null) {
        skipped += 1;
        errors.push({ field: 'department_id', message: `新增人员必须选择所属组织，跳过：${staffName || rawStaffId}` });
        continue;
      }
      const [insertResult] = await connection.execute(
        `INSERT INTO dim_staff
           (staff_code, staff_name, department_id, channel_key, external_bi_user_id,
            is_sales, is_delivery, is_success, is_enabled)
         VALUES (${autoGenerateCode ? "CONCAT('pending_', REPLACE(gen_random_uuid()::text, '-', ''))" : '?'}, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        [
          ...(autoGenerateCode ? [] : [staffCode]),
          staffName, deptId, channelKey, roleValues.is_sales, roleValues.is_delivery, roleValues.is_success, roleValues.is_enabled,
        ],
      );
      const staffId = requiredInsertId(insertResult, 'dim_staff');
      const finalStaffCode = autoGenerateCode ? `staff_${staffId}` : staffCode;
      if (autoGenerateCode) {
        await connection.execute('UPDATE dim_staff SET staff_code = ? WHERE staff_id = ?', [finalStaffCode, staffId]);
      }
      staffCodeOwners.set(finalStaffCode, String(staffId));
      written += 1;
      continue;
    }

    const sets = [];
    const params = [];
    if (hasDepartment) {
      sets.push('department_id = ?');
      params.push(deptId);
      if (attributionChanged) {
        sets.push('channel_key = ?');
        params.push(channelKey);
      }
    }
    for (const [snake, camel] of roleFields) {
      if (!hasOwnValue(row, snake) && !hasOwnValue(row, camel)) continue;
      if (snake === 'is_sales' && !hasDepartment && attributionChanged) {
        sets.push('channel_key = ?');
        params.push(channelKey);
      }
      sets.push(`${snake} = ?`);
      params.push(roleValues[snake]);
    }
    if (codeValue !== undefined) {
      sets.push('staff_code = ?');
      params.push(staffCode);
    }
    if (nameValue !== undefined) {
      sets.push('staff_name = ?');
      params.push(staffName);
    }
    if (!sets.length) continue;
    await connection.execute(`UPDATE dim_staff SET ${sets.join(', ')} WHERE staff_id = ?`, [...params, rawStaffId]);
    if (codeValue !== undefined && current?.staff_code && current.staff_code !== staffCode) {
      if (staffCodeOwners.get(String(current.staff_code)) === String(rawStaffId)) {
        staffCodeOwners.delete(String(current.staff_code));
      }
    }
    if (staffCode) staffCodeOwners.set(staffCode, String(rawStaffId));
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
       ON CONFLICT (source_code) DO UPDATE SET
         source_name = EXCLUDED.source_name,
         channel_id = EXCLUDED.channel_id,
         is_excluded = EXCLUDED.is_excluded`,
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

function yearMatches(value, year) {
  return String(value || '').startsWith(`${year}-`);
}

function requiredDeliveryYear(value) {
  const year = String(value ?? '').trim();
  if (!/^\d{4}$/.test(year) || year < '2000' || year >= '9999') {
    const error = new Error('正式交付维护必须提供合法的四位维护年份');
    error.code = 'DELIVERY_MAINTENANCE_YEAR_INVALID';
    error.statusCode = 400;
    throw error;
  }
  return year;
}

/** 正式交付维护：订单按稳定编码新增、按主键原位编辑；工程师目标按稳定主键新增/更新。 */
export async function saveDelivery(connection, payload = {}, {
  year,
  now = Date.now(),
  actorUserId = null,
  correctionSuperseder = supersedeCorrectionsForDatasets,
} = {}) {
  const selectedYear = requiredDeliveryYear(year);
  let written = 0;
  let skipped = 0;
  const errors = [];
  let wroteOrders = false;
  const affectedOrderRecordUids = new Set();
  const engineers = await queryRows(
    connection,
    'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1',
  );
  const validEngineerIds = new Set(engineers.map((row) => String(row.staff_id)));
  const orders = Array.isArray(payload?.orders) ? payload.orders : [];
  const targets = Array.isArray(payload?.targets) ? payload.targets : [];

  for (const row of orders) {
    const rawDeliveryId = firstOwnValue(row, 'deliveryId', 'delivery_id', 'delivery_order_id');
    const isNew = rawDeliveryId == null || rawDeliveryId === '' || isTempId(rawDeliveryId, 'new-delivery-');
    if (!isNew && !isPositiveId(rawDeliveryId)) {
      skipped += 1;
      errors.push({ field: 'deliveryId', message: `交付记录 ID 非法，跳过：${rawDeliveryId}` });
      continue;
    }
    const deliveryCode = String(firstOwnValue(row, 'deliveryCode', 'delivery_code', 'delivery_order_code') || '').trim();
    const deliveryDate = String(firstOwnValue(row, 'deliveryDate', 'delivery_date') || '');
    const engineerId = String(firstOwnValue(row, 'engineerId', 'engineer_id') || '');
    const customerName = String(firstOwnValue(row, 'customerName', 'customer_name') || '').trim();
    const amountValue = firstOwnValue(row, 'orderValueWan', 'order_value_wan', 'order_price_wan');
    const amountWan = Number(amountValue);
    if (!deliveryCode || deliveryCode.length > 100) {
      skipped += 1;
      errors.push({ field: 'deliveryCode', message: `交付编码为空或超过 100 字，跳过：${deliveryCode || rawDeliveryId || '(新增)'}` });
      continue;
    }
    if (!isValidDate(deliveryDate) || !yearMatches(deliveryDate, selectedYear)) {
      skipped += 1;
      errors.push({ field: 'deliveryDate', message: `交付日期非法或不属于维护年份，跳过：${deliveryDate}` });
      continue;
    }
    if (deliveryDate > chinaToday(now)) {
      skipped += 1;
      errors.push({ field: 'deliveryDate', message: `未来日期不能录入交付实绩，跳过：${deliveryDate}` });
      continue;
    }
    if (!validEngineerIds.has(engineerId)) {
      skipped += 1;
      errors.push({ field: 'engineerId', message: `实施工程师不存在、未启用或未设置交付角色，跳过：${engineerId}` });
      continue;
    }
    if (customerName.length > 200) {
      skipped += 1;
      errors.push({ field: 'customerName', message: `客户名称超过 200 字，跳过：${deliveryCode}` });
      continue;
    }
    if (!Number.isFinite(amountWan) || amountWan < 0 || amountWan > 999999999999.99) {
      skipped += 1;
      errors.push({ field: 'orderValueWan', message: `订单价值必须是非负万元数，跳过：${deliveryCode}` });
      continue;
    }

    let current = null;
    if (!isNew) {
      const currentRows = await queryRows(
        connection,
        'SELECT delivery_order_id, record_uid, delivery_order_code, delivery_date, knowledge_base_configured FROM fact_delivery_order WHERE delivery_order_id = ? LIMIT 1',
        [rawDeliveryId],
      );
      current = currentRows[0] || null;
      if (!current) {
        skipped += 1;
        errors.push({ field: 'deliveryId', message: `交付记录不存在，跳过：${rawDeliveryId}` });
        continue;
      }
      if (!yearMatches(String(current.delivery_date || '').slice(0, 10), selectedYear)) {
        skipped += 1;
        errors.push({ field: 'deliveryId', message: `交付记录不属于所选维护年份，拒绝跨年编辑：${rawDeliveryId}` });
        continue;
      }
      if (String(current.delivery_order_code) !== deliveryCode) {
        skipped += 1;
        errors.push({ field: 'deliveryCode', message: `交付编码是稳定业务键，不允许修改：${current.delivery_order_code}` });
        continue;
      }
      if (!String(current.record_uid || '')) {
        throw new Error(`交付订单缺少稳定记录标识：${deliveryCode}`);
      }
    }
    const knowledgeValue = firstOwnValue(row, 'knowledgebaseConfig', 'knowledge_base_configured');
    const knowledgebaseConfig = knowledgeValue === undefined
      ? (current == null ? 1 : Number(current.knowledge_base_configured))
      : normalizeBoolean(knowledgeValue);
    if (knowledgebaseConfig == null) {
      skipped += 1;
      errors.push({ field: 'knowledgebaseConfig', message: `知识库配置状态非法，跳过：${deliveryCode}` });
      continue;
    }

    if (isNew) {
      const duplicate = await queryRows(
        connection,
        'SELECT delivery_order_id FROM fact_delivery_order WHERE delivery_order_code = ? LIMIT 1',
        [deliveryCode],
      );
      if (duplicate.length) {
        skipped += 1;
        errors.push({ field: 'deliveryCode', message: `交付编码已存在，跳过新增：${deliveryCode}` });
        continue;
      }
      await connection.execute(
        `INSERT INTO fact_delivery_order
           (delivery_order_code, delivery_date, engineer_id, customer_name, order_price_yuan, knowledge_base_configured)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [deliveryCode, deliveryDate, engineerId, customerName || null, WAN_TO_YUAN(amountWan), knowledgebaseConfig],
      );
      const insertedRows = await queryRows(
        connection,
        'SELECT record_uid FROM fact_delivery_order WHERE delivery_order_code = ? LIMIT 1',
        [deliveryCode],
      );
      const insertedRecordUid = String(insertedRows[0]?.record_uid || '');
      if (!insertedRecordUid) throw new Error(`新增交付订单未返回稳定记录标识：${deliveryCode}`);
      affectedOrderRecordUids.add(insertedRecordUid);
    } else {
      await connection.execute(
        `UPDATE fact_delivery_order
         SET delivery_date = ?, engineer_id = ?, customer_name = ?, order_price_yuan = ?, knowledge_base_configured = ?
         WHERE delivery_order_id = ?`,
        [deliveryDate, engineerId, customerName || null, WAN_TO_YUAN(amountWan), knowledgebaseConfig, rawDeliveryId],
      );
      affectedOrderRecordUids.add(String(current.record_uid));
    }
    written += 1;
    wroteOrders = true;
  }

  for (const row of targets) {
    const rawTargetId = firstOwnValue(row, 'deliveryTargetId', 'delivery_target_id');
    const isNewTarget = rawTargetId == null || rawTargetId === '';
    if (!isNewTarget && !isPositiveId(rawTargetId)) {
      skipped += 1;
      errors.push({ field: 'deliveryTargetId', message: `交付目标 ID 非法，跳过：${rawTargetId}` });
      continue;
    }
    const yearMonth = String(firstOwnValue(row, 'yearMonth', 'year_month') || '');
    const engineerId = String(firstOwnValue(row, 'engineerId', 'engineer_id') || '');
    const targetValue = firstOwnValue(row, 'targetOrders', 'target_orders', 'target_count');
    const targetOrders = Number(targetValue);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth) || !yearMatches(yearMonth, selectedYear)) {
      skipped += 1;
      errors.push({ field: 'yearMonth', message: `交付目标月份非法或不属于维护年份，跳过：${yearMonth}` });
      continue;
    }
    if (!validEngineerIds.has(engineerId)) {
      skipped += 1;
      errors.push({ field: 'engineerId', message: `目标工程师不存在、未启用或未设置交付角色，跳过：${engineerId}` });
      continue;
    }
    if (!Number.isInteger(targetOrders) || targetOrders < 0 || targetOrders > 2147483647) {
      skipped += 1;
      errors.push({ field: 'targetOrders', message: `交付目标单数必须是非负整数，跳过：${yearMonth}/${engineerId}` });
      continue;
    }
    if (!isNewTarget) {
      const currentTargets = await queryRows(
        connection,
        `SELECT delivery_target_id, year_month, engineer_id
         FROM biz_delivery_target_monthly
         WHERE delivery_target_id = ?
         LIMIT 1 FOR UPDATE`,
        [rawTargetId],
      );
      if (!currentTargets.length) {
        skipped += 1;
        errors.push({ field: 'deliveryTargetId', message: `交付目标不存在，跳过：${rawTargetId}` });
        continue;
      }
      if (!yearMatches(String(currentTargets[0].year_month || ''), selectedYear)) {
        skipped += 1;
        errors.push({ field: 'deliveryTargetId', message: `交付目标不属于所选维护年份，拒绝跨年编辑：${rawTargetId}` });
        continue;
      }
    }
    const conflicts = await queryRows(
      connection,
      `SELECT delivery_target_id
       FROM biz_delivery_target_monthly
       WHERE year_month = ? AND engineer_id = ?
         ${isNewTarget ? '' : 'AND delivery_target_id <> ?'}
       LIMIT 1`,
      [yearMonth, engineerId, ...(isNewTarget ? [] : [rawTargetId])],
    );
    if (conflicts.length) {
      skipped += 1;
      errors.push({ field: 'deliveryTargetId', message: `该月份与工程师已有交付目标，拒绝重复：${yearMonth}/${engineerId}` });
      continue;
    }
    if (isNewTarget) {
      await connection.execute(
        `INSERT INTO biz_delivery_target_monthly (year_month, engineer_id, target_count)
         VALUES (?, ?, ?)`,
        [yearMonth, engineerId, targetOrders],
      );
    } else {
      await connection.execute(
        `UPDATE biz_delivery_target_monthly
         SET year_month = ?, engineer_id = ?, target_count = ?
         WHERE delivery_target_id = ?`,
        [yearMonth, engineerId, targetOrders, rawTargetId],
      );
    }
    written += 1;
  }

  if (wroteOrders) {
    await correctionSuperseder(connection, {
      datasets: ['delivery_order'],
      source: 'maintenance-delivery',
      actorUserId,
      auditId: null,
      coverageByDataset: {
        delivery_order: { recordUids: [...affectedOrderRecordUids].sort() },
      },
    });
  }
  return { written, skipped, deleted: 0, errors };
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
  'delivery-maintenance': (conn, body, context) => saveDelivery(conn, {
    orders: body.data?.orders ?? body.orders ?? [],
    targets: body.data?.targets ?? body.targets ?? [],
  }, { year: body.year, actorUserId: context?.actorUserId ?? null }),
};

/**
 * 真写库：单事务执行页专属部分列 upsert，FK 不满足的行跳过不中断。
 * @param {string} pageKey
 * @param {object} body { rows, laborRows?, departments?, groups?, deletions?, groupDeletions?, data? }
 * @returns {Promise<{written:number, skipped:number, deleted:number, errors:object[], summary:string}>}
 */
export async function persistSave(pageKey, body, context = {}) {
  const saver = SAVERS[pageKey];
  if (!saver) {
    return { failed: true, statusCode: 400, written: 0, skipped: 0, deleted: 0, errors: [{ field: '', message: `未配置的保存页：${pageKey}` }], summary: `未配置的保存页：${pageKey}` };
  }
  const connection = await createDbConnection();
  try {
    return await withBusinessWriteLock(connection, async () => {
      try {
        await connection.beginTransaction();
        const result = await saver(connection, body || {}, context);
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
          statusCode: Number(err?.statusCode) || 500,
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
 * 请求体：既有页使用 { pageKey, year, ... }；正式交付使用 { page: 'delivery-maintenance', year, data: { orders, targets } }
 * 响应：{ page, pageKey, year, written, skipped, deleted, errors, summary }
 */
export async function handleMaintenanceSaveRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const pageKey = body?.pageKey || body?.page;
  const { year } = body || {};
  if (!pageKey) {
    sendJson(res, 400, { error: '缺少 page 或 pageKey' });
    return;
  }
  if (!SAVERS[pageKey]) {
    sendJson(res, 400, { error: `未配置的保存页：${pageKey}` });
    return;
  }
  // 页面门禁：账号在账户管理里没有勾选该维护页时，写接口同样拒绝。
  if (!canSeePage(req.user, pageKey)) {
    sendJson(res, 403, { error: '当前账号无该维护页的访问权限' });
    return;
  }

  let result;
  try {
    result = await persistSave(pageKey, body, { actorUserId: req.user?.id ?? null });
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
    page: pageKey,
    pageKey,
    year: year ?? null,
    written: result.written,
    skipped: result.skipped,
    deleted: result.deleted,
    errors: result.errors,
    summary: result.summary,
  });
}
