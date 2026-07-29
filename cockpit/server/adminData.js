import { createHash } from 'node:crypto';

import {
  ADMIN_DATA_CLEAR_CONFIRMATION,
  normalizeAdminDataClearScope,
} from '../src/lib/adminDataClearSchema.js';
import {
  EMPTY_FULL_IMPORT_WORKBOOK_CODE,
  EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
  WORKBOOK_TEMPLATE_VERSION,
  countAdminDataWritableRows,
} from '../src/lib/adminDataWorkbookSchema.js';
import { CUSTOMER_WORKBOOK_PAYMENT_SHEET } from '../src/lib/businessDataProtection.js';
import {
  EXTERNAL_OPENING_METRIC_TYPES,
  LEGACY_OPENING_TYPE,
  excludeExternalOpeningsSql,
} from './openingMetricTypes.js';
import { SYSTEM_ADMIN_ROLES, verifyPassword } from './auth.js';
import {
  deleteAdminDataClearScope,
  previewAdminDataClearScope,
} from './adminDataClearScope.js';
import {
  ADMIN_DATA_TEMPLATE_FILE_NAME,
  AdminDataValidationError,
  createAdminDataTemplateBuffer,
  parseAdminDataWorkbook,
  readBinaryRequest,
  requestWorkbookFileName,
} from './adminDataWorkbook.js';
import {
  BusinessWriteLockError,
  acquireBusinessWriteLock,
  releaseBusinessWriteLock,
} from './businessWriteLock.js';
import { dailyCorrectionGateway as defaultDailyCorrectionGateway } from './dailyDataCorrection.js';
import { buildDepartmentChannelKeyMap } from './departmentChannel.js';
import { createDbConnection, queryRows } from './db.js';
import { readJsonBody, sendJson } from './maintenanceImport.js';
import { chinaReportingMonth } from './reportingCutoff.js';

export const CLEAR_CONFIRMATION_TEXT = ADMIN_DATA_CLEAR_CONFIRMATION;
export const CLEAR_ALL_CONFIRMATION_TEXT = '清空全部业务数据';

export const IMPORT_REPLACE_SHEET_TABLES = Object.freeze([
  ['33_试用延期', 'fact_presale_trial_extension'],
  ['32_试用归属', 'fact_presale_trial_assignment'],
  ['31_试用行为', 'fact_presale_trial_behavior'],
  ['30_售前试用', 'fact_presale_trial'],
  ['21_自营订单', 'fact_revenue_order'],
  ['20_公司月回款', 'fact_revenue_channel_monthly'],
  ['11_组织实际', 'fact_revenue_monthly_override'],
  ['24_版本销售', 'fact_version_sales_daily'],
  ['25_续费日报', 'fact_renewal_daily'],
  ['23_开户日报', 'fact_opening_account_daily'],
  ['22_回款日报', 'fact_revenue_daily'],
  ['26_交付订单', 'fact_delivery_order'],
  ['10_组织目标', 'biz_target_monthly'],
  ['12_渠道成本', 'biz_channel_cost_monthly'],
  ['13_人力成本', 'biz_labor_cost_monthly'],
].map((entry) => Object.freeze(entry)));

export const IMPORT_REPLACE_TABLES = Object.freeze(IMPORT_REPLACE_SHEET_TABLES.map(([, table]) => table));

export const ADMIN_DATA_IMPORT_DAILY_DATASETS = Object.freeze([
  'revenue_daily',
  'revenue_order',
  'opening_daily',
  'version_sales_daily',
  'renewal_daily',
  'delivery_order',
]);

const DEFAULT_DAILY_CORRECTION_GATEWAY = defaultDailyCorrectionGateway;

const IMPORT_PLAN_STATE_SPECS = Object.freeze([
  Object.freeze({
    key: 'organizationTargets',
    sheet: '10_组织目标',
    table: 'biz_target_monthly',
    label: '组织目标',
    columns: 'target_id, year_month, department_id, staff_id, channel_id, version_id, target_amount_yuan, target_opening_count, target_order_count',
    orderBy: 'target_id',
  }),
  Object.freeze({
    key: 'channelCosts',
    sheet: '12_渠道成本',
    table: 'biz_channel_cost_monthly',
    label: '渠道成本',
    columns: 'cost_id, year_month, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan',
    orderBy: 'cost_id',
  }),
  Object.freeze({
    key: 'laborCosts',
    sheet: '13_人力成本',
    table: 'biz_labor_cost_monthly',
    label: '人力成本',
    columns: 'labor_cost_id, year_month, cost_type, department_id, amount_yuan',
    orderBy: 'labor_cost_id',
  }),
]);

const CUSTOMER_WORKBOOK_DATA_ORIGIN = 'customer_workbook';

const IMPORT_REPLACE_LABELS = Object.freeze({
  fact_presale_trial_extension: '试用延期',
  fact_presale_trial_assignment: '试用归属',
  fact_presale_trial_behavior: '试用行为',
  fact_presale_trial: '售前试用',
  fact_revenue_order: '自营订单',
  fact_revenue_channel_monthly: '公司月回款',
  fact_revenue_monthly_override: '组织实际',
  fact_version_sales_daily: '版本销售',
  fact_renewal_daily: '续费日报',
  fact_opening_account_daily: '开户日报',
  fact_revenue_daily: '回款日报',
  fact_delivery_order: '交付订单',
  biz_target_monthly: '组织目标',
  biz_channel_cost_monthly: '渠道成本',
  biz_labor_cost_monthly: '人力成本',
});

const IMPORT_REPLACE_FILTERS = Object.freeze({
  fact_opening_account_daily: Object.freeze({
    where: excludeExternalOpeningsSql(),
    params: EXTERNAL_OPENING_METRIC_TYPES,
  }),
  fact_revenue_order: Object.freeze({
    where: 'source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL',
    params: Object.freeze([CUSTOMER_WORKBOOK_PAYMENT_SHEET]),
  }),
  fact_presale_trial_extension: Object.freeze({
    where: 'trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> ?)',
    params: Object.freeze([CUSTOMER_WORKBOOK_DATA_ORIGIN]),
  }),
  fact_presale_trial_assignment: Object.freeze({
    where: 'trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> ?)',
    params: Object.freeze([CUSTOMER_WORKBOOK_DATA_ORIGIN]),
  }),
  fact_presale_trial_behavior: Object.freeze({
    where: 'trial_id IN (SELECT trial_id FROM fact_presale_trial WHERE data_origin <> ?)',
    params: Object.freeze([CUSTOMER_WORKBOOK_DATA_ORIGIN]),
  }),
  fact_presale_trial: Object.freeze({
    where: 'data_origin <> ?',
    params: Object.freeze([CUSTOMER_WORKBOOK_DATA_ORIGIN]),
  }),
});

const IMPORT_PLAN_STATE_BY_TABLE = new Map(IMPORT_PLAN_STATE_SPECS.map((spec) => [spec.table, spec]));
const IMPORT_REPLACE_IMPACT_SPECS = Object.freeze(IMPORT_REPLACE_SHEET_TABLES.map(([sheet, table]) => Object.freeze({
  key: IMPORT_PLAN_STATE_BY_TABLE.get(table)?.key || table,
  sheet,
  table,
  label: IMPORT_REPLACE_LABELS[table] || sheet,
  planState: IMPORT_PLAN_STATE_BY_TABLE.get(table) || null,
})));

const IMPORT_MANAGED_DIMENSION_SPECS = Object.freeze([
  Object.freeze({
    key: 'staff',
    sheet: '02_人员',
    table: 'dim_staff',
    label: '人员',
    keyField: 'staff_code',
    columns: 'staff_id, staff_code, staff_name, department_id, channel_key, external_bi_user_id, is_sales, is_delivery, is_success, is_enabled',
    orderBy: 'staff_id',
  }),
  Object.freeze({
    key: 'productVersions',
    sheet: '05_产品版本',
    table: 'dim_product_version',
    label: '产品版本',
    keyField: 'version_key',
    columns: 'version_id, version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled',
    orderBy: 'version_id',
  }),
]);

