import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { withBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { loadLocalEnv } from './env.js';
import { isCustomerWorkbookRevenueOrder } from '../src/lib/businessDataProtection.js';

const TARGET_MONTH = '2026-05';
const IMPORT_MODE = 'incremental';
const IMPORT_MODULE = 'may-order-details';
const SOURCE_WORKBOOKS = new Set(['Book1.xlsx', 'Book2.xlsx']);
const ONLINE_CHANNEL_KEY = 'online';
const SOUTH_CHANNEL_KEY = 'south';
const AGENT_CHANNEL_KEY = 'agent';
const ONLINE_DEPARTMENT_CODE = 'online-sales';
const SOUTH_DEPARTMENT_CODE = 'south-sales';
const AGENT_DEPARTMENT_CODE = 'agent-sales';

const BOOK2_SHEET_CONFIG = {
  黄李莉: { date: 0, customer: 1, owner: 2, version: 3, order: 4, price: 5, refund: 6, purchaseType: 8, channelKey: ONLINE_CHANNEL_KEY },
  陈妙敏: { date: 0, source: 1, purchaseType: 2, customer: 3, group: 4, owner: 5, version: 6, order: 7, price: 8, refund: 9, channelKey: ONLINE_CHANNEL_KEY },
  张栩鸿: { date: 0, group: 1, owner: 2, version: 3, purchaseType: 4, order: 5, price: 7, refund: 8, source: 11, channelKey: ONLINE_CHANNEL_KEY },
  郑晓敏: { date: 1, source: 2, customer: 3, group: 4, owner: 5, version: 6, order: 8, price: 9, refund: 10, channelKey: ONLINE_CHANNEL_KEY },
  闫文文: { date: 0, group: 1, purchaseType: 2, version: 3, owner: 4, customer: 5, order: 6, price: 7, refund: 8, note: 9, channelKey: ONLINE_CHANNEL_KEY },
  陈浩锐: { date: 0, group: 1, customer: 2, version: 3, purchaseType: 4, owner: 5, order: 6, price: 7, refund: 9, channelKey: ONLINE_CHANNEL_KEY },
  林宝庆: { date: 0, group: 1, purchaseType: 2, version: 3, owner: 4, customer: 5, order: 6, price: 7, refund: 9, channelKey: ONLINE_CHANNEL_KEY },
  华南志华: { date: 1, customer: 2, version: 3, order: 4, price: 5, refund: null, note: 9, channelKey: SOUTH_CHANNEL_KEY },
};

export class MayOrderDetailsImportError extends Error {
  constructor(message, { code = 'MAY_ORDER_IMPORT_INVALID', statusCode = 400, details = null } = {}) {
    super(message);
    this.name = 'MayOrderDetailsImportError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

function requiredInsertId(result, target) {
  const value = String(result?.insertId ?? '');
  if (!/^[1-9]\d*$/.test(value)) {
    throw new MayOrderDetailsImportError(`${target} 未返回有效自增主键`, {
      code: 'MAY_ORDER_IMPORT_ID_MISSING',
      statusCode: 500,
    });
  }
  return value;
}

function normalizedOrderNo(value) {
  return String(value ?? '').normalize('NFKC').trim();
}

function orderConflict(message, details = null) {
  return new MayOrderDetailsImportError(message, {
    code: 'MAY_ORDER_NO_CONFLICT',
    statusCode: 409,
    details,
  });
}

function validateImportRows(rows, mode) {
  if (mode !== IMPORT_MODE) {
    throw new MayOrderDetailsImportError('5 月订单导入只支持增量模式，不会按月份或工作簿删除、替换现有订单', {
      code: 'MAY_ORDER_IMPORT_MODE_UNSUPPORTED',
    });
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new MayOrderDetailsImportError('5 月订单工作簿没有可导入的正式订单；为防止误操作，未连接数据库也未写入批次', {
      code: 'EMPTY_MAY_ORDER_IMPORT',
    });
  }
  return rows.map((row, index) => {
    const rowNumber = row?.source_row_no ?? index + 1;
    const orderNo = normalizedOrderNo(row?.order_no);
    if (!orderNo || orderNo.length > 100) {
      throw new MayOrderDetailsImportError(`5 月订单第 ${rowNumber} 行缺少有效订单号`, {
        code: 'MAY_ORDER_NO_REQUIRED',
        details: { rowNumber },
      });
    }
    if (String(row?.stat_date || '').slice(0, 7) !== TARGET_MONTH) {
      throw new MayOrderDetailsImportError(`5 月订单第 ${rowNumber} 行业务日期不属于 ${TARGET_MONTH}`, {
        code: 'MAY_ORDER_DATE_OUT_OF_SCOPE',
        details: { rowNumber, statDate: row?.stat_date ?? null },
      });
    }
    if (!SOURCE_WORKBOOKS.has(String(row?.source_workbook || '')) || !String(row?.source_sheet || '').trim()) {
      throw new MayOrderDetailsImportError(`5 月订单第 ${rowNumber} 行来源工作簿或工作表非法`, {
        code: 'MAY_ORDER_SOURCE_INVALID',
        details: { rowNumber },
      });
    }
    if (!/^[0-9a-f]{64}$/i.test(String(row?.source_row_hash || ''))) {
      throw new MayOrderDetailsImportError(`5 月订单第 ${rowNumber} 行来源哈希非法`, {
        code: 'MAY_ORDER_SOURCE_HASH_INVALID',
        details: { rowNumber },
      });
    }
    return { ...row, order_no: orderNo };
  });
}

function text(value) {
  const normalized = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  return normalized || null;
}

function numberValue(value) {
  if (value == null || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function excelDate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  }
  const raw = text(value);
  if (!raw) return null;
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  match = raw.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (match) return `2026-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
  return null;
}

function sourceRowHash(row) {
  return createHash('sha256').update(JSON.stringify([
    row.source_workbook,
    row.source_sheet,
    row.source_row_no,
    row.stat_date,
    row.sales_name_raw,
    row.channel_key,
    row.order_no,
    row.customer_name,
    row.sales_amount_yuan,
    row.refund_amount_yuan,
  ])).digest('hex');
}

function orderType(versionName, purchaseType, refundAmount, salesAmount) {
  const combined = `${versionName ?? ''} ${purchaseType ?? ''}`;
  if (refundAmount > 0 && salesAmount <= 0) return 'refund';
  if (/续费/.test(combined)) return 'renewal';
  if (/充值|算力|增购/.test(combined)) return 'recharge';
  if (/新签|升级|转正/.test(combined)) return 'new';
  return 'self_operated';
}

function inferVersion(row) {
  return row.map((value) => text(value)).find((value) => /创世|至尊|卓越|启航|旗舰|定制|充值|算力/.test(value ?? '')) ?? null;
}

function headerIndexes(header) {
  const indexes = {};
  header.forEach((value, index) => {
    const label = text(value) ?? '';
    if (/付款日期|日期|转账日期/.test(label) && indexes.date == null) indexes.date = index;
    if (/客户|店铺|企微客户群/.test(label) && indexes.customer == null) indexes.customer = index;
    if (/版本/.test(label) && indexes.version == null) indexes.version = index;
    if (/新签|购买类型/.test(label) && indexes.purchaseType == null) indexes.purchaseType = index;
    if (/订单号|银行流水号/.test(label) && indexes.order == null) indexes.order = index;
    if (/价格|金额/.test(label) && indexes.price == null) indexes.price = index;
    if (/退款/.test(label) && indexes.refund == null) indexes.refund = index;
    if (/备注/.test(label) && indexes.note == null) indexes.note = index;
  });
  return indexes;
}

function isTrialRow(row) {
  return row.some((value) => /试用/.test(text(value) ?? ''));
}

function parseBook1(buffer, fileName) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const rows = [];
  for (const sheetName of workbook.SheetNames) {
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true, blankrows: false });
    const indexes = headerIndexes(sheetRows[1] ?? []);
    if (indexes.date == null || indexes.price == null) continue;
    for (let index = 2; index < sheetRows.length; index += 1) {
      const row = sheetRows[index];
      if (row.some((value) => text(value) === '合计') || isTrialRow(row)) continue;
      const statDate = excelDate(row[indexes.date]);
      const salesAmount = numberValue(row[indexes.price]);
      if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH || !salesAmount) continue;
      const versionName = text(row[indexes.version]) ?? inferVersion(row);
      const purchaseType = text(row[indexes.purchaseType]);
      const parsed = {
        stat_date: statDate,
        sales_name_raw: sheetName,
        channel_key: AGENT_CHANNEL_KEY,
        channel_name_raw: '代理',
        version_name_raw: versionName,
        order_no: text(row[indexes.order]),
        customer_name: text(row[indexes.customer]),
        wechat_group_name: text(row[indexes.customer]),
        system_owner_name: text(row[0]) ?? sheetName,
        sales_amount_yuan: salesAmount,
        price_amount_yuan: salesAmount,
        refund_amount_yuan: 0,
        order_type: orderType(versionName, purchaseType, 0, salesAmount),
        remark: text(row[indexes.note]),
        other_note: null,
        source_workbook: fileName,
        source_sheet: sheetName,
        source_row_no: index + 1,
      };
      parsed.source_row_hash = sourceRowHash(parsed);
      rows.push(parsed);
    }
  }
  return rows;
}

function parseBook2(buffer, fileName) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const rows = [];
  for (const sheetName of workbook.SheetNames) {
    const config = BOOK2_SHEET_CONFIG[sheetName];
    if (!config) continue;
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true, blankrows: false });
    for (let index = 1; index < sheetRows.length; index += 1) {
      const row = sheetRows[index];
      if (row.some((value) => ['合计', '总额'].includes(text(value))) || isTrialRow(row)) continue;
      const statDate = excelDate(row[config.date]);
      const salesAmount = numberValue(row[config.price]);
      const refundAmount = config.refund == null ? 0 : numberValue(row[config.refund]);
      if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH || (!salesAmount && !refundAmount)) continue;
      const rowText = row.map((value) => text(value) ?? '').join('|');
      const channelKey = /代理/.test(rowText) ? AGENT_CHANNEL_KEY : config.channelKey;
      const versionName = text(row[config.version]) ?? inferVersion(row);
      const parsed = {
        stat_date: statDate,
        sales_name_raw: sheetName,
        channel_key: channelKey,
        channel_name_raw: channelKey === AGENT_CHANNEL_KEY ? '代理' : channelKey === SOUTH_CHANNEL_KEY ? '线下-华南' : '线上自营',
        version_name_raw: versionName,
        order_no: text(row[config.order]),
        customer_name: text(row[config.customer]) ?? text(row[config.group]),
        wechat_group_name: text(row[config.group]) ?? text(row[config.customer]),
        system_owner_name: text(row[config.owner]),
        sales_amount_yuan: salesAmount,
        price_amount_yuan: salesAmount,
        refund_amount_yuan: refundAmount,
        order_type: orderType(versionName, text(row[config.purchaseType]), refundAmount, salesAmount),
        remark: text(row[config.note]),
        other_note: text(row[config.source]),
        source_workbook: fileName,
        source_sheet: sheetName,
        source_row_no: index + 1,
      };
      parsed.source_row_hash = sourceRowHash(parsed);
      rows.push(parsed);
    }
  }
  return rows;
}

async function ensureChannel(connection, channelKey) {
  const rows = await queryRows(connection, 'SELECT CAST(channel_id AS CHAR) AS channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [channelKey]);
  if (rows[0]) return rows[0].channel_id;
  const names = { [ONLINE_CHANNEL_KEY]: '线上', [SOUTH_CHANNEL_KEY]: '华南线下', [AGENT_CHANNEL_KEY]: '代理' };
  const [result] = await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (?, ?, NULL, 1)',
    [channelKey, names[channelKey] ?? channelKey],
  );
  return requiredInsertId(result, 'dim_channel');
}

async function departmentId(connection, channelKey) {
  const codes = { [ONLINE_CHANNEL_KEY]: ONLINE_DEPARTMENT_CODE, [SOUTH_CHANNEL_KEY]: SOUTH_DEPARTMENT_CODE, [AGENT_CHANNEL_KEY]: AGENT_DEPARTMENT_CODE };
  const rows = await queryRows(connection, 'SELECT CAST(department_id AS CHAR) AS department_id FROM dim_department WHERE department_code = ? LIMIT 1', [codes[channelKey]]);
  return rows[0]?.department_id ?? null;
}

async function ensureStaff(connection, namesByChannel) {
  const mapping = new Map();
  for (const [name, channelKey] of namesByChannel) {
    const existing = await queryRows(connection, 'SELECT CAST(staff_id AS CHAR) AS staff_id FROM dim_staff WHERE staff_name = ? LIMIT 1', [name]);
    const deptId = await departmentId(connection, channelKey);
    if (existing[0]) {
      await connection.execute(
        'UPDATE dim_staff SET department_id = COALESCE(department_id, ?), channel_key = ?, is_sales = 1, is_enabled = 1 WHERE staff_id = ?',
        [deptId, channelKey, existing[0].staff_id],
      );
      mapping.set(name, existing[0].staff_id);
      continue;
    }
    const staffCode = `may-${createHash('sha1').update(name).digest('hex').slice(0, 12)}`;
    const [result] = await connection.execute(
      'INSERT INTO dim_staff (staff_code, staff_name, department_id, channel_key, is_sales, is_enabled) VALUES (?, ?, ?, ?, 1, 1)',
      [staffCode, name, deptId, channelKey],
    );
    mapping.set(name, requiredInsertId(result, 'dim_staff'));
  }
  return mapping;
}

async function ensureVersion(connection, rawName) {
  if (!rawName) return null;
  const existing = await queryRows(connection, 'SELECT CAST(version_id AS CHAR) AS version_id FROM dim_product_version WHERE version_name = ? LIMIT 1', [rawName]);
  if (existing[0]) return existing[0].version_id;
  const versionKey = `may-${createHash('sha1').update(rawName).digest('hex').slice(0, 12)}`;
  const [result] = await connection.execute(
    'INSERT INTO dim_product_version (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled) VALUES (?, ?, 0, ?, 999, 0, 1)',
    [versionKey, rawName, /充值|算力|增购/.test(rawName) ? '增购包' : '主版本'],
  );
  return requiredInsertId(result, 'dim_product_version');
}

async function assertImportSchema(connection) {
  const columns = await queryRows(
    connection,
    "SELECT COLUMN_NAME, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'",
  );
  const columnByName = new Map(columns.map((row) => [String(row.COLUMN_NAME), row]));
  const requiredColumns = ['record_uid', 'order_no', 'source_row_hash', 'source_workbook', 'source_sheet', 'import_batch_id'];
  const missingColumns = requiredColumns.filter((name) => !columnByName.has(name));
  const indexes = await queryRows(
    connection,
    "SELECT INDEX_NAME, NON_UNIQUE FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'",
  );
  const hasGlobalOrderKey = indexes.some((row) => (
    row.INDEX_NAME === 'uq_fact_revenue_order_order_no' && Number(row.NON_UNIQUE ?? 0) === 0
  ));
  if (missingColumns.length || columnByName.get('order_no')?.IS_NULLABLE !== 'NO' || !hasGlobalOrderKey) {
    throw new MayOrderDetailsImportError('fact_revenue_order 尚未启用全局订单号唯一约束，请先执行 npm run db:migrate', {
      code: 'MAY_ORDER_IMPORT_SCHEMA_OUTDATED',
      statusCode: 409,
    });
  }
}

async function duplicateOrderNumbers(connection, rows) {
  const orderNumbers = rows.map((row) => row.order_no);
  const duplicates = await queryRows(connection, `
    SELECT candidate.order_no COLLATE utf8mb4_0900_ai_ci AS order_no
      FROM JSON_TABLE(?, '$[*]' COLUMNS (order_no varchar(100) PATH '$')) candidate
     GROUP BY candidate.order_no COLLATE utf8mb4_0900_ai_ci
    HAVING COUNT(*) > 1
  `, [JSON.stringify(orderNumbers)]);
  if (duplicates.length) {
    throw orderConflict(
      `本次 5 月订单工作簿存在重复订单号：${duplicates.map((row) => row.order_no).join('、')}；未写入任何数据`,
      { orderNumbers: duplicates.map((row) => String(row.order_no)) },
    );
  }
  return orderNumbers;
}

function existingOrderSource(row) {
  if (isCustomerWorkbookRevenueOrder(row.source_sheet, row.import_batch_id)) return 'customer_workbook';
  if (SOURCE_WORKBOOKS.has(row.source_workbook) && row.import_module === IMPORT_MODULE) return 'may_order_details';
  return 'unknown';
}

async function lockExistingOrders(connection, rows, orderNumbers) {
  const matches = [];
  for (const [index, row] of rows.entries()) {
    const orderNo = orderNumbers[index];
    const existingRows = await queryRows(connection, `
      SELECT CAST(existing.order_id AS CHAR) AS order_id, existing.record_uid,
             existing.order_no, CAST(YEAR(existing.stat_date) AS CHAR) AS revenue_year,
             existing.source_workbook, existing.source_sheet, existing.import_batch_id, existing.source_row_hash,
             batch.module AS import_module, existing.order_no = ? AS order_no_matches
        FROM fact_revenue_order existing
        LEFT JOIN import_batch batch ON batch.batch_id = existing.import_batch_id
       WHERE existing.order_no = ? OR existing.source_row_hash = ?
       FOR UPDATE
    `, [orderNo, orderNo, row.source_row_hash]);
    if (existingRows.length > 1) {
      throw orderConflict(`订单号 ${orderNo} 与来源行哈希指向不同记录，为避免覆盖错误数据已停止导入`, {
        orderNo,
        sourceRowHash: row.source_row_hash,
      });
    }
    const existing = existingRows[0] || null;
    if (!existing) {
      matches.push(null);
      continue;
    }
    if (Number(existing.order_no_matches) !== 1) {
      throw orderConflict(`订单号 ${orderNo} 的来源行哈希已被其他订单占用，未写入任何数据`, {
        orderNo,
        existingOrderNo: existing.order_no,
        sourceRowHash: row.source_row_hash,
      });
    }
    const source = existingOrderSource(existing);
    if (source === 'customer_workbook') {
      throw orderConflict(`订单号 ${orderNo} 属于受保护的客户工作簿数据，5 月订单导入不得覆盖`, {
        orderNo,
        sourceWorkbook: existing.source_workbook,
        sourceSheet: existing.source_sheet,
      });
    }
    if (source === 'unknown') {
      throw orderConflict(
        `订单号 ${orderNo} 已被非 5 月明细导入来源占用：${existing.source_workbook || '其他来源'} / ${existing.source_sheet || '未知工作表'}`,
        { orderNo, sourceWorkbook: existing.source_workbook, sourceSheet: existing.source_sheet },
      );
    }
    matches.push(existing);
  }
  return matches;
}

async function correctionRecordUidsForOrderNumbers(connection, orderNumbers) {
  const rows = await queryRows(connection, `
    SELECT item.record_uid
      FROM business_daily_change_set change_set
      JOIN business_daily_change_item item ON item.change_set_id = change_set.change_set_id
      JOIN JSON_TABLE(?, '$[*]' COLUMNS (order_no varchar(100) PATH '$')) candidate
        ON candidate.order_no COLLATE utf8mb4_0900_ai_ci
             = JSON_UNQUOTE(JSON_EXTRACT(item.before_json, '$.order_no')) COLLATE utf8mb4_0900_ai_ci
        OR candidate.order_no COLLATE utf8mb4_0900_ai_ci
             = JSON_UNQUOTE(JSON_EXTRACT(item.after_json, '$.order_no')) COLLATE utf8mb4_0900_ai_ci
     WHERE item.dataset_key = 'revenue_order'
       AND change_set.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')
       AND change_set.reverted_by_change_set_id IS NULL
       AND item.superseded_at IS NULL
  `, [JSON.stringify(orderNumbers)]);
  return rows.map((row) => String(row.record_uid || '')).filter(Boolean);
}

async function importedOrderRecordUids(connection, orderNumbers) {
  const rows = await queryRows(connection, `
    SELECT record_uid
      FROM fact_revenue_order
     WHERE order_no IN (${orderNumbers.map(() => '?').join(', ')})
  `, orderNumbers);
  const recordUids = rows.map((row) => String(row.record_uid || '')).filter(Boolean);
  if (recordUids.length !== orderNumbers.length) {
    throw new MayOrderDetailsImportError('5 月订单写入后无法完整定位记录，已回滚整批导入', {
      code: 'MAY_ORDER_IMPORT_RESULT_INCOMPLETE',
      statusCode: 500,
    });
  }
  return recordUids;
}

export async function persistMayOrderDetails(connection, inputRows, { mode = IMPORT_MODE } = {}) {
  const rows = validateImportRows(inputRows, mode);
  return withBusinessWriteLock(connection, async () => {
    await assertImportSchema(connection);
    await connection.beginTransaction();
    try {
      const orderNumbers = await duplicateOrderNumbers(connection, rows);
      const existingOrders = await lockExistingOrders(connection, rows, orderNumbers);
      const correctionRecordUids = await correctionRecordUidsForOrderNumbers(connection, orderNumbers);
      const affectedRevenueYears = new Set([TARGET_MONTH.slice(0, 4)]);
      existingOrders.forEach((row) => {
        const year = String(row?.revenue_year || '');
        if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
      });
      const channelMap = new Map();
      for (const channelKey of new Set(rows.map((row) => row.channel_key))) {
        channelMap.set(channelKey, await ensureChannel(connection, channelKey));
      }
      const namesByChannel = new Map(rows.map((row) => [row.sales_name_raw, row.channel_key]));
      const staffMap = await ensureStaff(connection, namesByChannel);
      const versionMap = new Map();
      for (const rawName of new Set(rows.map((row) => row.version_name_raw).filter(Boolean))) {
        versionMap.set(rawName, await ensureVersion(connection, rawName));
      }
      const [batchResult] = await connection.execute(
        'INSERT INTO import_batch (module, file_name, total_rows, success_rows, failed_rows, created_at) VALUES (?, ?, ?, ?, 0, NOW())',
        [IMPORT_MODULE, 'Book1.xlsx + Book2.xlsx', rows.length, rows.length],
      );
      const batchId = requiredInsertId(batchResult, 'import_batch');
      let insertedRows = 0;
      let updatedRows = 0;
      for (const [index, row] of rows.entries()) {
        const commonValues = [
          row.stat_date, staffMap.get(row.sales_name_raw) ?? null, row.sales_name_raw,
          channelMap.get(row.channel_key) ?? null, row.channel_name_raw,
          versionMap.get(row.version_name_raw) ?? null, row.version_name_raw,
          row.customer_name, row.wechat_group_name, row.system_owner_name, row.sales_amount_yuan,
          row.price_amount_yuan, row.refund_amount_yuan, row.order_type, row.remark, row.other_note,
          row.source_workbook, row.source_sheet, row.source_row_no, batchId, row.source_row_hash,
        ];
        try {
          if (existingOrders[index]) {
            await connection.execute(`
              UPDATE fact_revenue_order
                 SET stat_date = ?, staff_id = ?, sales_name_raw = ?, channel_id = ?, channel_name_raw = ?,
                     version_id = ?, version_name_raw = ?, customer_name = ?, wechat_group_name = ?,
                     system_owner_name = ?, sales_amount_yuan = ?, price_amount_yuan = ?,
                     refund_amount_yuan = ?, order_type = ?, remark = ?, other_note = ?,
                     source_workbook = ?, source_sheet = ?, source_row_no = ?, import_batch_id = ?,
                     source_row_hash = ?
               WHERE order_id = ?
            `, [...commonValues, String(existingOrders[index].order_id)]);
            updatedRows += 1;
          } else {
            await connection.execute(`
              INSERT INTO fact_revenue_order (
                stat_date, staff_id, sales_name_raw, channel_id, channel_name_raw, version_id, version_name_raw,
                order_no, customer_name, wechat_group_name, system_owner_name, sales_amount_yuan,
                price_amount_yuan, refund_amount_yuan, order_type, remark, other_note, source_workbook,
                source_sheet, source_row_no, import_batch_id, source_row_hash
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [...commonValues.slice(0, 7), orderNumbers[index], ...commonValues.slice(7)]);
            insertedRows += 1;
          }
        } catch (error) {
          if (error?.code !== 'ER_DUP_ENTRY') throw error;
          throw orderConflict(`订单号 ${orderNumbers[index]} 在预检后发生并发冲突，未写入任何数据`, {
            orderNo: orderNumbers[index],
            sourceRowHash: row.source_row_hash,
          });
        }
      }
      const importedRecordUids = await importedOrderRecordUids(connection, orderNumbers);
      const affectedRecordUids = [...new Set([
        ...existingOrders.map((row) => String(row?.record_uid || '')).filter(Boolean),
        ...correctionRecordUids,
        ...importedRecordUids,
      ])].sort();
      await supersedeCorrectionsForDatasets(connection, {
        datasets: ['revenue_order', 'revenue_daily'],
        source: `${IMPORT_MODULE}:${batchId}`,
        actorUserId: null,
        auditId: null,
        coverageByDataset: {
          revenue_order: { recordUids: affectedRecordUids },
          revenue_daily: { years: [...affectedRevenueYears].sort() },
        },
      });
      await connection.commit();
      return {
        batchId,
        importedRows: rows.length,
        insertedRows,
        updatedRows,
        mode: IMPORT_MODE,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

export function parseMayOrderWorkbooks(book1Buffer, book2Buffer) {
  return [
    ...parseBook1(book1Buffer, 'Book1.xlsx'),
    ...parseBook2(book2Buffer, 'Book2.xlsx'),
  ];
}

const args = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && args.length >= 2) {
  loadLocalEnv(path.resolve('.'));
  const rows = parseMayOrderWorkbooks(await fs.readFile(args[0]), await fs.readFile(args[1]));
  const connection = await createDbConnection();
  try {
    const result = await persistMayOrderDetails(connection, rows);
    const summary = rows.reduce((acc, row) => {
      const key = row.channel_key;
      acc[key] ??= { rows: 0, gross: 0, refund: 0 };
      acc[key].rows += 1;
      acc[key].gross += row.sales_amount_yuan;
      acc[key].refund += row.refund_amount_yuan;
      return acc;
    }, {});
    console.log(JSON.stringify({ ...result, summary }, null, 2));
  } finally {
    await connection.end();
  }
}
