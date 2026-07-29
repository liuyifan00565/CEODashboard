import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';

import { isUniqueViolation, queryRows } from './db.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { backfillRevenueOrderOwnership } from './revenueOwnership.js';
import {
  CUSTOMER_WORKBOOK_PAYMENT_SHEET,
  isCustomerWorkbookRevenueOrder,
} from '../src/lib/businessDataProtection.js';
import {
  EXTERNAL_OPENING_METRIC_TYPES,
  excludeExternalOpeningsSql,
} from './openingMetricTypes.js';

const MONTH_SHEETS = ['1月', '2月', '3月', '4月'];
const COMBINED_SHEET = '1-4月';
const ONLINE_DEPARTMENT_CODE = 'online-sales';
const ONLINE_CHANNEL_KEY = 'online';
const CHINA_TIME_ZONE = 'Asia/Shanghai';
const WEB_CORRECTION_WORKBOOK = 'web-correction';
const WEB_CORRECTION_SHEET = '网页修正';

function chinaDateString(now = Date.now()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) throw new Error('自营收入导入时间无效');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CHINA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function previousDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) - 86400000).toISOString().slice(0, 10);
}

export function selfOperatedRevenueImportCutoff(now = Date.now()) {
  const today = chinaDateString(now);
  return { today, reportingDate: previousDate(today) };
}

function assertSelfOperatedRevenueCutoff(parsed, now) {
  const { today, reportingDate } = selfOperatedRevenueImportCutoff(now);
  const invalidDates = [...new Set(parsed.rows
    .map((row) => row.stat_date)
    .filter((date) => date != null && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)))].sort();
  if (invalidDates.length) {
    throw new Error(`自营收入包含无效日期：${invalidDates.join(', ')}`);
  }
  const futureDates = [...new Set(parsed.rows
    .map((row) => row.stat_date)
    .filter((date) => date != null && date >= today))].sort();
  if (futureDates.length) {
    throw new Error(`自营收入包含 D0 或未来实际：${futureDates.join(', ')}；北京时间日级最多允许 ${reportingDate}`);
  }
}

const DEMO_DATA_RULES = [
  { table: 'fact_revenue_monthly_override' },
  { table: 'fact_revenue_daily', dailyDataset: 'revenue_daily' },
  { table: 'fact_version_sales_daily', dailyDataset: 'version_sales_daily' },
  { table: 'fact_renewal_daily', dailyDataset: 'renewal_daily' },
  {
    table: 'fact_opening_account_daily',
    where: excludeExternalOpeningsSql(),
    params: [...EXTERNAL_OPENING_METRIC_TYPES],
    dailyDataset: 'opening_daily',
  },
  { table: 'fact_delivery_order', dailyDataset: 'delivery_order' },
  { table: 'biz_target_monthly' },
  { table: 'biz_channel_cost_monthly' },
  { table: 'biz_labor_cost_monthly' },
  { table: 'biz_delivery_target_monthly' },
];

const VERSION_RULES = [
  { test: /试用/, name: '试用版', key: 'trial', price: 299, type: '试用', trial: 1 },
  { test: /创世/, name: '创世版', key: 'chuangshi', price: 99800, type: '主版本', trial: 0 },
  { test: /至尊/, name: '至尊版', key: 'zhizun', price: 50000, type: '主版本', trial: 0 },
  { test: /卓越/, name: '卓越版', key: 'zhuoyue', price: 39800, type: '主版本', trial: 0 },
  { test: /启航/, name: '启航版', key: 'qihang', price: 16800, type: '主版本', trial: 0 },
  { test: /旗舰/, name: '旗舰版', key: 'qijian', price: 0, type: '主版本', trial: 0 },
  { test: /充值|积分/, name: '增购包', key: 'addon', price: 0, type: '增购包', trial: 0 },
  { test: /定制/, name: '定制版', key: 'custom', price: 0, type: '主版本', trial: 0 },
];

function requiredInsertId(result, tableName) {
  const id = String(result?.insertId ?? '');
  if (!/^[1-9]\d*$/.test(id)) throw new Error(`${tableName} 未返回有效自增主键`);
  return id;
}

function normalizeText(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  return !text || text === '#N/A' || text === '#NAME?' ? null : text;
}

function normalizeSource(value) {
  const text = normalizeText(value);
  return text === '0' ? null : text;
}

