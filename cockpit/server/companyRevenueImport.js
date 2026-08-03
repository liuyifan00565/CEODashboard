import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';

import { queryRows } from './db.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { CUSTOMER_WORKBOOK_PAYMENT_SHEET } from '../src/lib/businessDataProtection.js';

const DETAIL_SHEET = '福客2026年1-6月业绩';
const DETAIL_SHEET_PATTERN = /^福客2026年1-\d+月业绩$/;
// 旧测试夹具只有列序，没有完整表头；真实工作簿优先按表头识别。
const FALLBACK_COLUMN = {
  date: 0,
  grossTotal: 1,
  xicheng: 2,
  online: 3,
  agent: 4,
  south: 9,
  east: 10,
  nantang: 11,
  special: 12,
  xichengRefund: 13,
  onlineRefund: 14,
  agentRefund: 15,
  netTotal: 16,
};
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

function normalizeHeader(value) {
  return String(value ?? '').replace(/\s+/g, '');
}

function resolveDetailSheetName(workbook) {
  if (workbook.Sheets[DETAIL_SHEET]) return DETAIL_SHEET;
  const matched = workbook.SheetNames.find((sheetName) => DETAIL_SHEET_PATTERN.test(sheetName));
  if (matched) return matched;
  throw new Error(`工作簿缺少工作表：${DETAIL_SHEET}`);
}

