import { createHash, randomUUID } from 'node:crypto';

import {
  BusinessWriteLockError,
  acquireBusinessWriteLock,
  releaseBusinessWriteLock,
} from './businessWriteLock.js';
import { SYSTEM_ADMIN_ROLES, verifyPassword } from './auth.js';
import { createDbConnection, isUniqueViolation, queryRows } from './db.js';
import { readJsonBody, sendJson } from './maintenanceImport.js';
import { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';
import {
  CUSTOMER_WORKBOOK_PAYMENT_SHEET,
  EXTERNAL_COMPUTE_OPENING,
  MANUAL_DEPARTMENT_REVENUE,
  isCustomerWorkbookRevenueOrder,
  isProtectedToken,
} from '../src/lib/businessDataProtection.js';

export { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';

const PREVIEW_TTL_MS = 30 * 60 * 1000;
const UNDO_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 200;
const MIN_BUSINESS_DATE = '2000-01-01';

function field(key, label, type, options = {}) {
  return Object.freeze({ key, label, type, editable: true, ...options });
}

const relation = (table, idColumn, keyColumn, enabledColumn = 'is_enabled') => Object.freeze({
  table, idColumn, keyColumn, enabledColumn,
});

const CHANNEL = relation('dim_channel', 'channel_id', 'channel_key');
const STAFF = relation('dim_staff', 'staff_id', 'staff_code');
const DEPARTMENT = relation('dim_department', 'department_id', 'department_code');
const VERSION = relation('dim_product_version', 'version_id', 'version_key');
const SOURCE = relation('dim_channel_source', 'source_id', 'source_code', null);

function dataset(config) {
  return Object.freeze({
    authorityScope: 'business',
    rowPredicate: '1 = 1',
    naturalKey: [],
    explicitZeroFields: [],
    ...config,
    fields: Object.freeze(config.fields),
  });
}

export const DAILY_DATASETS = Object.freeze({
  revenue_daily: dataset({
    key: 'revenue_daily', label: '回款日报', table: 'fact_revenue_daily', primaryKey: 'id', dateColumn: 'stat_date',
    rowPredicate: `(t.order_type <> '${MANUAL_DEPARTMENT_REVENUE}')`,
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'department_code', 'version_key', 'order_type'],
    explicitZeroFields: ['recovered_amount_yuan', 'actual_opening_count', 'order_count'],
    fields: [
      field('stat_date', '统计日期', 'date', { required: true }),
      field('channel_key', '渠道', 'dimension', { optionsSource: 'channels', relation: CHANNEL }),
      field('staff_code', '人员', 'dimension', { optionsSource: 'staff', relation: STAFF }),
      field('department_code', '组织', 'dimension', { optionsSource: 'departments', relation: DEPARTMENT }),
      field('version_key', '版本', 'dimension', { optionsSource: 'versions', relation: VERSION }),
      field('order_type', '订单类型', 'string', { required: true, maxLength: 20 }),
      field('recovered_amount_yuan', '回款金额(元)', 'decimal', { required: true, scale: 2, min: '-9999999999999999.99', max: '9999999999999999.99' }),
      field('actual_opening_count', '实际开户数', 'integer', { required: true, min: 0, max: 2147483647, default: 0 }),
      field('order_count', '订单数', 'integer', { required: true, min: 0, max: 2147483647, default: 0 }),
      // 业绩归属：标注弹窗只处理待归属；标错/要撤销的归属在日数据修正这里改（留空=按部门/人员现状推导）。
      field('ownership_level', '业绩归属', 'enum', { options: ['personal', 'dept_public', 'company_public', 'pending'] }),
      field('attribution_note', '归属说明', 'string', { maxLength: 255 }),
    ],
  }),
  revenue_order: dataset({
    key: 'revenue_order', label: '回款订单', table: 'fact_revenue_order', primaryKey: 'order_id', dateColumn: 'stat_date',
    rowPredicate: `(
      t.source_sheet IS NULL
      OR t.source_sheet <> '${CUSTOMER_WORKBOOK_PAYMENT_SHEET}'
      OR t.import_batch_id IS NOT NULL
    ) /* protects only customer_workbook rows; specialized imports carry a batch id */`,
    naturalKey: ['order_no'],
    explicitZeroFields: ['sales_amount_yuan', 'price_amount_yuan', 'refund_amount_yuan'],
    fields: [
      field('stat_date', '统计日期', 'date', { required: true }),
      field('staff_code', '销售人员', 'dimension', { optionsSource: 'staff', relation: STAFF }),
      field('sales_name_raw', '销售姓名原值', 'string', { maxLength: 100, public: false }),
      field('channel_key', '渠道', 'dimension', { optionsSource: 'channels', relation: CHANNEL }),
      field('source_code', '渠道来源', 'dimension', {
        optionsSource: 'channelSources', relation: SOURCE, databaseColumn: 'channel_source_id',
      }),
      field('channel_name_raw', '渠道来源原值', 'string', { maxLength: 100, public: false }),
      field('version_key', '版本', 'dimension', { optionsSource: 'versions', relation: VERSION }),
      field('version_name_raw', '版本原值', 'string', { maxLength: 100, public: false }),
      field('order_no', '订单号', 'string', { required: true, maxLength: 100, immutable: true }),
      field('customer_name', '客户名称', 'string', { maxLength: 255 }),
      field('wechat_group_name', '企微客户群', 'string', { maxLength: 255, public: false }),
      field('system_owner_name', '系统负责人', 'string', { maxLength: 255, public: false }),
      field('sales_amount_yuan', '销售业绩(元)', 'decimal', { required: true, scale: 2, min: '-9999999999999999.99', max: '9999999999999999.99' }),
      field('price_amount_yuan', '订单价格(元)', 'decimal', { required: true, scale: 2, min: '0.00', max: '9999999999999999.99' }),
      field('refund_amount_yuan', '退款金额(元)', 'decimal', { required: true, scale: 2, min: '0.00', max: '9999999999999999.99', default: '0.00' }),
      field('order_type', '订单类型', 'enum', { required: true, options: ['self_operated', 'new', 'renewal', 'refund', 'trial', 'recharge'] }),
      // 业绩归属：显式归属组织 + 归属分级 + 说明；标错/要撤销的归属在这里修正。
      field('department_code', '归属组织', 'dimension', { optionsSource: 'departments', relation: DEPARTMENT }),
      field('ownership_level', '业绩归属', 'enum', { options: ['personal', 'dept_public', 'company_public', 'pending'] }),
      field('attribution_note', '归属说明', 'string', { maxLength: 255 }),
      field('remark', '备注', 'string', { maxLength: 16000 }),
      field('other_note', '其他说明', 'string', { maxLength: 16000, public: false }),
      field('source_workbook', '来源工作簿', 'string', { maxLength: 255, editable: false, public: false }),
      field('source_sheet', '来源工作表', 'string', { maxLength: 100, editable: false, public: false }),
      field('source_row_no', '来源行号', 'integer', { min: 1, max: 2147483647, editable: false, public: false }),
      field('import_batch_id', '导入批次', 'string', { maxLength: 64, editable: false, public: false }),
      field('source_row_hash', '来源行哈希', 'string', { maxLength: 64, editable: false, public: false }),
    ],
  }),
  opening_daily: dataset({
    key: 'opening_daily', label: '开户日报', table: 'fact_opening_account_daily', primaryKey: 'id', dateColumn: 'stat_date',
    rowPredicate: `(t.opening_metric_type IS NULL OR t.opening_metric_type <> '${EXTERNAL_COMPUTE_OPENING}')`,
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'opening_metric_type'],
    explicitZeroFields: ['opening_count'],
    fields: [
      field('stat_date', '统计日期', 'date', { required: true }),
      field('channel_key', '渠道', 'dimension', { optionsSource: 'channels', relation: CHANNEL }),
      field('staff_code', '人员', 'dimension', { optionsSource: 'staff', relation: STAFF }),
      field('opening_count', '开户数', 'integer', { required: true, min: 0, max: 2147483647 }),
      field('opening_metric_type', '开户指标类型', 'string', { required: true, maxLength: 30 }),
    ],
  }),
  version_sales_daily: dataset({
    key: 'version_sales_daily', label: '版本销售日报', table: 'fact_version_sales_daily', primaryKey: 'id', dateColumn: 'stat_date',
    naturalKey: ['stat_date', 'version_key', 'channel_key'],
    explicitZeroFields: ['units', 'recovered_amount_yuan'],
    fields: [
      field('stat_date', '统计日期', 'date', { required: true, immutable: true }),
      field('version_key', '版本', 'dimension', { required: true, optionsSource: 'versions', relation: VERSION, immutable: true }),
      field('channel_key', '渠道', 'dimension', { optionsSource: 'channels', relation: CHANNEL, immutable: true }),
      field('units', '销售套数', 'integer', { required: true, min: 0, max: 2147483647 }),
      field('recovered_amount_yuan', '回款金额(元)', 'decimal', { required: true, scale: 2, min: '-9999999999999999.99', max: '9999999999999999.99' }),
      field('mom_rate', '环比(%)', 'decimal', { scale: 2, min: '-9999.99', max: '9999.99' }),
    ],
  }),
  renewal_daily: dataset({
    key: 'renewal_daily', label: '续费日报', table: 'fact_renewal_daily', primaryKey: 'id', dateColumn: 'stat_date',
    naturalKey: ['stat_date', 'channel_key', 'version_key'],
    explicitZeroFields: ['due_count', 'renewed_count', 'renewal_amount_yuan'],
    fields: [
      field('stat_date', '统计日期', 'date', { required: true }),
      field('channel_key', '渠道', 'dimension', { optionsSource: 'channels', relation: CHANNEL }),
      field('version_key', '版本', 'dimension', { optionsSource: 'versions', relation: VERSION }),
      field('due_count', '到期客户数', 'integer', { required: true, min: 0, max: 2147483647 }),
      field('renewed_count', '已续客户数', 'integer', { required: true, min: 0, max: 2147483647 }),
      field('renewal_amount_yuan', '续费金额(元)', 'decimal', { required: true, scale: 2, min: '0.00', max: '9999999999999999.99' }),
    ],
  }),
  delivery_order: dataset({
    key: 'delivery_order', label: '交付订单', table: 'fact_delivery_order', primaryKey: 'delivery_order_id', dateColumn: 'delivery_date',
    naturalKey: ['delivery_order_code'],
    explicitZeroFields: ['order_price_yuan'],
    fields: [
      field('delivery_order_code', '交付订单编码', 'string', { required: true, maxLength: 100, immutable: true }),
      field('delivery_date', '交付日期', 'date', { required: true }),
      field('engineer_staff_code', '实施工程师', 'dimension', { required: true, optionsSource: 'staff', relation: STAFF, databaseColumn: 'engineer_id' }),
      field('customer_name', '客户名称', 'string', { maxLength: 200 }),
      field('order_price_yuan', '订单价值(元)', 'decimal', { required: true, scale: 2, min: '0.00', max: '9999999999999999.99' }),
      field('knowledge_base_configured', '已完成知识库配置', 'boolean', { required: true, default: true }),
    ],
  }),
});

export class DailyDataCorrectionError extends Error {
  constructor(message, code, statusCode = 400, details = undefined) {
    super(message);
    this.name = 'DailyDataCorrectionError';
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) this.details = details;
  }
}

function datasetConfig(key) {
  const config = DAILY_DATASETS[String(key || '')];
  if (!config) throw new DailyDataCorrectionError('未知的日级数据类型', 'DAILY_DATASET_INVALID', 404);
  return config;
}