const CLEAR_GROUP_DAILY_DATASETS = Object.freeze({
  revenue: Object.freeze(['revenue_daily', 'revenue_order']),
  opening: Object.freeze(['opening_daily']),
  versionSales: Object.freeze(['version_sales_daily']),
  renewal: Object.freeze(['renewal_daily']),
  delivery: Object.freeze(['delivery_order']),
});

const CLEAR_ALL_FACT_TABLES = Object.freeze([
  'fact_customer_refund',
  'fact_presale_trial_extension',
  'fact_presale_trial_assignment',
  'fact_presale_trial_behavior',
  'fact_presale_trial',
  'fact_revenue_order',
  'fact_revenue_channel_monthly',
  'fact_revenue_monthly_override',
  'fact_renewal_daily',
  'fact_version_sales_daily',
  'fact_opening_account_daily',
  'fact_revenue_daily',
  'fact_delivery_order',
]);

const CLEAR_ALL_BUSINESS_TABLES = Object.freeze([
  'biz_delivery_target_monthly',
  'biz_target_monthly',
  'biz_channel_cost_monthly',
  'biz_labor_cost_monthly',
]);

const CLEAR_ALL_TABLE_LABELS = Object.freeze({
  fact_customer_refund: '客户独立退款',
  fact_presale_trial_extension: '售前试用延期',
  fact_presale_trial_assignment: '售前试用归属',
  fact_presale_trial_behavior: '售前试用行为',
  fact_presale_trial: '售前试用',
  fact_revenue_order: '自营回款订单',
  fact_revenue_channel_monthly: '公司月度回款',
  fact_revenue_monthly_override: '组织月度实际覆盖',
  fact_renewal_daily: '续费日报',
  fact_version_sales_daily: '版本销售日报',
  fact_opening_account_daily: '开户日报（不含外部积分开户）',
  fact_revenue_daily: '回款日报',
  fact_delivery_order: '交付订单',
  biz_delivery_target_monthly: '交付目标',
  biz_target_monthly: '组织目标',
  biz_channel_cost_monthly: '渠道成本',
  biz_labor_cost_monthly: '人力成本',
});

const CLEAR_ALL_FUTURE_PLAN_SPECS = Object.freeze([
  Object.freeze({ key: 'organizationTargets', table: 'biz_target_monthly', label: '未来组织目标' }),
  Object.freeze({ key: 'deliveryTargets', table: 'biz_delivery_target_monthly', label: '未来交付目标' }),
  Object.freeze({ key: 'channelCosts', table: 'biz_channel_cost_monthly', label: '未来渠道成本' }),
  Object.freeze({ key: 'laborCosts', table: 'biz_labor_cost_monthly', label: '未来人力成本' }),
]);

const CLEAR_ALL_PRESERVED_ITEMS = Object.freeze([
  Object.freeze({ key: 'externalCompute', label: '外部积分事实数据', description: '积分同步事实、快照、分布及资源健康数据均保留。' }),
  Object.freeze({ key: 'accounts', label: '账号、角色与会话', description: '登录账号、权限角色、有效会话与强制改密状态均保留。' }),
  Object.freeze({ key: 'masterData', label: '组织与基础资料', description: '组织、人员、渠道、渠道来源、产品版本及有效积分等级维表均保留。' }),
  Object.freeze({ key: 'systemRecords', label: '导入、审计与系统记录', description: '导入批次、管理员审计及迁移记录均保留。' }),
]);

const CLEAR_ALL_EXTERNAL_COMPUTE_TABLES = Object.freeze([
  'fact_compute_customer_summary_period',
  'fact_compute_platform_period',
  'fact_compute_usage_daily',
  'dim_platform_account',
  'fact_platform_account_daily',
]);

const CLEAR_ALL_PRESERVED_TABLES = Object.freeze([
  'dim_user',
  'dim_role',
  'user_session',
  'schema_migrations',
  'dim_compute_level',
  'import_batch',
  'admin_audit_log',
  'dim_channel_source',
  'dim_staff',
  'dim_product_version',
  'dim_channel',
  'dim_department',
  ...CLEAR_ALL_EXTERNAL_COMPUTE_TABLES,
]);

class AdminDataOperationError extends Error {
  constructor(message, code, statusCode = 400, details = null) {
    super(message);
    this.name = 'AdminDataOperationError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

function requireDailyCorrectionGateway(gateway) {
  if (!gateway
    || typeof gateway.getPendingCorrectionImpact !== 'function'
    || typeof gateway.supersedeCorrectionsForDatasets !== 'function') {
    throw new AdminDataOperationError(
      '日级修正状态服务不可用，已阻止全量导入',
      'DAILY_CORRECTION_GATEWAY_UNAVAILABLE',
      503,
    );
  }
  return gateway;
}

function dailyCorrectionCoverageForClearScope(scope) {
  const datasets = [...new Set(scope.groupKeys.flatMap(
    (groupKey) => CLEAR_GROUP_DAILY_DATASETS[groupKey] || [],
  ))];
  return {
    datasets,
    coverageByDataset: Object.fromEntries(datasets.map((dataset) => [dataset, {
      dateRanges: [{ startDate: scope.startDate, endExclusive: scope.endExclusive }],
    }])),
  };
}

function scopedClearPreviewToken({ actorUserId, preview }) {
  return createHash('sha256').update(JSON.stringify({
    actorUserId: String(actorUserId),
    scope: preview.scope,
    months: preview.months,
    groups: preview.groups,
    cleared: preview.cleared,
    totalRows: preview.totalRows,
  })).digest('hex');
}

function withScopedClearPreviewToken(actorUserId, preview) {
  return { ...preview, previewToken: scopedClearPreviewToken({ actorUserId, preview }) };
}

function normalizePendingCorrectionImpact(value) {
  const impact = value && typeof value === 'object' ? value : {};
  const batchCount = Number(impact.batchCount ?? 0);
  const changeCount = Number(impact.changeCount ?? 0);
  if (!Number.isSafeInteger(batchCount) || batchCount < 0
    || !Number.isSafeInteger(changeCount) || changeCount < 0) {
    throw new AdminDataOperationError(
      '日级修正状态返回无效，已阻止全量导入',
      'DAILY_CORRECTION_GATEWAY_INVALID_RESPONSE',
      503,
    );
  }
  const dates = Array.isArray(impact.dates) ? [...new Set(impact.dates.map(String))] : [];
  const datasets = Array.isArray(impact.datasets) ? [...new Set(impact.datasets.map(String))] : [];
  const generations = impact.generations && typeof impact.generations === 'object'
    ? Object.fromEntries(Object.entries(impact.generations).map(([key, generation]) => [String(key), String(generation)]))
    : {};
  const confirmationToken = /^[0-9a-f]{64}$/i.test(String(impact.confirmationToken || ''))
    ? String(impact.confirmationToken).toLowerCase()
    : createHash('sha256').update(JSON.stringify({ batchCount, changeCount, dates, datasets, generations })).digest('hex');
  return {
    batchCount,
    changeCount,
    dates,
    datasets,
    generations,
    confirmationToken,
  };
}

function buildCorrectionOverwriteToken({ actorUserId, workbookSha256, impact }) {
  return createHash('sha256').update(JSON.stringify({
    actorUserId: String(actorUserId),
    workbookSha256,
    pendingState: impact.confirmationToken,
  })).digest('hex');
}

function stableDatabaseRow(row) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key,
    value == null ? null : String(value),
  ]));
}

function importReplaceFilter(table) {
  return IMPORT_REPLACE_FILTERS[table] || { where: '', params: [] };
}