function buildColumnMap(headerRow = []) {
  const byHeader = new Map(headerRow.map((value, index) => [normalizeHeader(value), index]));
  return {
    ...FALLBACK_COLUMN,
    date: byHeader.get('日期') ?? FALLBACK_COLUMN.date,
    grossTotal: byHeader.get('合同签约金额（含税）') ?? FALLBACK_COLUMN.grossTotal,
    xicheng: byHeader.get('玺承') ?? FALLBACK_COLUMN.xicheng,
    online: byHeader.get('直营') ?? FALLBACK_COLUMN.online,
    agent: byHeader.get('代理') ?? FALLBACK_COLUMN.agent,
    south: byHeader.get('其中线下：华南') ?? FALLBACK_COLUMN.south,
    east: byHeader.get('其中线下：华东') ?? FALLBACK_COLUMN.east,
    nantang: byHeader.get('南棠渠道') ?? FALLBACK_COLUMN.nantang,
    special: byHeader.get('特殊渠道') ?? FALLBACK_COLUMN.special,
    xichengRefund: byHeader.get('玺承退款') ?? FALLBACK_COLUMN.xichengRefund,
    onlineRefund: byHeader.get('直营退款') ?? FALLBACK_COLUMN.onlineRefund,
    agentRefund: byHeader.get('代理退款') ?? FALLBACK_COLUMN.agentRefund,
    offlineRefund: byHeader.get('线下直营退款'),
    nantangRefund: byHeader.get('南棠退款'),
    netTotal: byHeader.get('实际营收') ?? FALLBACK_COLUMN.netTotal,
  };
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

// 结构行不挂 dim_channel，唯一键 (year_month, record_level, scope_channel_id) 对 structure 恒取 0，
// 因此同一个月只能落一条；同时出现玺承和特殊渠道时必须显式失败，不能静默互相覆盖。
function structureFacts(common, row, columnMap) {
  const candidates = [
    { name: '玺承', gross: row[columnMap.xicheng], refund: row[columnMap.xichengRefund] },
    { name: '特殊渠道', gross: row[columnMap.special], refund: 0 },
  ].filter((candidate) => numberValue(candidate.gross));
  if (candidates.length > 1) {
    throw new Error(`${common.month} 同时存在${candidates.map((candidate) => `「${candidate.name}」`).join('和')}结构金额；月度事实每月只支持一条结构行`);
  }
  return candidates.map((candidate) => fact({
    ...common,
    level: 'structure',
    sourceName: candidate.name,
    gross: candidate.gross,
    refund: candidate.refund,
  }));
}

function proportionalRefund(totalRefund, partGross, totalGross) {
  const refund = Math.abs(numberValue(totalRefund));
  const gross = numberValue(partGross);
  const base = numberValue(totalGross);
  if (!refund || !gross || !base) return 0;
  return Math.round((refund * gross / base) * 100) / 100;
}

function detailedMonthFacts(row, rowIndex, fileName, sheetName, columnMap) {
  const month = yearMonth(row[columnMap.date]);
  if (!month || !numberValue(row[columnMap.netTotal])) return [];
  const offlineGross = numberValue(row[columnMap.south]) + numberValue(row[columnMap.east]);
  const southOfflineRefund = proportionalRefund(row[columnMap.offlineRefund], row[columnMap.south], offlineGross);
  const eastOfflineRefund = proportionalRefund(row[columnMap.offlineRefund], row[columnMap.east], offlineGross);
  const agentRefund = Math.abs(numberValue(row[columnMap.agentRefund]))
    + Math.abs(numberValue(row[columnMap.nantangRefund]));
  const common = { month, fileName, sheet: sheetName, row: rowIndex + 1 };
  const rows = [fact({
    ...common,
    level: 'total',
    gross: row[columnMap.grossTotal],
    refund: Math.abs(numberValue(row[columnMap.xichengRefund]))
      + Math.abs(numberValue(row[columnMap.onlineRefund]))
      + agentRefund
      + Math.abs(numberValue(row[columnMap.offlineRefund])),
  })];
  common.sheet = sheetName;
  addChannelFact(rows, { ...common, channelKey: 'online', sourceName: '直营', gross: row[columnMap.online], refund: row[columnMap.onlineRefund] });
  addChannelFact(rows, {
    ...common,
    channelKey: 'agent',
    sourceName: '代理（含南棠）',
    gross: numberValue(row[columnMap.agent]) + numberValue(row[columnMap.nantang]),
    refund: agentRefund,
  });
  addChannelFact(rows, { ...common, channelKey: 'south', sourceName: '其中线下：华南', gross: row[columnMap.south], refund: southOfflineRefund });
  addChannelFact(rows, { ...common, channelKey: 'east', sourceName: '其中线下：华东', gross: row[columnMap.east], refund: eastOfflineRefund });
  return [...rows, ...structureFacts(common, row, columnMap)];
}

function summarize(facts) {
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

export function parseCompanyRevenueWorkbook(buffer, fileName = 'company-revenue.xlsx') {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const detailSheetName = resolveDetailSheetName(workbook);
  const detailed = matrix(workbook, detailSheetName);
  const columnMap = buildColumnMap(detailed[1]);
  return summarize(detailed.slice(2).flatMap((row, index) => detailedMonthFacts(row, index + 2, fileName, detailSheetName, columnMap)));
}

// 只导入工作簿里的部分月份；未选中的月份在库中原样保留。
export function selectCompanyRevenueMonths(parsed, months) {
  const wanted = new Set(months);
  const missing = months.filter((month) => !parsed.facts.some((row) => row.year_month === month));
  if (missing.length) throw new Error(`工作簿缺少指定月份：${missing.join(', ')}`);
  return summarize(parsed.facts.filter((row) => wanted.has(row.year_month)));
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
      // 按导入到的月份替换，而不是整表按 source_sheet 清空：部分月份导入不会连带删掉本次未覆盖的月份。
      const importedMonths = [...new Set(parsed.facts.map((row) => row.year_month))].sort();
      const monthPlaceholders = importedMonths.map(() => '?').join(', ');
      const previousYears = await queryRows(connection,
        `SELECT DISTINCT LEFT(year_month, 4) AS revenue_year
           FROM fact_revenue_channel_monthly
          WHERE year_month IN (${monthPlaceholders})`,
        importedMonths);
      previousYears.forEach((row) => {
        const year = String(row.revenue_year || '');
        if (/^\d{4}$/.test(year)) affectedRevenueYears.add(year);
      });
      await connection.execute(`DELETE FROM fact_revenue_channel_monthly WHERE year_month IN (${monthPlaceholders})`, importedMonths);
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