function chinaToday(now = Date.now()) {
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  return new Date((Number.isFinite(timestamp) ? timestamp : Date.now()) + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function addUtcDate(date, days) {
  const parsed = Date.parse(`${date}T00:00:00.000Z`);
  return new Date(parsed + days * 86400000).toISOString().slice(0, 10);
}

export function dailyDataDateBounds(now = Date.now()) {
  const today = chinaToday(now);
  return { today, tomorrowExclusive: addUtcDate(today, 1) };
}

function validDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const timestamp = Date.parse(`${text}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === text;
}

function scaledInteger(value, scale) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match || (match[3] || '').length > scale) return null;
  return BigInt(`${match[1]}${match[2]}${(match[3] || '').padEnd(scale, '0')}`);
}

function normalizeDecimal(value, spec) {
  if (value === null || value === undefined || value === '') return null;
  const scale = Number(spec.scale ?? 2);
  const scaled = scaledInteger(value, scale);
  if (scaled === null) throw new DailyDataCorrectionError(`${spec.label || spec.key}必须是最多 ${scale} 位小数的数字`, 'DAILY_DATA_FIELD_INVALID');
  const min = spec.min == null ? null : scaledInteger(spec.min, scale);
  const max = spec.max == null ? null : scaledInteger(spec.max, scale);
  if ((min !== null && scaled < min) || (max !== null && scaled > max)) {
    throw new DailyDataCorrectionError(`${spec.label || spec.key}超出允许范围`, 'DAILY_DATA_FIELD_INVALID');
  }
  const sign = scaled < 0n ? '-' : '';
  const absolute = (scaled < 0n ? -scaled : scaled).toString().padStart(scale + 1, '0');
  return scale ? `${sign}${absolute.slice(0, -scale)}.${absolute.slice(-scale)}` : `${sign}${absolute}`;
}

function formatCents(value) {
  const cents = BigInt(value);
  const sign = cents < 0n ? '-' : '';
  const absolute = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  return `${sign}${absolute.slice(0, -2)}.${absolute.slice(-2)}`;
}

function recordAmountCents(datasetKey, values) {
  if (values == null) return 0n;
  const amount = (key) => {
    const scaled = scaledInteger(values[key] ?? '0', 2);
    if (scaled === null) {
      throw new DailyDataCorrectionError('金额影响数据非法', 'DAILY_DATA_AMOUNT_IMPACT_INVALID', 500, {
        dataset: datasetKey, field: key,
      });
    }
    return scaled;
  };
  if (datasetKey === 'revenue_daily') return amount('recovered_amount_yuan');
  if (datasetKey === 'revenue_order') return amount('sales_amount_yuan') - amount('refund_amount_yuan');
  if (datasetKey === 'version_sales_daily') return amount('recovered_amount_yuan');
  if (datasetKey === 'renewal_daily') return amount('renewal_amount_yuan');
  if (datasetKey === 'delivery_order') return amount('order_price_yuan');
  if (datasetKey === 'opening_daily') return 0n;
  datasetConfig(datasetKey);
  return 0n;
}

export function summarizeDailyDataAmountImpact(items = []) {
  const byDatasetCents = new Map();
  let totalCents = 0n;
  for (const item of items) {
    const key = datasetConfig(item?.dataset || item?.dataset_key).key;
    const impact = recordAmountCents(key, item?.after) - recordAmountCents(key, item?.before);
    totalCents += impact;
    byDatasetCents.set(key, (byDatasetCents.get(key) || 0n) + impact);
  }
  return {
    amountImpactYuan: formatCents(totalCents),
    amountImpactByDatasetYuan: Object.fromEntries(
      [...byDatasetCents.entries()].sort(([left], [right]) => left.localeCompare(right))
        .map(([key, cents]) => [key, formatCents(cents)]),
    ),
  };
}

function normalizeField(value, spec) {
  if (value === undefined && Object.hasOwn(spec, 'default')) value = spec.default;
  if (value === undefined || value === null || value === '') {
    if (spec.required) throw new DailyDataCorrectionError(`${spec.label}不能为空`, 'DAILY_DATA_FIELD_REQUIRED');
    return null;
  }
  if (spec.type === 'date') {
    const text = String(value);
    if (!validDate(text)) throw new DailyDataCorrectionError(`${spec.label}日期非法`, 'DAILY_DATA_FIELD_INVALID');
    return text;
  }
  if (spec.type === 'decimal') return normalizeDecimal(value, spec);
  if (spec.type === 'integer') {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || (spec.min != null && number < spec.min) || (spec.max != null && number > spec.max)) {
      throw new DailyDataCorrectionError(`${spec.label}必须是允许范围内的整数`, 'DAILY_DATA_FIELD_INVALID');
    }
    return number;
  }
  if (spec.type === 'boolean') {
    if (value === true || value === 1 || value === '1') return true;
    if (value === false || value === 0 || value === '0') return false;
    throw new DailyDataCorrectionError(`${spec.label}必须是布尔值`, 'DAILY_DATA_FIELD_INVALID');
  }
  const text = String(value).trim();
  if (spec.maxLength && text.length > spec.maxLength) throw new DailyDataCorrectionError(`${spec.label}超过 ${spec.maxLength} 个字符`, 'DAILY_DATA_FIELD_INVALID');
  if (spec.type === 'enum' && !spec.options.includes(text)) throw new DailyDataCorrectionError(`${spec.label}取值非法`, 'DAILY_DATA_FIELD_INVALID');
  return text || null;
}

export function normalizeDailyDataValues(datasetKey, rawValues, { now = Date.now() } = {}) {
  const config = datasetConfig(datasetKey);
  const raw = rawValues && typeof rawValues === 'object' && !Array.isArray(rawValues) ? rawValues : {};
  const allowed = new Set(config.fields.map((item) => item.key));
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length) throw new DailyDataCorrectionError(`存在不可写字段：${unknown.join(', ')}`, 'DAILY_DATA_FIELD_NOT_ALLOWED');
  const normalized = Object.fromEntries(config.fields.map((spec) => [spec.key, normalizeField(raw[spec.key], spec)]));
  const date = normalized[config.dateColumn];
  if (date && date < MIN_BUSINESS_DATE) {
    throw new DailyDataCorrectionError(`业务日期不能早于 ${MIN_BUSINESS_DATE}`, 'DAILY_DATA_DATE_TOO_EARLY');
  }
  if (date && date > dailyDataDateBounds(now).today) {
    throw new DailyDataCorrectionError('不能写入北京时间今天之后的数据', 'DAILY_DATA_FUTURE_DATE');
  }
  if (datasetKey === 'opening_daily' && isProtectedToken(normalized.opening_metric_type, EXTERNAL_COMPUTE_OPENING)) {
    throw new DailyDataCorrectionError('外部算力开户数据由同步任务维护，不能人工修改', 'DAILY_DATA_PROTECTED_SOURCE', 409);
  }
  if (datasetKey === 'revenue_daily' && isProtectedToken(normalized.order_type, MANUAL_DEPARTMENT_REVENUE)) {
    throw new DailyDataCorrectionError('部门手工覆盖行只能由月度权威来源维护', 'DAILY_DATA_PROTECTED_SOURCE', 409);
  }
  if (datasetKey === 'revenue_order'
    && isCustomerWorkbookRevenueOrder(normalized.source_sheet, normalized.import_batch_id)) {
    throw new DailyDataCorrectionError('客户工作簿回款明细只能通过对应 Excel 维护', 'DAILY_DATA_PROTECTED_SOURCE', 409);
  }
  if (datasetKey === 'renewal_daily' && normalized.renewed_count > normalized.due_count) {
    throw new DailyDataCorrectionError('已续客户数不能大于到期客户数', 'DAILY_DATA_FIELD_INVALID');
  }
  return normalized;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function canonicalDailyDataHash(datasetKey, values) {
  datasetConfig(datasetKey);
  return createHash('sha256').update(JSON.stringify([datasetKey, canonicalize(values)])).digest('hex');
}

export function parseIfMatchVersion(header) {
  const value = String(header || '').trim();
  if (!value) throw new DailyDataCorrectionError('更新或删除必须携带 If-Match 版本', 'DAILY_DATA_VERSION_REQUIRED', 428);
  const match = /^(?:W\/)?"([1-9]\d*)"$/.exec(value);
  if (!match) throw new DailyDataCorrectionError('If-Match 版本非法', 'DAILY_DATA_VERSION_INVALID', 400);
  return match[1];
}

function normalizeExpectedVersion(value) {
  if (typeof value === 'string' && /^(?:W\/)?"/.test(value)) return parseIfMatchVersion(value);
  const text = String(value ?? '');
  if (!/^[1-9]\d*$/.test(text)) {
    if (!text) throw new DailyDataCorrectionError('更新或删除必须提供版本', 'DAILY_DATA_VERSION_REQUIRED', 428);
    throw new DailyDataCorrectionError('记录版本非法', 'DAILY_DATA_VERSION_INVALID');
  }
  return text;
}

function parseJson(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

function safeLimit(value) {
  const limit = Number(value || DEFAULT_PAGE_SIZE);
  return Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;
}

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    throw new DailyDataCorrectionError('分页标识非法', 'DAILY_DATA_CURSOR_INVALID');
  }
}

function selectParts(config) {
  const joins = [];
  const selects = [`CAST(t.${config.primaryKey} AS TEXT) AS _primary_key`, 't.record_uid AS _record_uid'];
  config.fields.forEach((spec, index) => {
    if (spec.relation) {
      const alias = `d${index}`;
      const databaseColumn = spec.databaseColumn || spec.relation.idColumn;
      joins.push(`LEFT JOIN ${spec.relation.table} ${alias} ON ${alias}.${spec.relation.idColumn} = t.${databaseColumn}`);
      selects.push(`${alias}.${spec.relation.keyColumn} AS ${spec.key}`);
    } else {
      selects.push(`t.${spec.key} AS ${spec.key}`);
    }
  });
  return { joins, selects };
}

function rowValues(config, row) {
  return Object.fromEntries(config.fields.map((spec) => {
    let value = row[spec.key];
    if (spec.type === 'boolean' && value != null) value = Boolean(Number(value));
    if (spec.type === 'integer' && value != null) value = Number(value);
    if (spec.type === 'decimal' && value != null) value = String(value);
    return [spec.key, value ?? null];
  }));
}

function publicRowValues(config, row) {
  const values = rowValues(config, row);
  return Object.fromEntries(config.fields
    .filter((spec) => spec.public !== false)
    .map((spec) => [spec.key, values[spec.key] ?? null]));
}

async function withConnection(connectionFactory, work) {
  const connection = await connectionFactory();
  try { return await work(connection); } finally { await connection.end(); }
}

async function datasetGeneration(connection, datasetKey, authorityScope = 'business') {
  const rows = await queryRows(connection,
    `SELECT CAST(generation AS TEXT) AS generation
       FROM business_daily_dataset_state
      WHERE dataset_key = ? AND authority_scope = ?`,
    [datasetKey, authorityScope]);
  return String(rows[0]?.generation || '0');
}

function publicField(spec) {
  return {
    key: spec.key,
    label: spec.label,
    type: spec.type,
    required: Boolean(spec.required),
    editable: spec.editable !== false,
    immutable: Boolean(spec.immutable),
    ...(spec.optionsSource ? { optionsSource: spec.optionsSource } : {}),
    ...(spec.options ? { options: spec.options.map((value) => ({ value, label: value })) } : {}),
    ...(spec.scale != null ? { scale: spec.scale } : {}),
    ...(spec.min != null ? { min: spec.min } : {}),
    ...(spec.max != null ? { max: spec.max } : {}),
  };
}

export async function getDailyDataMeta({ connectionFactory = createDbConnection } = {}) {
  return withConnection(connectionFactory, async (connection) => {
    const optionQueries = {
      channels: `SELECT channel_key AS value, channel_name AS label, is_enabled AS enabled
                   FROM dim_channel ORDER BY channel_name, channel_key`,
      staff: `SELECT staff_code AS value, staff_name AS label, is_enabled AS enabled
                FROM dim_staff ORDER BY staff_name, staff_code`,
      departments: `SELECT department_code AS value, department_name AS label, is_enabled AS enabled
                      FROM dim_department ORDER BY sort_order, department_name, department_code`,
      versions: `SELECT version_key AS value, version_name AS label, is_enabled AS enabled
                   FROM dim_product_version ORDER BY sort_order, version_name, version_key`,
      channelSources: `SELECT source_code AS value, source_name AS label, 1 AS enabled
                         FROM dim_channel_source ORDER BY source_name, source_code`,
    };
    const options = {};
    for (const [key, sql] of Object.entries(optionQueries)) {
      options[key] = (await queryRows(connection, sql)).map((row) => ({
        value: String(row.value),
        code: String(row.value),
        label: String(row.label),
        enabled: Boolean(Number(row.enabled)),
      }));
    }
    const datasets = [];
    for (const config of Object.values(DAILY_DATASETS)) {
      const rows = await queryRows(connection,
        `SELECT MIN(t.${config.dateColumn}) AS min_date, MAX(t.${config.dateColumn}) AS max_date, COUNT(*) AS row_count
           FROM ${config.table} t WHERE ${config.rowPredicate}`);
      datasets.push({
        key: config.key,
        label: config.label,
        dateField: config.dateColumn,
        primaryKey: config.primaryKey,
        naturalKey: [...config.naturalKey],
        fields: config.fields.filter((spec) => spec.public !== false).map((spec) => ({
          ...publicField(spec),
          ...(spec.optionsSource ? { options: options[spec.optionsSource] || [] } : {}),
        })),
        generation: await datasetGeneration(connection, config.key, config.authorityScope),
        minDate: rows[0]?.min_date == null ? null : String(rows[0].min_date).slice(0, 10),
        maxDate: rows[0]?.max_date == null ? null : String(rows[0].max_date).slice(0, 10),
        rowCount: Number(rows[0]?.row_count || 0),
      });
    }
    const authorityRows = await queryRows(connection,
      `SELECT EXTRACT(YEAR FROM stat_date) AS authority_year, source_kind
         FROM v_revenue_gross_canonical
        WHERE stat_date IS NOT NULL
        GROUP BY EXTRACT(YEAR FROM stat_date), source_kind
        ORDER BY authority_year, source_kind`);
    const authoritySources = new Map();
    for (const row of authorityRows) {
      const year = String(row.authority_year || '');
      if (!/^\d{4}$/.test(year)) continue;
      if (!authoritySources.has(year)) authoritySources.set(year, new Set());
      authoritySources.get(year).add(String(row.source_kind || ''));
    }
    const revenueAuthorityByYear = Object.fromEntries([...authoritySources.entries()].map(([year, sources]) => {
      const authority = sources.has('company_monthly')
        ? 'company_monthly'
        : sources.has('order') ? 'order' : 'daily';
      return [year, authority];
    }));
    return {
      today: chinaToday(),
      minDate: MIN_BUSINESS_DATE,
      options,
      references: options,
      datasets,
      revenueAuthorityByYear,
    };
  });
}

function normalizedRange(from, to, now) {
  const bounds = dailyDataDateBounds(now);
  const normalizedFrom = from == null || from === '' ? null : String(from);
  const normalizedTo = to == null || to === '' ? bounds.today : String(to);
  if ((normalizedFrom && !validDate(normalizedFrom)) || !validDate(normalizedTo)) {
    throw new DailyDataCorrectionError('日期范围非法', 'DAILY_DATA_RANGE_INVALID');
  }
  if (normalizedTo > bounds.today || normalizedTo < MIN_BUSINESS_DATE
    || (normalizedFrom && (normalizedFrom > normalizedTo || normalizedFrom < MIN_BUSINESS_DATE))) {
    throw new DailyDataCorrectionError('日期范围不能超过北京时间今天', 'DAILY_DATA_RANGE_INVALID');
  }
  return { from: normalizedFrom, to: normalizedTo, endExclusive: addUtcDate(normalizedTo, 1) };
}

export async function getDailyDataCalendar({
  datasets = Object.keys(DAILY_DATASETS), from, to, now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const keys = normalizeDatasets(datasets);
  const range = normalizedRange(from, to, now);
  return withConnection(connectionFactory, async (connection) => {
    const counts = new Map();
    for (const key of keys) {
      const config = datasetConfig(key);
      const clauses = [config.rowPredicate, `t.${config.dateColumn} < ?`];
      const params = [range.endExclusive];
      if (range.from) { clauses.push(`t.${config.dateColumn} >= ?`); params.push(range.from); }
      const explicitZeroPredicate = config.explicitZeroFields
        .map((fieldName) => `t.${fieldName} IS NOT NULL AND t.${fieldName} = 0`)
        .join(' AND ');
      const rows = await queryRows(connection,
        `SELECT to_char(t.${config.dateColumn}, 'YYYY-MM-DD') AS record_date,
                COUNT(*) AS row_count,
                SUM(CASE WHEN (${explicitZeroPredicate}) THEN 1 ELSE 0 END) AS explicit_zero_count
           FROM ${config.table} t
          WHERE ${clauses.join(' AND ')}
          GROUP BY t.${config.dateColumn}
          ORDER BY t.${config.dateColumn}`,
        params);
      for (const row of rows) {
        const date = String(row.record_date);
        if (!counts.has(date)) counts.set(date, {});
        counts.get(date)[key] = {
          count: Number(row.row_count || 0),
          explicitZeroCount: Number(row.explicit_zero_count || 0),
        };
      }
    }
    if (keys.length) {
      const pendingClauses = [
        `item.dataset_key IN (${keys.map(() => '?').join(', ')})`,
        'item.record_date < ?',
        'item.superseded_at IS NULL',
        `cs.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')`,
        'cs.reverted_by_change_set_id IS NULL',
      ];
      const pendingParams = [...keys, range.endExclusive];
      if (range.from) {
        pendingClauses.push('item.record_date >= ?');
        pendingParams.push(range.from);
      }
      const pendingRows = await queryRows(connection,
        `SELECT item.record_date, item.dataset_key, COUNT(*) AS pending_count
           FROM business_daily_change_item item
           JOIN business_daily_change_set cs ON cs.change_set_id = item.change_set_id
          WHERE ${pendingClauses.join(' AND ')}
          GROUP BY item.record_date, item.dataset_key
          ORDER BY item.record_date, item.dataset_key`, pendingParams);
      for (const row of pendingRows) {
        const date = String(row.record_date).slice(0, 10);
        const key = String(row.dataset_key);
        if (!counts.has(date)) counts.set(date, {});
        const current = counts.get(date)[key] || { count: 0, explicitZeroCount: 0 };
        counts.get(date)[key] = {
          ...current,
          pendingCorrectionCount: Number(row.pending_count || 0),
          hasPendingCorrection: Number(row.pending_count || 0) > 0,
        };
      }
    }
    return {
      from: range.from,
      to: range.to,
      dates: [...counts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([date, byDataset]) => {
          const values = Object.values(byDataset);
          return {
            date,
            byDataset,
            total: values.reduce((sum, value) => sum + value.count, 0),
            pendingCorrectionCount: values.reduce((sum, value) => sum + Number(value.pendingCorrectionCount || 0), 0),
            hasPendingCorrection: values.some((value) => value.hasPendingCorrection === true),
          };
        }),
    };
  });
}