async function readImportReplaceImpact(connection, sheets, reportingMonth) {
  const items = [];
  const replaceState = [];
  for (const spec of IMPORT_REPLACE_IMPACT_SPECS) {
    let existingRows = 0;
    let futureRows = 0;
    let state = null;
    if (spec.planState) {
      const rows = await queryRows(
        connection,
        `SELECT ${spec.planState.columns}
           FROM ${spec.table}
          ORDER BY ${spec.planState.orderBy}
          FOR UPDATE`,
      );
      const stableRows = rows.map(stableDatabaseRow);
      existingRows = stableRows.length;
      futureRows = stableRows.filter((row) => row.year_month > reportingMonth).length;
      state = stableRows;
    } else {
      const filter = importReplaceFilter(spec.table);
      const rows = await queryRows(
        connection,
        `SELECT COUNT(*) AS row_count FROM ${spec.table}${filter.where ? ` WHERE ${filter.where}` : ''}`,
        filter.params,
      );
      existingRows = Number(rows[0]?.row_count || 0);
      state = existingRows;
    }
    const incomingRows = sheets[spec.sheet]?.length ?? 0;
    const incomingFutureRows = spec.planState
      ? (sheets[spec.sheet] ?? []).filter((row) => row.year_month > reportingMonth).length
      : 0;
    items.push({
      key: spec.key,
      sheet: spec.sheet,
      label: spec.label,
      plan: Boolean(spec.planState),
      existingRows,
      futureRows,
      incomingRows,
      incomingFutureRows,
    });
    replaceState.push({ table: spec.table, state });
  }
  return {
    reportingMonth,
    existingRows: items.reduce((sum, item) => sum + item.existingRows, 0),
    futureRows: items.reduce((sum, item) => sum + item.futureRows, 0),
    incomingRows: items.reduce((sum, item) => sum + item.incomingRows, 0),
    incomingFutureRows: items.reduce((sum, item) => sum + item.incomingFutureRows, 0),
    items,
    stateHash: createHash('sha256').update(JSON.stringify(replaceState)).digest('hex'),
  };
}

async function readImportManagedDimensionImpact(connection, sheets) {
  const items = [];
  const managedState = [];
  for (const spec of IMPORT_MANAGED_DIMENSION_SPECS) {
    const rows = await queryRows(
      connection,
      `SELECT ${spec.columns}
         FROM ${spec.table}
        ORDER BY ${spec.orderBy}
        FOR UPDATE`,
    );
    const incoming = sheets[spec.sheet] ?? [];
    const existingKeys = new Set(rows.map((row) => databaseKey(row[spec.keyField])));
    const incomingByKey = new Map(incoming.map((row) => [databaseKey(row[spec.keyField]), row]));
    const existingEnabledRows = rows.filter((row) => Number(row.is_enabled) === 1).length;
    const incomingEnabledRows = incoming.filter((row) => boolInt(row.is_enabled) === 1).length;
    const createRows = incoming.filter((row) => !existingKeys.has(databaseKey(row[spec.keyField]))).length;
    const updateRows = incoming.length - createRows;
    const deactivateRows = rows.filter((row) => {
      if (Number(row.is_enabled) !== 1) return false;
      const incomingRow = incomingByKey.get(databaseKey(row[spec.keyField]));
      return !incomingRow || boolInt(incomingRow.is_enabled) !== 1;
    }).length;
    items.push({
      key: spec.key,
      sheet: spec.sheet,
      label: spec.label,
      existingRows: rows.length,
      existingEnabledRows,
      incomingRows: incoming.length,
      incomingEnabledRows,
      createRows,
      updateRows,
      deactivateRows,
    });
    managedState.push({ table: spec.table, rows: rows.map(stableDatabaseRow) });
  }
  return {
    existingRows: items.reduce((sum, item) => sum + item.existingRows, 0),
    existingEnabledRows: items.reduce((sum, item) => sum + item.existingEnabledRows, 0),
    incomingRows: items.reduce((sum, item) => sum + item.incomingRows, 0),
    incomingEnabledRows: items.reduce((sum, item) => sum + item.incomingEnabledRows, 0),
    createRows: items.reduce((sum, item) => sum + item.createRows, 0),
    updateRows: items.reduce((sum, item) => sum + item.updateRows, 0),
    deactivateRows: items.reduce((sum, item) => sum + item.deactivateRows, 0),
    items,
    stateHash: createHash('sha256').update(JSON.stringify(managedState)).digest('hex'),
  };
}

function buildImportReplaceToken({ actorUserId, workbookSha256, impact }) {
  return createHash('sha256').update(JSON.stringify({
    actorUserId: String(actorUserId),
    workbookSha256,
    reportingMonth: impact.reportingMonth,
    replaceState: impact.stateHash,
    managedDimensionState: impact.managedStateHash,
  })).digest('hex');
}

async function lockAndRequireActorPermission(connection, actorUserId, permissionColumn) {
  const actors = await queryRows(
    connection,
    `SELECT u.password_hash, u.is_enabled, u.must_change_password,
            r.role_key, r.can_bulk_import, r.can_clear_data
       FROM dim_user AS u
       INNER JOIN dim_role AS r ON r.role_key = u.role
      WHERE u.user_id = ?
      LIMIT 1
      FOR UPDATE`,
    [actorUserId],
  );
  const actor = actors[0];
  const hasPermission = actor?.[permissionColumn] === 1;
  if (
    !actor
    || actor.is_enabled !== 1
    || actor.must_change_password !== 0
    || !SYSTEM_ADMIN_ROLES.includes(actor.role_key)
    || hasPermission !== true
  ) {
    throw new AdminDataOperationError('当前账号无此操作权限', 'ADMIN_PERMISSION_REVOKED', 403);
  }
  return actor;
}

function hashBuffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function hashRow(sheetName, row) {
  const values = Object.fromEntries(Object.entries(row).filter(([key]) => key !== '__rowNumber'));
  return createHash('sha256').update(JSON.stringify([sheetName, values])).digest('hex');
}

