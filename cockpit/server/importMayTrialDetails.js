import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { withBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { loadLocalEnv } from './env.js';

const TARGET_MONTH = '2026-05';
const DATA_ORIGIN = 'may_trial_orders';
const TRIAL_DAYS = 14;
const ONLINE_CHANNEL_KEY = 'online';
const SOUTH_CHANNEL_KEY = 'south';
const AGENT_CHANNEL_KEY = 'agent';

const BOOK2_SHEET_CONFIG = {
  黄李莉: { date: 0, customer: 1, owner: 2, version: 3, order: 4, price: 5, channelKey: ONLINE_CHANNEL_KEY },
  陈妙敏: { date: 0, source: 1, purchaseType: 2, customer: 3, group: 4, owner: 5, version: 6, order: 7, price: 8, channelKey: ONLINE_CHANNEL_KEY },
  张栩鸿: { date: 0, group: 1, owner: 2, version: 3, purchaseType: 4, order: 5, price: 7, source: 11, channelKey: ONLINE_CHANNEL_KEY },
  郑晓敏: { date: 1, source: 2, customer: 3, group: 4, owner: 5, version: 6, order: 8, price: 9, channelKey: ONLINE_CHANNEL_KEY },
  闫文文: { date: 0, group: 1, purchaseType: 2, version: 3, owner: 4, customer: 5, order: 6, price: 7, note: 9, channelKey: ONLINE_CHANNEL_KEY },
  陈浩锐: { date: 0, group: 1, customer: 2, version: 3, purchaseType: 4, owner: 5, order: 6, price: 7, channelKey: ONLINE_CHANNEL_KEY },
  林宝庆: { date: 0, group: 1, purchaseType: 2, version: 3, owner: 4, customer: 5, order: 6, price: 7, channelKey: ONLINE_CHANNEL_KEY },
  华南志华: { date: 1, customer: 2, version: 3, order: 4, price: 5, note: 9, channelKey: SOUTH_CHANNEL_KEY },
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

function addDays(dateString, days) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function stableCode(prefix, value, length = 32) {
  return `${prefix}-${createHash('sha256').update(String(value)).digest('hex').slice(0, length)}`;
}

function normalizeKey(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

function headerIndexes(header) {
  const indexes = {};
  header.forEach((value, index) => {
    const label = text(value) ?? '';
    if (/付款日期|日期|转账日期/.test(label) && indexes.date == null) indexes.date = index;
    if (/客户|店铺|企微客户群/.test(label) && indexes.customer == null) indexes.customer = index;
    if (/版本/.test(label) && indexes.version == null) indexes.version = index;
    if (/订单号|银行流水号/.test(label) && indexes.order == null) indexes.order = index;
    if (/价格|金额/.test(label) && indexes.price == null) indexes.price = index;
    if (/备注/.test(label) && indexes.note == null) indexes.note = index;
  });
  return indexes;
}

function isTrialRow(row) {
  return row.some((value) => /试用/.test(text(value) ?? ''));
}

function trialStatus(row, price) {
  const body = row.map((value) => text(value) ?? '').join('|');
  return /已退款|退款/.test(body) && price <= 0 ? 'cancelled' : 'active';
}

function makeTrial({ fileName, sheetName, row, rowIndex, statDate, channelKey, customerName, groupName, ownerName, versionName, price }) {
  const status = trialStatus(row, price);
  const expiryDate = addDays(statDate, TRIAL_DAYS);
  const rowSeed = `${fileName}|${sheetName}|${rowIndex + 1}`;
  const customerSeed = normalizeKey(customerName || groupName || rowSeed);
  return {
    trial_code: stableCode('may-trial', rowSeed),
    customer_code: stableCode('may-customer', customerSeed),
    customer_name: customerName || groupName || `${sheetName} ${rowIndex + 1}`,
    channel_key: channelKey,
    expected_version_name: versionName || '试用版',
    expected_price_yuan: price || null,
    trial_start_date: statDate,
    base_expiry_date: expiryDate,
    current_expiry_date: expiryDate,
    cancelled_at: status === 'cancelled' ? `${statDate} 00:00:00` : null,
    status,
    behavior_at: `${statDate} 00:00:00`,
    payload_json: JSON.stringify({
      source_workbook: fileName,
      source_sheet: sheetName,
      source_row_no: rowIndex + 1,
      owner_name: ownerName,
      order_no: text(row.find((value) => String(value ?? '').length > 8 && /[A-Za-z0-9]/.test(String(value)))),
      raw: row,
    }),
  };
}

function parseBook1Trials(buffer, fileName) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const trials = [];
  for (const sheetName of workbook.SheetNames) {
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true, blankrows: false });
    const indexes = headerIndexes(sheetRows[1] ?? []);
    if (indexes.date == null) continue;
    for (let index = 2; index < sheetRows.length; index += 1) {
      const row = sheetRows[index];
      if (row.some((value) => text(value) === '合计') || !isTrialRow(row)) continue;
      const statDate = excelDate(row[indexes.date]);
      if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH) continue;
      trials.push(makeTrial({
        fileName,
        sheetName,
        row,
        rowIndex: index,
        statDate,
        channelKey: AGENT_CHANNEL_KEY,
        customerName: text(row[indexes.customer]),
        groupName: text(row[indexes.customer]),
        ownerName: text(row[0]) ?? sheetName,
        versionName: text(row[indexes.version]) ?? '试用版',
        price: numberValue(row[indexes.price]),
      }));
    }
  }
  return trials;
}

