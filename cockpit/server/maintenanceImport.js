import { getImportConfig } from '../src/lib/maintenanceImportConfig.js';
import { mapAndValidate } from '../src/lib/excelImport.js';
import { canSeePage } from './auth.js';
import { createDbConnection, queryRows } from './db.js';
import { resolveDepartmentChannelKey } from './departmentChannel.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import {
  persistPresaleAssignments,
  persistPresaleBehaviors,
  persistPresaleTrials,
  validatePresaleOperationalCutoff,
} from './presaleTrialImport.js';
import { getRevenueActualWritePolicy } from './revenueActualWritePolicy.js';
import { chinaReportingMonth, chinaToday, isActualMonthDue } from './reportingCutoff.js';
import { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';
import { isCrmDashboardMonth } from './crmDashboardSourcePolicy.js';

export function readJsonBody(req, limitBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('请求体超过 5MB 限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error(`请求体不是合法 JSON：${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

export function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export const WAN_TO_YUAN = (wan) => Math.round(Number(wan || 0) * 10000);

async function resolveByName(connection, table, nameCol, nameValue, idCol) {
  if (!nameValue) return null;
  const rows = await queryRows(connection, `SELECT ${idCol} AS id FROM ${table} WHERE ${nameCol} = ? LIMIT 1`, [nameValue]);
  return rows[0]?.id ?? null;
}

async function resolveDepartmentByName(connection, departmentName) {
  if (!departmentName) return null;
  const rows = await queryRows(
    connection,
    'SELECT department_id AS id, department_name AS name, department_code, parent_id FROM dim_department WHERE department_name = ? AND is_enabled = 1 LIMIT 1',
    [departmentName],
  );
  return rows[0] ?? null;
}

async function resolveDepartmentChannelKeyFromDb(connection, departmentId) {
  const departments = await queryRows(connection, 'SELECT department_id, department_code, parent_id FROM dim_department');
  return resolveDepartmentChannelKey(departments, departmentId);
}

export async function resolveDepartmentChannelId(connection, departmentId) {
  const channelKey = await resolveDepartmentChannelKeyFromDb(connection, departmentId);
  if (!channelKey) return null;
  const rows = await queryRows(connection, 'SELECT channel_id AS id FROM dim_channel WHERE channel_key = ? AND is_enabled = 1 LIMIT 1', [channelKey]);
  return rows[0]?.id ?? null;
}

const MONTHLY_ACTUAL_COLUMNS = new Set([
  'recovered_amount_yuan',
  'actual_opening_count',
  'order_count',
]);

function formatStoredWan(yuan) {
  return (Math.ceil(Number(yuan || 0)) / 10000).toFixed(4).replace(/\.?0+$/, '');
}

async function assertChannelSalesRecoveryFloor(connection, {
  channelId,
  yearMonth,
  recoveredAmountYuan,
}) {
  const rows = await queryRows(connection, `
    SELECT CAST(COALESCE(SUM(daily.recovered_amount_yuan), 0) AS TEXT) AS sales_recovery_floor_yuan
    FROM fact_revenue_daily daily
    JOIN dim_staff staff ON staff.staff_id = daily.staff_id
    LEFT JOIN dim_channel staff_channel ON staff_channel.channel_key = staff.channel_key
    WHERE daily.stat_date >= to_date(CONCAT(?, '-01'), 'YYYY-MM-DD')
      AND daily.stat_date < (to_date(CONCAT(?, '-01'), 'YYYY-MM-DD') + INTERVAL '1 month')
      AND staff.is_sales = 1
      AND COALESCE(daily.channel_id, staff_channel.channel_id) = ?
  `, [yearMonth, yearMonth, channelId]);
  const floorYuan = Number(rows[0]?.sales_recovery_floor_yuan || 0);
  if (Number(recoveredAmountYuan) >= Math.ceil(floorYuan)) return;
  const error = new Error(
    `${yearMonth} 该渠道销售人员回款合计为 ${formatStoredWan(floorYuan)} 万，完成金额不能低于该金额。`,
  );
  error.code = 'ACTUAL_AMOUNT_BELOW_CHANNEL_SALES';
  throw error;
}

function missingMonthlyActualBaselineError({ departmentId, yearMonth }) {
  const error = new Error(
    `首次建立 ${yearMonth} 的组织实际覆盖时，无法从当前权威日报取得 department_id=${departmentId} 的未编辑指标；为避免把同月数据清零，本次实际完成未保存。请完整填写回款、开户、订单三项，或先补齐该月日报。`,
  );
  error.code = 'MONTHLY_ACTUAL_BASELINE_MISSING';
  return error;
}

/**
 * 部门月度实际覆盖的唯一安全写入口。
 *
 * 覆盖行一旦首次建立，就会替代该部门及其下级组织同月的日报。因此部分字段写入时，
 * 必须先锁定业务键：已有覆盖保留原字段；首次覆盖则从当前权威日报口径补齐未提交字段。
 * 查不到任何权威行时不能把数据库默认值 0 当成事实，必须拒绝本次写入。
 */
export async function upsertDepartmentMonthlyActual(connection, {
  departmentId,
  yearMonth,
  channelId,
  values,
}) {
  const requestedColumns = Object.keys(values || {});
  if (!requestedColumns.length || requestedColumns.some((column) => !MONTHLY_ACTUAL_COLUMNS.has(column))) {
    throw new Error('实际完成写入字段非法');
  }

  if (requestedColumns.includes('recovered_amount_yuan')) {
    await assertChannelSalesRecoveryFloor(connection, {
      channelId,
      yearMonth,
      recoveredAmountYuan: values.recovered_amount_yuan,
    });
  }

  const existingRows = await queryRows(connection, `
    SELECT override_id,
           CAST(recovered_amount_yuan AS TEXT) AS recovered_amount_yuan,
           actual_opening_count,
           order_count
    FROM fact_revenue_monthly_override
    WHERE year_month = ? AND department_id = ?
    LIMIT 1
    FOR UPDATE
  `, [yearMonth, departmentId]);

  let completeValues = existingRows[0] || null;
  if (!completeValues && requestedColumns.length < MONTHLY_ACTUAL_COLUMNS.size) {
    const baselineRows = await queryRows(connection, `
      SELECT COUNT(*) AS source_row_count,
             CAST(COALESCE(SUM(revenue.recovered_amount_yuan), 0) AS TEXT) AS recovered_amount_yuan,
             COALESCE(SUM(revenue.actual_opening_count), 0) AS actual_opening_count,
             COALESCE(SUM(revenue.order_count), 0) AS order_count
      FROM v_revenue_gross_canonical revenue
      JOIN v_department_closure closure
        ON closure.descendant_id = revenue.department_id
       AND closure.ancestor_id = ?
      WHERE revenue.stat_date >= to_date(CONCAT(?, '-01'), 'YYYY-MM-DD')
        AND revenue.stat_date < (to_date(CONCAT(?, '-01'), 'YYYY-MM-DD') + INTERVAL '1 month')
    `, [departmentId, yearMonth, yearMonth]);
    const baseline = baselineRows[0];
    if (Number(baseline?.source_row_count || 0) === 0) {
      throw missingMonthlyActualBaselineError({ departmentId, yearMonth });
    }
    completeValues = baseline;
  }

  const insertValues = {
    recovered_amount_yuan: completeValues?.recovered_amount_yuan ?? values.recovered_amount_yuan,
    actual_opening_count: completeValues?.actual_opening_count ?? values.actual_opening_count,
    order_count: completeValues?.order_count ?? values.order_count,
    ...values,
  };
  await connection.execute(
    `INSERT INTO fact_revenue_monthly_override
       (year_month, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (year_month, department_id) DO UPDATE SET
       channel_id = EXCLUDED.channel_id,
       ${requestedColumns.map((column) => `${column} = EXCLUDED.${column}`).join(',\n       ')}`,
    [
      yearMonth,
      departmentId,
      channelId,
      insertValues.recovered_amount_yuan,
      insertValues.actual_opening_count,
      insertValues.order_count,
    ],
  );
}

export async function persistTarget(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];

  for (const row of rows) {
    if (isCrmDashboardMonth(row.target_month)) {
      skipped += 1;
      errors.push({
        row: null,
        field: 'target_month',
        message: `${row.target_month} 起经营目标由纷享销客 CRM 统一提供，请在 CRM 中维护后重新同步。`,
      });
      continue;
    }
    const department = await resolveDepartmentByName(connection, String(row.department_name || '').trim());
    if (!department) {
      skipped += 1;
      errors.push({ row: null, field: 'department_name', message: `组织不存在或已停用，跳过：${row.department_name || '未填写组织名称'}` });
      continue;
    }

    const channelId = await resolveDepartmentChannelId(connection, department.id);
    const fields = [
      { input: 'target_amount_yuan', column: 'target_amount_yuan', value: () => WAN_TO_YUAN(row.target_amount_yuan) },
      { input: 'target_opening_count', column: 'target_opening_count', value: () => Number(row.target_opening_count || 0) },
      { input: 'target_order_count', column: 'target_order_count', value: () => Number(row.target_order_count || 0) },
    ].filter(({ input }) => row[input] !== undefined && row[input] !== null && row[input] !== '');
    const columns = fields.map(({ column }) => column);
    const values = fields.map(({ value }) => value());
    await connection.execute(
      `INSERT INTO biz_target_monthly
         (year_month, department_id, staff_id, channel_id, ${columns.join(', ')})
       VALUES (?, ?, NULL, ?, ${columns.map(() => '?').join(', ')})
       ON CONFLICT (year_month, department_target_scope_id) DO UPDATE SET
         channel_id = EXCLUDED.channel_id,
         ${columns.map((column) => `${column} = EXCLUDED.${column}`).join(',\n         ')}`,
      [row.target_month, department.id, channelId, ...values],
    );
    written += 1;
  }

  return { written, skipped, createdStaff: 0, pendingNewStaff: [], errors };
}

export async function persistActual(connection, rows, { now = Date.now() } = {}) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  const actualWritePolicyByYear = new Map();
  for (const row of rows) {
    const department = await resolveDepartmentByName(connection, String(row.department_name || '').trim());
    if (!department) {
      skipped += 1;
      errors.push({ row: null, field: 'department_name', message: `组织不存在或已停用，跳过：${row.department_name || '未填写组织名称'}` });
      continue;
    }

    const yearMonth = String(row.actual_month || '');
    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      skipped += 1;
      errors.push({ row: null, field: 'actual_month', message: `完成月份非法，跳过：${yearMonth}` });
      continue;
    }
    if (!isActualMonthDue(yearMonth, now)) {
      skipped += 1;
      errors.push({
        row: null,
        field: 'actual_month',
        message: `完成月份 ${yearMonth} 晚于 D-1 报告月 ${chinaReportingMonth(now)}，实际完成未导入；未来月份仅允许导入目标计划。`,
      });
      continue;
    }

    const year = yearMonth.slice(0, 4);
    if (!actualWritePolicyByYear.has(year)) {
      actualWritePolicyByYear.set(year, await getRevenueActualWritePolicy(connection, year));
    }
    const writePolicy = actualWritePolicyByYear.get(year);
    const requestedFields = [
      { input: 'recovered_amount_yuan', policyField: 'amount', column: 'recovered_amount_yuan', value: () => WAN_TO_YUAN(row.recovered_amount_yuan) },
      { input: 'actual_opening_count', policyField: 'openings', column: 'actual_opening_count', value: () => Number(row.actual_opening_count || 0) },
      { input: 'order_count', policyField: 'orders', column: 'order_count', value: () => Number(row.order_count || 0) },
    ].filter(({ input }) => row[input] !== undefined && row[input] !== null && row[input] !== '');
    const blockedFields = requestedFields.filter(({ policyField }) => (
      (writePolicy.fields?.[policyField] ?? writePolicy).writable === false
    ));
    const writableFields = requestedFields.filter(({ policyField }) => (
      (writePolicy.fields?.[policyField] ?? writePolicy).writable !== false
    ));
    if (blockedFields.length) {
      skipped += 1;
      const messages = blockedFields.map(({ policyField }) => (
        (writePolicy.fields?.[policyField] ?? writePolicy).message
      ));
      errors.push({ row: null, field: 'actual_month', message: [...new Set(messages)].join('；') });
    }
    if (!writableFields.length) {
      continue;
    }

    const channelId = await resolveDepartmentChannelId(connection, department.id);
    if (channelId == null) {
      skipped += 1;
      errors.push({
        row: null,
        field: 'department_name',
        message: `组织无法唯一映射到启用经营渠道，实际回款未导入：${department.name || row.department_name}`,
      });
      continue;
    }
    const values = Object.fromEntries(writableFields.map(({ column, value }) => [column, value()]));
    try {
      await upsertDepartmentMonthlyActual(connection, {
        departmentId: department.id,
        yearMonth,
        channelId,
        values,
      });
      written += 1;
    } catch (error) {
      if (!['MONTHLY_ACTUAL_BASELINE_MISSING', 'ACTUAL_AMOUNT_BELOW_CHANNEL_SALES'].includes(error?.code)) throw error;
      skipped += 1;
      errors.push({ row: null, field: 'actual_month', message: error.message });
    }
  }

  if (written > 0) {
    await invalidateDailyDatasetPreviews(connection, { datasets: ['revenue_daily'] });
  }
  return { written, skipped, errors };
}