function databaseKey(value) {
  if (value == null) return value;
  return String(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en-US');
}

class DatabaseKeyMap extends Map {
  set(key, value) {
    return super.set(databaseKey(key), value);
  }

  get(key) {
    return super.get(databaseKey(key));
  }
}

function idMap(rows, keyField, idField) {
  return new DatabaseKeyMap(rows.map((row) => [row[keyField], row[idField]]));
}

function boolInt(value) {
  return value ? 1 : 0;
}

async function safeEnd(connection) {
  try {
    await connection?.end?.();
  } catch {
    // Closing a request-scoped connection must not mask the business result.
  }
}

async function safeRollback(connection) {
  try {
    await connection.rollback();
  } catch {
    // Preserve the original transaction error.
  }
}

async function safeReleaseLock(connection) {
  try {
    await releaseBusinessWriteLock(connection);
  } catch {
    // Closing the connection releases MySQL advisory locks as a final fallback.
  }
}

export async function recordAdminAudit(connection, {
  actorUserId,
  actionType,
  status,
  targetType = 'business_data',
  targetId = null,
  metadata = null,
  errorSummary = null,
}) {
  const [result] = await connection.execute(
    `INSERT INTO admin_audit_log
       (actor_user_id, target_user_id, action_type, status, target_type, target_id, metadata_json, error_summary)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      actionType,
      status,
      targetType,
      targetId,
      metadata == null ? null : JSON.stringify(metadata),
      errorSummary == null ? null : String(errorSummary).slice(0, 4000),
    ],
  );
  return result?.insertId ?? null;
}

async function safeRecordAudit(connection, details) {
  try {
    return await recordAdminAudit(connection, details);
  } catch (error) {
    const auditError = error instanceof Error
      ? new Error(error.message)
      : new Error('unknown audit write failure');
    console.error('[admin-audit] write failed', {
      actionType: details?.actionType ?? 'unknown',
      status: details?.status ?? 'unknown',
      error: auditError,
    });
    return null;
  }
}

async function deactivateMissing(connection, table, keyField, desiredValues, assignment) {
  if (!desiredValues.length) {
    await connection.execute(`UPDATE ${table} SET ${assignment}`);
    return;
  }
  const placeholders = desiredValues.map(() => '?').join(', ');
  await connection.execute(
    `UPDATE ${table} SET ${assignment} WHERE ${keyField} NOT IN (${placeholders})`,
    desiredValues,
  );
}

async function readProtectedImportReferences(connection, sheets) {
  const departments = idMap(await queryRows(connection, 'SELECT department_id, department_code FROM dim_department'), 'department_code', 'department_id');
  const channels = idMap(await queryRows(connection, 'SELECT channel_id, channel_key FROM dim_channel'), 'channel_key', 'channel_id');
  const sources = idMap(await queryRows(connection, 'SELECT source_id, source_code FROM dim_channel_source'), 'source_code', 'source_id');
  const missingProtectedReferences = [
    ...sheets['01_组织']
      .filter((row) => departments.get(row.department_code) == null)
      .map((row) => ({ sheet: '01_组织', key: row.department_code })),
    ...sheets['03_渠道']
      .filter((row) => channels.get(row.channel_key) == null)
      .map((row) => ({ sheet: '03_渠道', key: row.channel_key })),
    ...sheets['04_渠道来源']
      .filter((row) => sources.get(row.source_code) == null)
      .map((row) => ({ sheet: '04_渠道来源', key: row.source_code })),
  ];
  if (missingProtectedReferences.length) {
    throw new AdminDataOperationError(
      '完整工作簿只能引用系统中已有的组织、渠道和渠道来源，不能新增或修改这些受保护基础资料',
      'PROTECTED_MASTER_REFERENCE_NOT_FOUND',
      409,
      { missingProtectedReferences },
    );
  }
  return { departments, channels, sources };
}

async function upsertImportManagedData(connection, sheets, protectedRefs) {
  const { departments, channels, sources } = protectedRefs
    || await readProtectedImportReferences(connection, sheets);

  for (const row of sheets['05_产品版本']) {
    await connection.execute(
      `INSERT INTO dim_product_version
         (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (version_key) DO UPDATE SET
         version_name = EXCLUDED.version_name, standard_price_yuan = EXCLUDED.standard_price_yuan,
         version_type = EXCLUDED.version_type, sort_order = EXCLUDED.sort_order,
         is_trial = EXCLUDED.is_trial, is_enabled = EXCLUDED.is_enabled`,
      [
        row.version_key,
        row.version_name,
        row.standard_price_yuan,
        row.version_type,
        row.sort_order,
        boolInt(row.is_trial),
        boolInt(row.is_enabled),
      ],
    );
  }

  const versions = idMap(await queryRows(connection, 'SELECT version_id, version_key FROM dim_product_version'), 'version_key', 'version_id');
  for (const row of sheets['02_人员']) {
    await connection.execute(
      `INSERT INTO dim_staff
         (staff_code, staff_name, department_id, channel_key, external_bi_user_id,
          is_sales, is_delivery, is_success, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (staff_code) DO UPDATE SET
         staff_name = EXCLUDED.staff_name, department_id = EXCLUDED.department_id,
         channel_key = EXCLUDED.channel_key, external_bi_user_id = EXCLUDED.external_bi_user_id,
         is_sales = EXCLUDED.is_sales, is_delivery = EXCLUDED.is_delivery,
         is_success = EXCLUDED.is_success, is_enabled = EXCLUDED.is_enabled`,
      [
        row.staff_code,
        row.staff_name,
        departments.get(row.department_code) ?? null,
        row.channel_key,
        row.external_bi_user_id,
        boolInt(row.is_sales),
        boolInt(row.is_delivery),
        boolInt(row.is_success),
        boolInt(row.is_enabled),
      ],
    );
  }
  await deactivateMissing(connection, 'dim_staff', 'staff_code', sheets['02_人员'].map((row) => row.staff_code), 'is_enabled = 0');
  await deactivateMissing(connection, 'dim_product_version', 'version_key', sheets['05_产品版本'].map((row) => row.version_key), 'is_enabled = 0');

  const staff = idMap(await queryRows(connection, 'SELECT staff_id, staff_code FROM dim_staff'), 'staff_code', 'staff_id');
  return { departments, channels, versions, staff, sources };
}

async function insertTargetsAndCosts(connection, sheets, refs) {
  // 部门级目标的 channel_id 由部门解析，与目标维护 UI（resolveDepartmentChannelId）保持一致；
  // 否则渠道级目标（首页“经营情况/渠道目标”）在导入后会丢失。
  const departmentRows = await queryRows(connection, 'SELECT department_id, department_code, parent_id FROM dim_department');
  const departmentChannelKeyById = buildDepartmentChannelKeyMap(departmentRows);
  const enabledChannelIdByKey = idMap(
    await queryRows(connection, 'SELECT channel_id, channel_key FROM dim_channel WHERE is_enabled = 1'),
    'channel_key',
    'channel_id',
  );
  for (const row of sheets['10_组织目标']) {
    const departmentId = refs.departments.get(row.department_code) ?? null;
    const channelKey = departmentId == null ? null : departmentChannelKeyById.get(String(departmentId)) ?? null;
    const channelId = channelKey ? enabledChannelIdByKey.get(channelKey) ?? null : null;
    await connection.execute(
      `INSERT INTO biz_target_monthly
         (year_month, department_id, staff_id, channel_id, version_id,
          target_amount_yuan, target_opening_count, target_order_count)
       VALUES (?, ?, NULL, ?, NULL, ?, ?, ?)`,
      [
        row.year_month,
        departmentId,
        channelId,
        row.target_amount_yuan,
        row.target_opening_count,
        row.target_order_count,
      ],
    );
  }
  for (const row of sheets['11_组织实际']) {
    await connection.execute(
      `INSERT INTO fact_revenue_monthly_override
         (year_month, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row.year_month,
        refs.departments.get(row.department_code),
        refs.channels.get(row.channel_key) ?? null,
        row.recovered_amount_yuan,
        row.actual_opening_count,
        row.order_count,
      ],
    );
  }
  for (const row of sheets['12_渠道成本']) {
    await connection.execute(
      `INSERT INTO biz_channel_cost_monthly
         (year_month, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan)
       VALUES (?, ?, ?, ?, ?)`,
      [
        row.year_month,
        refs.channels.get(row.channel_key),
        row.operations_amount_yuan,
        row.labor_amount_yuan,
        row.refund_amount_yuan,
      ],
    );
  }
  for (const row of sheets['13_人力成本']) {
    await connection.execute(
      `INSERT INTO biz_labor_cost_monthly (year_month, cost_type, department_id, amount_yuan)
       VALUES (?, ?, ?, ?)`,
      [row.year_month, row.cost_type, refs.departments.get(row.department_code) ?? null, row.amount_yuan],
    );
  }
}

async function insertRevenueFacts(connection, sheets, refs, fileName) {
  for (const row of sheets['20_公司月回款']) {
    await connection.execute(
      `INSERT INTO fact_revenue_channel_monthly
         (year_month, record_level, channel_id, source_name_raw, gross_amount_yuan,
          refund_amount_yuan, source_workbook, source_sheet, source_row_no, import_batch_id, source_row_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        row.year_month,
        row.record_level,
        refs.channels.get(row.channel_key) ?? null,
        row.source_name_raw,
        row.gross_amount_yuan,
        row.refund_amount_yuan,
        fileName,
        '20_公司月回款',
        row.__rowNumber,
        hashRow('20_公司月回款', row),
      ],
    );
  }
  for (const row of sheets['21_自营订单']) {
    await connection.execute(
      `INSERT INTO fact_revenue_order
         (stat_date, staff_id, sales_name_raw, channel_id, channel_source_id, channel_name_raw,
          version_id, version_name_raw, order_no, customer_name, wechat_group_name, system_owner_name,
          sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type, remark, other_note,
          source_workbook, source_sheet, source_row_no, import_batch_id, source_row_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        row.stat_date,
        refs.staff.get(row.staff_code) ?? null,
        row.sales_name_raw,
        refs.channels.get(row.channel_key) ?? null,
        refs.sources.get(row.source_code) ?? null,
        row.channel_name_raw,
        refs.versions.get(row.version_key) ?? null,
        row.version_name_raw,
        row.order_no,
        row.customer_name,
        row.wechat_group_name,
        row.system_owner_name,
        row.sales_amount_yuan,
        row.price_amount_yuan,
        row.refund_amount_yuan,
        row.order_type,
        row.remark,
        row.other_note,
        fileName,
        '21_自营订单',
        row.__rowNumber,
        hashRow('21_自营订单', row),
      ],
    );
  }
  for (const row of sheets['22_回款日报']) {
    await connection.execute(
      `INSERT INTO fact_revenue_daily
         (stat_date, channel_id, staff_id, department_id, version_id, order_type,
          recovered_amount_yuan, actual_opening_count, order_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.stat_date,
        refs.channels.get(row.channel_key) ?? null,
        refs.staff.get(row.staff_code) ?? null,
        refs.departments.get(row.department_code) ?? null,
        refs.versions.get(row.version_key) ?? null,
        row.order_type,
        row.recovered_amount_yuan,
        row.actual_opening_count,
        row.order_count,
      ],
    );
  }
  for (const row of sheets['23_开户日报']) {
    await connection.execute(
      `INSERT INTO fact_opening_account_daily
         (stat_date, channel_id, staff_id, opening_count, opening_metric_type)
       VALUES (?, ?, ?, ?, ?)`,
      [
        row.stat_date,
        refs.channels.get(row.channel_key) ?? null,
        refs.staff.get(row.staff_code) ?? null,
        row.opening_count,
        row.opening_metric_type,
      ],
    );
  }
  for (const row of sheets['24_版本销售']) {
    await connection.execute(
      `INSERT INTO fact_version_sales_daily
         (stat_date, version_id, channel_id, units, recovered_amount_yuan, mom_rate)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row.stat_date,
        refs.versions.get(row.version_key),
        refs.channels.get(row.channel_key) ?? null,
        row.units,
        row.recovered_amount_yuan,
        row.mom_rate,
      ],
    );
  }
  for (const row of sheets['25_续费日报']) {
    await connection.execute(
      `INSERT INTO fact_renewal_daily
         (stat_date, channel_id, version_id, due_count, renewed_count, renewal_amount_yuan)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row.stat_date,
        refs.channels.get(row.channel_key) ?? null,
        refs.versions.get(row.version_key) ?? null,
        row.due_count,
        row.renewed_count,
        row.renewal_amount_yuan,
      ],
    );
  }
  for (const row of sheets['26_交付订单']) {
    await connection.execute(
      `INSERT INTO fact_delivery_order
         (delivery_order_code, delivery_date, engineer_id, customer_name,
          order_price_yuan, knowledge_base_configured)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row.delivery_order_code,
        row.delivery_date,
        refs.staff.get(row.engineer_staff_code),
        row.customer_name,
        row.order_price_yuan,
        boolInt(row.knowledge_base_configured),
      ],
    );
  }
}

