import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';

import { queryRows } from './db.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { CUSTOMER_WORKBOOK_PAYMENT_SHEET } from '../src/lib/businessDataProtection.js';

const DETAIL_SHEET = '福客2026年4-6月业绩';
const CHANNELS = {
  online: '线上',
  agent: '代理',
  south: '华南线下',
  east: '华东线下',
};
const CHINA_TIME_ZONE = 'Asia/Shanghai';

function chinaDateString(now = Date.now()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) throw new Error('公司月度收入导入时间无效');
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

export function companyRevenueImportCutoff(now = Date.now()) {
  const today = chinaDateString(now);
  const reportingDate = previousDate(today);
  return { today, reportingDate, reportingMonth: reportingDate.slice(0, 7) };
}

function assertCompanyRevenueCutoff(parsed, now) {
  const { reportingMonth } = companyRevenueImportCutoff(now);
  const invalidMonths = [...new Set(parsed.facts
    .map((row) => row.year_month)
    .filter((month) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')))].sort();
  if (invalidMonths.length) {
    throw new Error(`公司月度收入包含无效月份：${invalidMonths.join(', ')}`);
  }
  const futureMonths = [...new Set(parsed.facts
    .map((row) => row.year_month)
    .filter((month) => month > reportingMonth))].sort();
  if (futureMonths.length) {
    throw new Error(`公司月度收入包含超前实际月份：${futureMonths.join(', ')}；北京时间 D-1 口径最多允许 ${reportingMonth}`);
  }
}

function requiredInsertId(result, tableName) {
  const id = String(result?.insertId ?? '');
  if (!/^[1-9]\d*$/.test(id)) throw new Error(`${tableName} 未返回有效自增主键`);
  return id;
}

function numberValue(value) {
  if (value == null || value === '' || value === '/') return 0;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function excelDate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function yearMonth(value) {
  return excelDate(value)?.slice(0, 7) ?? null;
}

function matrix(workbook, sheetName) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error(`工作簿缺少工作表：${sheetName}`);
  return XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: null, raw: true });
}

function hashRow(row) {
  return createHash('sha256').update(JSON.stringify([
    row.year_month,
    row.record_level,
    row.channel_key,
    row.source_name_raw,
    row.gross_amount_yuan,
    row.refund_amount_yuan,
    row.source_sheet,
    row.source_row_no,
  ])).digest('hex');
}

function fact({ month, level, channelKey = null, sourceName = null, gross = 0, refund = 0, fileName, sheet, row }) {
  const parsed = {
    year_month: month,
    record_level: level,
    channel_key: channelKey,
    source_name_raw: sourceName,
    gross_amount_yuan: numberValue(gross),
    refund_amount_yuan: Math.abs(numberValue(refund)),
    source_workbook: fileName,
    source_sheet: sheet,
    source_row_no: row,
  };
  parsed.source_row_hash = hashRow(parsed);
  return parsed;
}

function addChannelFact(rows, args) {
  const gross = numberValue(args.gross);
  const refund = Math.abs(numberValue(args.refund));
  if (!gross && !refund) return;
  rows.push(fact({ ...args, level: 'channel', gross, refund }));
}

function detailedMonthFacts(row, rowIndex, fileName) {
  const month = yearMonth(row[0]);
  if (!month || !numberValue(row[14])) return [];
  const rows = [fact({
    month,
    level: 'total',
    gross: row[1],
    refund: Math.abs(numberValue(row[12])) + Math.abs(numberValue(row[13])),
    fileName,
    sheet: DETAIL_SHEET,
    row: rowIndex + 1,
  })];
  const common = { month, fileName, sheet: DETAIL_SHEET, row: rowIndex + 1 };
  addChannelFact(rows, { ...common, channelKey: 'online', sourceName: '直营', gross: row[2], refund: row[12] });
  addChannelFact(rows, {
    ...common,
    channelKey: 'agent',
    sourceName: '代理（含南棠）',
    gross: numberValue(row[3]) + numberValue(row[10]),
    refund: row[13],
  });
  addChannelFact(rows, { ...common, channelKey: 'south', sourceName: '其中线下：华南', gross: row[8] });
  addChannelFact(rows, { ...common, channelKey: 'east', sourceName: '其中线下：华东', gross: row[9] });
  if (numberValue(row[11])) {
    rows.push(fact({
      ...common,
      level: 'structure',
      sourceName: '特殊渠道',
      gross: row[11],
    }));
  }
  return rows;
}

export function parseCompanyRevenueWorkbook(buffer, fileName = 'company-revenue.xlsx') {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const detailed = matrix(workbook, DETAIL_SHEET);
  const facts = detailed.slice(2).flatMap((row, index) => detailedMonthFacts(row, index + 2, fileName));
  const totalRows = facts.filter((row) => row.record_level === 'total');
  return {
    facts,
    summary: {
      months: totalRows.map((row) => row.year_month).sort(),
      totalRows: totalRows.length,
      factRows: facts.length,
      netAmountYuan: totalRows.reduce((sum, row) => sum + row.gross_amount_yuan - row.refund_amount_yuan, 0),
      refundAmountYuan: totalRows.reduce((sum, row) => sum + row.refund_amount_yuan, 0),
    },
  };
}

async function ensureChannel(connection, key, name) {
  const existing = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [key]);
  if (existing[0]) return existing[0].channel_id;
  const [result] = await connection.execute(
    `INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled)
     VALUES (?, ?, NULL, 1)
     ON CONFLICT (channel_key) DO UPDATE SET
       channel_name = EXCLUDED.channel_name,
       is_enabled = 1`,
    [key, name],
  );
  return requiredInsertId(result, 'dim_channel');
}