async function persistCost(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (const row of rows) {
    const channelId = await resolveByName(connection, 'dim_channel', 'channel_name', row.channel_name, 'channel_id');
    if (!channelId) {
      skipped += 1;
      errors.push({ row: null, field: 'channel_name', message: `渠道不存在，跳过：${row.channel_name}` });
      continue;
    }
    const amountYuan = WAN_TO_YUAN(row.operations_amount_wan);
    const laborYuan = row.labor_amount_wan == null ? null : WAN_TO_YUAN(row.labor_amount_wan);
    const refundYuan = row.refund_amount_yuan == null || row.refund_amount_yuan === ''
      ? null
      : WAN_TO_YUAN(row.refund_amount_yuan);
    await connection.execute(
      `INSERT INTO biz_channel_cost_monthly (year_month, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (year_month, channel_id) DO UPDATE SET operations_amount_yuan = EXCLUDED.operations_amount_yuan, labor_amount_yuan = EXCLUDED.labor_amount_yuan, refund_amount_yuan = EXCLUDED.refund_amount_yuan`,
      [row.cost_month, channelId, amountYuan, laborYuan, refundYuan],
    );
    written += 1;
  }
  return { written, skipped, errors };
}

async function persistOrg(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (const row of rows) {
    const department = await resolveDepartmentByName(connection, row.department_name);
    if (!department) {
      skipped += 1;
      errors.push({ row: null, field: 'department_name', message: `组织不存在，跳过：${row.department_name}` });
      continue;
    }
    const deptId = department.id;
    const isSales = row.is_sales ? 1 : 0;
    const isEnabled = row.is_enabled == null ? 1 : (row.is_enabled ? 1 : 0);
    const channelKey = isSales ? await resolveDepartmentChannelKeyFromDb(connection, deptId) : null;
    const existing = await queryRows(connection, 'SELECT staff_id FROM dim_staff WHERE staff_name = ?', [row.staff_name]);
    if (existing[0]?.staff_id) {
      await connection.execute(
        'UPDATE dim_staff SET department_id = ?, channel_key = ?, is_sales = ?, is_enabled = ?, external_bi_user_id = ? WHERE staff_id = ?',
        [deptId, channelKey, isSales, isEnabled, row.external_bi_user_id || null, existing[0].staff_id],
      );
    } else {
      await connection.execute(
        "INSERT INTO dim_staff (staff_code, staff_name, department_id, channel_key, external_bi_user_id, is_sales, is_delivery, is_success, is_enabled) VALUES (COALESCE(NULLIF(?, ''), CONCAT('staff_', REPLACE(gen_random_uuid()::text, '-', ''))), ?, ?, ?, ?, ?, 0, 0, ?)",
        [row.external_bi_user_id || null, row.staff_name, deptId, channelKey, row.external_bi_user_id || null, isSales, isEnabled],
      );
    }
    written += 1;
  }
  return { written, skipped, errors };
}