async function insertPresaleFacts(connection, sheets, refs) {
  // customer_id 由 customer_code 解析为客户主数据 ID，与试用原始导入口径一致；
  // dim_customer 不在完整工作簿内且导入时保留，故可稳定还原 试用↔客户 关联。
  const customerIdByCode = idMap(
    await queryRows(connection, 'SELECT customer_id, customer_code FROM dim_customer'),
    'customer_code',
    'customer_id',
  );
  for (const row of sheets['30_售前试用']) {
    await connection.execute(
      `INSERT INTO fact_presale_trial
         (trial_code, customer_code, customer_name, customer_id, channel_id, config_owner_id,
          account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan,
          trial_start_date, base_expiry_date, current_expiry_date, total_extension_days,
          first_login_at, initialization_completed_at, product_sync_completed_at,
          script_supplement_completed_at, trial_completed_at, deal_at, cancelled_at, lost_at,
          actual_deal_amount_yuan, status, data_origin)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.trial_code,
        row.customer_code,
        row.customer_name,
        customerIdByCode.get(row.customer_code) ?? null,
        refs.channels.get(row.channel_key),
        refs.staff.get(row.config_owner_staff_code) ?? null,
        row.account_opened_date,
        refs.versions.get(row.expected_version_key) ?? null,
        refs.versions.get(row.purchased_version_key) ?? null,
        row.expected_price_yuan,
        row.trial_start_date,
        row.base_expiry_date,
        row.current_expiry_date,
        row.total_extension_days,
        row.first_login_at,
        row.initialization_completed_at,
        row.product_sync_completed_at,
        row.script_supplement_completed_at,
        row.trial_completed_at,
        row.deal_at,
        row.cancelled_at,
        row.lost_at,
        row.actual_deal_amount_yuan,
        row.status,
        row.data_origin,
      ],
    );
  }
  const trials = idMap(await queryRows(connection, 'SELECT trial_id, trial_code FROM fact_presale_trial'), 'trial_code', 'trial_id');
  for (const row of sheets['31_试用行为']) {
    await connection.execute(
      `INSERT INTO fact_presale_trial_behavior
         (trial_id, behavior_type, behavior_at, source, payload_json)
       VALUES (?, ?, ?, ?, ?)`,
      [trials.get(row.trial_code), row.behavior_type, row.behavior_at, row.source, row.payload_json],
    );
  }
  for (const row of sheets['32_试用归属']) {
    await connection.execute(
      `INSERT INTO fact_presale_trial_assignment
         (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        trials.get(row.trial_code),
        refs.channels.get(row.channel_key),
        refs.staff.get(row.staff_code),
        row.assigned_at,
        row.ended_at,
        row.created_by,
      ],
    );
  }
  for (const row of sheets['33_试用延期']) {
    await connection.execute(
      `INSERT INTO fact_presale_trial_extension
         (trial_id, additional_days, previous_expiry_date, new_expiry_date, reason,
          requested_by, approved_by, created_by, request_key, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        trials.get(row.trial_code),
        row.additional_days,
        row.previous_expiry_date,
        row.new_expiry_date,
        row.reason,
        row.requested_by,
        row.approved_by,
        row.created_by,
        row.request_key,
        row.approved_at,
      ],
    );
  }
}

async function deleteComputeUsageDailyRows(connection, dates) {
  if (!dates.length) return;
  await connection.execute(
    `DELETE FROM fact_compute_usage_daily WHERE stat_date IN (${dates.map(() => '?').join(', ')})`,
    dates,
  );
}

async function insertComputeUsageDaily(connection, rows) {
  if (!rows.length) return;
  await deleteComputeUsageDailyRows(connection, rows.map((row) => row.stat_date));
  for (const row of rows) {
    await connection.execute(
      `INSERT INTO fact_compute_usage_daily
         (stat_date, usage_points, added_points, capacity_points, deduct_points, incr_points, pool_points,
          ocr_deduct_points, voc_deduct_points, video_deduct_points, reply_intercept_deduct_points, dialogue_test_deduct_points)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.stat_date,
        row.usage_points ?? 0,
        row.added_points ?? 0,
        row.capacity_points ?? 0,
        row.deduct_points ?? 0,
        row.incr_points ?? 0,
        row.pool_points ?? 0,
        row.ocr_deduct_points ?? 0,
        row.voc_deduct_points ?? 0,
        row.video_deduct_points ?? 0,
        row.reply_intercept_deduct_points ?? 0,
        row.dialogue_test_deduct_points ?? 0,
      ],
    );
  }
}

// Backfill-by-date, not a whole-table replace: the daily sync writes this same table for its own
// covered dates, so an Excel import that omits a date (including everything the sync already
// covers) must leave it untouched rather than clearing the whole table.
// 该 Sheet 原本用于补 new_customer_num 同步覆盖不到的历史窗口。开户口径改由
// dim_platform_account 推导后已不存在这个缺口，写入的行会在下次同步重建时被替换。
async function insertComputeOpeningBackfill(connection, rows) {
  if (!rows.length) return;
  const dates = rows.map((row) => row.stat_date);
  await connection.execute(
    `DELETE FROM fact_opening_account_daily
     WHERE opening_metric_type = ? AND stat_date IN (${dates.map(() => '?').join(', ')})`,
    [LEGACY_OPENING_TYPE, ...dates],
  );
  for (const row of rows) {
    await connection.execute(
      `INSERT INTO fact_opening_account_daily
         (stat_date, channel_id, staff_id, opening_count, opening_metric_type)
       VALUES (?, NULL, NULL, ?, ?)`,
      [row.stat_date, row.opening_count, LEGACY_OPENING_TYPE],
    );
  }
}