function parseBook2Trials(buffer, fileName) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const trials = [];
  for (const sheetName of workbook.SheetNames) {
    const config = BOOK2_SHEET_CONFIG[sheetName];
    if (!config) continue;
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true, blankrows: false });
    for (let index = 1; index < sheetRows.length; index += 1) {
      const row = sheetRows[index];
      if (row.some((value) => ['合计', '总额'].includes(text(value))) || !isTrialRow(row)) continue;
      const statDate = excelDate(row[config.date]);
      if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH) continue;
      const rowText = row.map((value) => text(value) ?? '').join('|');
      const channelKey = /代理/.test(rowText) ? AGENT_CHANNEL_KEY : config.channelKey;
      trials.push(makeTrial({
        fileName,
        sheetName,
        row,
        rowIndex: index,
        statDate,
        channelKey,
        customerName: text(row[config.customer]) ?? text(row[config.group]),
        groupName: text(row[config.group]) ?? text(row[config.customer]),
        ownerName: text(row[config.owner]),
        versionName: text(row[config.version]) ?? '试用版',
        price: numberValue(row[config.price]),
      }));
    }
  }
  return trials;
}

async function ensureChannel(connection, channelKey) {
  const rows = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [channelKey]);
  if (rows[0]) return rows[0].channel_id;
  const names = { online: '线上', south: '华南线下', agent: '代理' };
  const [result] = await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (?, ?, NULL, 1)',
    [channelKey, names[channelKey] ?? channelKey],
  );
  return result.insertId;
}

async function ensureTrialVersion(connection, rawName) {
  const versionName = rawName || '试用版';
  const existing = await queryRows(connection, 'SELECT version_id FROM dim_product_version WHERE version_name = ? LIMIT 1', [versionName]);
  if (existing[0]) return existing[0].version_id;
  const versionKey = versionName === '试用版' ? 'trial' : stableCode('may-trial-version', normalizeKey(versionName), 16);
  const [result] = await connection.execute(
    `INSERT INTO dim_product_version
       (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled)
     VALUES (?, ?, 299, 'trial', 998, 1, 1)
     ON CONFLICT (version_key) DO UPDATE SET
       version_name = EXCLUDED.version_name, is_trial = 1, is_enabled = 1`,
    [versionKey, versionName],
  );
  return result.insertId;
}