async function persistChannel(connection, rows) {
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (const row of rows) {
    const channelId = row.channel_name ? await resolveByName(connection, 'dim_channel', 'channel_name', row.channel_name, 'channel_id') : null;
    if (row.channel_name && !channelId) {
      skipped += 1;
      errors.push({ row: null, field: 'channel_name', message: `渠道大类不存在，跳过：${row.channel_name}` });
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
      [row.source_code, row.source_name, channelId, excluded],
    );
    written += 1;
  }
  return { written, skipped, errors };
}

const PERSISTERS = {
  'target-maintenance': persistTarget,
  'target-actual-import': persistActual,
  'cost-maintenance': persistCost,
  'org-maintenance': persistOrg,
  'channel-maintenance': persistChannel,
  'presale-trial-maintenance': persistPresaleTrials,
  'presale-trial-behavior-import': persistPresaleBehaviors,
  'presale-trial-assignment-import': persistPresaleAssignments,
};

const IMPORT_ORDER = new Map([
  ['presale-trial-maintenance', 0],
  ['presale-trial-behavior-import', 1],
  ['presale-trial-assignment-import', 2],
]);

function operationalCutoffOptions(options = {}) {
  return {
    ...options,
    operationalCutoff: options.operationalCutoff ?? chinaToday(),
  };
}