export async function persistValidatedAdminData(connection, parsed, { fileName, protectedRefs } = {}) {
  const { sheets } = parsed;
  const refs = await upsertImportManagedData(connection, sheets, protectedRefs);
  for (const table of IMPORT_REPLACE_TABLES) {
    const filter = importReplaceFilter(table);
    await connection.execute(
      `DELETE FROM ${table}${filter.where ? ` WHERE ${filter.where}` : ''}`,
      filter.params,
    );
  }
  await insertTargetsAndCosts(connection, sheets, refs);
  await insertRevenueFacts(connection, sheets, refs, fileName);
  await insertPresaleFacts(connection, sheets, refs);
  // Date-scoped backfill, not a whole-table replace: unlike the sheets above (which fully
  // clear-and-replace their category, disclosed via the replace-impact confirmation), these
  // two only ever touch the specific stat_dates present in the sheet -- see the functions'
  // own comments. A blank sheet here genuinely means "don't touch anything."
  await insertComputeUsageDaily(connection, sheets['14_算力用量日报']);
  await insertComputeOpeningBackfill(connection, sheets['15_算力开户回补']);
}

function validationAuditMetadata(error, details) {
  return {
    fileName: details.fileName,
    sha256: details.sha256,
    templateVersion: error.templateVersion ?? null,
    rowCounts: error.rowCounts ?? {},
    errorCount: error.errors?.length ?? 1,
  };
}

export async function importAdminDataWorkbook(buffer, {
  actorUserId,
  fileName = 'admin-full-data.xlsx',
  connectionFactory = createDbConnection,
  confirmOverwriteCorrections = false,
  overwriteConfirmationToken = '',
  confirmReplaceData = false,
  replaceDataConfirmationToken = '',
  // Legacy callers are accepted during rolling upgrades.
  confirmPlanDataClear = false,
  planDataClearConfirmationToken = '',
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
  now = Date.now(),
} = {}) {
  const binary = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const sha256 = hashBuffer(binary);
  let parsed;
  try {
    parsed = parseAdminDataWorkbook(binary);
    if (countAdminDataWritableRows(parsed.rowCounts) === 0) {
      throw new AdminDataValidationError(EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE, {
        code: EMPTY_FULL_IMPORT_WORKBOOK_CODE,
        statusCode: 400,
        templateVersion: parsed.templateVersion,
        rowCounts: parsed.rowCounts,
        errors: [{
          sheet: '00_说明',
          row: null,
          column: null,
          code: EMPTY_FULL_IMPORT_WORKBOOK_CODE,
          message: EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
        }],
      });
    }
  } catch (error) {
    const connection = await connectionFactory();
    await safeRecordAudit(connection, {
      actorUserId,
      actionType: 'bulk_import',
      status: 'failed',
      targetId: sha256,
      metadata: validationAuditMetadata(error, { fileName, sha256 }),
      errorSummary: error.message,
    });
    await safeEnd(connection);
    throw error;
  }

  // Only the two compute backfill sheets are skip-if-blank -- every other sheet still fully
  // replaces its category when blank, disclosed via the replace-impact confirmation dialog.
  const skippedSheets = ['14_算力用量日报', '15_算力开户回补'].filter((name) => !Number(parsed.rowCounts?.[name] ?? 0));
  const metadata = {
    fileName,
    sha256,
    templateVersion: parsed.templateVersion,
    rowCounts: parsed.rowCounts,
    totalRows: countAdminDataWritableRows(parsed.rowCounts),
    skippedSheets,
  };
  const connection = await connectionFactory();
  let locked = false;
  let transactionStarted = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await connection.beginTransaction();
    transactionStarted = true;
    await lockAndRequireActorPermission(connection, actorUserId, 'can_bulk_import');
    const protectedRefs = await readProtectedImportReferences(connection, parsed.sheets);
    const replaceImpact = await readImportReplaceImpact(
      connection,
      parsed.sheets,
      chinaReportingMonth(now),
    );
    const managedDimensionImpact = await readImportManagedDimensionImpact(connection, parsed.sheets);
    replaceImpact.managedStateHash = managedDimensionImpact.stateHash;
    const expectedReplaceToken = buildImportReplaceToken({
      actorUserId,
      workbookSha256: sha256,
      impact: replaceImpact,
    });
    const publicReplaceImpact = {
      reportingMonth: replaceImpact.reportingMonth,
      existingRows: replaceImpact.existingRows,
      futureRows: replaceImpact.futureRows,
      incomingRows: replaceImpact.incomingRows,
      incomingFutureRows: replaceImpact.incomingFutureRows,
      items: replaceImpact.items,
      managedExistingRows: managedDimensionImpact.existingRows,
      managedExistingEnabledRows: managedDimensionImpact.existingEnabledRows,
      managedIncomingRows: managedDimensionImpact.incomingRows,
      managedIncomingEnabledRows: managedDimensionImpact.incomingEnabledRows,
      managedCreateRows: managedDimensionImpact.createRows,
      managedUpdateRows: managedDimensionImpact.updateRows,
      managedDeactivateRows: managedDimensionImpact.deactivateRows,
      managedItems: managedDimensionImpact.items,
    };
    const hasExistingImportManagedData = replaceImpact.existingRows > 0
      || managedDimensionImpact.existingRows > 0;
    const replaceDataConfirmed = !hasExistingImportManagedData || (
      (confirmReplaceData === true || confirmPlanDataClear === true)
      && String(replaceDataConfirmationToken || planDataClearConfirmationToken || '') === expectedReplaceToken
    );
    metadata.replaceDataImpact = publicReplaceImpact;
    metadata.replaceDataConfirmed = replaceDataConfirmed;
    if (hasExistingImportManagedData && !replaceDataConfirmed) {
      throw new AdminDataOperationError(
        `完整工作簿将以 ${replaceImpact.incomingRows} 行业务数据替换数据库现有 ${replaceImpact.existingRows} 行业务数据，并维护 ${managedDimensionImpact.incomingRows} 行人员/产品版本（将停用 ${managedDimensionImpact.deactivateRows} 行），请逐表核对后再次确认`,
        'IMPORT_REPLACE_CONFIRMATION_REQUIRED',
        409,
        {
          replaceDataImpact: publicReplaceImpact,
          replaceDataConfirmationToken: expectedReplaceToken,
          requiresReplaceDataConfirmation: true,
        },
      );
    }
    const correctionGateway = requireDailyCorrectionGateway(dailyCorrectionGateway);
    const correctionImpact = normalizePendingCorrectionImpact(
      await correctionGateway.getPendingCorrectionImpact(connection, {
        datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS],
      }),
    );
    const expectedOverwriteToken = buildCorrectionOverwriteToken({
      actorUserId,
      workbookSha256: sha256,
      impact: correctionImpact,
    });
    const publicCorrectionImpact = {
      batchCount: correctionImpact.batchCount,
      changeCount: correctionImpact.changeCount,
      dates: correctionImpact.dates,
      datasets: correctionImpact.datasets,
    };
    const overwriteConfirmed = correctionImpact.changeCount === 0 || (
      confirmOverwriteCorrections === true
      && String(overwriteConfirmationToken || '') === expectedOverwriteToken
    );
    metadata.dailyCorrectionImpact = publicCorrectionImpact;
    metadata.correctionOverwriteConfirmed = overwriteConfirmed;
    if (correctionImpact.changeCount > 0 && !overwriteConfirmed) {
      throw new AdminDataOperationError(
        `全量导入将覆盖 ${correctionImpact.changeCount} 条尚未同步回 Excel 的日级修正，请核对当前影响后重试`,
        'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED',
        409,
        {
          dailyCorrectionImpact: publicCorrectionImpact,
          overwriteConfirmationToken: expectedOverwriteToken,
          requiresOverwriteConfirmation: true,
        },
      );
    }
    await persistValidatedAdminData(connection, parsed, { fileName, protectedRefs });
    const auditId = await recordAdminAudit(connection, {
      actorUserId,
      actionType: 'bulk_import',
      status: 'success',
      targetId: sha256,
      metadata,
    });
    const dailyCorrectionSupersession = await correctionGateway.supersedeCorrectionsForDatasets(connection, {
      datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS],
      source: 'admin_full_import',
      actorUserId,
      auditId,
    });
    await connection.commit();
    transactionStarted = false;
    return { ok: true, auditId, ...metadata, dailyCorrectionSupersession: dailyCorrectionSupersession ?? null };
  } catch (error) {
    if (transactionStarted) await safeRollback(connection);
    await safeRecordAudit(connection, {
      actorUserId,
      actionType: 'bulk_import',
      status: 'failed',
      targetId: sha256,
      metadata,
      errorSummary: error.message,
    });
    throw error;
  } finally {
    if (locked) await safeReleaseLock(connection);
    await safeEnd(connection);
  }
}