export function parseMayTrialWorkbooks(book1Buffer, book2Buffer) {
  return [
    ...parseBook1Trials(book1Buffer, 'Book1.xlsx'),
    ...parseBook2Trials(book2Buffer, 'Book2.xlsx'),
  ];
}

export async function persistMayTrialDetails(connection, trials) {
  if (!Array.isArray(trials) || !trials.length) {
    const error = new Error('5 月试用明细没有可导入记录，数据库未发生变化');
    error.code = 'EMPTY_MAY_TRIAL_IMPORT';
    error.statusCode = 400;
    throw error;
  }
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const channelMap = new Map();
      for (const channelKey of new Set(trials.map((trial) => trial.channel_key))) {
        channelMap.set(channelKey, await ensureChannel(connection, channelKey));
      }
      const versionMap = new Map();
      for (const versionName of new Set(trials.map((trial) => trial.expected_version_name).filter(Boolean))) {
        versionMap.set(versionName, await ensureTrialVersion(connection, versionName));
      }
      for (const trial of trials) {
        await connection.execute(`
          INSERT INTO fact_presale_trial (
            trial_code, customer_code, customer_name, channel_id, account_opened_date,
            expected_version_id, expected_price_yuan, trial_start_date, base_expiry_date,
            current_expiry_date, total_extension_days, cancelled_at, status, data_origin
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
          ON CONFLICT (trial_code) DO UPDATE SET
            customer_code = EXCLUDED.customer_code, customer_name = EXCLUDED.customer_name,
            channel_id = EXCLUDED.channel_id, account_opened_date = EXCLUDED.account_opened_date,
            expected_version_id = EXCLUDED.expected_version_id, expected_price_yuan = EXCLUDED.expected_price_yuan,
            trial_start_date = EXCLUDED.trial_start_date, base_expiry_date = EXCLUDED.base_expiry_date,
            current_expiry_date = EXCLUDED.current_expiry_date, cancelled_at = EXCLUDED.cancelled_at,
            status = EXCLUDED.status, data_origin = EXCLUDED.data_origin
        `, [
          trial.trial_code, trial.customer_code, trial.customer_name, channelMap.get(trial.channel_key),
          trial.trial_start_date, versionMap.get(trial.expected_version_name) ?? null, trial.expected_price_yuan,
          trial.trial_start_date, trial.base_expiry_date, trial.current_expiry_date,
          trial.cancelled_at, trial.status, DATA_ORIGIN,
        ]);
      }
      const trialRows = await queryRows(connection, `
        SELECT trial_id, trial_code
        FROM fact_presale_trial
        WHERE trial_code IN (${trials.map(() => '?').join(', ')})
      `, trials.map((trial) => trial.trial_code));
      const trialIds = new Map(trialRows.map((row) => [row.trial_code, row.trial_id]));
      for (const trial of trials) {
        const trialId = trialIds.get(trial.trial_code);
        if (!trialId) continue;
        await connection.execute(`
          INSERT INTO fact_presale_trial_behavior (trial_id, behavior_type, behavior_at, source, payload_json)
          VALUES (?, 'trial_usage', ?, ?, CAST(? AS JSON))
          ON CONFLICT (trial_id, behavior_type, behavior_at) DO UPDATE SET source = EXCLUDED.source, payload_json = EXCLUDED.payload_json
        `, [trialId, trial.behavior_at, DATA_ORIGIN, trial.payload_json]);
      }
      await connection.commit();
      return { importedRows: trials.length };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

const args = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && args.length >= 2) {
  loadLocalEnv(path.resolve('.'));
  const trials = parseMayTrialWorkbooks(await fs.readFile(args[0]), await fs.readFile(args[1]));
  const connection = await createDbConnection();
  try {
    const result = await persistMayTrialDetails(connection, trials);
    const summary = trials.reduce((acc, trial) => {
      acc[trial.channel_key] ??= { rows: 0 };
      acc[trial.channel_key].rows += 1;
      return acc;
    }, {});
    console.log(JSON.stringify({ ...result, summary }, null, 2));
  } finally {
    await connection.end();
  }
}