function numericValue(value) {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function excelDate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    const year = date.getUTCFullYear();
    if (year >= 2000 && year <= 2100) return date.toISOString().slice(0, 10);
  }
  const text = normalizeText(value);
  if (!text) return null;
  const match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!match) return null;
  return `${match[1]}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[3])).padStart(2, '0')}`;
}

function matrix(workbook, sheetName) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error(`工作簿缺少工作表：${sheetName}`);
  return XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: null, raw: true });
}

function usableNote(value) {
  const text = normalizeText(value);
  return text?.startsWith('=DISPIMG(') ? null : text;
}

function orderType(versionName, salesAmount, refundAmount) {
  if (refundAmount > 0 && salesAmount <= 0) return 'refund';
  if (/试用/.test(versionName ?? '')) return 'trial';
  if (/充值|积分/.test(versionName ?? '')) return 'recharge';
  return 'self_operated';
}

function rowHash(row) {
  return createHash('sha256').update(JSON.stringify([
    row.source_sheet,
    row.source_row_no,
    row.stat_date,
    row.sales_name_raw,
    row.order_no,
    row.sales_amount_yuan,
    row.refund_amount_yuan,
  ])).digest('hex');
}

function monthlyRow(sheetName, row, combinedRow, rowIndex, fileName) {
  const february = sheetName === '2月';
  const indexes = february
    ? { sales: 0, date: 1, customer: 2, group: 3, owner: 4, version: 5, order: 6, salesAmount: 7, price: 8, refund: 9, remark: 10, other: 11 }
    : { date: 0, sales: 1, customer: -1, group: 2, owner: 3, version: 4, order: 5, salesAmount: 6, price: 7, refund: 8, remark: 9, other: sheetName === '4月' ? -1 : 10 };
  const salesAmount = numericValue(row[indexes.salesAmount]);
  const refundAmount = numericValue(row[indexes.refund]);
  const versionName = normalizeText(row[indexes.version]);
  const parsed = {
    stat_date: excelDate(row[indexes.date]),
    sales_name_raw: normalizeText(row[indexes.sales]),
    channel_name_raw: normalizeSource(combinedRow?.[11]),
    version_name_raw: versionName,
    order_no: normalizeText(row[indexes.order]),
    customer_name: indexes.customer >= 0 ? normalizeText(row[indexes.customer]) : null,
    wechat_group_name: normalizeText(row[indexes.group]),
    system_owner_name: normalizeText(row[indexes.owner]),
    sales_amount_yuan: salesAmount,
    price_amount_yuan: numericValue(row[indexes.price]),
    refund_amount_yuan: refundAmount,
    order_type: orderType(versionName, salesAmount, refundAmount),
    remark: usableNote(row[indexes.remark]),
    other_note: indexes.other >= 0 ? usableNote(row[indexes.other]) : null,
    source_workbook: fileName,
    source_sheet: sheetName,
    source_row_no: rowIndex + 2,
  };
  parsed.source_row_hash = rowHash(parsed);
  return parsed;
}

export function parseSelfOperatedRevenueWorkbook(buffer, fileName = 'self-operated-revenue.xlsx') {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const combinedRows = matrix(workbook, COMBINED_SHEET).slice(1);
  const rows = [];
  let combinedOffset = 0;

  for (const sheetName of MONTH_SHEETS) {
    const sheetRows = matrix(workbook, sheetName).slice(1);
    sheetRows.forEach((row, index) => {
      rows.push(monthlyRow(sheetName, row, combinedRows[combinedOffset + index], index, fileName));
    });
    combinedOffset += sheetRows.length;
  }

  if (combinedOffset !== combinedRows.length) {
    throw new Error(`月度工作表共 ${combinedOffset} 行，但汇总表有 ${combinedRows.length} 行，无法安全对齐渠道字段`);
  }

  const datedRows = rows.filter((row) => row.stat_date);
  return {
    rows,
    summary: {
      totalRows: rows.length,
      datedRows: datedRows.length,
      undatedRows: rows.length - datedRows.length,
      salesAmountYuan: rows.reduce((sum, row) => sum + row.sales_amount_yuan, 0),
      refundAmountYuan: rows.reduce((sum, row) => sum + row.refund_amount_yuan, 0),
      netAmountYuan: rows.reduce((sum, row) => sum + row.sales_amount_yuan - row.refund_amount_yuan, 0),
      staffNames: [...new Set(rows.map((row) => row.sales_name_raw).filter(Boolean))].sort(),
      sourceNames: [...new Set(rows.map((row) => row.channel_name_raw).filter(Boolean))].sort(),
    },
  };
}