function cutoffFailureResult(pageKey, rows, errors, note = '导入包含明天或未来的已发生事实，未写入任何数据。') {
  return {
    failed: true,
    statusCode: 400,
    dryRun: false,
    written: 0,
    skipped: rows.length,
    createdStaff: 0,
    pendingNewStaff: [],
    errors,
    note: `${pageKey}：${note}`,
  };
}

function validateImportRows(config, payload) {
  const { rows: incomingRows = [], rawHeaders, rawRows } = payload || {};
  let rows = [];
  let errors = [];
  let warnings = [];
  let matchedColumns = {};

  if (rawHeaders && rawRows) {
    const result = mapAndValidate(rawHeaders, rawRows, config);
    rows = result.rows;
    errors = result.errors;
    warnings = result.warnings;
    matchedColumns = result.matchedColumns;
  } else {
    rows = Array.isArray(incomingRows) ? incomingRows : [];
    rows.forEach((row, idx) => {
      const displayRowNo = idx + 2;
      for (const col of config.columns) {
        if (col.required && (row[col.field] == null || row[col.field] === '')) {
          errors.push({ row: displayRowNo, field: col.field, message: `必填列「${col.header}」为空` });
        }
      }
    });
  }

  const blockingErrors = errors.filter((e) => !e.row);
  const errorRows = new Set(errors.map((e) => e.row).filter((r) => r && r > 1));
  const acceptedRows = blockingErrors.length ? [] : rows.filter((_, idx) => !errorRows.has(idx + 2));
  return { rows, errors, warnings, matchedColumns, acceptedRows };
}

