/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 移除“日数据修正”页面后，本模块只保留导入与全量数据管理仍依赖的日级变更台账维护能力：
 *          数据集定义、行级台账（record_head）覆盖、待撤销影响统计与过期修正清理。
 *          页面用的读接口、预览/执行/撤销事务与 HTTP 网关随页面一并删除。
 */
import { createHash } from 'node:crypto';

import { acquireBusinessWriteLock, releaseBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';
import {
  CUSTOMER_WORKBOOK_PAYMENT_SHEET,
  EXTERNAL_COMPUTE_OPENING,
  MANUAL_DEPARTMENT_REVENUE,
} from '../src/lib/businessDataProtection.js';

export { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';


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




function validDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const timestamp = Date.parse(`${text}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === text;
}




















async function datasetGeneration(connection, datasetKey, authorityScope = 'business') {
  const rows = await queryRows(connection,
    `SELECT CAST(generation AS TEXT) AS generation
       FROM business_daily_dataset_state
      WHERE dataset_key = ? AND authority_scope = ?`,
    [datasetKey, authorityScope]);
  return String(rows[0]?.generation || '0');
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

function assertRecordUid(value, { required = true } = {}) {
  const text = String(value || '').trim();
  if (!text && !required) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    throw new DailyDataCorrectionError('记录标识非法', 'DAILY_DATA_RECORD_UID_INVALID');
  }
  return text.toLowerCase();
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

async function releaseLockSafely(connection) {
  try { await releaseBusinessWriteLock(connection); } catch { /* connection close releases advisory lock */ }
}

async function rollbackSafely(connection) {
  try { await connection.rollback(); } catch { /* original error wins */ }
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
          SET payload_json = NULL,
              updated_at = CURRENT_TIMESTAMP(6)
         FROM business_daily_change_set cs
        WHERE cs.change_set_id = request_row.change_set_id
          AND cs.undo_expires_at <= ? AND request_row.payload_json IS NOT NULL`,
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

export const dailyCorrectionGateway = Object.freeze({
  getPendingCorrectionImpact,
  supersedeCorrectionsForDatasets,
  invalidateDailyDatasetPreviews,
  cleanupExpiredDailyDataCorrections,
});