export async function listDailyDataRows({
  dataset: key, from, to, includeUndated = false, cursor, limit, now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const config = datasetConfig(key);
  const range = normalizedRange(from, to, now);
  const pageSize = safeLimit(limit);
  const decodedCursor = decodeCursor(cursor);
  return withConnection(connectionFactory, async (connection) => {
    const { joins, selects } = selectParts(config);
    const clauses = [config.rowPredicate];
    const params = [];
    const dateRange = [];
    if (range.from) { dateRange.push(`t.${config.dateColumn} >= ?`); params.push(range.from); }
    dateRange.push(`t.${config.dateColumn} < ?`); params.push(range.endExclusive);
    clauses.push(includeUndated ? `(t.${config.dateColumn} IS NULL OR (${dateRange.join(' AND ')}))` : dateRange.join(' AND '));
    if (decodedCursor) {
      clauses.push(`(COALESCE(t.${config.dateColumn}, '0001-01-01') < ? OR (COALESCE(t.${config.dateColumn}, '0001-01-01') = ? AND t.${config.primaryKey} < ?))`);
      params.push(decodedCursor[0], decodedCursor[0], decodedCursor[1]);
    }
    const rows = await queryRows(connection,
      `SELECT ${selects.join(', ')},
              CAST(h.version AS TEXT) AS _version, h.last_source AS _source,
              h.updated_at AS _changed_at, u.display_name AS _changed_by,
              CASE WHEN h.last_source = 'manual'
                     AND cs.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')
                     AND cs.reverted_by_change_set_id IS NULL
                     AND ci.superseded_at IS NULL
                   THEN 1 ELSE 0 END AS _pending_excel_sync
         FROM ${config.table} t
         ${joins.join('\n')}
         LEFT JOIN business_daily_record_head h ON h.dataset_key = ? AND h.record_uid = t.record_uid
         LEFT JOIN business_daily_change_set cs ON cs.change_set_id = h.last_change_set_id
         LEFT JOIN business_daily_change_item ci
           ON ci.change_set_id = h.last_change_set_id
          AND ci.dataset_key = h.dataset_key AND ci.record_uid = h.record_uid
         LEFT JOIN dim_user u ON u.user_id = cs.actor_user_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY COALESCE(t.${config.dateColumn}, '0001-01-01') DESC, t.${config.primaryKey} DESC
        LIMIT ${pageSize + 1}`,
      [config.key, ...params]);
    const hasMore = rows.length > pageSize;
    const page = hasMore ? rows.slice(0, pageSize) : rows;
    const authorityByYear = new Map();
    if (['revenue_daily', 'revenue_order'].includes(config.key)) {
      const years = [...new Set(page.map((row) => String(row[config.dateColumn] || '').slice(0, 4)).filter((year) => /^\d{4}$/.test(year)))];
      for (const year of years) authorityByYear.set(year, await revenueAuthorityForYear(connection, year));
    }
    const policyYear = String(range.to || '').slice(0, 4);
    const listAuthority = ['revenue_daily', 'revenue_order'].includes(config.key) && /^\d{4}$/.test(policyYear)
      ? (authorityByYear.get(policyYear) || await revenueAuthorityForYear(connection, policyYear))
      : null;
    const listPolicy = listAuthority
      ? revenueEditPolicy(config.key, listAuthority, policyYear)
      : { editable: true, reason: null };
    const mapped = [];
    for (const row of page) {
      const year = String(row[config.dateColumn] || '').slice(0, 4);
      let authority = authorityByYear.get(year) || null;
      const policy = authority ? revenueEditPolicy(config.key, authority, year) : { editable: true, reason: null };
      if (!row._record_uid) {
        policy.editable = false;
        policy.reason = '该行尚未建立稳定记录标识，请先完成数据迁移';
      }
      if (config.key === 'revenue_daily' && policy.editable
        && await effectiveRevenueMonthlyOverride(connection, rowValues(config, row))) {
        authority = 'monthly_override';
        policy.editable = false;
        policy.reason = `${String(row[config.dateColumn]).slice(0, 7)} 的该组织回款由公司月度口径维护`;
      }
      mapped.push({
      recordUid: row._record_uid,
      rowId: row._record_uid,
      version: String(row._version || '1'),
      etag: `"${String(row._version || '1')}"`,
      source: row._source || 'baseline',
      pendingExcelSync: Boolean(Number(row._pending_excel_sync || 0)),
      values: publicRowValues(config, row),
      changedAt: row._changed_at || null,
      changedBy: row._changed_by || null,
      editable: policy.editable,
      readOnlyReason: policy.reason,
      authority,
      });
    }
    const tail = page.at(-1);
    return {
      dataset: config.key,
      generation: await datasetGeneration(connection, config.key, config.authorityScope),
      editable: listPolicy.editable,
      readOnlyReason: listPolicy.reason,
      authority: listAuthority,
      authorityYear: listAuthority ? policyYear : null,
      rows: mapped,
      nextCursor: hasMore && tail ? encodeCursor([String(tail[config.dateColumn] || '0001-01-01').slice(0, 10), String(tail._primary_key)]) : null,
    };
  });
}

function normalizeDatasets(datasets) {
  const values = Array.isArray(datasets) ? datasets : datasets == null ? [] : [datasets];
  return [...new Set(values.map(String).map((key) => datasetConfig(key).key))].sort();
}

export async function getPendingCorrectionImpact(connection, { datasets } = {}) {
  const keys = normalizeDatasets(datasets);
  if (!keys.length) return { batchCount: 0, changeCount: 0, dates: [], datasets: [] };
  const rows = await queryRows(connection,
    `SELECT cs.change_set_id, item.dataset_key, item.record_date, COUNT(*) AS change_count
       FROM business_daily_change_set cs
       JOIN business_daily_change_item item ON item.change_set_id = cs.change_set_id
      WHERE item.dataset_key IN (${keys.map(() => '?').join(', ')})
        AND cs.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')
        AND cs.reverted_by_change_set_id IS NULL AND item.superseded_at IS NULL
      GROUP BY cs.change_set_id, item.dataset_key, item.record_date
      ORDER BY cs.change_set_id, item.dataset_key, item.record_date`,
    keys);
  const generations = {};
  for (const key of keys) {
    generations[key] = await datasetGeneration(connection, key, datasetConfig(key).authorityScope);
  }
  const confirmationToken = createHash('sha256').update(JSON.stringify({
    keys,
    generations,
    rows: rows.map((row) => ({
      changeSetId: String(row.change_set_id),
      dataset: String(row.dataset_key),
      date: row.record_date == null ? null : String(row.record_date).slice(0, 10),
      count: String(row.change_count || '0'),
    })),
  })).digest('hex');
  return {
    batchCount: new Set(rows.map((row) => String(row.change_set_id))).size,
    changeCount: rows.reduce((sum, row) => sum + Number(row.change_count || 0), 0),
    dates: [...new Set(rows.map((row) => row.record_date && String(row.record_date).slice(0, 10)).filter(Boolean))].sort(),
    datasets: [...new Set(rows.map((row) => String(row.dataset_key)))].sort(),
    generations,
    confirmationToken,
  };
}

function normalizeSupersedeCoverage(keys, coverageByDataset) {
  if (coverageByDataset == null) return null;
  if (!coverageByDataset || typeof coverageByDataset !== 'object' || Array.isArray(coverageByDataset)) {
    throw new DailyDataCorrectionError('覆盖范围格式非法', 'DAILY_DATA_SUPERSEDE_COVERAGE_INVALID');
  }
  const coverage = new Map();
  for (const key of keys) {
    const raw = coverageByDataset[key];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (raw.all === true) {
      coverage.set(key, {
        all: true, recordUids: [], years: [], dateRanges: [],
      });
      continue;
    }
    const recordUids = [...new Set((Array.isArray(raw.recordUids) ? raw.recordUids : [])
      .map((value) => assertRecordUid(value)))].sort();
    const years = [...new Set((Array.isArray(raw.years) ? raw.years : [])
      .map((value) => String(value).trim()))].sort();
    if (years.some((year) => !/^\d{4}$/.test(year) || year < '2000' || year >= '9999')) {
      throw new DailyDataCorrectionError('覆盖年份非法', 'DAILY_DATA_SUPERSEDE_COVERAGE_INVALID');
    }
    const dateRanges = (Array.isArray(raw.dateRanges) ? raw.dateRanges : []).map((range) => {
      const startDate = String(range?.startDate || '');
      const endExclusive = String(range?.endExclusive || '');
      if (!validDate(startDate) || !validDate(endExclusive) || endExclusive <= startDate) {
        throw new DailyDataCorrectionError('覆盖日期范围非法', 'DAILY_DATA_SUPERSEDE_COVERAGE_INVALID');
      }
      return { startDate, endExclusive };
    });
    if (recordUids.length || years.length || dateRanges.length) {
      coverage.set(key, {
        all: false, recordUids, years, dateRanges,
      });
    }
  }
  return coverage;
}

function supersedeCoverageSql(keys, coverage, alias = 'item') {
  if (coverage == null) {
    return { sql: `${alias}.dataset_key IN (${keys.map(() => '?').join(', ')})`, params: keys };
  }
  const branches = [];
  const params = [];
  for (const key of keys) {
    const scope = coverage.get(key);
    if (!scope) continue;
    if (scope.all) {
      branches.push(`${alias}.dataset_key = ?`);
      params.push(key);
      continue;
    }
    const matches = [];
    if (scope.recordUids.length) {
      matches.push(`${alias}.record_uid IN (${scope.recordUids.map(() => '?').join(', ')})`);
    }
    const dateColumn = datasetConfig(key).dateColumn;
    const dateRanges = [
      ...scope.years.map((year) => ({
        startDate: `${year}-01-01`, endExclusive: `${Number(year) + 1}-01-01`,
      })),
      ...scope.dateRanges,
    ];
    for (let index = 0; index < dateRanges.length; index += 1) {
      matches.push(`(
        (${alias}.record_date >= ? AND ${alias}.record_date < ?)
        OR (
          ${alias}.before_json ->> '${dateColumn}' >= ?
          AND ${alias}.before_json ->> '${dateColumn}' < ?
        )
      )`);
    }
    if (!matches.length) continue;
    branches.push(`(${alias}.dataset_key = ? AND (${matches.join(' OR ')}))`);
    params.push(key, ...scope.recordUids);
    for (const range of dateRanges) {
      params.push(range.startDate, range.endExclusive, range.startDate, range.endExclusive);
    }
  }
  return { sql: branches.length ? `(${branches.join(' OR ')})` : '1 = 0', params };
}

export async function supersedeCorrectionsForDatasets(connection, {
  datasets, source, actorUserId, auditId = null, coverageByDataset = null,
} = {}) {
  const keys = normalizeDatasets(datasets);
  if (!keys.length) return { supersededBatchCount: 0, datasets: [] };
  const normalizedSource = String(source || '').trim().slice(0, 64);
  if (!normalizedSource) throw new DailyDataCorrectionError('覆盖来源不能为空', 'DAILY_DATA_SUPERSEDE_SOURCE_REQUIRED');
  const coverage = normalizeSupersedeCoverage(keys, coverageByDataset);
  const itemCoverage = supersedeCoverageSql(keys, coverage);
  const coveredItems = await queryRows(connection,
    `SELECT CAST(item.item_id AS TEXT) AS item_id, CAST(cs.change_set_id AS TEXT) AS change_set_id,
            item.dataset_key, item.record_uid
       FROM business_daily_change_set cs
       JOIN business_daily_change_item item ON item.change_set_id = cs.change_set_id
      WHERE ${itemCoverage.sql}
        AND cs.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')
        AND cs.reverted_by_change_set_id IS NULL AND item.superseded_at IS NULL
      FOR UPDATE`,
    itemCoverage.params);
  const itemIds = [...new Set(coveredItems.map((row) => String(row.item_id)))];
  const ids = [...new Set(coveredItems.map((row) => String(row.change_set_id)))];
  if (itemIds.length) {
    await connection.execute(
      `UPDATE business_daily_change_item
          SET superseded_at = CURRENT_TIMESTAMP(6), superseded_source = ?,
              superseded_by_actor_user_id = ?, superseded_by_audit_id = ?
        WHERE item_id IN (${itemIds.map(() => '?').join(', ')})
          AND superseded_at IS NULL`,
      [normalizedSource, actorUserId ?? null, auditId ?? null, ...itemIds]);
  }
  if (ids.length) {
    await connection.execute(
      `UPDATE business_daily_change_set
          SET superseded_at = CURRENT_TIMESTAMP(6), superseded_source = ?,
              superseded_by_actor_user_id = ?, superseded_by_audit_id = ?
        WHERE change_set_id IN (${ids.map(() => '?').join(', ')})
          AND superseded_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM business_daily_change_item pending_item
             WHERE pending_item.change_set_id = business_daily_change_set.change_set_id
               AND pending_item.superseded_at IS NULL
          )`,
      [normalizedSource, actorUserId ?? null, auditId ?? null, ...ids]);
  }
  for (const key of keys) {
    const config = datasetConfig(key);
    const scope = coverage?.get(key) || null;
    const fullCoverage = coverage == null || scope?.all === true;
    const coveredRecordUids = [...new Set([
      ...coveredItems.filter((item) => item.dataset_key === key).map((item) => String(item.record_uid)),
      ...(scope?.recordUids || []),
    ])].sort();
    if (fullCoverage || coveredRecordUids.length) {
      await connection.execute(
        `UPDATE business_daily_record_head h
            SET version = h.version + 1,
                is_deleted = CASE WHEN NOT EXISTS (
                  SELECT 1 FROM ${config.table} t
                   WHERE t.record_uid = h.record_uid AND ${config.rowPredicate}
                ) THEN 1 ELSE 0 END,
                current_hash = NULL,
                last_change_set_id = NULL,
                last_source = 'import',
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE h.dataset_key = ? AND h.authority_scope = ?
          ${fullCoverage ? '' : `AND h.record_uid IN (${coveredRecordUids.map(() => '?').join(', ')})`}`,
        [key, config.authorityScope, ...(fullCoverage ? [] : coveredRecordUids)],
      );
    }
    await connection.execute(
      `INSERT INTO business_daily_dataset_state
         (dataset_key, authority_scope, generation, updated_at)
       VALUES (?, ?, 1, CURRENT_TIMESTAMP(6))
       ON CONFLICT (dataset_key, authority_scope) DO UPDATE SET generation = business_daily_dataset_state.generation + 1, last_change_set_id = NULL,
         updated_at = CURRENT_TIMESTAMP(6)`,
      [key, config.authorityScope]);
  }
  return {
    supersededBatchCount: ids.length,
    supersededItemCount: itemIds.length,
    datasets: keys,
  };
}

async function requireCorrectionActor(connection, actorUserId, { lock = false } = {}) {
  const rows = await queryRows(connection,
    `SELECT u.user_id, u.display_name, u.password_hash, u.is_enabled,
            r.role_key, r.can_access_maintenance, r.can_write_business_data
       FROM dim_user u
       JOIN dim_role r ON r.role_key = u.role
      WHERE u.user_id = ?${lock ? ' FOR UPDATE' : ''}`,
    [actorUserId]);
  const actor = rows[0];
  if (!actor || Number(actor.is_enabled) !== 1
    || !SYSTEM_ADMIN_ROLES.includes(String(actor.role_key))
    || Number(actor.can_access_maintenance) !== 1
    || Number(actor.can_write_business_data) !== 1) {
    throw new DailyDataCorrectionError('仅超级管理员或 CEO 可修改日级原始业务数据', 'DAILY_DATA_FORBIDDEN', 403);
  }
  return {
    userId: String(actor.user_id),
    displayName: actor.display_name,
    passwordHash: actor.password_hash,
    roleKey: String(actor.role_key),
    isSuperAdmin: true,
  };
}

function assertRequestKey(value) {
  const text = String(value || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/.test(text)) {
    throw new DailyDataCorrectionError('幂等请求标识非法', 'DAILY_DATA_REQUEST_KEY_INVALID');
  }
  return text;
}

function assertReason(value) {
  const text = String(value || '').trim();
  if (text.length < 5 || text.length > 500) {
    throw new DailyDataCorrectionError('修改原因需为 5-500 个字符', 'DAILY_DATA_REASON_INVALID');
  }
  return text;
}

function assertCorrectionDate(value, now = Date.now()) {
  const text = String(value || '');
  if (!validDate(text) || text < MIN_BUSINESS_DATE) {
    throw new DailyDataCorrectionError('业务日期非法', 'DAILY_DATA_DATE_INVALID');
  }
  if (text > dailyDataDateBounds(now).today) {
    throw new DailyDataCorrectionError('不能修改北京时间今天之后的数据', 'DAILY_DATA_FUTURE_DATE');
  }
  return text;
}

function assertRecordUid(value, { required = true } = {}) {
  const text = String(value || '').trim();
  if (!text && !required) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    throw new DailyDataCorrectionError('记录标识非法', 'DAILY_DATA_RECORD_UID_INVALID');
  }
  return text.toLowerCase();
}

