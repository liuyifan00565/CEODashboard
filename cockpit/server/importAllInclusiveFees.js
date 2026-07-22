import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { withBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { loadLocalEnv } from './env.js';

const SHEET_NAME = '费用2026年5-6月';
const COLUMN_TO_CHANNEL = {
  1: 'online',
  2: 'agent',
  3: 'south',
  4: 'east',
  5: 'agent',
  6: 'agent',
  7: 'agent',
};

function excelMonth(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 7);
}

function numberValue(value) {
  if (value == null || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseAllInclusiveFeesWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const sheet = workbook.Sheets[SHEET_NAME];
  if (!sheet) throw new Error(`工作簿缺少工作表：${SHEET_NAME}`);
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true, blankrows: false });
  const facts = [];
  for (let index = 0; index < rows.length; index += 1) {
    const month = excelMonth(rows[index][0]);
    if (!month) continue;
    const nextMonthIndex = rows.findIndex((row, rowIndex) => rowIndex > index && excelMonth(row[0]));
    const blockEnd = nextMonthIndex === -1 ? rows.length : nextMonthIndex;
    const feeRow = rows.slice(index + 1, blockEnd).find((row) => String(row[0]).trim() === '费用');
    if (!feeRow || String(feeRow[0]).trim() !== '费用') continue;
    const byChannel = new Map();
    for (const [column, channelKey] of Object.entries(COLUMN_TO_CHANNEL)) {
      byChannel.set(channelKey, numberValue(byChannel.get(channelKey)) + numberValue(feeRow[Number(column)]));
    }
    for (const [channelKey, feeAmountYuan] of byChannel) {
      facts.push({ year_month: month, channel_key: channelKey, fee_amount_yuan: feeAmountYuan });
    }
  }
  return facts;
}

async function channelId(connection, channelKey) {
  const rows = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [channelKey]);
  if (rows[0]) return rows[0].channel_id;
  const names = { online: '线上', agent: '代理', south: '华南线下', east: '华东线下' };
  const [result] = await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (?, ?, NULL, 1)',
    [channelKey, names[channelKey] ?? channelKey],
  );
  return result.insertId;
}

export async function persistAllInclusiveFees(connection, facts) {
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const channelMap = new Map();
      for (const channelKey of new Set(facts.map((row) => row.channel_key))) {
        channelMap.set(channelKey, await channelId(connection, channelKey));
      }
      for (const row of facts) {
        await connection.execute(`
          INSERT INTO biz_channel_cost_monthly
            (year_month, channel_id, operations_amount_yuan, labor_amount_yuan)
          VALUES (?, ?, ?, 0)
          ON CONFLICT (year_month, channel_id) DO UPDATE SET
            operations_amount_yuan = EXCLUDED.operations_amount_yuan,
            labor_amount_yuan = EXCLUDED.labor_amount_yuan
        `, [row.year_month, channelMap.get(row.channel_key), row.fee_amount_yuan]);
      }
      await connection.commit();
      return { importedRows: facts.length };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

const filePath = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && filePath) {
  loadLocalEnv(path.resolve('.'));
  const facts = parseAllInclusiveFeesWorkbook(await fs.readFile(filePath));
  const connection = await createDbConnection();
  try {
    const result = await persistAllInclusiveFees(connection, facts);
    console.log(JSON.stringify({ ...result, facts }, null, 2));
  } finally {
    await connection.end();
  }
}
