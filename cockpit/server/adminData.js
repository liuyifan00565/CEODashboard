import { createHash } from 'node:crypto';

import {
  ADMIN_DATA_CLEAR_CONFIRMATION,
  normalizeAdminDataClearScope,
} from '../src/lib/adminDataClearSchema.js';
import {
  EMPTY_FULL_IMPORT_WORKBOOK_CODE,
  EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
  WORKBOOK_TEMPLATE_VERSION,
  countAdminDataBusinessRows,
} from '../src/lib/adminDataWorkbookSchema.js';
import { CUSTOMER_WORKBOOK_PAYMENT_SHEET } from '../src/lib/businessDataProtection.js';
import { verifyPassword } from './auth.js';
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

const IMPORT_PLAN_CLEAR_SPECS = Object.freeze([
  Object.freeze({
    key: 'organizationTargets',
    sheet: '10_组织目标',
    table: 'biz_target_monthly',
    label: '组织目标',
    columns: 'target_id, `year_month`, department_id, staff_id, channel_id, version_id, target_amount_yuan, target_opening_count, target_order_count',
    orderBy: 'target_id',
  }),
  Object.freeze({
    key: 'channelCosts',
    sheet: '12_渠道成本',
    table: 'biz_channel_cost_monthly',
    label: '渠道成本',
    columns: 'cost_id, `year_month`, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan',
    orderBy: 'cost_id',
  }),
  Object.freeze({
    key: 'laborCosts',
    sheet: '13_人力成本',
    table: 'biz_labor_cost_monthly',
    label: '人力成本',
    columns: 'labor_cost_id, `year_month`, cost_type, department_id, amount_yuan',
    orderBy: 'labor_cost_id',
  }),
]);

const CUSTOMER_WORKBOOK_DATA_ORIGIN = 'customer_workbook';
const PRESALE_CHILD_TABLES = new Set([
  'fact_presale_trial_extension',
  'fact_presale_trial_assignment',
  'fact_presale_trial_behavior',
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
  'fact_sales_member_monthly',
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
  fact_opening_account_daily: '开户日报（不含外部算力开户）',
  fact_revenue_daily: '回款日报',
  fact_sales_member_monthly: '销售人员月度事实',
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
  Object.freeze({ key: 'externalCompute', label: '外部算力数据与目标', description: '算力同步事实、快照、分布、资源健康及算力月度目标均保留。' }),
  Object.freeze({ key: 'accounts', label: '账号、角色与会话', description: '登录账号、权限角色、有效会话与强制改密状态均保留。' }),
  Object.freeze({ key: 'masterData', label: '组织与基础资料', description: '组织、人员、渠道、渠道来源、产品版本及算力维表均保留。' }),
  Object.freeze({ key: 'systemRecords', label: '导入、审计与系统记录', description: '导入批次和错误、管理员审计、AI 配置与交互、菜单及迁移记录均保留。' }),
]);

const CLEAR_ALL_EXTERNAL_COMPUTE_TABLES = Object.freeze([
  'fact_compute_customer_snapshot',
  'fact_compute_customer_summary_period',
  'fact_compute_level_deduct_period',
  'fact_compute_platform_period',
  'fact_compute_usage_range_period',
  'fact_compute_customer_daily',
  'fact_compute_resource_health_daily',
  'fact_compute_usage_daily',
  'fact_compute_usage_distribution_daily',
  'fact_compute_version_consumption_daily',
  'biz_compute_target_monthly',
]);