async function handleOneImportPayload(payload, options = {}) {
  const { pageKey } = payload || {};
  if (!pageKey) {
    return { failed: true, statusCode: 400, pageKey: '', accepted: 0, rejected: 0, written: 0, skipped: 0, totalRows: 0, errors: [{ row: null, field: 'pageKey', message: '缺少 pageKey' }], warnings: [], matchedColumns: {}, summary: '缺少 pageKey' };
  }
  const config = getImportConfig(pageKey);
  if (!config) {
    return { failed: true, statusCode: 400, pageKey, accepted: 0, rejected: 0, written: 0, skipped: 0, totalRows: 0, errors: [{ row: null, field: 'pageKey', message: `未配置的导入页：${pageKey}` }], warnings: [], matchedColumns: {}, summary: `未配置的导入页：${pageKey}` };
  }
  const validated = validateImportRows(config, payload);
  const persist = await persistImport(pageKey, validated.acceptedRows, options);
  return formatImportResult(pageKey, validated, persist);
}

function formatImportResult(pageKey, validated, persist) {
  const allErrors = [...validated.errors, ...persist.errors];
  return {
    failed: persist.failed,
    statusCode: persist.statusCode,
    dryRun: persist.dryRun,
    pageKey,
    accepted: validated.acceptedRows.length,
    rejected: validated.errors.length,
    written: persist.written,
    skipped: persist.skipped,
    createdStaff: persist.createdStaff ?? 0,
    pendingNewStaff: persist.pendingNewStaff ?? [],
    totalRows: validated.rows.length,
    errors: allErrors,
    warnings: validated.warnings,
    matchedColumns: Object.fromEntries(
      Object.entries(validated.matchedColumns).map(([f, v]) => [f, v?.header ?? null]),
    ),
    summary: `${persist.note} 校验通过 ${validated.acceptedRows.length} 行，拒绝 ${validated.errors.length} 行。`,
  };
}

