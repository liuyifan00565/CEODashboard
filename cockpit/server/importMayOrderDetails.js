import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { withBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { loadLocalEnv } from './env.js';

const TARGET_MONTH = '2026-05';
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
  const rows = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [channelKey]);
  if (rows[0]) return rows[0].channel_id;
  const names = { [ONLINE_CHANNEL_KEY]: '线上', [SOUTH_CHANNEL_KEY]: '华南线下', [AGENT_CHANNEL_KEY]: '代理' };
  const [result] = await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (?, ?, NULL, 1)',
    [channelKey, names[channelKey] ?? channelKey],
  );
  return result.insertId;
}

async function departmentId(connection, channelKey) {
  const codes = { [ONLINE_CHANNEL_KEY]: ONLINE_DEPARTMENT_CODE, [SOUTH_CHANNEL_KEY]: SOUTH_DEPARTMENT_CODE, [AGENT_CHANNEL_KEY]: AGENT_DEPARTMENT_CODE };
  const rows = await queryRows(connection, 'SELECT department_id FROM dim_department WHERE department_code = ? LIMIT 1', [codes[channelKey]]);
  return rows[0]?.department_id ?? null;
}

async function ensureStaff(connection, namesByChannel) {
  const mapping = new Map();
  for (const [name, channelKey] of namesByChannel) {
    const existing = await queryRows(connection, 'SELECT staff_id FROM dim_staff WHERE staff_name = ? LIMIT 1', [name]);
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
    mapping.set(name, result.insertId);
  }
  return mapping;
}

async function ensureVersion(connection, rawName) {
  if (!rawName) return null;
  const existing = await queryRows(connection, 'SELECT version_id FROM dim_product_version WHERE version_name = ? LIMIT 1', [rawName]);
  if (existing[0]) return existing[0].version_id;
  const versionKey = `may-${createHash('sha1').update(rawName).digest('hex').slice(0, 12)}`;
  const [result] = await connection.execute(
    'INSERT INTO dim_product_version (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled) VALUES (?, ?, 0, ?, 999, 0, 1)',
    [versionKey, rawName, /充值|算力|增购/.test(rawName) ? '增购包' : '主版本'],
  );
  return result.insertId;
}

export async function persistMayOrderDetails(connection, rows) {
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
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
        ['may-order-details', 'Book1.xlsx + Book2.xlsx', rows.length, rows.length],
      );
      const batchId = String(batchResult.insertId);
      for (const row of rows) {
        await connection.execute(`
          INSERT INTO fact_revenue_order (
            stat_date, staff_id, sales_name_raw, channel_id, channel_name_raw, version_id, version_name_raw,
            order_no, customer_name, wechat_group_name, system_owner_name, sales_amount_yuan, price_amount_yuan,
            refund_amount_yuan, order_type, remark, other_note, source_workbook, source_sheet, source_row_no,
            import_batch_id, source_row_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            stat_date = VALUES(stat_date), staff_id = VALUES(staff_id), channel_id = VALUES(channel_id),
            channel_name_raw = VALUES(channel_name_raw), version_id = VALUES(version_id),
            sales_amount_yuan = VALUES(sales_amount_yuan), price_amount_yuan = VALUES(price_amount_yuan),
            refund_amount_yuan = VALUES(refund_amount_yuan), order_type = VALUES(order_type),
            remark = VALUES(remark), other_note = VALUES(other_note), import_batch_id = VALUES(import_batch_id)
        `, [
          row.stat_date, staffMap.get(row.sales_name_raw) ?? null, row.sales_name_raw,
          channelMap.get(row.channel_key) ?? null, row.channel_name_raw,
          versionMap.get(row.version_name_raw) ?? null, row.version_name_raw, row.order_no,
          row.customer_name, row.wechat_group_name, row.system_owner_name, row.sales_amount_yuan,
          row.price_amount_yuan, row.refund_amount_yuan, row.order_type, row.remark, row.other_note,
          row.source_workbook, row.source_sheet, row.source_row_no, batchId, row.source_row_hash,
        ]);
      }
      await connection.commit();
      return { batchId, importedRows: rows.length };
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