export async function previewAdminDataClear({
  actorUserId,
  startDate,
  endDate,
  groupKeys,
  connectionFactory = createDbConnection,
  scopePreviewer = previewAdminDataClearScope,
} = {}) {
  const scope = normalizeAdminDataClearScope({ startDate, endDate, groupKeys });
  const connection = await connectionFactory();
  try {
    const preview = await scopePreviewer(connection, scope);
    return withScopedClearPreviewToken(actorUserId, preview);
  } finally {
    await safeEnd(connection);
  }
}

export async function clearAdminData({
  actorUserId,
  password,
  confirmation,
  startDate,
  endDate,
  groupKeys,
  previewToken,
  connectionFactory = createDbConnection,
  passwordVerifier = verifyPassword,
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
  scopePreviewer = previewAdminDataClearScope,
  scopeDeleter = deleteAdminDataClearScope,
} = {}) {
  const scope = normalizeAdminDataClearScope({ startDate, endDate, groupKeys });
  if (confirmation !== CLEAR_CONFIRMATION_TEXT) {
    throw new AdminDataOperationError(`确认短语必须完整输入“${CLEAR_CONFIRMATION_TEXT}”`, 'CLEAR_CONFIRMATION_MISMATCH');
  }
  const connection = await connectionFactory();
  const baseMetadata = {
    confirmationMatched: true,
    scope: {
      startDate: scope.startDate,
      endDate: scope.endDate,
      groupKeys: scope.groupKeys,
    },
    months: scope.months,
  };
  let locked = false;
  let transactionStarted = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await connection.beginTransaction();
    transactionStarted = true;
    const actor = await lockAndRequireActorPermission(connection, actorUserId, 'can_clear_data');
    if (!await passwordVerifier(String(password || ''), actor.password_hash)) {
      throw new AdminDataOperationError('当前密码不正确', 'INVALID_CURRENT_PASSWORD');
    }
    const currentPreview = withScopedClearPreviewToken(
      actorUserId,
      await scopePreviewer(connection, scope),
    );
    if (String(previewToken || '').toLowerCase() !== currentPreview.previewToken) {
      throw new AdminDataOperationError(
        '所选范围的数据已变化，请重新核对删除预览后再确认',
        'CLEAR_PREVIEW_STALE',
        409,
        { clearPreview: currentPreview },
      );
    }
    const result = await scopeDeleter(connection, scope);
    const metadata = { confirmationMatched: true, previewTokenMatched: true, ...result };
    const auditId = await recordAdminAudit(connection, {
      actorUserId,
      actionType: 'clear_business_data',
      status: 'success',
      metadata,
    });
    const correctionCoverage = dailyCorrectionCoverageForClearScope(scope);
    const dailyCorrectionSupersession = correctionCoverage.datasets.length
      ? await requireDailyCorrectionGateway(dailyCorrectionGateway).supersedeCorrectionsForDatasets(connection, {
        datasets: correctionCoverage.datasets,
        coverageByDataset: correctionCoverage.coverageByDataset,
        source: 'admin_range_clear',
        actorUserId,
        auditId,
      })
      : null;
    await connection.commit();
    transactionStarted = false;
    return {
      ok: true,
      auditId,
      ...result,
      dailyCorrectionSupersession: dailyCorrectionSupersession ?? null,
    };
  } catch (error) {
    if (transactionStarted) await safeRollback(connection);
    await safeRecordAudit(connection, {
      actorUserId,
      actionType: 'clear_business_data',
      status: 'failed',
      metadata: baseMetadata,
      errorSummary: error.message,
    });
    throw error;
  } finally {
    if (locked) await safeReleaseLock(connection);
    await safeEnd(connection);
  }
}

function clearAllTableNames() {
  return [...CLEAR_ALL_FACT_TABLES, ...CLEAR_ALL_BUSINESS_TABLES];
}

function buildClearAllTableOrder(existingTableNames) {
  const existing = new Set(existingTableNames || []);
  const ordered = clearAllTableNames();
  return ordered.filter((name, index) => existing.has(name) && ordered.indexOf(name) === index);
}

async function listClearAllDatabaseTables(connection) {
  const rows = await queryRows(
    connection,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = ?',
    ['BASE TABLE'],
  );
  return rows.map((row) => row.table_name).filter(Boolean);
}

function clearAllCountFilter(table) {
  return table === 'fact_opening_account_daily'
    ? { sql: ` WHERE ${excludeExternalOpeningsSql()}`, params: [...EXTERNAL_OPENING_METRIC_TYPES] }
    : { sql: '', params: [] };
}

function normalizedClearAllRowCount(value) {
  const count = Number(value || 0);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new AdminDataOperationError('清空影响预览返回无效计数', 'CLEAR_PREVIEW_INVALID_RESPONSE', 503);
  }
  return count;
}

function clearAllPreviewToken({ actorUserId, reportingMonth, tableCounts, futurePlans, dailyCorrections }) {
  return createHash('sha256').update(JSON.stringify({
    actorUserId: String(actorUserId),
    reportingMonth,
    tables: tableCounts.map(({ table, rows }) => [table, rows]),
    future: futurePlans.items.map(({ key, rows }) => [key, rows]),
    dailyCorrections: dailyCorrections.confirmationToken,
  })).digest('hex');
}

async function buildClearAllPreview(connection, {
  actorUserId,
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
  now = Date.now(),
} = {}) {
  const existingTables = new Set(await listClearAllDatabaseTables(connection));
  const tableCounts = [];
  for (const table of clearAllTableNames()) {
    let rows = 0;
    if (existingTables.has(table)) {
      const filter = clearAllCountFilter(table);
      const countRows = await queryRows(
        connection,
        `SELECT COUNT(*) AS row_count FROM ${table}${filter.sql}`,
        filter.params,
      );
      rows = normalizedClearAllRowCount(countRows[0]?.row_count);
    }
    tableCounts.push({
      table,
      label: CLEAR_ALL_TABLE_LABELS[table] || table,
      exists: existingTables.has(table),
      rows,
    });
  }

  const reportingMonth = chinaReportingMonth(now);
  const futureItems = [];
  for (const spec of CLEAR_ALL_FUTURE_PLAN_SPECS) {
    let rows = 0;
    if (existingTables.has(spec.table)) {
      const countRows = await queryRows(
        connection,
        `SELECT COUNT(*) AS row_count FROM ${spec.table} WHERE year_month > ?`,
        [reportingMonth],
      );
      rows = normalizedClearAllRowCount(countRows[0]?.row_count);
    }
    futureItems.push({ ...spec, rows });
  }
  const futurePlans = {
    reportingMonth,
    totalRows: futureItems.reduce((sum, item) => sum + item.rows, 0),
    items: futureItems,
  };
  const correctionGateway = requireDailyCorrectionGateway(dailyCorrectionGateway);
  const dailyCorrections = normalizePendingCorrectionImpact(
    await correctionGateway.getPendingCorrectionImpact(connection, {
      datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS],
    }),
  );
  const preview = {
    ok: true,
    sampledAt: new Date(now).toISOString(),
    reportingMonth,
    totalRows: tableCounts.reduce((sum, item) => sum + item.rows, 0),
    tableCounts,
    futurePlans,
    dailyCorrections,
    preservedItems: CLEAR_ALL_PRESERVED_ITEMS.map((item) => ({ ...item })),
    preservedTableNames: [...CLEAR_ALL_PRESERVED_TABLES],
  };
  return { ...preview, previewToken: clearAllPreviewToken({ actorUserId, ...preview }) };
}

export async function previewClearAllAdminData({
  actorUserId,
  connectionFactory = createDbConnection,
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
  now = Date.now(),
} = {}) {
  const connection = await connectionFactory();
  try {
    return await buildClearAllPreview(connection, { actorUserId, dailyCorrectionGateway, now });
  } finally {
    await safeEnd(connection);
  }
}