function prepareBatchImport(payload, index) {
  const { pageKey } = payload || {};
  if (!pageKey) {
    return {
      index,
      errorResult: { failed: true, statusCode: 400, pageKey: '', accepted: 0, rejected: 0, written: 0, skipped: 0, totalRows: 0, errors: [{ row: null, field: 'pageKey', message: '缺少 pageKey' }], warnings: [], matchedColumns: {}, summary: '缺少 pageKey' },
    };
  }
  const config = getImportConfig(pageKey);
  if (!config) {
    return {
      index,
      errorResult: { failed: true, statusCode: 400, pageKey, accepted: 0, rejected: 0, written: 0, skipped: 0, totalRows: 0, errors: [{ row: null, field: 'pageKey', message: `未配置的导入页：${pageKey}` }], warnings: [], matchedColumns: {}, summary: `未配置的导入页：${pageKey}` },
    };
  }
  return { index, pageKey, validated: validateImportRows(config, payload) };
}

export async function persistImport(pageKey, rows, options = {}, { createConnection = createDbConnection } = {}) {
  const persister = PERSISTERS[pageKey];
  if (!persister) {
    return { failed: true, statusCode: 400, dryRun: false, written: 0, skipped: rows.length, createdStaff: 0, pendingNewStaff: [], errors: [{ row: null, field: '', message: `未配置的导入页：${pageKey}` }], note: `未配置的导入页：${pageKey}` };
  }
  const requestOptions = operationalCutoffOptions(options);
  const cutoffErrors = validatePresaleOperationalCutoff(pageKey, rows, requestOptions.operationalCutoff);
  if (cutoffErrors.length) return cutoffFailureResult(pageKey, rows, cutoffErrors);
  const connection = await createConnection();
  try {
    return await withBusinessWriteLock(connection, async () => {
      try {
        await connection.beginTransaction();
        const result = await persister(connection, rows, requestOptions);
        await connection.commit();
        return {
          failed: false,
          statusCode: 200,
          dryRun: false,
          written: result.written,
          skipped: result.skipped,
          createdStaff: result.createdStaff ?? 0,
          pendingNewStaff: result.pendingNewStaff ?? [],
          errors: result.errors,
          note: `已写入 ${result.written} 行到 ${pageKey} 对应表，跳过 ${result.skipped} 行。`,
        };
      } catch (err) {
        await connection.rollback();
        return {
          failed: true,
          statusCode: 500,
          dryRun: false,
          written: 0,
          skipped: rows.length,
          createdStaff: 0,
          pendingNewStaff: [],
          errors: [{ row: null, field: '', message: `写库失败已回滚：${err.message}` }],
          note: `写库失败已回滚：${err.message}`,
        };
      }
    });
  } finally {
    await connection.end();
  }
}