async function loadRecord(connection, config, recordUid, { lock = false } = {}) {
  const { joins, selects } = selectParts(config);
  const rows = await queryRows(connection,
    `SELECT ${selects.join(', ')}
       FROM ${config.table} t
       ${joins.join('\n')}
      WHERE t.record_uid = ? AND ${config.rowPredicate}
      LIMIT 1${lock ? ' FOR UPDATE OF t' : ''}`,
    [recordUid]);
  if (!rows[0]) return null;
  return {
    primaryKey: String(rows[0]._primary_key),
    recordUid: rows[0]._record_uid,
    values: rowValues(config, rows[0]),
  };
}

async function loadHead(connection, datasetKey, recordUid, { lock = false } = {}) {
  const rows = await queryRows(connection,
    `SELECT dataset_key, record_uid, authority_scope, CAST(version AS TEXT) AS version,
            is_deleted, current_hash, CAST(last_change_set_id AS TEXT) AS last_change_set_id,
            last_source, updated_at
       FROM business_daily_record_head
      WHERE dataset_key = ? AND record_uid = ?${lock ? ' FOR UPDATE' : ''}`,
    [datasetKey, recordUid]);
  return rows[0] || null;
}

async function ensureBaselineHead(connection, config, record, { lock = false } = {}) {
  const hash = canonicalDailyDataHash(config.key, record.values);
  let head = await loadHead(connection, config.key, record.recordUid, { lock });
  if (!head) {
    await connection.execute(
      `INSERT INTO business_daily_record_head
         (dataset_key, record_uid, authority_scope, version, is_deleted, current_hash, last_source, updated_at)
       VALUES (?, ?, ?, 1, 0, ?, 'baseline', CURRENT_TIMESTAMP(6))`,
      [config.key, record.recordUid, config.authorityScope, hash]);
    head = await loadHead(connection, config.key, record.recordUid, { lock });
  } else if (!head.current_hash && Number(head.is_deleted) === 0) {
    await connection.execute(
      `UPDATE business_daily_record_head SET current_hash = ?, updated_at = CURRENT_TIMESTAMP(6)
        WHERE dataset_key = ? AND record_uid = ? AND current_hash IS NULL`,
      [hash, config.key, record.recordUid]);
    head.current_hash = hash;
  }
  return head;
}

async function revenueAuthorityForYear(connection, year) {
  const rows = await queryRows(connection,
    `SELECT DISTINCT source_kind
       FROM v_revenue_gross_canonical
      WHERE stat_date >= ? AND stat_date < ?`,
    [`${year}-01-01`, `${Number(year) + 1}-01-01`]);
  const sources = new Set(rows.map((row) => String(row.source_kind || '')));
  if (sources.has('company_monthly')) return 'company_monthly';
  if (sources.has('order')) return 'order';
  return 'daily';
}

function revenueEditPolicy(datasetKey, authority, year) {
  if (authority === 'company_monthly') {
    return { editable: false, reason: `${year} 年回款由公司月度 Excel 权威维护` };
  }
  if (authority === 'order' && datasetKey !== 'revenue_order') {
    return { editable: false, reason: `${year} 年回款由订单明细权威维护` };
  }
  if (authority === 'daily' && datasetKey !== 'revenue_daily') {
    return { editable: false, reason: `${year} 年回款由回款日报权威维护，禁止新增订单切换年度口径` };
  }
  return { editable: true, reason: null };
}

async function effectiveRevenueMonthlyOverride(connection, values) {
  const date = values?.stat_date;
  if (!date) return false;
  const month = String(date).slice(0, 7);
  const overridden = await queryRows(connection,
    `SELECT 1
       FROM v_revenue_monthly_effective_override override_row
       JOIN v_department_closure closure
         ON closure.ancestor_id = override_row.department_id
      WHERE override_row.year_month = ?
        AND closure.descendant_id = COALESCE(
          (SELECT department_id FROM dim_department WHERE department_code = ? LIMIT 1),
          (SELECT department_id FROM dim_staff WHERE staff_code = ? LIMIT 1)
        )
      LIMIT 1`,
    [month, values.department_code ?? null, values.staff_code ?? null]);
  return overridden.length > 0;
}

async function assertRevenueAuthority(connection, config, values) {
  if (!['revenue_daily', 'revenue_order'].includes(config.key)) return null;
  const date = values[config.dateColumn];
  if (!date) return null;
  const year = date.slice(0, 4);
  const authority = await revenueAuthorityForYear(connection, year);
  const policy = revenueEditPolicy(config.key, authority, year);
  if (!policy.editable) {
    throw new DailyDataCorrectionError(policy.reason, 'DAILY_DATA_REVENUE_NOT_AUTHORITATIVE', 409, { authority, year });
  }
  if (config.key === 'revenue_daily' && authority === 'daily') {
    const month = String(date).slice(0, 7);
    if (await effectiveRevenueMonthlyOverride(connection, values)) {
      throw new DailyDataCorrectionError(
        `${month} 的该组织回款由月度组织覆盖入口维护，日报保存不会进入看板，已阻止修改`,
        'DAILY_DATA_REVENUE_MONTHLY_OVERRIDE',
        409,
        { authority: 'monthly_override', year, month },
      );
    }
  }
  return { authority, year };
}

async function assertRevenueAuthorityForItem(connection, config, before, after) {
  let result = null;
  const checked = new Set();
  for (const values of [before, after]) {
    if (!values) continue;
    const identity = `${values[config.dateColumn] || ''}:${values.department_code || ''}:${values.staff_code || ''}`;
    if (checked.has(identity)) continue;
    checked.add(identity);
    result = await assertRevenueAuthority(connection, config, values);
  }
  return result;
}

function countedOrderYear(values, now) {
  const date = values?.stat_date;
  const today = chinaToday(now);
  return date && date < today ? String(date).slice(0, 4) : null;
}

async function assertRevenueOrderAuthorityStable(connection, items, now, { allowDailyRestore = false } = {}) {
  const deltas = new Map();
  for (const item of items) {
    if (item.dataset !== 'revenue_order' && item.dataset_key !== 'revenue_order') continue;
    const beforeYear = countedOrderYear(item.before, now);
    const afterYear = countedOrderYear(item.after, now);
    if (beforeYear) deltas.set(beforeYear, (deltas.get(beforeYear) || 0) - 1);
    if (afterYear) deltas.set(afterYear, (deltas.get(afterYear) || 0) + 1);
  }
  for (const [year, delta] of deltas) {
    if (!delta) continue;
    const authority = await revenueAuthorityForYear(connection, year);
    const today = chinaToday(now);
    const yearEnd = `${Number(year) + 1}-01-01`;
    const endExclusive = yearEnd < today ? yearEnd : today;
    const rows = await queryRows(connection,
      `SELECT COUNT(*) AS row_count
         FROM fact_revenue_order
        WHERE stat_date >= ? AND stat_date < ?`,
      [`${year}-01-01`, endExclusive]);
    const currentCount = Number(rows[0]?.row_count || 0);
    const projectedCount = currentCount + delta;
    if (authority === 'order' && projectedCount <= 0) {
      throw new DailyDataCorrectionError(
        `此操作会移除 ${year} 年最后一条有效回款订单，使整年统计切回回款日报；请通过权威 Excel 调整来源`,
        'DAILY_DATA_REVENUE_AUTHORITY_SWITCH_FORBIDDEN',
        409,
        { year, authority, currentCount, projectedCount },
      );
    }
    if (authority === 'daily' && projectedCount > 0 && !allowDailyRestore) {
      throw new DailyDataCorrectionError(
        `${year} 年当前由回款日报维护，禁止通过网页订单切换整年统计来源`,
        'DAILY_DATA_REVENUE_AUTHORITY_SWITCH_FORBIDDEN',
        409,
        { year, authority, currentCount, projectedCount },
      );
    }
  }
}

async function assertRevenueOrderBusinessKeys(connection, items) {
  const seen = new Set();
  for (const item of items) {
    if (item.dataset !== 'revenue_order' && item.dataset_key !== 'revenue_order') continue;
    if (!item.after) continue;
    const orderNo = String(item.after.order_no || '').normalize('NFKC').trim();
    const normalized = orderNo.toLocaleLowerCase('en-US');
    if (seen.has(normalized)) {
      throw new DailyDataCorrectionError('同一批次存在重复订单号', 'DAILY_DATA_NATURAL_KEY_CONFLICT', 409, { orderNo });
    }
    seen.add(normalized);
    const rows = await queryRows(connection,
      `SELECT record_uid FROM fact_revenue_order
        WHERE order_no = ? AND record_uid <> ? LIMIT 1`,
      [orderNo, item.recordUid || item.record_uid]);
    if (rows.length) {
      throw new DailyDataCorrectionError(`订单号已存在：${orderNo}`, 'DAILY_DATA_NATURAL_KEY_CONFLICT', 409, { orderNo });
    }
  }
}

async function resolveDatabaseValues(connection, config, values, { allowDisabled = false, previousValues = null } = {}) {
  const result = {};
  for (const spec of config.fields) {
    const databaseColumn = spec.databaseColumn || spec.relation?.idColumn || spec.key;
    const value = values[spec.key];
    if (!spec.relation) {
      result[databaseColumn] = spec.type === 'boolean' && value != null ? Number(value) : value;
      continue;
    }
    if (value == null) {
      result[databaseColumn] = null;
      continue;
    }
    const clauses = [`${spec.relation.keyColumn} = ?`];
    const unchangedHistoricalReference = previousValues
      && String(previousValues[spec.key] ?? '') === String(value ?? '');
    if (!allowDisabled && !unchangedHistoricalReference && spec.relation.enabledColumn) {
      clauses.push(`${spec.relation.enabledColumn} = 1`);
    }
    const rows = await queryRows(connection,
      `SELECT ${spec.relation.idColumn} AS id FROM ${spec.relation.table}
        WHERE ${clauses.join(' AND ')} LIMIT 2`, [value]);
    if (rows.length !== 1) {
      throw new DailyDataCorrectionError(`${spec.label}不存在、已停用或不唯一：${value}`, 'DAILY_DATA_REFERENCE_INVALID', 409);
    }
    result[databaseColumn] = rows[0].id;
  }
  return result;
}