async function tableExists(connection, tableName) {
  const rows = await queryRows(connection, 'SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ? LIMIT 1', [tableName]);
  return rows.length > 0;
}

async function assertImportSchema(connection) {
  const columns = await queryRows(
    connection,
    "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'fact_revenue_order'",
  );
  const names = new Set(columns.map((row) => row.column_name));
  const requiredColumns = ['stat_date', 'channel_source_id', 'net_amount_yuan', 'order_no', 'other_note', 'source_row_hash'];
  const missingColumns = requiredColumns.filter((name) => !names.has(name));
  const statDate = columns.find((row) => row.column_name === 'stat_date');
  const orderNo = columns.find((row) => row.column_name === 'order_no');

  const indexes = await queryRows(
    connection,
    "SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'fact_revenue_order'",
  );
  const indexNames = new Set(indexes.map((row) => row.indexname));
  const requiredIndexes = [
    'idx_revenue_order_channel_source',
    'uk_revenue_order_source_row_hash',
    'uq_fact_revenue_order_order_no',
  ];
  const missingIndexes = requiredIndexes.filter((name) => !indexNames.has(name));

  if (!columns.length || missingColumns.length || statDate?.is_nullable !== 'YES'
    || orderNo?.is_nullable !== 'NO' || missingIndexes.length) {
    throw new Error('fact_revenue_order 结构未迁移，请先执行 npm run db:migrate');
  }
}

function normalizedOrderNo(value) {
  return String(value ?? '').normalize('NFKC').trim();
}

function selfOperatedOrderConflict(message, details = {}) {
  const error = new Error(message);
  error.name = 'SelfOperatedRevenueOrderConflictError';
  error.code = 'SELF_OPERATED_ORDER_NO_CONFLICT';
  error.statusCode = 409;
  error.details = details;
  return error;
}

async function importOrderNumbers(connection, rows) {
  const orderNumbers = rows.map((row) => normalizedOrderNo(row.order_no));
  const missingIndex = orderNumbers.findIndex((orderNo) => !orderNo);
  if (missingIndex >= 0) {
    throw selfOperatedOrderConflict(
      `自营收入第 ${rows[missingIndex]?.source_row_no ?? missingIndex + 1} 行缺少订单号，未写入任何数据`,
      { rowNumber: rows[missingIndex]?.source_row_no ?? null },
    );
  }
  if (!orderNumbers.length) return orderNumbers;
  const duplicates = await queryRows(connection, `
    SELECT MIN(candidate.order_no) AS order_no
    FROM (SELECT jsonb_array_elements_text(?::jsonb) AS order_no) candidate
    GROUP BY lower(candidate.order_no)
    HAVING COUNT(*) > 1
  `, [JSON.stringify(orderNumbers)]);
  if (duplicates.length) {
    throw selfOperatedOrderConflict(
      `本次自营 Excel 存在重复订单号：${duplicates.map((row) => row.order_no).join('、')}；未写入任何数据`,
      { orderNumbers: duplicates.map((row) => String(row.order_no)) },
    );
  }
  return orderNumbers;
}

function existingOrderSource(existing) {
  if (isCustomerWorkbookRevenueOrder(existing.source_sheet, existing.import_batch_id)) return 'customer_workbook';
  if (MONTH_SHEETS.includes(existing.source_sheet)) return 'self_operated';
  if (existing.source_workbook === WEB_CORRECTION_WORKBOOK
    && existing.source_sheet === WEB_CORRECTION_SHEET) return 'web_correction';
  return 'unknown';
}