async function tableExists(connection, tableName) {
  const rows = await queryRows(connection, 'SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ? LIMIT 1', [tableName]);
  return rows.length > 0;
}

export async function persistCompanyRevenue(connection, parsed, {
  replaceWorkbook = true,
  clearOrderDetails = false,
  now = Date.now(),
} = {}) {
  assertCompanyRevenueCutoff(parsed, now);
  if (!Array.isArray(parsed?.facts) || parsed.facts.length === 0) {
    const error = new Error('公司月回款工作簿没有可导入的业务行；为防止误清空，已在任何写入前终止');
    error.code = 'EMPTY_COMPANY_REVENUE_IMPORT';
    error.statusCode = 400;
    throw error;
  }
  return withBusinessWriteLock(connection, async () => {
    const channelMap = new Map();
    await connection.beginTransaction();
    try {
    const affectedRevenueYears = new Set(parsed.facts
      .map((row) => String(row.year_month || '').slice(0, 4))
      .filter((year) => /^\d{4}$/.test(year)));
    const clearedOrderRecordUids = [];
    for (const [key, name] of Object.entries(CHANNELS)) {
      channelMap.set(key, await ensureChannel(connection, key, name));
    }
    const workbookName = parsed.facts[0]?.source_workbook ?? 'unknown.xlsx';
    if (replaceWorkbook) {
      const previousYears = await queryRows(connection,
        `SELECT DISTINCT LEFT(year_month, 4) AS revenue_year
           FROM fact_revenue_channel_monthly
          WHERE source_sheet = ?`,
        [DETAIL_SHEET]);
      previousYears.forEach((row) => {
        const year = String(row.revenue_year || '');
        if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
      });
      await connection.execute('DELETE FROM fact_revenue_channel_monthly WHERE source_sheet = ?', [DETAIL_SHEET]);
    }
    if (clearOrderDetails && await tableExists(connection, 'fact_revenue_order')) {
      const clearedOrders = await queryRows(connection,
        `SELECT record_uid, to_char(stat_date, 'YYYY') AS revenue_year
           FROM fact_revenue_order
          WHERE source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL`,
        [CUSTOMER_WORKBOOK_PAYMENT_SHEET]);
      clearedOrders.forEach((row) => {
        if (row.record_uid) clearedOrderRecordUids.push(String(row.record_uid));
        const year = String(row.revenue_year || '');
        if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
      });
      await connection.execute(
        `DELETE FROM fact_revenue_order
          WHERE source_sheet IS NULL OR source_sheet <> ? OR import_batch_id IS NOT NULL`,
        [CUSTOMER_WORKBOOK_PAYMENT_SHEET],
      );
      await connection.execute("DELETE FROM import_batch WHERE module = 'self-operated-revenue'");
    }
    await connection.execute("DELETE FROM biz_target_monthly WHERE target_amount_yuan = 0 AND target_opening_count = 0 AND target_order_count = 0");
    const [batchResult] = await connection.execute(
      'INSERT INTO import_batch (module, file_name, total_rows, success_rows, failed_rows, created_at) VALUES (?, ?, ?, ?, 0, NOW())',
      ['company-revenue-monthly', workbookName, parsed.facts.length, parsed.facts.length],
    );
    const batchId = requiredInsertId(batchResult, 'import_batch');
    for (const row of parsed.facts) {
      await connection.execute(`
        INSERT INTO fact_revenue_channel_monthly (
          year_month, record_level, channel_id, source_name_raw, gross_amount_yuan,
          refund_amount_yuan, source_workbook, source_sheet, source_row_no, import_batch_id, source_row_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (year_month, record_level, scope_channel_id) DO UPDATE SET
          channel_id = EXCLUDED.channel_id, source_name_raw = EXCLUDED.source_name_raw,
          gross_amount_yuan = EXCLUDED.gross_amount_yuan, refund_amount_yuan = EXCLUDED.refund_amount_yuan,
          source_workbook = EXCLUDED.source_workbook, source_sheet = EXCLUDED.source_sheet,
          source_row_no = EXCLUDED.source_row_no, import_batch_id = EXCLUDED.import_batch_id,
          source_row_hash = EXCLUDED.source_row_hash
      `, [
        row.year_month, row.record_level, channelMap.get(row.channel_key) ?? null,
        row.source_name_raw, row.gross_amount_yuan, row.refund_amount_yuan,
        row.source_workbook, row.source_sheet, row.source_row_no, String(batchId), row.source_row_hash,
      ]);
    }
    await supersedeCorrectionsForDatasets(connection, {
      datasets: ['revenue_daily', 'revenue_order'],
      source: `company-revenue-monthly:${batchId}`,
      actorUserId: null,
      auditId: null,
      coverageByDataset: {
        revenue_daily: { years: [...affectedRevenueYears].sort() },
        // Clearing order detail is authoritative for every editable order.
        // Include already-deleted correction heads that are absent from the
        // fact table and cannot be recovered through the pre-delete UID scan.
        revenue_order: clearOrderDetails
          ? { all: true }
          : {
            years: [...affectedRevenueYears].sort(),
            recordUids: [...new Set(clearedOrderRecordUids)].sort(),
          },
      },
    });
    await connection.commit();
    return { batchId, importedRows: parsed.facts.length, ...parsed.summary };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}