function assertEditablePatch(config, before, patch) {
  for (const spec of config.fields) {
    if (!Object.hasOwn(patch, spec.key)) continue;
    if (spec.public === false) {
      throw new DailyDataCorrectionError(`${spec.label}为服务端来源字段，不能通过网页读取或修改`, 'DAILY_DATA_FIELD_NOT_ALLOWED');
    }
    if (spec.editable === false && patch[spec.key] !== before?.[spec.key]) {
      throw new DailyDataCorrectionError(`${spec.label}为来源字段，不能在网页修改`, 'DAILY_DATA_FIELD_NOT_ALLOWED');
    }
    if (spec.immutable && before && patch[spec.key] !== before[spec.key]) {
      throw new DailyDataCorrectionError(`${spec.label}是稳定业务键，不能修改`, 'DAILY_DATA_FIELD_IMMUTABLE');
    }
  }
}

function changedFields(config, before, after) {
  return config.fields
    .filter((spec) => spec.public !== false)
    .filter((spec) => JSON.stringify(before?.[spec.key] ?? null) !== JSON.stringify(after?.[spec.key] ?? null))
    .map((spec) => ({ field: spec.key, label: spec.label, before: before?.[spec.key] ?? null, after: after?.[spec.key] ?? null }));
}

function requestResult(row) {
  const result = parseJson(row.result_json) || {};
  return {
    requestId: row.request_id,
    requestKey: row.request_key,
    dataset: row.dataset_key,
    operation: row.operation,
    recordUid: row.record_uid,
    expectedVersion: row.expected_version == null ? null : String(row.expected_version),
    status: row.status,
    expiresAt: row.expires_at,
    changeSetId: row.change_set_id == null ? null : String(row.change_set_id),
    ...result,
  };
}

async function findRequestByKey(connection, actorUserId, requestKey) {
  const rows = await queryRows(connection,
    `SELECT request_id, request_key, actor_user_id, dataset_key, operation, record_uid,
            CAST(expected_version AS TEXT) AS expected_version, status, expires_at,
            CAST(change_set_id AS TEXT) AS change_set_id, result_json
       FROM business_daily_change_request
      WHERE actor_user_id = ? AND request_key = ? LIMIT 1`,
    [actorUserId, requestKey]);
  return rows[0] || null;
}

async function prepareCorrectionItem(connection, rawChange, now) {
  const config = datasetConfig(rawChange.dataset);
  const normalizedOperation = String(rawChange.operation || '');
  if (!['insert', 'update', 'delete'].includes(normalizedOperation)) {
    throw new DailyDataCorrectionError('修正操作必须是 insert/update/delete', 'DAILY_DATA_OPERATION_INVALID');
  }
  const recordUid = normalizedOperation === 'insert'
    ? assertRecordUid(rawChange.recordUid, { required: false }) || randomUUID()
    : assertRecordUid(rawChange.recordUid);
  const version = normalizedOperation === 'insert' ? null : normalizeExpectedVersion(rawChange.expectedVersion);
  const beforeRecord = normalizedOperation === 'insert' ? null : await loadRecord(connection, config, recordUid);
  if (normalizedOperation !== 'insert' && !beforeRecord) {
    throw new DailyDataCorrectionError('记录不存在或属于受保护来源', 'DAILY_DATA_RECORD_NOT_FOUND', 404);
  }
  if (normalizedOperation === 'insert' && await loadRecord(connection, config, recordUid)) {
    throw new DailyDataCorrectionError('记录标识已存在', 'DAILY_DATA_RECORD_EXISTS', 409);
  }
  const before = beforeRecord?.values || null;
  const patch = rawChange.values && typeof rawChange.values === 'object' ? rawChange.values : {};
  assertEditablePatch(config, before, patch);
  let input = normalizedOperation === 'update' ? { ...before, ...patch } : { ...patch };
  if (normalizedOperation === 'insert' && config.key === 'revenue_order') {
    input = { source_workbook: 'web-correction', source_sheet: '网页修正', ...input };
  }
  const after = normalizedOperation === 'delete' ? null : normalizeDailyDataValues(config.key, input, { now });
  const authority = await assertRevenueAuthorityForItem(connection, config, before, after);
  if (after) {
    await resolveDatabaseValues(connection, config, after, { previousValues: before });
  }
  const beforeHash = before ? canonicalDailyDataHash(config.key, before) : null;
  const afterHash = after ? canonicalDailyDataHash(config.key, after) : null;
  const diff = changedFields(config, before, after);
  if (normalizedOperation === 'update' && !diff.length) {
    throw new DailyDataCorrectionError('修改前后没有差异', 'DAILY_DATA_NO_CHANGES', 409);
  }
  return {
    dataset: config.key,
    operation: normalizedOperation,
    recordUid,
    expectedVersion: version,
    before,
    after,
    beforeHash,
    afterHash,
    authority,
    recordDate: after?.[config.dateColumn] || before?.[config.dateColumn] || null,
    diff,
  };
}