async function appendOrderMatches(connection, rows, orderNumbers) {
  const matches = [];
  for (const [index, row] of rows.entries()) {
    const orderNo = orderNumbers[index];
    const existingRows = await queryRows(connection, `
      SELECT CAST(order_id AS TEXT) AS order_id, record_uid, order_no,
             to_char(stat_date, 'YYYY') AS revenue_year,
             source_workbook, source_sheet, import_batch_id, source_row_hash,
             order_no = ? AS order_no_matches
      FROM fact_revenue_order
      WHERE order_no = ? OR source_row_hash = ?
      FOR UPDATE
    `, [orderNo, orderNo, row.source_row_hash]);
    if (existingRows.length > 1) {
      throw selfOperatedOrderConflict(
        `订单号 ${orderNo} 与导入行哈希指向不同记录，为避免覆盖错误数据已停止导入`,
        { orderNo, sourceRowHash: row.source_row_hash },
      );
    }
    const existing = existingRows[0] || null;
    if (!existing) {
      matches.push(null);
      continue;
    }
    if (Number(existing.order_no_matches) !== 1) {
      throw selfOperatedOrderConflict(
        `订单号 ${orderNo} 的导入行哈希已被其他订单占用，未写入任何数据`,
        { orderNo, existingOrderNo: existing.order_no, sourceRowHash: row.source_row_hash },
      );
    }
    const source = existingOrderSource(existing);
    if (source === 'customer_workbook') {
      throw selfOperatedOrderConflict(
        `订单号 ${orderNo} 属于受保护的客户工作簿数据，自营 Excel 不得覆盖`,
        { orderNo, sourceWorkbook: existing.source_workbook, sourceSheet: existing.source_sheet },
      );
    }
    if (source === 'unknown') {
      throw selfOperatedOrderConflict(
        `订单号 ${orderNo} 已被未授权覆盖的数据来源占用：${existing.source_workbook || '其他来源'} / ${existing.source_sheet || '未知工作表'}`,
        { orderNo, sourceWorkbook: existing.source_workbook, sourceSheet: existing.source_sheet },
      );
    }
    matches.push(existing);
  }
  return matches;
}

async function clearDemoData(connection) {
  const cleared = [];
  for (const rule of DEMO_DATA_RULES) {
    if (!(await tableExists(connection, rule.table))) continue;
    const [result] = await connection.execute(
      `DELETE FROM "${rule.table}"${rule.where ? ` WHERE ${rule.where}` : ''}`,
      rule.params || [],
    );
    cleared.push({ table: rule.table, rows: result.affectedRows });
  }
  return cleared;
}

async function revenueOrderRecordUids(connection, orderNumbers) {
  const values = [...new Set(orderNumbers.map((value) => String(value || '').trim()).filter(Boolean))];
  const recordUids = [];
  for (let offset = 0; offset < values.length; offset += 500) {
    const chunk = values.slice(offset, offset + 500);
    const rows = await queryRows(connection,
      `SELECT record_uid FROM fact_revenue_order
        WHERE order_no IN (${chunk.map(() => '?').join(', ')})`,
      chunk);
    rows.forEach((row) => {
      if (row.record_uid) recordUids.push(String(row.record_uid));
    });
  }
  return [...new Set(recordUids)].sort();
}

async function ensureStaff(connection, names) {
  const departmentRows = await queryRows(connection, 'SELECT department_id FROM dim_department WHERE department_code = ? LIMIT 1', [ONLINE_DEPARTMENT_CODE]);
  const departmentId = departmentRows[0]?.department_id ?? null;
  const mapping = new Map();
  for (const name of names) {
    const existing = await queryRows(connection, 'SELECT staff_id FROM dim_staff WHERE staff_name = ? LIMIT 1', [name]);
    if (existing[0]) {
      await connection.execute('UPDATE dim_staff SET department_id = COALESCE(department_id, ?), channel_key = ?, is_sales = 1, is_enabled = 1 WHERE staff_id = ?', [departmentId, ONLINE_CHANNEL_KEY, existing[0].staff_id]);
      mapping.set(name, existing[0].staff_id);
      continue;
    }
    const staffCode = `self-${createHash('sha1').update(name).digest('hex').slice(0, 12)}`;
    const [insertResult] = await connection.execute(
      'INSERT INTO dim_staff (staff_code, staff_name, department_id, channel_key, is_sales, is_enabled) VALUES (?, ?, ?, ?, 1, 1)',
      [staffCode, name, departmentId, ONLINE_CHANNEL_KEY],
    );
    const staffId = requiredInsertId(insertResult, 'dim_staff');
    mapping.set(name, staffId);
  }
  return mapping;
}

async function ensureSources(connection, names, channelId) {
  const mapping = new Map();
  for (const name of names) {
    const existing = await queryRows(connection, 'SELECT source_id FROM dim_channel_source WHERE source_name = ? LIMIT 1', [name]);
    if (existing[0]) {
      await connection.execute('UPDATE dim_channel_source SET channel_id = ?, is_excluded = 0 WHERE source_id = ?', [channelId, existing[0].source_id]);
      mapping.set(name, existing[0].source_id);
      continue;
    }
    const sourceCode = `self-${createHash('sha1').update(name).digest('hex').slice(0, 12)}`;
    const [insertResult] = await connection.execute(
      'INSERT INTO dim_channel_source (source_code, source_name, channel_id, is_excluded) VALUES (?, ?, ?, 0)',
      [sourceCode, name, channelId],
    );
    const sourceId = requiredInsertId(insertResult, 'dim_channel_source');
    mapping.set(name, sourceId);
  }
  return mapping;
}