const CLEAR_ALL_PRESERVED_TABLES = Object.freeze([
  'dim_user',
  'dim_role',
  'user_session',
  'schema_migrations',
  'biz_ai_config',
  'dim_ai_scene',
  'dim_menu',
  'dim_compute_level',
  'dim_compute_resource',
  'dim_compute_usage_bucket',
  'import_batch',
  'import_error',
  'admin_audit_log',
  'fact_ai_interaction',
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

async function readImportPlanClearImpact(connection, sheets, reportingMonth) {
  const items = [];
  const planState = [];
  for (const spec of IMPORT_PLAN_CLEAR_SPECS) {
    const rows = await queryRows(
      connection,
      `SELECT ${spec.columns}
         FROM \`${spec.table}\`
        ORDER BY ${spec.orderBy}
        FOR UPDATE`,
    );
    const stableRows = rows.map(stableDatabaseRow);
    const existingRows = stableRows.length;
    const futureRows = stableRows.filter((row) => row.year_month > reportingMonth).length;
    const incomingRows = sheets[spec.sheet]?.length ?? 0;
    const incomingFutureRows = (sheets[spec.sheet] ?? [])
      .filter((row) => row.year_month > reportingMonth).length;
    items.push({
      key: spec.key,
      sheet: spec.sheet,
      label: spec.label,
      existingRows,
      futureRows,
      incomingRows,
      incomingFutureRows,
    });
    planState.push({ table: spec.table, rows: stableRows });
  }
  return {
    reportingMonth,
    existingRows: items.reduce((sum, item) => sum + item.existingRows, 0),
    futureRows: items.reduce((sum, item) => sum + item.futureRows, 0),
    incomingRows: items.reduce((sum, item) => sum + item.incomingRows, 0),
    incomingFutureRows: items.reduce((sum, item) => sum + item.incomingFutureRows, 0),
    items,
    stateHash: createHash('sha256').update(JSON.stringify(planState)).digest('hex'),
  };
}

function buildPlanDataClearToken({ actorUserId, workbookSha256, impact }) {
  return createHash('sha256').update(JSON.stringify({
    actorUserId: String(actorUserId),
    workbookSha256,
    planState: impact.stateHash,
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
    || actor.role_key !== 'super_admin'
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
  } catch {
    return null;
  }
}

async function deactivateMissing(connection, table, keyField, desiredValues, assignment) {
  if (!desiredValues.length) {
    await connection.execute(`UPDATE \`${table}\` SET ${assignment}`);
    return;
  }
  const placeholders = desiredValues.map(() => '?').join(', ');
  await connection.execute(
    `UPDATE \`${table}\` SET ${assignment} WHERE \`${keyField}\` NOT IN (${placeholders})`,
    desiredValues,
  );
}

async function upsertMasterData(connection, sheets) {
  for (const row of sheets['01_组织']) {
    await connection.execute(
      `INSERT INTO dim_department
         (department_code, department_name, parent_id, sort_order, is_enabled)
       VALUES (?, ?, NULL, ?, ?)
       ON DUPLICATE KEY UPDATE
         department_name = VALUES(department_name), parent_id = NULL,
         sort_order = VALUES(sort_order), is_enabled = VALUES(is_enabled)`,
      [row.department_code, row.department_name, row.sort_order, boolInt(row.is_enabled)],
    );
  }
  for (const row of sheets['03_渠道']) {
    await connection.execute(
      `INSERT INTO dim_channel
         (channel_key, channel_name, parent_id, zone_name, city_list_json, is_enabled)
       VALUES (?, ?, NULL, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         channel_name = VALUES(channel_name), parent_id = NULL, zone_name = VALUES(zone_name),
         city_list_json = VALUES(city_list_json), is_enabled = VALUES(is_enabled)`,
      [row.channel_key, row.channel_name, row.zone_name, row.city_list_json, boolInt(row.is_enabled)],
    );
  }
  for (const row of sheets['05_产品版本']) {
    await connection.execute(
      `INSERT INTO dim_product_version
         (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         version_name = VALUES(version_name), standard_price_yuan = VALUES(standard_price_yuan),
         version_type = VALUES(version_type), sort_order = VALUES(sort_order),
         is_trial = VALUES(is_trial), is_enabled = VALUES(is_enabled)`,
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

  const departments = idMap(await queryRows(connection, 'SELECT department_id, department_code FROM dim_department'), 'department_code', 'department_id');
  const channels = idMap(await queryRows(connection, 'SELECT channel_id, channel_key FROM dim_channel'), 'channel_key', 'channel_id');
  const versions = idMap(await queryRows(connection, 'SELECT version_id, version_key FROM dim_product_version'), 'version_key', 'version_id');

  for (const row of sheets['01_组织']) {
    await connection.execute(
      'UPDATE dim_department SET parent_id = ? WHERE department_code = ?',
      [departments.get(row.parent_department_code) ?? null, row.department_code],
    );
  }
  for (const row of sheets['03_渠道']) {
    await connection.execute(
      'UPDATE dim_channel SET parent_id = ? WHERE channel_key = ?',
      [channels.get(row.parent_channel_key) ?? null, row.channel_key],
    );
  }
  for (const row of sheets['02_人员']) {
    await connection.execute(
      `INSERT INTO dim_staff
         (staff_code, staff_name, department_id, channel_key, external_bi_user_id,
          is_sales, is_delivery, is_success, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         staff_name = VALUES(staff_name), department_id = VALUES(department_id),
         channel_key = VALUES(channel_key), external_bi_user_id = VALUES(external_bi_user_id),
         is_sales = VALUES(is_sales), is_delivery = VALUES(is_delivery),
         is_success = VALUES(is_success), is_enabled = VALUES(is_enabled)`,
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
  for (const row of sheets['04_渠道来源']) {
    await connection.execute(
      `INSERT INTO dim_channel_source (source_code, source_name, channel_id, is_excluded)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         source_name = VALUES(source_name), channel_id = VALUES(channel_id),
         is_excluded = VALUES(is_excluded)`,
      [row.source_code, row.source_name, channels.get(row.channel_key) ?? null, boolInt(row.is_excluded)],
    );
  }

  await deactivateMissing(connection, 'dim_department', 'department_code', sheets['01_组织'].map((row) => row.department_code), 'is_enabled = 0');
  await deactivateMissing(connection, 'dim_staff', 'staff_code', sheets['02_人员'].map((row) => row.staff_code), 'is_enabled = 0');
  await deactivateMissing(connection, 'dim_channel', 'channel_key', sheets['03_渠道'].map((row) => row.channel_key), 'is_enabled = 0');
  await deactivateMissing(connection, 'dim_channel_source', 'source_code', sheets['04_渠道来源'].map((row) => row.source_code), 'is_excluded = 1');
  await deactivateMissing(connection, 'dim_product_version', 'version_key', sheets['05_产品版本'].map((row) => row.version_key), 'is_enabled = 0');

  const staff = idMap(await queryRows(connection, 'SELECT staff_id, staff_code FROM dim_staff'), 'staff_code', 'staff_id');
  const sources = idMap(await queryRows(connection, 'SELECT source_id, source_code FROM dim_channel_source'), 'source_code', 'source_id');
  return { departments, channels, versions, staff, sources };
}

async function insertTargetsAndCosts(connection, sheets, refs) {
  for (const row of sheets['10_组织目标']) {
    await connection.execute(
      `INSERT INTO biz_target_monthly
         (\`year_month\`, department_id, staff_id, channel_id, version_id,
          target_amount_yuan, target_opening_count, target_order_count)
       VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?)`,
      [
        row.year_month,
        refs.departments.get(row.department_code),
        row.target_amount_yuan,
        row.target_opening_count,
        row.target_order_count,
      ],
    );
  }
  for (const row of sheets['11_组织实际']) {
    await connection.execute(
      `INSERT INTO fact_revenue_monthly_override
         (\`year_month\`, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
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
         (\`year_month\`, channel_id, operations_amount_yuan, labor_amount_yuan, refund_amount_yuan)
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
      `INSERT INTO biz_labor_cost_monthly (\`year_month\`, cost_type, department_id, amount_yuan)
       VALUES (?, ?, ?, ?)`,
      [row.year_month, row.cost_type, refs.departments.get(row.department_code) ?? null, row.amount_yuan],
    );
  }
}

async function insertRevenueFacts(connection, sheets, refs, fileName) {
  for (const row of sheets['20_公司月回款']) {
    await connection.execute(
      `INSERT INTO fact_revenue_channel_monthly
         (\`year_month\`, record_level, channel_id, source_name_raw, gross_amount_yuan,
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
  for (const row of sheets['30_售前试用']) {
    await connection.execute(
      `INSERT INTO fact_presale_trial
         (trial_code, customer_code, customer_name, channel_id, config_owner_id,
          account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan,
          trial_start_date, base_expiry_date, current_expiry_date, total_extension_days,
          first_login_at, initialization_completed_at, product_sync_completed_at,
          script_supplement_completed_at, trial_completed_at, deal_at, cancelled_at, lost_at,
          actual_deal_amount_yuan, status, data_origin)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.trial_code,
        row.customer_code,
        row.customer_name,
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

export async function persistValidatedAdminData(connection, parsed, { fileName }) {
  for (const table of IMPORT_REPLACE_TABLES) {
    if (table === 'fact_opening_account_daily') {
      await connection.execute(
        `DELETE FROM \`${table}\`
         WHERE opening_metric_type IS NULL OR opening_metric_type <> 'external_compute_new_customer'`,
      );
    } else if (table === 'fact_revenue_order') {
      await connection.execute(
        `DELETE FROM \`${table}\`
         WHERE source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL`,
        [CUSTOMER_WORKBOOK_PAYMENT_SHEET],
      );
    } else if (PRESALE_CHILD_TABLES.has(table)) {
      await connection.execute(
        `DELETE FROM \`${table}\`
         WHERE trial_id IN (
           SELECT trial_id FROM fact_presale_trial WHERE data_origin <> ?
         )`,
        [CUSTOMER_WORKBOOK_DATA_ORIGIN],
      );
    } else if (table === 'fact_presale_trial') {
      await connection.execute(
        `DELETE FROM \`${table}\` WHERE data_origin <> ?`,
        [CUSTOMER_WORKBOOK_DATA_ORIGIN],
      );
    } else {
      await connection.execute(`DELETE FROM \`${table}\``);
    }
  }
  const refs = await upsertMasterData(connection, parsed.sheets);
  await insertTargetsAndCosts(connection, parsed.sheets, refs);
  await insertRevenueFacts(connection, parsed.sheets, refs, fileName);
  await insertPresaleFacts(connection, parsed.sheets, refs);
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
    if (countAdminDataBusinessRows(parsed.rowCounts) === 0) {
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

  const metadata = {
    fileName,
    sha256,
    templateVersion: parsed.templateVersion,
    rowCounts: parsed.rowCounts,
    totalRows: countAdminDataBusinessRows(parsed.rowCounts),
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
    const planClearImpact = await readImportPlanClearImpact(
      connection,
      parsed.sheets,
      chinaReportingMonth(now),
    );
    const expectedPlanClearToken = buildPlanDataClearToken({
      actorUserId,
      workbookSha256: sha256,
      impact: planClearImpact,
    });
    const publicPlanClearImpact = {
      reportingMonth: planClearImpact.reportingMonth,
      existingRows: planClearImpact.existingRows,
      futureRows: planClearImpact.futureRows,
      incomingRows: planClearImpact.incomingRows,
      incomingFutureRows: planClearImpact.incomingFutureRows,
      items: planClearImpact.items,
    };
    const planClearConfirmed = planClearImpact.existingRows === 0 || (
      confirmPlanDataClear === true
      && String(planDataClearConfirmationToken || '') === expectedPlanClearToken
    );
    metadata.planDataImpact = publicPlanClearImpact;
    metadata.planDataClearConfirmed = planClearConfirmed;
    if (planClearImpact.existingRows > 0 && !planClearConfirmed) {
      throw new AdminDataOperationError(
        `完整工作簿将以 ${planClearImpact.incomingRows} 行计划替换数据库现有 ${planClearImpact.existingRows} 行计划（未来月份 ${planClearImpact.futureRows} 行 → ${planClearImpact.incomingFutureRows} 行），请核对后再次确认`,
        'PLAN_DATA_CLEAR_CONFIRMATION_REQUIRED',
        409,
        {
          planDataImpact: publicPlanClearImpact,
          planDataClearConfirmationToken: expectedPlanClearToken,
          requiresPlanDataClearConfirmation: true,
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
    await persistValidatedAdminData(connection, parsed, { fileName });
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
  startDate,
  endDate,
  groupKeys,
  connectionFactory = createDbConnection,
  scopePreviewer = previewAdminDataClearScope,
} = {}) {
  const scope = normalizeAdminDataClearScope({ startDate, endDate, groupKeys });
  const connection = await connectionFactory();
  try {
    return await scopePreviewer(connection, scope);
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
  connectionFactory = createDbConnection,
  passwordVerifier = verifyPassword,
  dailyCorrectionGateway = DEFAULT_DAILY_CORRECTION_GATEWAY,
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
    const result = await scopeDeleter(connection, scope);
    const metadata = { confirmationMatched: true, ...result };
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
    'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = ?',
    ['BASE TABLE'],
  );
  return rows.map((row) => row.TABLE_NAME || row.table_name).filter(Boolean);
}

function clearAllCountFilter(table) {
  return table === 'fact_opening_account_daily'
    ? { sql: ' WHERE opening_metric_type IS NULL OR opening_metric_type <> ?', params: ['external_compute_new_customer'] }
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
        `SELECT COUNT(*) AS row_count FROM \`${table}\`${filter.sql}`,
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
        `SELECT COUNT(*) AS row_count FROM \`${spec.table}\` WHERE \`year_month\` > ?`,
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
        ? `DELETE FROM \`${table}\` WHERE opening_metric_type IS NULL OR opening_metric_type <> ?`
        : `DELETE FROM \`${table}\``;
      const params = table === 'fact_opening_account_daily' ? ['external_compute_new_customer'] : [];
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
  if (req.user?.role === 'super_admin') return requirePermission(req, res, 'canClearData');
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
    const result = await previewAdminDataClear(scopeInput);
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