export async function previewDailyDataCorrection({
  actorUserId, requestKey = null, date, reason, changes,
  dataset: legacyDataset, operation: legacyOperation, recordUid: legacyRecordUid,
  expectedVersion: legacyExpectedVersion, values: legacyValues = {},
  now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const legacyMode = !Array.isArray(changes);
  const incoming = legacyMode ? [{
    dataset: legacyDataset,
    operation: legacyOperation,
    recordUid: legacyRecordUid,
    expectedVersion: legacyExpectedVersion,
    values: legacyValues,
  }] : changes;
  if (!incoming.length || incoming.length > 200) {
    throw new DailyDataCorrectionError('一次修正必须包含 1-200 条变更', 'DAILY_DATA_BATCH_SIZE_INVALID');
  }
  const normalizedRequestKey = requestKey == null || requestKey === '' ? null : assertRequestKey(requestKey);
  const normalizedReason = reason == null && legacyMode
    ? '日级数据修正（兼容调用）'
    : assertReason(reason);
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  return withConnection(connectionFactory, async (connection) => {
    await requireCorrectionActor(connection, actorUserId);
    const prior = normalizedRequestKey
      ? await findRequestByKey(connection, actorUserId, normalizedRequestKey)
      : null;
    if (prior) return requestResult(prior);
    const items = [];
    const identities = new Set();
    for (const change of incoming) {
      const item = await prepareCorrectionItem(connection, change, now);
      const identity = `${item.dataset}:${item.recordUid}`;
      if (identities.has(identity)) throw new DailyDataCorrectionError('同一批次不能重复修改同一条记录', 'DAILY_DATA_BATCH_DUPLICATE_RECORD');
      identities.add(identity);
      items.push(item);
    }
    items.sort((left, right) => `${left.dataset}:${left.recordUid}`.localeCompare(`${right.dataset}:${right.recordUid}`));
    const correctionDate = assertCorrectionDate(date || (legacyMode ? items[0]?.recordDate : ''), now);
    const mismatched = items.find((item) => item.recordDate !== correctionDate);
    if (mismatched) {
      throw new DailyDataCorrectionError('同一批次只能修改所选业务日期的数据', 'DAILY_DATA_BATCH_DATE_MISMATCH', 409, {
        date: correctionDate, dataset: mismatched.dataset, recordDate: mismatched.recordDate,
      });
    }
    await assertRevenueOrderBusinessKeys(connection, items);
    await assertRevenueOrderAuthorityStable(connection, items, now);
    const generations = {};
    for (const key of [...new Set(items.map((item) => item.dataset))]) {
      const config = datasetConfig(key);
      generations[key] = await datasetGeneration(connection, key, config.authorityScope);
    }
    const previewId = randomUUID();
    const expiresAt = new Date(timestamp + PREVIEW_TTL_MS);
    const hasDelete = items.some((item) => item.operation === 'delete');
    const previewChanges = items.map((item) => ({
      dataset: item.dataset,
      action: item.operation,
      operation: item.operation,
      rowId: item.recordUid,
      recordUid: item.recordUid,
      expectedVersion: item.expectedVersion,
      businessDate: item.recordDate,
      recordDate: item.recordDate,
      diff: item.diff,
      fields: item.diff,
      warnings: item.authority ? [item.authority] : [],
    }));
    const amountImpact = summarizeDailyDataAmountImpact(items);
    const preview = {
      previewId,
      requestId: previewId,
      requestKey: normalizedRequestKey,
      date: correctionDate,
      reason: normalizedReason,
      generations,
      changes: previewChanges,
      diffs: previewChanges,
      changeCount: items.length,
      summary: {
        total: items.length,
        inserts: items.filter((item) => item.operation === 'insert').length,
        updates: items.filter((item) => item.operation === 'update').length,
        deletes: items.filter((item) => item.operation === 'delete').length,
        ...amountImpact,
      },
      requiresPassword: hasDelete,
      requiresDeleteConfirmation: hasDelete,
      ...(hasDelete ? { confirmation: `删除${correctionDate}日数据` } : {}),
      expiresAt: expiresAt.toISOString(),
      status: 'previewed',
    };
    const payload = {
      version: 2, date: correctionDate, reason: normalizedReason, hasDelete, items, generations,
    };
    try {
      await connection.execute(
        `INSERT INTO business_daily_change_request
           (request_id, request_key, actor_user_id, dataset_key, operation, record_uid,
            expected_version, payload_json, state_hash, status, result_json, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'previewed', ?, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [previewId, normalizedRequestKey, actorUserId,
          items.length === 1 ? items[0].dataset : null, 'batch', null,
          null, JSON.stringify(payload), createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex'),
          JSON.stringify(preview), expiresAt]);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = normalizedRequestKey
        ? await findRequestByKey(connection, actorUserId, normalizedRequestKey)
        : null;
      if (raced) return requestResult(raced);
      throw error;
    }
    return preview;
  });
}

async function loadRequestForUpdate(connection, requestId, actorUserId) {
  const rows = await queryRows(connection,
    `SELECT request_id, request_key, actor_user_id, dataset_key, operation, record_uid,
            CAST(expected_version AS TEXT) AS expected_version, payload_json, state_hash,
            status, expires_at, CAST(change_set_id AS TEXT) AS change_set_id, result_json
       FROM business_daily_change_request
      WHERE request_id = ? AND actor_user_id = ? LIMIT 1 FOR UPDATE`,
    [requestId, actorUserId]);
  if (!rows[0]) throw new DailyDataCorrectionError('修正预览不存在或不属于当前账号', 'DAILY_DATA_REQUEST_NOT_FOUND', 404);
  return rows[0];
}

async function insertChangeSet(connection, {
  requestId, requestKey, actorUserId, kind, reason, originChangeSetId = null, rowCount = 1, now,
}) {
  const undoExpiresAt = new Date((now instanceof Date ? now.getTime() : Number(now)) + UNDO_TTL_MS);
  const [result] = await connection.execute(
    `INSERT INTO business_daily_change_set
       (request_id, request_key, actor_user_id, kind, reason, origin_change_set_id, row_count,
        created_at, undo_expires_at, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(6), ?, '{}'::jsonb)`,
    [requestId, requestKey, actorUserId, kind, reason, originChangeSetId, rowCount, undoExpiresAt]);
  const id = result?.insertId;
  if (!id) throw new DailyDataCorrectionError('无法创建变更日志', 'DAILY_DATA_CHANGESET_ID_MISSING', 500);
  return String(id);
}

async function insertChangeItem(connection, {
  changeSetId, config, recordUid, action, before, after,
  beforeVersion, afterVersion, beforeHash, afterHash,
}) {
  const recordDate = after?.[config.dateColumn] || before?.[config.dateColumn] || null;
  await connection.execute(
    `INSERT INTO business_daily_change_item
       (change_set_id, dataset_key, record_uid, action, record_date,
        before_version, after_version, before_hash, after_hash, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [changeSetId, config.key, recordUid, action, recordDate,
      beforeVersion, afterVersion, beforeHash, afterHash,
      before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)]);
}

async function insertFact(connection, config, recordUid, values, options = {}) {
  const database = await resolveDatabaseValues(connection, config, values, options);
  const columns = ['record_uid', ...Object.keys(database)];
  const params = [recordUid, ...Object.values(database)];
  await connection.execute(
    `INSERT INTO ${config.table} (${columns.join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`, params);
}

async function updateFact(connection, config, recordUid, values, options = {}) {
  const database = await resolveDatabaseValues(connection, config, values, options);
  const assignments = Object.keys(database).map((column) => `${column} = ?`).join(', ');
  const [result] = await connection.execute(
    `UPDATE ${config.table} t SET ${assignments}
      WHERE t.record_uid = ? AND ${config.rowPredicate}`,
    [...Object.values(database), recordUid]);
  if (Number(result?.affectedRows || 0) !== 1) {
    throw new DailyDataCorrectionError('记录已不存在或来源受保护', 'DAILY_DATA_RECORD_NOT_FOUND', 409);
  }
}

async function deleteFact(connection, config, recordUid) {
  const [result] = await connection.execute(
    `DELETE FROM ${config.table} t WHERE t.record_uid = ? AND ${config.rowPredicate}`,
    [recordUid]);
  if (Number(result?.affectedRows || 0) !== 1) {
    throw new DailyDataCorrectionError('记录已不存在或来源受保护', 'DAILY_DATA_RECORD_NOT_FOUND', 409);
  }
}

async function advanceGeneration(connection, config, changeSetId) {
  await connection.execute(
    `INSERT INTO business_daily_dataset_state
       (dataset_key, authority_scope, generation, last_change_set_id, updated_at)
     VALUES (?, ?, 1, ?, CURRENT_TIMESTAMP(6))
     ON CONFLICT (dataset_key, authority_scope) DO UPDATE SET generation = business_daily_dataset_state.generation + 1,
       last_change_set_id = EXCLUDED.last_change_set_id, updated_at = CURRENT_TIMESTAMP(6)`,
    [config.key, config.authorityScope, changeSetId]);
  return datasetGeneration(connection, config.key, config.authorityScope);
}

async function recordCorrectionAudit(connection, { actorUserId, actionType, targetId, metadata }) {
  const [result] = await connection.execute(
    `INSERT INTO admin_audit_log
       (actor_user_id, action_type, status, target_type, target_id, metadata_json)
     VALUES (?, ?, 'success', 'daily_data_correction', ?, ?)`,
    [actorUserId, actionType, targetId, JSON.stringify(metadata)]);
  return result?.insertId ? String(result.insertId) : null;
}

async function releaseLockSafely(connection) {
  try { await releaseBusinessWriteLock(connection); } catch { /* connection close releases advisory lock */ }
}

async function rollbackSafely(connection) {
  try { await connection.rollback(); } catch { /* original error wins */ }
}

export async function executeDailyDataCorrection({
  actorUserId, previewId, requestId = previewId, requestKey, password, confirmation,
  now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(requestId || ''))) {
    throw new DailyDataCorrectionError('修正预览标识非法', 'DAILY_DATA_REQUEST_ID_INVALID');
  }
  const connection = await connectionFactory();
  let locked = false;
  let transaction = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await connection.beginTransaction();
    transaction = true;
    const actor = await requireCorrectionActor(connection, actorUserId, { lock: true });
    const request = await loadRequestForUpdate(connection, requestId, actorUserId);
    const normalizedRequestKey = requestKey == null || requestKey === ''
      ? (request.request_key ? assertRequestKey(request.request_key) : null)
      : assertRequestKey(requestKey);
    if (request.status === 'committed') {
      if (normalizedRequestKey && request.request_key !== normalizedRequestKey) {
        throw new DailyDataCorrectionError('幂等请求标识与已执行请求不一致', 'DAILY_DATA_REQUEST_KEY_MISMATCH', 409);
      }
      const prior = requestResult(request);
      await connection.commit(); transaction = false;
      return { ...prior, ok: true, alreadyApplied: true };
    }
    if (request.status !== 'previewed') throw new DailyDataCorrectionError('修正请求状态不可执行', 'DAILY_DATA_REQUEST_STATE_INVALID', 409);
    if (Date.parse(request.expires_at) <= (now instanceof Date ? now.getTime() : Number(now))) {
      throw new DailyDataCorrectionError('修正预览已过期，请重新预览', 'DAILY_DATA_PREVIEW_EXPIRED', 409);
    }
    const payload = parseJson(request.payload_json);
    if (payload?.version !== 2 || !Array.isArray(payload.items) || !payload.items.length) {
      throw new DailyDataCorrectionError('修正预览内容损坏', 'DAILY_DATA_REQUEST_CORRUPT', 500);
    }
    const payloadHash = createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex');
    if (!request.state_hash || payloadHash !== request.state_hash) {
      throw new DailyDataCorrectionError('修正预览校验失败，已阻止执行', 'DAILY_DATA_REQUEST_TAMPERED', 409);
    }
    if (!normalizedRequestKey) {
      throw new DailyDataCorrectionError('执行修正必须提供幂等请求标识', 'DAILY_DATA_REQUEST_KEY_REQUIRED');
    }
    if (request.request_key && request.request_key !== normalizedRequestKey) {
      throw new DailyDataCorrectionError('该预览已绑定其他幂等请求标识', 'DAILY_DATA_REQUEST_KEY_MISMATCH', 409);
    }
    const keyOwner = await findRequestByKey(connection, actorUserId, normalizedRequestKey);
    if (keyOwner && keyOwner.request_id !== request.request_id) {
      throw new DailyDataCorrectionError('幂等请求标识已被其他操作使用', 'DAILY_DATA_REQUEST_KEY_REUSED', 409);
    }
    if (!request.request_key) {
      await connection.execute(
        `UPDATE business_daily_change_request
            SET request_key = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE request_id = ? AND request_key IS NULL`,
        [normalizedRequestKey, request.request_id],
      );
      request.request_key = normalizedRequestKey;
    }
    if (payload.hasDelete) {
      const requiredConfirmation = `删除${payload.date}日数据`;
      if (confirmation !== requiredConfirmation) {
        throw new DailyDataCorrectionError(`请完整输入“${requiredConfirmation}”`, 'DAILY_DATA_DELETE_CONFIRMATION_INVALID', 409);
      }
      if (!password || !(await verifyPassword(password, actor.passwordHash))) {
        throw new DailyDataCorrectionError('当前密码错误', 'DAILY_DATA_PASSWORD_INVALID', 403);
      }
    }
    const items = payload.items.map((item) => {
      const config = datasetConfig(item.dataset);
      return {
        ...item,
        before: item.before ? normalizeDailyDataValues(config.key, item.before, { now }) : null,
        after: item.after ? normalizeDailyDataValues(config.key, item.after, { now }) : null,
      };
    }).sort((left, right) => `${left.dataset}:${left.recordUid}`.localeCompare(`${right.dataset}:${right.recordUid}`));
    for (const key of [...new Set(items.map((item) => item.dataset))]) {
      const config = datasetConfig(key);
      const generation = await datasetGeneration(connection, key, config.authorityScope);
      if (String(generation) !== String(payload.generations?.[key] ?? '0')) {
        throw new DailyDataCorrectionError('预览后数据集已变化，请重新预览', 'DAILY_DATA_PREVIEW_STALE', 409, { dataset: key });
      }
    }
    const prepared = [];
    for (const item of items) {
      const config = datasetConfig(item.dataset);
      let head = await loadHead(connection, config.key, item.recordUid, { lock: true });
      const current = item.operation === 'insert' ? null : await loadRecord(connection, config, item.recordUid, { lock: true });
      if (current && (!head || !head.current_hash)) head = await ensureBaselineHead(connection, config, current, { lock: true });
      if (item.operation === 'insert') {
        if (head || current) {
          throw new DailyDataCorrectionError('预览后记录已存在，请重新预览', 'DAILY_DATA_PREVIEW_STALE', 409);
        }
      } else if (!current || !head || Number(head.is_deleted) === 1
        || String(head.version) !== String(item.expectedVersion)
        || head.current_hash !== item.beforeHash
        || canonicalDailyDataHash(config.key, current.values) !== item.beforeHash) {
        throw new DailyDataCorrectionError('记录已被其他操作修改，请刷新后重试', 'DAILY_DATA_VERSION_CONFLICT', 412,
          { dataset: config.key, recordUid: item.recordUid });
      }
      await assertRevenueAuthorityForItem(connection, config, item.before, item.after);
      if (item.after) {
        await resolveDatabaseValues(connection, config, item.after, { previousValues: item.before });
      }
      prepared.push({
        ...item,
        config,
        beforeVersion: head ? String(head.version) : null,
        afterVersion: head ? (BigInt(head.version) + 1n).toString() : '1',
      });
    }
    await assertRevenueOrderBusinessKeys(connection, prepared);
    await assertRevenueOrderAuthorityStable(connection, prepared, now);
    const kind = prepared.length === 1 ? `manual_${prepared[0].operation}` : 'manual_batch';
    const changeSetId = await insertChangeSet(connection, {
      requestId: request.request_id, requestKey: normalizedRequestKey, actorUserId, kind,
      reason: payload.reason, rowCount: prepared.length, now,
    });
    const applied = [];
    for (const item of prepared) {
      try {
        if (item.operation === 'insert') await insertFact(connection, item.config, item.recordUid, item.after);
        else if (item.operation === 'update') {
          await updateFact(connection, item.config, item.recordUid, item.after, { previousValues: item.before });
        } else await deleteFact(connection, item.config, item.recordUid);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DailyDataCorrectionError(
            '业务键已被其他记录占用，请刷新后重试',
            'DAILY_DATA_NATURAL_KEY_CONFLICT',
            409,
            { dataset: item.config.key },
          );
        }
        throw error;
      }
      await connection.execute(
        `INSERT INTO business_daily_record_head
           (dataset_key, record_uid, authority_scope, version, is_deleted, current_hash,
            last_change_set_id, last_source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', CURRENT_TIMESTAMP(6))
         ON CONFLICT (dataset_key, record_uid) DO UPDATE SET version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
           current_hash = EXCLUDED.current_hash, last_change_set_id = EXCLUDED.last_change_set_id,
           last_source = 'manual', updated_at = CURRENT_TIMESTAMP(6)`,
        [item.config.key, item.recordUid, item.config.authorityScope, item.afterVersion,
          item.operation === 'delete' ? 1 : 0, item.afterHash, changeSetId]);
      await insertChangeItem(connection, {
        changeSetId, config: item.config, recordUid: item.recordUid, action: item.operation,
        before: item.before, after: item.after,
        beforeVersion: item.beforeVersion, afterVersion: item.afterVersion,
        beforeHash: item.beforeHash, afterHash: item.afterHash,
      });
      applied.push({
        dataset: item.config.key, operation: item.operation, recordUid: item.recordUid,
        rowId: item.recordUid, version: item.afterVersion, etag: `"${item.afterVersion}"`,
      });
    }
    const generations = {};
    for (const key of [...new Set(prepared.map((item) => item.config.key))]) {
      generations[key] = await advanceGeneration(connection, datasetConfig(key), changeSetId);
    }
    const result = {
      ok: true,
      previewId: request.request_id,
      requestId: request.request_id,
      requestKey: normalizedRequestKey,
      changeSetId,
      changeCount: applied.length,
      changes: applied,
      generations,
      undoExpiresAt: new Date((now instanceof Date ? now.getTime() : Number(now)) + UNDO_TTL_MS).toISOString(),
    };
    if (applied.length === 1) Object.assign(result, applied[0], { generation: generations[applied[0].dataset] });
    const auditId = await recordCorrectionAudit(connection, {
      actorUserId, actionType: 'daily_data_correction', targetId: changeSetId,
      metadata: {
        requestId: request.request_id, requestKey: normalizedRequestKey, date: payload.date,
        changeCount: applied.length, datasets: Object.keys(generations), generations,
      },
    });
    result.auditId = auditId;
    await connection.execute(
      `UPDATE business_daily_change_request
          SET status = 'committed', change_set_id = ?, payload_json = NULL,
              result_json = ?, updated_at = CURRENT_TIMESTAMP(6)
        WHERE request_id = ?`,
      [changeSetId, JSON.stringify(result), request.request_id]);
    await connection.commit(); transaction = false;
    return result;
  } catch (error) {
    if (transaction) await rollbackSafely(connection);
    throw error;
  } finally {
    if (locked) await releaseLockSafely(connection);
    await connection.end();
  }
}

export async function getDailyDataCorrectionRequest({
  actorUserId, requestId, connectionFactory = createDbConnection,
} = {}) {
  return withConnection(connectionFactory, async (connection) => {
    await requireCorrectionActor(connection, actorUserId);
    const rows = await queryRows(connection,
      `SELECT request_id, request_key, actor_user_id, dataset_key, operation, record_uid,
              CAST(expected_version AS TEXT) AS expected_version, status, expires_at,
              CAST(change_set_id AS TEXT) AS change_set_id, result_json
         FROM business_daily_change_request
        WHERE request_id = ? AND actor_user_id = ? LIMIT 1`,
      [requestId, actorUserId]);
    if (!rows[0]) throw new DailyDataCorrectionError('修正请求不存在', 'DAILY_DATA_REQUEST_NOT_FOUND', 404);
    return requestResult(rows[0]);
  });
}

export async function getDailyDataCorrectionByRequestKey({
  actorUserId, requestKey, connectionFactory = createDbConnection,
} = {}) {
  const normalizedRequestKey = assertRequestKey(requestKey);
  return withConnection(connectionFactory, async (connection) => {
    await requireCorrectionActor(connection, actorUserId);
    const row = await findRequestByKey(connection, actorUserId, normalizedRequestKey);
    return row ? { found: true, ...requestResult(row) } : { found: false, requestKey: normalizedRequestKey };
  });
}

function assertChangeSetId(value) {
  const text = String(value || '');
  if (!/^[1-9]\d*$/.test(text)) {
    throw new DailyDataCorrectionError('变更批次标识非法', 'DAILY_DATA_CHANGESET_ID_INVALID');
  }
  return text;
}

function toIso(value) {
  if (value == null || value === '') return null;
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : String(value);
}

async function loadChangeSet(connection, changeSetId, { lock = false } = {}) {
  const rows = await queryRows(connection,
    `SELECT CAST(cs.change_set_id AS TEXT) AS change_set_id, cs.request_id, cs.request_key,
            CAST(cs.actor_user_id AS TEXT) AS actor_user_id, cs.kind, cs.reason,
            CAST(cs.origin_change_set_id AS TEXT) AS origin_change_set_id,
            cs.row_count, cs.created_at, cs.undo_expires_at,
            CAST(cs.reverted_by_change_set_id AS TEXT) AS reverted_by_change_set_id,
            cs.reverted_at, cs.superseded_at, cs.superseded_source, cs.payload_purged_at,
            u.display_name AS actor_name
       FROM business_daily_change_set cs
       LEFT JOIN dim_user u ON u.user_id = cs.actor_user_id
      WHERE cs.change_set_id = ?${lock ? ' FOR UPDATE OF cs' : ''}`,
    [changeSetId]);
  if (!rows[0]) return null;
  const itemRows = await queryRows(connection,
      `SELECT CAST(item_id AS TEXT) AS item_id, dataset_key, record_uid, action, record_date,
            CAST(before_version AS TEXT) AS before_version,
            CAST(after_version AS TEXT) AS after_version,
            before_hash, after_hash, before_json, after_json,
            superseded_at, superseded_source
       FROM business_daily_change_item
      WHERE change_set_id = ?
      ORDER BY dataset_key, record_uid${lock ? ' FOR UPDATE' : ''}`,
    [changeSetId]);
  return {
    ...rows[0],
    change_set_id: String(rows[0].change_set_id),
    actor_user_id: String(rows[0].actor_user_id),
    items: itemRows.map((item) => ({
      ...item,
      before_version: item.before_version == null ? null : String(item.before_version),
      after_version: item.after_version == null ? null : String(item.after_version),
      before: parseJson(item.before_json),
      after: parseJson(item.after_json),
    })),
  };
}

function inverseAction(action) {
  if (action === 'insert') return 'delete';
  if (action === 'delete') return 'insert';
  if (action === 'update') return 'update';
  throw new DailyDataCorrectionError('变更日志操作类型非法', 'DAILY_DATA_CHANGESET_CORRUPT', 500);
}

function undoHeadDigest(changeSetId, heads) {
  return createHash('sha256').update(JSON.stringify(canonicalize({
    changeSetId,
    heads: heads.map((entry) => ({
      dataset: entry.item.dataset_key,
      recordUid: entry.item.record_uid,
      version: String(entry.head.version),
      hash: entry.head.current_hash,
      deleted: Number(entry.head.is_deleted),
      lastChangeSetId: entry.head.last_change_set_id == null ? null : String(entry.head.last_change_set_id),
    })),
  }))).digest('hex');
}

async function validateUndoTarget(connection, target, actor, { now = Date.now(), lock = false } = {}) {
  if (!target || !['manual_insert', 'manual_update', 'manual_delete', 'manual_batch'].includes(target.kind)) {
    throw new DailyDataCorrectionError('该记录不是可撤销的网页修正', 'DAILY_DATA_UNDO_NOT_ALLOWED', 409);
  }
  if (target.actor_user_id !== actor.userId && !actor.isSuperAdmin) {
    throw new DailyDataCorrectionError('只能撤销自己的修正', 'DAILY_DATA_UNDO_FORBIDDEN', 403);
  }
  if (target.superseded_at || target.items.some((item) => item.superseded_at)) {
    throw new DailyDataCorrectionError('该修正已被 Excel 或专项导入覆盖，不能撤销', 'DAILY_DATA_UNDO_SUPERSEDED', 409);
  }
  if (target.reverted_by_change_set_id) {
    throw new DailyDataCorrectionError('该修正已撤销', 'DAILY_DATA_ALREADY_UNDONE', 409);
  }
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  if (!target.undo_expires_at || Date.parse(String(target.undo_expires_at)) <= timestamp) {
    throw new DailyDataCorrectionError('该修正已超过 30 天撤销期', 'DAILY_DATA_UNDO_EXPIRED', 409);
  }
  if (target.payload_purged_at || !target.items.length
    || target.items.some((item) => item.before_json == null && item.after_json == null)) {
    throw new DailyDataCorrectionError('撤销所需的变更日志已不可用', 'DAILY_DATA_UNDO_PAYLOAD_UNAVAILABLE', 409);
  }
  const heads = [];
  for (const item of target.items) {
    const config = datasetConfig(item.dataset_key);
    if (item.before) normalizeDailyDataValues(config.key, item.before, { now });
    if (item.after) normalizeDailyDataValues(config.key, item.after, { now });
    if (config.key === 'revenue_daily') {
      const years = [...new Set([item.before?.stat_date, item.after?.stat_date]
        .map((date) => String(date || '').slice(0, 4)).filter((year) => /^\d{4}$/.test(year)))];
      for (const year of years) {
        if (await revenueAuthorityForYear(connection, year) === 'company_monthly') {
          throw new DailyDataCorrectionError(
            `${year} 年回款已由公司月度 Excel 覆盖，不能撤销网页日报`,
            'DAILY_DATA_UNDO_SUPERSEDED',
            409,
          );
        }
      }
    } else if (config.key === 'revenue_order' && item.action === 'delete' && item.before && !item.after) {
      const year = String(item.before.stat_date || '').slice(0, 4);
      const authority = await revenueAuthorityForYear(connection, year);
      if (authority === 'company_monthly') {
        throw new DailyDataCorrectionError(
          `${year} 年回款已由公司月度 Excel 覆盖，不能撤销网页订单`,
          'DAILY_DATA_UNDO_SUPERSEDED',
          409,
        );
      }
    } else {
      await assertRevenueAuthorityForItem(connection, config, item.after, item.before);
    }
    const head = await loadHead(connection, config.key, item.record_uid, { lock });
    const current = await loadRecord(connection, config, item.record_uid, { lock });
    const shouldBeDeleted = item.after == null;
    if (!head
      || String(head.last_change_set_id || '') !== target.change_set_id
      || String(head.version) !== String(item.after_version)
      || Number(head.is_deleted) !== Number(shouldBeDeleted)
      || (head.current_hash || null) !== (item.after_hash || null)
      || (shouldBeDeleted ? current !== null : !current)
      || (!shouldBeDeleted && canonicalDailyDataHash(config.key, current.values) !== item.after_hash)) {
      throw new DailyDataCorrectionError('该批次之后记录已再次变化，不能整批撤销', 'DAILY_DATA_UNDO_STALE', 409, {
        dataset: config.key, recordUid: item.record_uid,
      });
    }
    heads.push({ config, item, head, current });
  }
  const inverseItems = heads.map(({ config, item }) => ({
    dataset: config.key,
    recordUid: item.record_uid,
    before: item.after,
    after: item.before,
  }));
  await assertRevenueOrderBusinessKeys(connection, inverseItems);
  await assertRevenueOrderAuthorityStable(connection, inverseItems, now, { allowDailyRestore: true });
  return { heads, headDigest: undoHeadDigest(target.change_set_id, heads) };
}

export async function listDailyDataHistory({
  actorUserId, dataset, date, cursor, limit, now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const pageSize = safeLimit(limit);
  const decoded = decodeCursor(cursor);
  const datasetKey = dataset ? datasetConfig(dataset).key : null;
  const businessDate = date ? assertCorrectionDate(date, now) : null;
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  const historyFrom = new Date(timestamp - UNDO_TTL_MS);
  return withConnection(connectionFactory, async (connection) => {
    const actor = actorUserId == null ? null : await requireCorrectionActor(connection, actorUserId);
    const clauses = ['cs.created_at >= ?'];
    const params = [historyFrom];
    if (datasetKey || businessDate) {
      const itemClauses = [];
      if (datasetKey) { itemClauses.push('filter_item.dataset_key = ?'); params.push(datasetKey); }
      if (businessDate) { itemClauses.push('filter_item.record_date = ?'); params.push(businessDate); }
      clauses.push(`EXISTS (SELECT 1 FROM business_daily_change_item filter_item
                              WHERE filter_item.change_set_id = cs.change_set_id
                                AND ${itemClauses.join(' AND ')})`);
    }
    if (decoded) {
      if (decoded.length !== 1 || !/^[1-9]\d*$/.test(String(decoded[0]))) {
        throw new DailyDataCorrectionError('分页标识非法', 'DAILY_DATA_CURSOR_INVALID');
      }
      clauses.push('cs.change_set_id < ?');
      params.push(String(decoded[0]));
    }
    const changeSets = await queryRows(connection,
      `SELECT CAST(cs.change_set_id AS TEXT) AS change_set_id, cs.kind, cs.reason,
              CAST(cs.actor_user_id AS TEXT) AS actor_user_id, u.display_name AS actor_name,
              cs.row_count, cs.created_at, cs.undo_expires_at,
              CAST(cs.reverted_by_change_set_id AS TEXT) AS reverted_by_change_set_id,
              cs.reverted_at, cs.superseded_at, cs.superseded_source, cs.payload_purged_at
         FROM business_daily_change_set cs
         LEFT JOIN dim_user u ON u.user_id = cs.actor_user_id
        ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
        ORDER BY cs.change_set_id DESC
        LIMIT ${pageSize + 1}`, params);
    const hasMore = changeSets.length > pageSize;
    const page = hasMore ? changeSets.slice(0, pageSize) : changeSets;
    const ids = page.map((row) => String(row.change_set_id));
    const itemRows = ids.length ? await queryRows(connection,
      `SELECT CAST(change_set_id AS TEXT) AS change_set_id, dataset_key, record_uid, action,
              record_date, before_json, after_json, superseded_at, superseded_source
         FROM business_daily_change_item
        WHERE change_set_id IN (${ids.map(() => '?').join(', ')})
        ORDER BY change_set_id DESC, item_id`, ids) : [];
    const byChangeSet = new Map();
    for (const item of itemRows) {
      const key = String(item.change_set_id);
      if (!byChangeSet.has(key)) byChangeSet.set(key, []);
      const config = datasetConfig(item.dataset_key);
      const before = parseJson(item.before_json);
      const after = parseJson(item.after_json);
      byChangeSet.get(key).push({
        dataset: item.dataset_key,
        datasetLabel: config.label,
        action: item.action,
        rowId: item.record_uid,
        recordUid: item.record_uid,
        businessDate: item.record_date == null ? null : String(item.record_date).slice(0, 10),
        date: item.record_date == null ? null : String(item.record_date).slice(0, 10),
        fields: changedFields(config, before, after),
        diff: changedFields(config, before, after),
        superseded: Boolean(item.superseded_at),
        supersededAt: toIso(item.superseded_at),
        supersededSource: item.superseded_source || null,
      });
    }
    const items = page.map((row) => {
      const diffs = byChangeSet.get(String(row.change_set_id)) || [];
      const coveredCount = diffs.filter((item) => item.superseded).length;
      const status = row.reverted_by_change_set_id
        ? 'undone'
        : coveredCount === diffs.length && diffs.length ? 'superseded'
          : coveredCount > 0 ? 'partially_superseded' : 'applied';
      const ownOrSuperAdmin = !actor || String(row.actor_user_id) === actor.userId || actor.isSuperAdmin;
      const undoable = status === 'applied'
        && ['manual_insert', 'manual_update', 'manual_delete', 'manual_batch'].includes(row.kind)
        && ownOrSuperAdmin && !row.payload_purged_at && Date.parse(String(row.undo_expires_at)) > timestamp;
      return {
        changeId: String(row.change_set_id),
        changeSetId: String(row.change_set_id),
        kind: row.kind,
        reason: row.reason,
        status,
        actor: { id: String(row.actor_user_id), name: row.actor_name || `#${row.actor_user_id}` },
        actorName: row.actor_name || null,
        createdAt: toIso(row.created_at),
        undoExpiresAt: toIso(row.undo_expires_at),
        undoable,
        supersededAt: toIso(row.superseded_at),
        supersededSource: row.superseded_source || null,
        diffs,
        changeCount: diffs.length,
        pendingExcelSync: ['applied', 'partially_superseded'].includes(status)
          && row.kind.startsWith('manual_') && diffs.some((item) => !item.superseded),
      };
    });
    return {
      items,
      nextCursor: hasMore && page.length ? encodeCursor([String(page.at(-1).change_set_id)]) : null,
    };
  });
}

export async function previewDailyDataUndo({
  actorUserId, changeSetId, now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const targetId = assertChangeSetId(changeSetId);
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  return withConnection(connectionFactory, async (connection) => {
    const actor = await requireCorrectionActor(connection, actorUserId);
    const target = await loadChangeSet(connection, targetId);
    if (!target) throw new DailyDataCorrectionError('变更批次不存在', 'DAILY_DATA_CHANGESET_NOT_FOUND', 404);
    const validation = await validateUndoTarget(connection, target, actor, { now });
    const previewId = randomUUID();
    const expiresAt = new Date(timestamp + PREVIEW_TTL_MS);
    const diffs = target.items.map((item) => {
      const config = datasetConfig(item.dataset_key);
      const before = item.after;
      const after = item.before;
      return {
        dataset: config.key,
        datasetLabel: config.label,
        action: inverseAction(item.action),
        rowId: item.record_uid,
        recordUid: item.record_uid,
        businessDate: item.record_date == null ? null : String(item.record_date).slice(0, 10),
        fields: changedFields(config, before, after),
        diff: changedFields(config, before, after),
      };
    });
    const reason = `撤销变更 #${targetId}：${target.reason || '日级数据修正'}`.slice(0, 500);
    const amountImpact = summarizeDailyDataAmountImpact(target.items.map((item) => ({
      dataset: item.dataset_key,
      before: item.after,
      after: item.before,
    })));
    const payload = {
      version: 1,
      type: 'undo',
      targetChangeSetId: targetId,
      headDigest: validation.headDigest,
      reason,
    };
    const preview = {
      previewId,
      previewToken: previewId,
      targetChangeSetId: targetId,
      reason,
      changeCount: diffs.length,
      summary: { total: diffs.length, ...amountImpact },
      changes: diffs,
      diffs,
      requiresPassword: true,
      expiresAt: expiresAt.toISOString(),
      status: 'previewed',
    };
    await connection.execute(
      `INSERT INTO business_daily_change_request
         (request_id, request_key, actor_user_id, dataset_key, operation, record_uid,
          expected_version, payload_json, state_hash, status, result_json, expires_at, created_at, updated_at)
       VALUES (?, NULL, ?, NULL, 'undo', NULL, NULL, ?, ?, 'previewed', ?, ?,
               CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
      [previewId, actorUserId, JSON.stringify(payload),
        createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex'), JSON.stringify(preview), expiresAt],
    );
    return preview;
  });
}

export async function executeDailyDataUndo({
  actorUserId, changeSetId, previewId, previewToken, requestKey, password,
  now = Date.now(), connectionFactory = createDbConnection,
} = {}) {
  const targetId = assertChangeSetId(changeSetId);
  const requestId = previewId || previewToken;
  if (!/^[0-9a-f-]{36}$/i.test(String(requestId || ''))) {
    throw new DailyDataCorrectionError('撤销预览标识非法', 'DAILY_DATA_REQUEST_ID_INVALID');
  }
  const normalizedRequestKey = assertRequestKey(requestKey);
  const connection = await connectionFactory();
  let locked = false;
  let transaction = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await connection.beginTransaction();
    transaction = true;
    const actor = await requireCorrectionActor(connection, actorUserId, { lock: true });
    const request = await loadRequestForUpdate(connection, requestId, actorUserId);
    if (request.status === 'committed') {
      if (request.request_key !== normalizedRequestKey) {
        throw new DailyDataCorrectionError('幂等请求标识与已执行请求不一致', 'DAILY_DATA_REQUEST_KEY_MISMATCH', 409);
      }
      const prior = requestResult(request);
      await connection.commit(); transaction = false;
      return { ...prior, ok: true, alreadyApplied: true };
    }
    if (request.status !== 'previewed') {
      throw new DailyDataCorrectionError('撤销预览状态不可执行', 'DAILY_DATA_REQUEST_STATE_INVALID', 409);
    }
    const timestamp = now instanceof Date ? now.getTime() : Number(now);
    if (Date.parse(String(request.expires_at)) <= timestamp) {
      throw new DailyDataCorrectionError('撤销预览已过期，请重新预览', 'DAILY_DATA_PREVIEW_EXPIRED', 409);
    }
    const payload = parseJson(request.payload_json);
    if (payload?.version !== 1 || payload.type !== 'undo' || String(payload.targetChangeSetId) !== targetId) {
      throw new DailyDataCorrectionError('撤销预览内容损坏或与路径不一致', 'DAILY_DATA_REQUEST_CORRUPT', 409);
    }
    const payloadHash = createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex');
    if (!request.state_hash || payloadHash !== request.state_hash) {
      throw new DailyDataCorrectionError('撤销预览校验失败，已阻止执行', 'DAILY_DATA_REQUEST_TAMPERED', 409);
    }
    if (!password || !(await verifyPassword(password, actor.passwordHash))) {
      throw new DailyDataCorrectionError('当前密码错误', 'DAILY_DATA_PASSWORD_INVALID', 403);
    }
    if (request.request_key && request.request_key !== normalizedRequestKey) {
      throw new DailyDataCorrectionError('该预览已绑定其他幂等请求标识', 'DAILY_DATA_REQUEST_KEY_MISMATCH', 409);
    }
    const keyOwner = await findRequestByKey(connection, actorUserId, normalizedRequestKey);
    if (keyOwner && keyOwner.request_id !== request.request_id) {
      throw new DailyDataCorrectionError('幂等请求标识已被其他操作使用', 'DAILY_DATA_REQUEST_KEY_REUSED', 409);
    }
    if (!request.request_key) {
      await connection.execute(
        `UPDATE business_daily_change_request SET request_key = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE request_id = ? AND request_key IS NULL`,
        [normalizedRequestKey, request.request_id],
      );
      request.request_key = normalizedRequestKey;
    }
    const target = await loadChangeSet(connection, targetId, { lock: true });
    if (!target) throw new DailyDataCorrectionError('变更批次不存在', 'DAILY_DATA_CHANGESET_NOT_FOUND', 404);
    const validation = await validateUndoTarget(connection, target, actor, { now, lock: true });
    if (validation.headDigest !== payload.headDigest) {
      throw new DailyDataCorrectionError('撤销预览后数据已变化，请重新预览', 'DAILY_DATA_PREVIEW_STALE', 409);
    }
    const undoChangeSetId = await insertChangeSet(connection, {
      requestId: request.request_id,
      requestKey: normalizedRequestKey,
      actorUserId,
      kind: 'undo',
      reason: payload.reason,
      originChangeSetId: targetId,
      rowCount: validation.heads.length,
      now,
    });
    const applied = [];
    for (const entry of validation.heads) {
      const { config, item, head } = entry;
      const action = inverseAction(item.action);
      const before = item.after;
      const after = item.before;
      if (after) normalizeDailyDataValues(config.key, after, { now });
      try {
        if (action === 'delete') await deleteFact(connection, config, item.record_uid);
        else if (action === 'insert') {
          await insertFact(connection, config, item.record_uid, after, { allowDisabled: true });
        } else {
          await updateFact(connection, config, item.record_uid, after, { allowDisabled: true });
        }
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DailyDataCorrectionError('原业务键已被其他记录占用，不能撤销', 'DAILY_DATA_UNDO_NATURAL_KEY_CONFLICT', 409);
        }
        throw error;
      }
      const afterVersion = (BigInt(head.version) + 1n).toString();
      const afterHash = after ? canonicalDailyDataHash(config.key, after) : null;
      await connection.execute(
        `UPDATE business_daily_record_head
            SET version = ?, is_deleted = ?, current_hash = ?, last_change_set_id = ?,
                last_source = 'manual', updated_at = CURRENT_TIMESTAMP(6)
          WHERE dataset_key = ? AND record_uid = ?`,
        [afterVersion, after ? 0 : 1, afterHash, undoChangeSetId, config.key, item.record_uid],
      );
      await insertChangeItem(connection, {
        changeSetId: undoChangeSetId,
        config,
        recordUid: item.record_uid,
        action,
        before,
        after,
        beforeVersion: String(head.version),
        afterVersion,
        beforeHash: item.after_hash,
        afterHash,
      });
      applied.push({
        dataset: config.key, action, operation: action, rowId: item.record_uid,
        recordUid: item.record_uid, version: afterVersion, etag: `"${afterVersion}"`,
      });
    }
    await connection.execute(
      `UPDATE business_daily_change_set
          SET reverted_by_change_set_id = ?, reverted_at = CURRENT_TIMESTAMP(6)
        WHERE change_set_id = ? AND reverted_by_change_set_id IS NULL`,
      [undoChangeSetId, targetId],
    );
    const generations = {};
    for (const key of [...new Set(applied.map((item) => item.dataset))]) {
      generations[key] = await advanceGeneration(connection, datasetConfig(key), undoChangeSetId);
    }
    const result = {
      ok: true,
      previewId: request.request_id,
      requestId: request.request_id,
      requestKey: normalizedRequestKey,
      changeSetId: undoChangeSetId,
      revertedChangeSetId: targetId,
      changeCount: applied.length,
      changes: applied,
      generations,
    };
    const auditId = await recordCorrectionAudit(connection, {
      actorUserId,
      actionType: 'daily_data_correction_undo',
      targetId: undoChangeSetId,
      metadata: {
        requestId: request.request_id,
        requestKey: normalizedRequestKey,
        revertedChangeSetId: targetId,
        changeCount: applied.length,
        datasets: Object.keys(generations),
        generations,
      },
    });
    result.auditId = auditId;
    await connection.execute(
      `UPDATE business_daily_change_request
          SET status = 'committed', change_set_id = ?, payload_json = NULL,
              result_json = ?, updated_at = CURRENT_TIMESTAMP(6)
        WHERE request_id = ?`,
      [undoChangeSetId, JSON.stringify(result), request.request_id],
    );
    await connection.commit(); transaction = false;
    return result;
  } catch (error) {
    if (transaction) await rollbackSafely(connection);
    throw error;
  } finally {
    if (locked) await releaseLockSafely(connection);
    await connection.end();
  }
}

export async function cleanupExpiredDailyDataCorrections({
  now = new Date(), connectionFactory = createDbConnection,
} = {}) {
  const cutoff = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(cutoff.getTime())) {
    throw new DailyDataCorrectionError('清理时间非法', 'DAILY_DATA_CLEANUP_TIME_INVALID');
  }
  const requestPurgeBefore = new Date(cutoff.getTime() - 7 * 24 * 60 * 60 * 1000);
  const connection = await connectionFactory();
  let locked = false;
  let transaction = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) return { ok: true, skipped: true, reason: 'business_write_locked' };
    await connection.beginTransaction();
    transaction = true;
    const [expired] = await connection.execute(
      `UPDATE business_daily_change_request
          SET status = 'expired', updated_at = CURRENT_TIMESTAMP(6)
        WHERE status = 'previewed' AND expires_at <= ?`,
      [cutoff],
    );
    const [purgedRequests] = await connection.execute(
      `UPDATE business_daily_change_request request_row
       JOIN business_daily_change_set cs ON cs.change_set_id = request_row.change_set_id
          SET request_row.payload_json = NULL,
              request_row.updated_at = CURRENT_TIMESTAMP(6)
        WHERE cs.undo_expires_at <= ? AND request_row.payload_json IS NOT NULL`,
      [cutoff],
    );
    const [purgedItems] = await connection.execute(
      `UPDATE business_daily_change_item item
          SET before_json = NULL, after_json = NULL
         FROM business_daily_change_set cs
        WHERE cs.change_set_id = item.change_set_id
          AND cs.undo_expires_at <= ? AND cs.payload_purged_at IS NULL`,
      [cutoff],
    );
    const [purgedSets] = await connection.execute(
      `UPDATE business_daily_change_set
          SET payload_purged_at = CURRENT_TIMESTAMP(6),
              reason = '修改原因已按30天保留策略清除'
        WHERE undo_expires_at <= ? AND payload_purged_at IS NULL`,
      [cutoff],
    );
    const [deletedRequests] = await connection.execute(
      `DELETE FROM business_daily_change_request
        WHERE status IN ('expired', 'failed') AND updated_at <= ? AND change_set_id IS NULL`,
      [requestPurgeBefore],
    );
    await connection.commit(); transaction = false;
    return {
      ok: true,
      skipped: false,
      expiredRequestCount: Number(expired?.affectedRows || 0),
      purgedRequestCount: Number(purgedRequests?.affectedRows || 0),
      purgedItemCount: Number(purgedItems?.affectedRows || 0),
      purgedChangeSetCount: Number(purgedSets?.affectedRows || 0),
      deletedRequestCount: Number(deletedRequests?.affectedRows || 0),
    };
  } catch (error) {
    if (transaction) await rollbackSafely(connection);
    throw error;
  } finally {
    if (locked) await releaseLockSafely(connection);
    await connection.end();
  }
}

let cleanupTimer = null;
let cleanupRunning = false;
let cleanupPending = false;
let pendingCleanup = null;

function triggerDailyDataCorrectionCleanup(cleanup) {
  if (cleanupRunning) {
    cleanupPending = true;
    pendingCleanup = cleanup;
    return;
  }

  cleanupRunning = true;
  Promise.resolve()
    .then(cleanup)
    .catch((error) => {
      console.error('[daily-data-correction] cleanup failed:', error?.message || String(error));
    })
    .finally(() => {
      cleanupRunning = false;
      if (!cleanupPending || !cleanupTimer) {
        cleanupPending = false;
        pendingCleanup = null;
        return;
      }
      const nextCleanup = pendingCleanup;
      cleanupPending = false;
      pendingCleanup = null;
      triggerDailyDataCorrectionCleanup(nextCleanup);
    });
}

export function startDailyDataCorrectionCleanupScheduler({
  intervalMs = 6 * 60 * 60 * 1000,
  cleanup = cleanupExpiredDailyDataCorrections,
} = {}) {
  if (cleanupTimer) return cleanupTimer;
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval < 60_000) {
    throw new DailyDataCorrectionError('日志清理周期不能少于 1 分钟', 'DAILY_DATA_CLEANUP_INTERVAL_INVALID');
  }
  cleanupTimer = setInterval(() => {
    triggerDailyDataCorrectionCleanup(cleanup);
  }, normalizedInterval);
  cleanupTimer.unref?.();
  triggerDailyDataCorrectionCleanup(cleanup);
  return cleanupTimer;
}

export function stopDailyDataCorrectionCleanupScheduler() {
  if (!cleanupTimer) return false;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
  cleanupPending = false;
  pendingCleanup = null;
  return true;
}

function actorIdFromRequest(req) {
  const actorUserId = req?.user?.id ?? req?.user?.userId ?? req?.user?.user_id;
  if (actorUserId == null) {
    throw new DailyDataCorrectionError('请先登录', 'UNAUTHORIZED', 401);
  }
  return actorUserId;
}

function apiChangeToCore(change) {
  const operation = change?.operation || change?.action;
  const expected = change?.expectedVersion ?? change?.expectedEtag;
  return {
    dataset: change?.dataset,
    operation,
    recordUid: change?.recordUid ?? change?.rowId,
    ...(expected == null || expected === '' ? {} : {
      expectedVersion: typeof expected === 'string' && /^(?:W\/)?"/.test(expected)
        ? parseIfMatchVersion(expected)
        : normalizeExpectedVersion(expected),
    }),
    values: change?.values || {},
  };
}

function monthRange(month, now = Date.now()) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
    throw new DailyDataCorrectionError('月份非法', 'DAILY_DATA_MONTH_INVALID');
  }
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const from = `${match[1]}-${match[2]}-01`;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const naturalTo = `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;
  const today = dailyDataDateBounds(now).today;
  return { from, to: naturalTo > today ? today : naturalTo, today };
}

function methodNotAllowed(res, expected) {
  res.setHeader?.('Allow', expected);
  sendJson(res, 405, { error: '不支持的请求方法', code: 'METHOD_NOT_ALLOWED' });
}

export async function handleDailyDataCorrectionRequest(req, res) {
  const base = '/api/maintenance/daily-data';
  try {
    const url = new URL(req.url || base, `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname.length > base.length && url.pathname.endsWith('/')
      ? url.pathname.slice(0, -1)
      : url.pathname;
    const actorUserId = actorIdFromRequest(req);
    res.setHeader?.('Cache-Control', 'no-store');

    if (pathname === `${base}/meta`) {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      return sendJson(res, 200, await getDailyDataMeta());
    }
    if (pathname === `${base}/calendar`) {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      let from = url.searchParams.get('from');
      let to = url.searchParams.get('to');
      if (url.searchParams.get('month')) {
        const range = monthRange(url.searchParams.get('month'));
        if (range.from > range.today) return sendJson(res, 200, { from: range.from, to: range.to, dates: [] });
        ({ from, to } = range);
      }
      const datasets = url.searchParams.getAll('dataset');
      return sendJson(res, 200, await getDailyDataCalendar({
        datasets: datasets.length ? datasets : Object.keys(DAILY_DATASETS), from, to,
      }));
    }
    if (pathname === `${base}/preview`) {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      return sendJson(res, 200, await previewDailyDataCorrection({
        actorUserId,
        date: body.date,
        reason: body.reason,
        changes: Array.isArray(body.changes) ? body.changes.map(apiChangeToCore) : body.changes,
      }));
    }
    if (pathname === `${base}/execute`) {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
      const body = await readJsonBody(req, 64 * 1024);
      return sendJson(res, 200, await executeDailyDataCorrection({
        actorUserId,
        previewId: body.previewId,
        requestKey: body.requestKey,
        password: body.password,
        confirmation: body.confirmation,
      }));
    }
    if (pathname === `${base}/changes`) {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      return sendJson(res, 200, await listDailyDataHistory({
        actorUserId,
        dataset: url.searchParams.get('dataset') || undefined,
        date: url.searchParams.get('date') || undefined,
        cursor: url.searchParams.get('cursor') || undefined,
        limit: url.searchParams.get('limit') || undefined,
      }));
    }
    const byRequestMatch = pathname.match(new RegExp(`^${base}/changes/by-request/([^/]+)$`));
    if (byRequestMatch) {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      return sendJson(res, 200, await getDailyDataCorrectionByRequestKey({
        actorUserId,
        requestKey: decodeURIComponent(byRequestMatch[1]),
      }));
    }
    const undoMatch = pathname.match(new RegExp(`^${base}/changes/([1-9]\\d*)/undo/(preview|execute)$`));
    if (undoMatch) {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
      if (undoMatch[2] === 'preview') {
        return sendJson(res, 200, await previewDailyDataUndo({ actorUserId, changeSetId: undoMatch[1] }));
      }
      const body = await readJsonBody(req, 64 * 1024);
      return sendJson(res, 200, await executeDailyDataUndo({
        actorUserId,
        changeSetId: undoMatch[1],
        previewId: body.previewId,
        requestKey: body.requestKey,
        password: body.password,
      }));
    }
    const datasetMatch = pathname.match(new RegExp(`^${base}/([^/]+)$`));
    if (datasetMatch) {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      const date = url.searchParams.get('date');
      return sendJson(res, 200, await listDailyDataRows({
        dataset: decodeURIComponent(datasetMatch[1]),
        from: date || url.searchParams.get('from') || undefined,
        to: date || url.searchParams.get('to') || undefined,
        cursor: url.searchParams.get('cursor') || undefined,
        limit: url.searchParams.get('limit') || undefined,
      }));
    }
    return sendJson(res, 404, { error: '日级数据接口不存在', code: 'DAILY_DATA_ROUTE_NOT_FOUND' });
  } catch (error) {
    if (res.headersSent) return undefined;
    return sendJson(res, error.statusCode || 500, {
      error: error.message || '日级数据接口异常',
      code: error.code || 'DAILY_DATA_INTERNAL_ERROR',
      ...(error.details === undefined ? {} : { details: error.details }),
    });
  }
}

export const dailyCorrectionGateway = Object.freeze({
  getPendingCorrectionImpact,
  supersedeCorrectionsForDatasets,
  invalidateDailyDatasetPreviews,
  cleanupExpiredDailyDataCorrections,
});