function canonicalVersion(rawName) {
  return VERSION_RULES.find((rule) => rule.test.test(rawName ?? '')) ?? null;
}

async function ensureVersions(connection, rawNames) {
  const mapping = new Map();
  for (const rawName of rawNames) {
    const canonical = canonicalVersion(rawName);
    if (!canonical) continue;
    let existing = await queryRows(connection, 'SELECT version_id FROM dim_product_version WHERE version_key = ? OR version_name = ? LIMIT 1', [canonical.key, canonical.name]);
    if (!existing[0]) {
      const [insertResult] = await connection.execute(
        'INSERT INTO dim_product_version (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled) VALUES (?, ?, ?, ?, 99, ?, 1)',
        [canonical.key, canonical.name, canonical.price, canonical.type, canonical.trial],
      );
      const versionId = requiredInsertId(insertResult, 'dim_product_version');
      existing = [{ version_id: versionId }];
    }
    mapping.set(rawName, existing[0].version_id);
  }
  return mapping;
}

export async function persistSelfOperatedRevenue(connection, parsed, {
  replaceExisting = true,
  replaceDemoData = false,
  now = Date.now(),
} = {}) {
  assertSelfOperatedRevenueCutoff(parsed, now);
  if (!Array.isArray(parsed?.rows) || parsed.rows.length === 0) {
    const error = new Error('自营收入工作簿没有可导入的订单；为防止误清空，已在任何写入前终止');
    error.code = 'EMPTY_SELF_OPERATED_REVENUE_IMPORT';
    error.statusCode = 400;
    throw error;
  }
  return withBusinessWriteLock(connection, async () => {
    await assertImportSchema(connection);
    await connection.beginTransaction();
    try {
    const orderNumbers = await importOrderNumbers(connection, parsed.rows);
    const matchedOrders = await appendOrderMatches(connection, parsed.rows, orderNumbers);
    const existingOrders = replaceExisting ? [] : matchedOrders;
    const clearedDemoTables = replaceDemoData ? await clearDemoData(connection) : [];
    const affectedRevenueYears = new Set(parsed.rows
      .map((row) => String(row.stat_date || '').slice(0, 4))
      .filter((year) => /^\d{4}$/.test(year)));
    matchedOrders.forEach((row) => {
      const year = String(row?.revenue_year || '');
      if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
    });
    const replacedOrderRecordUids = [];
    if (replaceExisting) {
      const previousOrders = await queryRows(connection,
        `SELECT record_uid, to_char(stat_date, 'YYYY') AS revenue_year
           FROM fact_revenue_order
          WHERE source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL`,
        [CUSTOMER_WORKBOOK_PAYMENT_SHEET]);
      previousOrders.forEach((row) => {
        if (row.record_uid) replacedOrderRecordUids.push(String(row.record_uid));
        const year = String(row.revenue_year || '');
        if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
      });
      await connection.execute(
        `DELETE FROM fact_revenue_order
          WHERE source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL`,
        [CUSTOMER_WORKBOOK_PAYMENT_SHEET],
      );
    }

    const channelRows = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? AND is_enabled = 1 LIMIT 1', [ONLINE_CHANNEL_KEY]);
    const channelId = channelRows[0]?.channel_id ?? null;
    if (parsed.rows.length && channelId == null) throw new Error('缺少已启用的线上渠道，无法导入自营收入');
    await connection.execute(`
      DELETE FROM dim_channel_source source
      WHERE source.source_name IN ('0', '#N/A')
        AND source.source_code LIKE 'self-%'
        AND NOT EXISTS (
          SELECT 1
          FROM fact_revenue_order revenue_order
          WHERE revenue_order.channel_source_id = source.source_id
        )
    `);
    const staffMap = await ensureStaff(connection, parsed.summary.staffNames);
    const sourceMap = await ensureSources(connection, parsed.summary.sourceNames, channelId);
    const versionMap = await ensureVersions(connection, [...new Set(parsed.rows.map((row) => row.version_name_raw).filter(Boolean))]);
    const [batchResult] = await connection.execute(
      'INSERT INTO import_batch (module, file_name, total_rows, success_rows, failed_rows, created_at) VALUES (?, ?, ?, ?, 0, NOW())',
      ['self-operated-revenue', parsed.rows[0]?.source_workbook ?? 'unknown.xlsx', parsed.rows.length, parsed.rows.length],
    );
    const batchId = requiredInsertId(batchResult, 'import_batch');

    for (const [index, row] of parsed.rows.entries()) {
      const commonValues = [
        row.stat_date, staffMap.get(row.sales_name_raw) ?? null, row.sales_name_raw, channelId,
        sourceMap.get(row.channel_name_raw) ?? null, row.channel_name_raw,
        versionMap.get(row.version_name_raw) ?? null, row.version_name_raw,
        row.customer_name, row.wechat_group_name, row.system_owner_name,
        row.sales_amount_yuan, row.price_amount_yuan, row.refund_amount_yuan, row.order_type,
        row.remark, row.other_note, row.source_workbook, row.source_sheet, row.source_row_no,
        String(batchId), row.source_row_hash,
      ];
      try {
        if (existingOrders[index]) {
          await connection.execute(`
            UPDATE fact_revenue_order
            SET stat_date = ?, staff_id = ?, sales_name_raw = ?, channel_id = ?,
                channel_source_id = ?, channel_name_raw = ?, version_id = ?, version_name_raw = ?,
                customer_name = ?, wechat_group_name = ?, system_owner_name = ?,
                sales_amount_yuan = ?, price_amount_yuan = ?, refund_amount_yuan = ?,
                order_type = ?, remark = ?, other_note = ?, source_workbook = ?, source_sheet = ?,
                source_row_no = ?, import_batch_id = ?, source_row_hash = ?,
                ownership_level = NULL, department_id = NULL
            WHERE order_id = ?
          `, [...commonValues, existingOrders[index].order_id]);
        } else {
          await connection.execute(`
            INSERT INTO fact_revenue_order (
              stat_date, staff_id, sales_name_raw, channel_id, channel_source_id, channel_name_raw,
              version_id, version_name_raw, order_no, customer_name, wechat_group_name, system_owner_name,
              sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type, remark, other_note,
              source_workbook, source_sheet, source_row_no, import_batch_id, source_row_hash
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            ...commonValues.slice(0, 8), orderNumbers[index], ...commonValues.slice(8),
          ]);
        }
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw selfOperatedOrderConflict(
          `订单号 ${orderNumbers[index]} 在预检后发生并发冲突，未写入任何数据`,
          { orderNo: orderNumbers[index], sourceRowHash: row.source_row_hash },
        );
      }
    }

    // 本批写入/更新的订单行归属未标注（ownership_level NULL），统一按事实渠道/人员部门冻结归属。
    await backfillRevenueOrderOwnership(connection);

    const importedOrderRecordUids = await revenueOrderRecordUids(
      connection,
      orderNumbers,
    );
    const affectedOrderRecordUids = [...new Set([
      ...replacedOrderRecordUids,
      ...importedOrderRecordUids,
    ])].sort();
    const supersededDatasets = new Set(['revenue_order']);
    const coverageByDataset = {
      // A replacement is authoritative for the complete editable order slice.
      // It must also cover manual-delete heads whose row no longer exists in
      // fact_revenue_order and therefore cannot be rediscovered by record_uid.
      revenue_order: replaceExisting
        ? { all: true }
        : { recordUids: affectedOrderRecordUids },
    };
    if (affectedRevenueYears.size) {
      supersededDatasets.add('revenue_daily');
      coverageByDataset.revenue_daily = { years: [...affectedRevenueYears].sort() };
    }
    if (replaceDemoData) {
      DEMO_DATA_RULES.forEach((rule) => {
        if (!rule.dailyDataset) return;
        supersededDatasets.add(rule.dailyDataset);
        coverageByDataset[rule.dailyDataset] = { all: true };
      });
    }
    await supersedeCorrectionsForDatasets(connection, {
      datasets: [...supersededDatasets],
      source: `self-operated-revenue:${batchId}`,
      actorUserId: null,
      auditId: null,
      coverageByDataset,
    });
    await connection.commit();
    return { batchId, importedRows: parsed.rows.length, clearedDemoTables, ...parsed.summary };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}