export async function clearAllAdminData({
  actorUserId,
  password,
  confirmation,
  previewToken,
  connectionFactory = createDbConnection,
  passwordVerifier = verifyPassword,
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
  now = Date.now(),
} = {}) {
  const connection = await connectionFactory();
  const baseMetadata = {
    confirmationMatched: confirmation === CLEAR_ALL_CONFIRMATION_TEXT,
    previewTokenProvided: /^[0-9a-f]{64}$/i.test(String(previewToken || '')),
  };
  let locked = false;
  let transactionStarted = false;
  try {
    if (confirmation !== CLEAR_ALL_CONFIRMATION_TEXT) {
      throw new AdminDataOperationError(
        `确认短语必须完整输入“${CLEAR_ALL_CONFIRMATION_TEXT}”`,
        'CLEAR_CONFIRMATION_MISMATCH',
      );
    }
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await connection.beginTransaction();
    transactionStarted = true;
    const actor = await lockAndRequireActorPermission(connection, actorUserId, 'can_clear_data');
    if (!await passwordVerifier(String(password || ''), actor.password_hash)) {
      throw new AdminDataOperationError('当前密码不正确', 'INVALID_CURRENT_PASSWORD');
    }
    const correctionGateway = requireDailyCorrectionGateway(dailyCorrectionGateway);
    const currentPreview = await buildClearAllPreview(connection, {
      actorUserId,
      dailyCorrectionGateway: correctionGateway,
      now,
    });
    if (String(previewToken || '').toLowerCase() !== currentPreview.previewToken) {
      throw new AdminDataOperationError(
        '业务数据或待失效修正已变化，请重新加载清空影响预览后再确认',
        'CLEAR_ALL_PREVIEW_STALE',
        409,
        { clearPreview: currentPreview },
      );
    }
    const tableOrder = buildClearAllTableOrder(currentPreview.tableCounts
      .filter((item) => item.exists)
      .map((item) => item.table));
    const cleared = [];
    for (const table of tableOrder) {
      const sql = table === 'fact_opening_account_daily'
        ? `DELETE FROM ${table} WHERE ${excludeExternalOpeningsSql()}`
        : `DELETE FROM ${table}`;
      const params = table === 'fact_opening_account_daily' ? [...EXTERNAL_OPENING_METRIC_TYPES] : [];
      const [result] = await connection.execute(sql, params);
      cleared.push({ table, rows: Number(result?.affectedRows || 0) });
    }
    const totalRows = cleared.reduce((sum, item) => sum + item.rows, 0);
    const metadata = {
      ...baseMetadata,
      previewTokenMatched: true,
      previewSampledAt: currentPreview.sampledAt,
      cleared,
      totalRows,
    };
    const auditId = await recordAdminAudit(connection, {
      actorUserId,
      actionType: 'clear_all_business_data',
      status: 'success',
      metadata,
    });
    const dailyCorrectionSupersession = await correctionGateway.supersedeCorrectionsForDatasets(connection, {
      datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS],
      source: 'admin_clear_all',
      actorUserId,
      auditId,
    });
    await connection.commit();
    transactionStarted = false;
    return {
      ok: true,
      auditId,
      cleared,
      totalRows,
      dailyCorrectionSupersession: dailyCorrectionSupersession ?? null,
    };
  } catch (error) {
    if (transactionStarted) await safeRollback(connection);
    await safeRecordAudit(connection, {
      actorUserId,
      actionType: 'clear_all_business_data',
      status: 'failed',
      metadata: baseMetadata,
      errorSummary: error.message,
    });
    throw error;
  } finally {
    if (locked) await safeReleaseLock(connection);
    await safeEnd(connection);
  }
}

function requirePermission(req, res, permission) {
  if (req.user?.permissions?.[permission] === true) return true;
  sendJson(res, 403, { error: '当前账号无此操作权限', code: 'FORBIDDEN' });
  return false;
}

function requireClearPermission(req, res) {
  if (SYSTEM_ADMIN_ROLES.includes(req.user?.role)) return requirePermission(req, res, 'canClearData');
  sendJson(res, 403, { error: '当前账号无此操作权限', code: 'FORBIDDEN' });
  return false;
}

function sendOperationError(res, error) {
  const payload = {
    error: error.message || '数据操作失败',
    code: error.code || 'ADMIN_DATA_OPERATION_FAILED',
  };
  if (error instanceof AdminDataValidationError) {
    payload.errors = error.errors;
    payload.rowCounts = error.rowCounts;
    payload.templateVersion = error.templateVersion;
  }
  if (error.details && typeof error.details === 'object') Object.assign(payload, error.details);
  sendJson(res, error.statusCode || 500, payload);
}

export async function handleAdminDataTemplateRequest(req, res) {
  if (!requirePermission(req, res, 'canBulkImport')) return;
  const buffer = createAdminDataTemplateBuffer();
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(ADMIN_DATA_TEMPLATE_FILE_NAME)}`,
    'Content-Length': buffer.length,
    'Cache-Control': 'no-store',
    'X-Workbook-Template-Version': WORKBOOK_TEMPLATE_VERSION,
  });
  res.end(buffer);
}

export async function handleAdminDataImportRequest(req, res) {
  if (!requirePermission(req, res, 'canBulkImport')) return;
  try {
    const buffer = await readBinaryRequest(req);
    const result = await importAdminDataWorkbook(buffer, {
      actorUserId: req.user.id,
      fileName: requestWorkbookFileName(req),
      confirmOverwriteCorrections: String(req.headers?.['x-confirm-daily-correction-overwrite'] || '').trim().toLowerCase() === 'true',
      overwriteConfirmationToken: String(req.headers?.['x-daily-correction-overwrite-token'] || '').trim(),
      confirmReplaceData: String(req.headers?.['x-confirm-replace-data'] || '').trim().toLowerCase() === 'true',
      replaceDataConfirmationToken: String(req.headers?.['x-replace-data-token'] || '').trim(),
      confirmPlanDataClear: String(req.headers?.['x-confirm-plan-data-clear'] || '').trim().toLowerCase() === 'true',
      planDataClearConfirmationToken: String(req.headers?.['x-plan-data-clear-token'] || '').trim(),
    });
    sendJson(res, 200, result);
  } catch (error) {
    if (!res.headersSent) sendOperationError(res, error);
  }
}

export async function handleAdminDataClearRequest(req, res) {
  if (!requireClearPermission(req, res)) return;
  try {
    const body = await readJsonBody(req, 64 * 1024);
    const scopeInput = {
      startDate: body?.startDate,
      endDate: body?.endDate,
      groupKeys: body?.groupKeys,
    };
    const result = await clearAdminData({
      actorUserId: req.user.id,
      password: body?.password,
      confirmation: body?.confirmation,
      previewToken: body?.previewToken,
      ...scopeInput,
    });
    sendJson(res, 200, result);
  } catch (error) {
    if (!res.headersSent) sendOperationError(res, error);
  }
}

export async function handleAdminDataClearPreviewRequest(req, res) {
  if (!requireClearPermission(req, res)) return;
  try {
    const body = await readJsonBody(req, 64 * 1024);
    const scopeInput = {
      startDate: body?.startDate,
      endDate: body?.endDate,
      groupKeys: body?.groupKeys,
    };
    res.setHeader('Cache-Control', 'no-store');
    const result = await previewAdminDataClear({ actorUserId: req.user.id, ...scopeInput });
    sendJson(res, 200, result);
  } catch (error) {
    if (!res.headersSent) sendOperationError(res, error);
  }
}

export async function handleAdminDataClearAllPreviewRequest(req, res) {
  if (!requireClearPermission(req, res)) return;
  try {
    res.setHeader('Cache-Control', 'no-store');
    sendJson(res, 200, await previewClearAllAdminData({ actorUserId: req.user.id }));
  } catch (error) {
    if (!res.headersSent) sendOperationError(res, error);
  }
}

export async function handleAdminDataClearAllRequest(req, res) {
  if (!requireClearPermission(req, res)) return;
  try {
    const body = await readJsonBody(req, 64 * 1024);
    const result = await clearAllAdminData({
      actorUserId: req.user.id,
      password: body?.password,
      confirmation: body?.confirmation,
      previewToken: body?.previewToken,
    });
    sendJson(res, 200, result);
  } catch (error) {
    if (!res.headersSent) sendOperationError(res, error);
  }
}