export function maintenanceImportStatus(result) {
  if (Array.isArray(result?.imports)) {
    const statuses = result.imports.map((item) => maintenanceImportStatus(item));
    if (statuses.some((status) => status >= 500)) return 500;
    if (statuses.some((status) => status === 400)) return 400;
    if (Number(result?.written || 0) + Number(result?.createdStaff || 0) > 0) return 200;
    return 422;
  }
  if (result?.failed) return Number(result.statusCode) || 500;
  if (Number(result?.written || 0) + Number(result?.createdStaff || 0) === 0) return 422;
  return 200;
}

export function resolveMaintenanceActor(user) {
  return (String(user?.displayName || '').trim() || String(user?.username || '').trim()).slice(0, 100);
}

/**
 * Persist every recognized worksheet from one workbook in a single transaction.
 * Main trial rows are always written before dependent behavior and assignment rows.
 */
export async function persistImportBatch(imports, options = {}, { createConnection = createDbConnection } = {}) {
  if (!imports.length) return [];
  const ordered = [...imports].sort((left, right) => {
    const leftRank = IMPORT_ORDER.get(left.pageKey) ?? 100;
    const rightRank = IMPORT_ORDER.get(right.pageKey) ?? 100;
    return leftRank - rightRank || left.index - right.index;
  });
  const requestOptions = operationalCutoffOptions(options);
  const cutoffErrorsByIndex = new Map(ordered.map((item) => [
    item.index,
    validatePresaleOperationalCutoff(
      item.pageKey,
      item.validated.acceptedRows,
      requestOptions.operationalCutoff,
    ),
  ]));
  if ([...cutoffErrorsByIndex.values()].some((errors) => errors.length)) {
    return ordered.map((item) => ({
      index: item.index,
      persist: cutoffFailureResult(
        item.pageKey,
        item.validated.acceptedRows,
        cutoffErrorsByIndex.get(item.index).length
          ? cutoffErrorsByIndex.get(item.index)
          : [{
              code: 'FACT_DATE_AFTER_OPERATIONAL_CUTOFF',
              row: null,
              field: '',
              message: '整批未写入：同一工作簿包含明天或未来的已发生事实。',
            }],
        '整批导入包含明天或未来的已发生事实，未写入任何数据。',
      ),
    }));
  }
  const connection = await createConnection();
  try {
    return await withBusinessWriteLock(connection, async () => {
      try {
        await connection.beginTransaction();
        const results = [];
        for (const item of ordered) {
          const persister = PERSISTERS[item.pageKey];
          if (!persister) throw new Error(`未配置的导入页：${item.pageKey}`);
          const result = await persister(connection, item.validated.acceptedRows, requestOptions);
          results.push({
            index: item.index,
            persist: {
              failed: false,
              statusCode: 200,
              dryRun: false,
              written: result.written,
              skipped: result.skipped,
              createdStaff: result.createdStaff ?? 0,
              pendingNewStaff: result.pendingNewStaff ?? [],
              errors: result.errors,
              note: `已写入 ${result.written} 行到 ${item.pageKey} 对应表，跳过 ${result.skipped} 行。`,
            },
          });
        }
        await connection.commit();
        return results;
      } catch (err) {
        await connection.rollback();
        return ordered.map((item) => ({
          index: item.index,
          persist: {
            failed: true,
            statusCode: 500,
            dryRun: false,
            written: 0,
            skipped: item.validated.acceptedRows.length,
            createdStaff: 0,
            pendingNewStaff: [],
            errors: [{ row: null, field: '', message: `整批写库失败已回滚：${err.message}` }],
            note: `整批写库失败已回滚：${err.message}`,
          },
        }));
      }
    });
  } finally {
    await connection.end();
  }
}

export async function handleMaintenanceImportRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const { pageKey } = body || {};
  // 页面门禁：批量导入的每一项也各自带 pageKey，逐个校验，避免夹带未授权页面。
  const requestedPages = Array.isArray(body?.imports)
    ? body.imports.map((item) => item?.pageKey).filter(Boolean)
    : [pageKey].filter(Boolean);
  const forbiddenPage = requestedPages.find((key) => !canSeePage(req.user, key));
  if (forbiddenPage) {
    sendJson(res, 403, { error: `当前账号无该维护页的访问权限：${forbiddenPage}` });
    return;
  }
  const options = {
    ...(body?.options || {}),
    actor: resolveMaintenanceActor(req.user),
    operationalCutoff: chinaToday(),
  };
  if (Array.isArray(body?.imports)) {
    let results;
    try {
      const prepared = body.imports.map(prepareBatchImport);
      const persistable = prepared.filter((item) => !item.errorResult);
      const hasPreparationError = prepared.some((item) => item.errorResult);
      const persisted = hasPreparationError
        ? persistable.map((item) => ({
          index: item.index,
          persist: {
            failed: true,
            statusCode: 400,
            dryRun: false,
            written: 0,
            skipped: item.validated.acceptedRows.length,
            createdStaff: 0,
            pendingNewStaff: [],
            errors: [{ row: null, field: 'pageKey', message: '整批未写入：工作簿包含无效工作表。' }],
            note: '整批未写入：工作簿包含无效工作表。',
          },
        }))
        : await persistImportBatch(persistable, options);
      const persistedByIndex = new Map(persisted.map((item) => [item.index, item.persist]));
      results = prepared.map((item) => (
        item.errorResult
          ? item.errorResult
          : formatImportResult(item.pageKey, item.validated, persistedByIndex.get(item.index))
      ));
    } catch (error) {
      if (error?.statusCode === 409) {
        sendJson(res, 409, { error: error.message, code: error.code });
        return;
      }
      throw error;
    }
    const allErrors = results.flatMap((item) => item.errors || []);
    const aggregate = {
      dryRun: false,
      pageKey: 'multi-import',
      imports: results,
      accepted: results.reduce((sum, item) => sum + (item.accepted || 0), 0),
      rejected: results.reduce((sum, item) => sum + (item.rejected || 0), 0),
      written: results.reduce((sum, item) => sum + (item.written || 0), 0),
      skipped: results.reduce((sum, item) => sum + (item.skipped || 0), 0),
      createdStaff: 0,
      pendingNewStaff: [],
      totalRows: results.reduce((sum, item) => sum + (item.totalRows || 0), 0),
      errors: allErrors,
      warnings: results.flatMap((item) => item.warnings || []),
      matchedColumns: {},
      summary: results.map((item) => `${item.pageKey}: ${item.summary}`).join('；'),
    };
    const status = maintenanceImportStatus(aggregate);
    sendJson(res, status, {
      ...(status >= 400 ? { error: aggregate.summary || '导入未产生任何写入' } : {}),
      ...aggregate,
    });
    return;
  }

  if (!pageKey) {
    sendJson(res, 400, { error: '缺少 pageKey' });
    return;
  }

  let single;
  try {
    single = await handleOneImportPayload(body, options);
  } catch (error) {
    if (error?.statusCode === 409) {
      sendJson(res, 409, { error: error.message, code: error.code });
      return;
    }
    throw error;
  }
  const status = maintenanceImportStatus(single);
  sendJson(res, status, {
    ...(status >= 400 ? { error: single.summary || '导入未产生任何写入' } : {}),
    dryRun: single.dryRun,
    pageKey,
    accepted: single.accepted,
    rejected: single.rejected,
    written: single.written,
    skipped: single.skipped,
    createdStaff: single.createdStaff ?? 0,
    pendingNewStaff: single.pendingNewStaff ?? [],
    totalRows: single.totalRows,
    errors: single.errors,
    warnings: single.warnings,
    matchedColumns: single.matchedColumns,
    summary: single.summary,
  });
}
