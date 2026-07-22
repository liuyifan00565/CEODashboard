import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { withBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, isUniqueViolation, queryRows } from './db.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { loadLocalEnv } from './env.js';

const TARGET_MONTH = '2026-06';
const TRIAL_DAYS = 14;
const PAYMENT_WORKBOOK = '6月提成核算-回款明细（最终定版）.xlsx';
const AGENT_WORKBOOK = 'Book3.xlsx';
const ORDER_BATCH_MODULE = 'june-business-details';
const TRIAL_DATA_ORIGIN = 'june_trial_workbooks';
const REFUND_DATA_ORIGIN = 'june_customer_refunds';
const PAYMENT_ORDER_SHEET = '销售回款表明细';
const WEB_CORRECTION_WORKBOOK = 'web-correction';
const WEB_CORRECTION_SHEET = '网页修正';

const CHANNEL_NAMES = {
  online: '线上',
  south: '华南线下',
  east: '华东线下',
  agent: '代理',
};

const DEPARTMENT_CODES = {
  online: 'online-sales',
  south: 'south-sales',
  east: 'east-sales',
  agent: 'agent-sales',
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
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  }
  const raw = text(value);
  if (!raw) return null;
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  match = raw.match(/^20206[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return `2026-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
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

function normalizedOrderNo(value, sourceSeed) {
  return text(value)?.normalize('NFKC').trim()
    || stableCode('june-order', sourceSeed, 32);
}

export class JuneBusinessImportError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'JuneBusinessImportError';
    this.code = code;
    this.statusCode = code === 'JUNE_ORDER_NO_CONFLICT' ? 409 : code === 'JUNE_SCHEMA_UNSAFE' ? 503 : 400;
  }
}

function orderConflict(message) {
  return new JuneBusinessImportError(message, 'JUNE_ORDER_NO_CONFLICT');
}

function decimalId(value, label) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error(`${label} 超出 JavaScript 安全整数范围`);
  }
  const id = String(value ?? '');
  if (!/^[1-9]\d*$/.test(id)) throw new Error(`${label} 不是有效十进制主键`);
  return id;
}

function requiredInsertId(result, tableName) {
  return decimalId(result?.insertId, `${tableName} 自增主键`);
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

function rowHash(sheetName, row, fileName) {
  return createHash('sha256').update(JSON.stringify([fileName, sheetName, row.source_row_no, row])).digest('hex');
}

function orderType(versionName, purchaseType, trialConversion, refundAmount, salesAmount) {
  const combined = `${versionName ?? ''} ${purchaseType ?? ''} ${trialConversion ?? ''}`;
  if (refundAmount > 0 && salesAmount <= 0) return 'refund';
  if (/续费/.test(combined)) return 'renewal';
  if (/充值|算力|增购/.test(combined)) return 'recharge';
  if (/新签|升级|转正|试用转正式/.test(combined)) return 'new';
  return 'self_operated';
}

function inferPaymentChannel(leadSource, salesName, managerName) {
  const source = leadSource ?? '';
  const combined = `${leadSource ?? ''} ${salesName ?? ''} ${managerName ?? ''}`;
  if (/线上/.test(source)) return 'online';
  if (/渠道|代理|南棠/.test(source)) return 'agent';
  if (/暂时不发|杨磊|杭州/.test(combined)) return 'east';
  if (/线下/.test(source)) return 'south';
  return 'online';
}

function inferTrialChannel(value) {
  const raw = value ?? '';
  if (/代理|渠道|犀牛|南棠|吴渝/.test(raw)) return 'agent';
  if (/杨磊|杭州|华东/.test(raw)) return 'east';
  if (/志华|华南|何智斌|梁杰伟|潘贤鹏|李晓帅/.test(raw)) return 'south';
  return 'online';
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
    if (/备注/.test(label) && indexes.note == null) indexes.note = index;
  });
  return indexes;
}

function paymentIndexes(header) {
  const indexes = {};
  header.forEach((value, index) => {
    indexes[text(value) ?? `col_${index}`] = index;
  });
  return indexes;
}

function isPaymentTrialRow(row, indexes) {
  const amount = numberValue(row[indexes['需计算回款']]);
  const purchaseType = text(row[indexes['购买类型']]);
  const versionName = text(row[indexes['版本']]);
  const groupName = text(row[indexes['企微客户群群名']]);
  return purchaseType === '试用' || (amount === 0 && /试用版/.test(`${versionName ?? ''} ${groupName ?? ''}`));
}

function isBook3TrialRow(row, priceIndex) {
  return numberValue(row[priceIndex]) === 0 && row.some((value) => /试用/.test(text(value) ?? ''));
}

function orderDedupeKey(row) {
  const sourceOrderNo = Object.hasOwn(row, '_source_order_no')
    ? row._source_order_no
    : row.order_no;
  return normalizeKey([
    row.customer_name,
    row.version_name_raw,
    sourceOrderNo,
    row.sales_amount_yuan,
  ].join('|'));
}

function parseAgentOrders(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const rows = [];
  const seen = new Set();
  const duplicateRows = [];
  const trialRows = [];
  for (const sheetName of workbook.SheetNames) {
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true, blankrows: false });
    const indexes = headerIndexes(sheetRows[1] ?? []);
    if (indexes.date == null || indexes.price == null) continue;
    for (let index = 2; index < sheetRows.length; index += 1) {
      const row = sheetRows[index];
      if (row.some((value) => ['合计', '总额'].includes(text(value)))) continue;
      const statDate = excelDate(row[indexes.date]);
      if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH) continue;
      if (isBook3TrialRow(row, indexes.price)) {
        trialRows.push(makeSimpleTrial({
          sourceWorkbook: AGENT_WORKBOOK,
          sourceSheet: sheetName,
          sourceRowNo: index + 1,
          statDate,
          channelKey: 'agent',
          customerName: text(row[indexes.customer]) ?? `${sheetName} ${index + 1}`,
          versionName: text(row[indexes.version]) ?? '试用版',
          ownerName: sheetName,
          row,
        }));
        continue;
      }
      const salesAmount = numberValue(row[indexes.price]);
      if (!salesAmount) continue;
      const sourceOrderNo = text(row[indexes.order]);
      const parsed = {
        stat_date: statDate,
        sales_name_raw: sheetName,
        channel_key: 'agent',
        channel_name_raw: '代理',
        version_name_raw: text(row[indexes.version]),
        order_no: normalizedOrderNo(
          sourceOrderNo,
          `${AGENT_WORKBOOK}|${sheetName}|${index + 1}`,
        ),
        _source_order_no: sourceOrderNo,
        customer_name: text(row[indexes.customer]),
        wechat_group_name: text(row[indexes.customer]),
        system_owner_name: text(row[0]) ?? sheetName,
        sales_amount_yuan: salesAmount,
        price_amount_yuan: salesAmount,
        refund_amount_yuan: 0,
        order_type: orderType(text(row[indexes.version]), text(row[indexes.purchaseType]), null, 0, salesAmount),
        remark: text(row[indexes.note]),
        other_note: null,
        source_workbook: AGENT_WORKBOOK,
        source_sheet: sheetName,
        source_row_no: index + 1,
      };
      const dedupeKey = orderDedupeKey(parsed);
      if (seen.has(dedupeKey)) {
        duplicateRows.push(parsed);
        continue;
      }
      seen.add(dedupeKey);
      parsed.source_row_hash = sourceRowHash(parsed);
      rows.push(parsed);
    }
  }
  return { rows, duplicateRows, trialRows };
}

function parsePaymentOrders(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[PAYMENT_ORDER_SHEET], { header: 1, defval: null, raw: true, blankrows: false });
  const indexes = paymentIndexes(sheetRows[0] ?? []);
  const rows = [];
  const trialRows = [];
  const duplicateAgentRows = [];
  const duplicateRows = [];
  const seen = new Set();
  for (let index = 1; index < sheetRows.length; index += 1) {
    const row = sheetRows[index];
    const statDate = excelDate(row[indexes['发放日期']]);
    if (!statDate || statDate.slice(0, 7) !== TARGET_MONTH) continue;
    const salesAmount = numberValue(row[indexes['需计算回款']]);
    const salesName = text(row[indexes['销售']]);
    const managerName = text(row[indexes['上级']]);
    const leadSource = text(row[indexes['线索来源']]);
    const channelKey = inferPaymentChannel(leadSource, salesName, managerName);
    if (isPaymentTrialRow(row, indexes)) {
      trialRows.push(makeSimpleTrial({
        sourceWorkbook: PAYMENT_WORKBOOK,
        sourceSheet: PAYMENT_ORDER_SHEET,
        sourceRowNo: index + 1,
        statDate,
        channelKey,
        customerName: text(row[indexes['福客系统负责人']]) ?? text(row[indexes['企微客户群群名']]) ?? `${salesName} ${index + 1}`,
        versionName: text(row[indexes['版本']]) ?? '试用版',
        ownerName: salesName,
        row,
      }));
      continue;
    }
    if (!salesAmount) continue;
    const sourceOrderNo = text(row[indexes['订单号']]);
    const parsed = {
      stat_date: statDate,
      sales_name_raw: salesName,
      channel_key: channelKey,
      channel_name_raw: leadSource,
      version_name_raw: text(row[indexes['版本']]),
      order_no: normalizedOrderNo(
        sourceOrderNo,
        `${PAYMENT_WORKBOOK}|${PAYMENT_ORDER_SHEET}|${index + 1}`,
      ),
      _source_order_no: sourceOrderNo,
      customer_name: text(row[indexes['福客系统负责人']]) ?? text(row[indexes['企微客户群群名']]),
      wechat_group_name: text(row[indexes['企微客户群群名']]),
      system_owner_name: text(row[indexes['福客系统负责人']]),
      sales_amount_yuan: salesAmount,
      price_amount_yuan: salesAmount,
      refund_amount_yuan: 0,
      order_type: orderType(text(row[indexes['版本']]), text(row[indexes['购买类型']]), text(row[indexes['试用转正式']]), 0, salesAmount),
      remark: text(row[indexes['备注']]),
      other_note: [text(row[indexes['试用转正式']]), managerName].filter(Boolean).join(' · ') || null,
      source_workbook: PAYMENT_WORKBOOK,
      source_sheet: PAYMENT_ORDER_SHEET,
      source_row_no: index + 1,
    };
    if (parsed.channel_key === 'agent') {
      duplicateAgentRows.push(parsed);
      continue;
    }
    const dedupeKey = orderDedupeKey(parsed);
    if (seen.has(dedupeKey)) {
      duplicateRows.push(parsed);
      continue;
    }
    seen.add(dedupeKey);
    parsed.source_row_hash = sourceRowHash(parsed);
    rows.push(parsed);
  }
  return { rows, trialRows, duplicateAgentRows, duplicateRows };
}

function trialStatus(row) {
  if (row.stopService) return 'cancelled';
  if (row.paymentAmountYuan > 0 || row.upgradeDate) return 'won';
  if (row.lostReason || row.removeRequested) return 'lost';
  if (row.expired) return 'completed';
  return 'active';
}

function normalizePurchasedVersionName(rawName, paymentAmount) {
  const raw = text(rawName) ?? '';
  if (/定制尊享/.test(raw)) return '定制尊享版';
  if (/定制启航/.test(raw)) return '定制启航版';
  if (/创世/.test(raw)) return '创世版';
  if (/卓越/.test(raw)) return '卓越版';
  if (/启航/.test(raw)) return '启航版';
  if (paymentAmount >= 100000) return '定制尊享版';
  if (paymentAmount >= 90000) return '创世版';
  if (paymentAmount >= 30000) return '卓越版';
  if (paymentAmount > 0) return '启航版';
  return raw || null;
}

function dateTime(dateString) {
  return dateString ? `${dateString} 00:00:00` : null;
}

function truthy(value) {
  if (value === true || value === 1) return true;
  return /^(是|有|已|true|yes|y|1|停止|需要|过期)$/i.test(String(value ?? '').trim());
}

function makeSimpleTrial({ sourceWorkbook, sourceSheet, sourceRowNo, statDate, channelKey, customerName, versionName, ownerName, row }) {
  const rowSeed = `${sourceWorkbook}|${sourceSheet}|${sourceRowNo}`;
  return {
    kind: 'simple',
    trial_code: stableCode('june-trial', rowSeed),
    customer_code: stableCode('june-customer', normalizeKey(customerName || rowSeed)),
    customer_name: customerName,
    channel_key: channelKey,
    config_owner_name: ownerName,
    expected_version_name: versionName || '试用版',
    purchased_version_name: null,
    expected_price_yuan: null,
    actual_deal_amount_yuan: null,
    trial_start_date: statDate,
    account_opened_date: statDate,
    base_expiry_date: addDays(statDate, TRIAL_DAYS),
    current_expiry_date: addDays(statDate, TRIAL_DAYS),
    trial_completed_at: null,
    deal_at: null,
    cancelled_at: null,
    lost_at: null,
    status: 'active',
    behavior_type: 'trial_usage',
    behavior_at: `${statDate} 00:00:00`,
    payload_json: JSON.stringify({ source_workbook: sourceWorkbook, source_sheet: sourceSheet, source_row_no: sourceRowNo, raw: row }),
  };
}

function parseTrialProfileRows(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets['试用转正式表'], { header: 1, defval: null, raw: true, blankrows: false });
  const indexes = paymentIndexes(sheetRows[0] ?? []);
  const rows = [];
  for (let index = 1; index < sheetRows.length; index += 1) {
    const row = sheetRows[index];
    const customerName = text(row[indexes['客户名（与后台负责人字段一致）']]);
    if (!customerName) continue;
    const accountOpenedDate = excelDate(row[indexes['开户日期']]);
    const expiryDate = excelDate(row[indexes['试用到期日期']]) ?? (accountOpenedDate ? addDays(accountOpenedDate, TRIAL_DAYS) : null);
    const upgradeDate = excelDate(row[indexes['升级日期']]);
    const paymentDate = excelDate(row[indexes['付款日期']]);
    const trialStartDate = accountOpenedDate ?? excelDate(row[indexes['这个客户从几号开始接入你手上的']]) ?? paymentDate ?? upgradeDate;
    if (!trialStartDate) continue;
    const salesName = text(row[indexes['销售']]);
    const currentOwnerName = text(row[indexes['姓名']]);
    const paymentAmount = numberValue(row[indexes['付款金额']]);
    const purchasedVersionName = normalizePurchasedVersionName(row[indexes['购买版本']], paymentAmount);
    const parsed = {
      kind: 'profile',
      source_row_no: index + 1,
      trial_code: stableCode('june-profile-trial', `${normalizeKey(customerName)}|${trialStartDate}|${expiryDate}`, 32),
      customer_code: stableCode('june-customer', normalizeKey(customerName), 32),
      customer_name: customerName,
      channel_key: inferTrialChannel(salesName),
      config_owner_name: currentOwnerName,
      expected_version_name: purchasedVersionName ?? '试用版',
      purchased_version_name: purchasedVersionName,
      expected_price_yuan: paymentAmount || null,
      actual_deal_amount_yuan: paymentAmount || null,
      trial_start_date: trialStartDate,
      account_opened_date: accountOpenedDate ?? trialStartDate,
      base_expiry_date: expiryDate,
      current_expiry_date: expiryDate,
      trial_completed_at: truthy(row[indexes['是否过期']]) ? dateTime(expiryDate) : null,
      deal_at: paymentAmount > 0 || upgradeDate ? dateTime(upgradeDate ?? paymentDate) : null,
      cancelled_at: truthy(row[indexes['是否停止服务']]) ? dateTime(expiryDate) : null,
      lost_at: (text(row[indexes['未转化原因']]) || truthy(row[indexes['是否申请剔除']])) ? dateTime(expiryDate) : null,
      status: null,
      behavior_type: 'customer_workbook_profile',
      behavior_at: `${trialStartDate} 00:00:00`,
      payload_json: JSON.stringify({ source_workbook: PAYMENT_WORKBOOK, source_sheet: '试用转正式表', source_row_no: index + 1, raw: row }),
    };
    parsed.status = trialStatus({
      stopService: Boolean(parsed.cancelled_at),
      paymentAmountYuan: paymentAmount,
      upgradeDate,
      lostReason: text(row[indexes['未转化原因']]),
      removeRequested: truthy(row[indexes['是否申请剔除']]),
      expired: truthy(row[indexes['是否过期']]),
    });
    rows.push(parsed);
  }
  return rows;
}

function mergeTrials(profileRows, simpleRows) {
  const profileByCustomer = new Map(profileRows.map((trial) => [normalizeKey(trial.customer_name), trial]));
  const rows = [...profileRows];
  const behaviorRows = [];
  for (const trial of simpleRows) {
    const profile = profileByCustomer.get(normalizeKey(trial.customer_name));
    if (profile) {
      behaviorRows.push({ ...trial, trial_code: profile.trial_code });
      continue;
    }
    rows.push(trial);
    behaviorRows.push(trial);
  }
  profileRows.forEach((trial) => behaviorRows.push(trial));
  return { rows, behaviorRows };
}

function parseRefundRows(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets['退款明细'], { header: 1, defval: null, raw: true, blankrows: false });
  const rows = [];
  for (let index = 1; index < sheetRows.length; index += 1) {
    const row = sheetRows[index];
    const customerName = text(row[0]);
    const amount = numberValue(row[3]);
    if (!customerName || !amount) continue;
    const parsed = {
      customer_name: customerName,
      customer_name_normalized: normalizeKey(customerName),
      refund_at: dateTime(excelDate(row[1])),
      payment_at: dateTime(excelDate(row[2])),
      refund_amount_yuan: amount,
      sales_name_raw: text(row[4]),
      manager_name_raw: text(row[5]),
      sales_commission_deduction_yuan: numberValue(row[6]),
      manager_commission_deduction_yuan: numberValue(row[7]),
      source_workbook: PAYMENT_WORKBOOK,
      source_sheet: '退款明细',
      source_row_no: index + 1,
    };
    parsed.source_row_hash = rowHash('退款明细', parsed, PAYMENT_WORKBOOK);
    rows.push(parsed);
  }
  return rows;
}

function sheetRows(workbook, sheetName) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return null;
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1, defval: null, raw: true, blankrows: false,
  });
}

function hasExactHeaders(header, required) {
  const labels = new Set((header ?? []).map(text).filter(Boolean));
  return required.every((label) => labels.has(label));
}

function inspectJuneWorkbookStructure(agentBuffer, paymentBuffer) {
  const agentWorkbook = XLSX.read(agentBuffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const paymentWorkbook = XLSX.read(paymentBuffer, { type: 'buffer', cellDates: false, cellFormula: true });
  const agentOrderStructureValid = agentWorkbook.SheetNames.some((sheetName) => {
    const rows = sheetRows(agentWorkbook, sheetName) ?? [];
    const indexes = headerIndexes(rows[1] ?? []);
    return ['date', 'customer', 'version', 'order', 'price'].every((key) => indexes[key] != null);
  });
  const paymentOrderRows = sheetRows(paymentWorkbook, PAYMENT_ORDER_SHEET);
  const trialRows = sheetRows(paymentWorkbook, '试用转正式表');
  const refundRows = sheetRows(paymentWorkbook, '退款明细');
  const refundHeader = refundRows?.[0] ?? [];
  return {
    agentOrderStructureValid,
    paymentOrderStructureValid: Boolean(paymentOrderRows && hasExactHeaders(paymentOrderRows[0], [
      '发放日期', '需计算回款', '销售', '线索来源', '版本', '购买类型', '订单号',
    ])),
    trialStructureValid: Boolean(trialRows && hasExactHeaders(trialRows[0], [
      '客户名（与后台负责人字段一致）', '开户日期', '试用到期日期', '销售',
    ])),
    refundStructureValid: Boolean(refundRows
      && /客户/.test(text(refundHeader[0]) ?? '')
      && /退款.*日期|日期/.test(text(refundHeader[1]) ?? '')
      && /付款.*日期|日期/.test(text(refundHeader[2]) ?? '')
      && /退款.*金额|金额/.test(text(refundHeader[3]) ?? '')),
  };
}

export function parseJuneBusinessWorkbooks(agentBuffer, paymentBuffer) {
  const sourceIntegrity = inspectJuneWorkbookStructure(agentBuffer, paymentBuffer);
  if (Object.values(sourceIntegrity).some((valid) => valid !== true)) {
    throw new JuneBusinessImportError(
      '6 月业务工作簿缺少必需 Sheet 或表头，未生成可导入数据',
      'JUNE_WORKBOOK_STRUCTURE_INVALID',
    );
  }
  const agent = parseAgentOrders(agentBuffer);
  const payment = parsePaymentOrders(paymentBuffer);
  const profileTrials = parseTrialProfileRows(paymentBuffer);
  const simpleTrials = [...agent.trialRows, ...payment.trialRows];
  const trials = mergeTrials(profileTrials, simpleTrials);
  const orders = [...agent.rows, ...payment.rows];
  return {
    orders,
    trials: trials.rows,
    trialBehaviors: trials.behaviorRows,
    refunds: parseRefundRows(paymentBuffer),
    sourceIntegrity: {
      ...sourceIntegrity,
      agentFormalOrderCount: agent.rows.length,
      paymentFormalOrderCount: payment.rows.length,
    },
    skipped: {
      duplicateAgentRows: agent.duplicateRows.length + payment.duplicateAgentRows.length,
      paymentDuplicateAgentRows: payment.duplicateAgentRows.length,
      paymentDuplicateRows: payment.duplicateRows.length,
      book3DuplicateRows: agent.duplicateRows.length,
      agentTrialRows: agent.trialRows.length,
      paymentTrialRows: payment.trialRows.length,
      trialProfileRows: profileTrials.length,
    },
  };
}

async function ensureChannel(connection, channelKey) {
  const rows = await queryRows(connection, 'SELECT CAST(channel_id AS TEXT) AS channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [channelKey]);
  if (rows[0]) return decimalId(rows[0].channel_id, '渠道主键');
  const [result] = await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, is_enabled) VALUES (?, ?, NULL, 1)',
    [channelKey, CHANNEL_NAMES[channelKey] ?? channelKey],
  );
  return requiredInsertId(result, 'dim_channel');
}

async function departmentId(connection, channelKey) {
  const rows = await queryRows(connection, 'SELECT CAST(department_id AS TEXT) AS department_id FROM dim_department WHERE department_code = ? LIMIT 1', [DEPARTMENT_CODES[channelKey]]);
  return rows[0] ? decimalId(rows[0].department_id, '部门主键') : null;
}

async function ensureStaff(connection, namesByChannel) {
  const mapping = new Map();
  for (const [name, channelKey] of namesByChannel) {
    if (!name) continue;
    const existing = await queryRows(connection, 'SELECT CAST(staff_id AS TEXT) AS staff_id FROM dim_staff WHERE staff_name = ? LIMIT 1', [name]);
    const deptId = await departmentId(connection, channelKey);
    if (existing[0]) {
      await connection.execute(
        'UPDATE dim_staff SET department_id = COALESCE(department_id, ?), channel_key = COALESCE(channel_key, ?), is_sales = 1, is_enabled = 1 WHERE staff_id = ?',
        [deptId, channelKey, decimalId(existing[0].staff_id, '人员主键')],
      );
      mapping.set(name, decimalId(existing[0].staff_id, '人员主键'));
      continue;
    }
    const staffCode = `june-${createHash('sha1').update(name).digest('hex').slice(0, 12)}`;
    const [result] = await connection.execute(
      'INSERT INTO dim_staff (staff_code, staff_name, department_id, channel_key, is_sales, is_enabled) VALUES (?, ?, ?, ?, 1, 1)',
      [staffCode, name, deptId, channelKey],
    );
    mapping.set(name, requiredInsertId(result, 'dim_staff'));
  }
  return mapping;
}

async function ensureVersion(connection, rawName, { trial = false } = {}) {
  if (!rawName) return null;
  const existing = await queryRows(connection, 'SELECT CAST(version_id AS TEXT) AS version_id FROM dim_product_version WHERE version_name = ? LIMIT 1', [rawName]);
  if (existing[0]) {
    const versionId = decimalId(existing[0].version_id, '版本主键');
    if (trial) await connection.execute('UPDATE dim_product_version SET is_trial = 1, is_enabled = 1 WHERE version_id = ?', [versionId]);
    return versionId;
  }
  const versionKey = `june-${createHash('sha1').update(rawName).digest('hex').slice(0, 12)}`;
  const [result] = await connection.execute(
    'INSERT INTO dim_product_version (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled) VALUES (?, ?, 0, ?, 999, ?, 1)',
    [versionKey, rawName, trial || /试用/.test(rawName) ? 'trial' : /充值|算力|增购/.test(rawName) ? '增购包' : '主版本', Number(trial || /试用/.test(rawName))],
  );
  return requiredInsertId(result, 'dim_product_version');
}

function validateJuneBusinessPayload(parsed) {
  const payload = {
    ...parsed,
    orders: Array.isArray(parsed?.orders) ? parsed.orders.map((row) => ({ ...row })) : [],
    trials: Array.isArray(parsed?.trials) ? parsed.trials : [],
    trialBehaviors: Array.isArray(parsed?.trialBehaviors) ? parsed.trialBehaviors : [],
    refunds: Array.isArray(parsed?.refunds) ? parsed.refunds : [],
  };
  if (!payload.orders.length) {
    throw new JuneBusinessImportError(
      '6 月业务明细没有可导入的正式订单，已保留数据库原数据',
      'EMPTY_JUNE_BUSINESS_IMPORT',
    );
  }
  const integrity = payload.sourceIntegrity;
  const structureKeys = [
    'agentOrderStructureValid',
    'paymentOrderStructureValid',
    'trialStructureValid',
    'refundStructureValid',
  ];
  if (!integrity || structureKeys.some((key) => integrity[key] !== true)) {
    throw new JuneBusinessImportError(
      '6 月业务工作簿缺少已验证的必需 Sheet 或表头，未写入任何数据',
      'JUNE_WORKBOOK_STRUCTURE_INVALID',
    );
  }
  const agentFormalOrderCount = payload.orders.filter((row) => row.source_workbook === AGENT_WORKBOOK).length;
  const paymentFormalOrderCount = payload.orders.filter((row) => (
    row.source_workbook === PAYMENT_WORKBOOK && row.source_sheet === PAYMENT_ORDER_SHEET
  )).length;
  if (agentFormalOrderCount !== Number(integrity.agentFormalOrderCount)
      || paymentFormalOrderCount !== Number(integrity.paymentFormalOrderCount)) {
    throw new JuneBusinessImportError('6 月业务明细的分来源计数校验失败，未写入任何数据', 'JUNE_WORKBOOK_STRUCTURE_INVALID');
  }
  if (!agentFormalOrderCount || !paymentFormalOrderCount) {
    throw new JuneBusinessImportError(
      '6 月业务明细至少一个正式订单来源为空，已保留该来源的数据库原数据',
      'EMPTY_JUNE_ORDER_SOURCE',
    );
  }
  const seen = new Set();
  for (const row of payload.orders) {
    const hasAllowedSource = row.source_workbook === AGENT_WORKBOOK
      || (row.source_workbook === PAYMENT_WORKBOOK && row.source_sheet === PAYMENT_ORDER_SHEET);
    if (!hasAllowedSource) {
      throw new JuneBusinessImportError('6 月业务明细包含未授权的订单来源，未写入任何数据', 'JUNE_ORDER_SOURCE_INVALID');
    }
    const orderNo = text(row.order_no)?.normalize('NFKC').trim();
    if (!orderNo || orderNo.length > 100) {
      throw new JuneBusinessImportError('6 月业务明细包含空订单号或超长订单号，未写入任何数据', 'JUNE_ORDER_NO_INVALID');
    }
    row.order_no = orderNo;
    const collisionKey = orderNo.toLocaleLowerCase('zh-CN');
    if (seen.has(collisionKey)) {
      throw orderConflict(`本次 6 月业务明细中订单号 ${orderNo} 重复，未写入任何数据`);
    }
    seen.add(collisionKey);
  }
  return payload;
}

function ownsJuneOrder(row) {
  return row.import_module === ORDER_BATCH_MODULE && (
    row.source_workbook === AGENT_WORKBOOK
    || (row.source_workbook === PAYMENT_WORKBOOK && row.source_sheet === PAYMENT_ORDER_SHEET)
  );
}

function isWebCorrectionOrder(row) {
  return row.source_workbook === WEB_CORRECTION_WORKBOOK
    && row.source_sheet === WEB_CORRECTION_SHEET;
}

async function assertJuneOrderNosAvailable(connection, rows) {
  const orderNos = rows.map((row) => row.order_no);
  const candidates = JSON.stringify(orderNos);
  const duplicates = await queryRows(connection, `
    SELECT MIN(candidate.order_no) AS order_no
      FROM (SELECT jsonb_array_elements_text(?::jsonb) AS order_no) candidate
     GROUP BY lower(candidate.order_no)
    HAVING COUNT(*) > 1
  `, [candidates]);
  if (duplicates.length) {
    throw orderConflict(`本次 6 月业务明细中订单号 ${duplicates[0].order_no} 重复，未写入任何数据`);
  }

  const existing = await queryRows(connection, `
    SELECT candidate.order_no AS candidate_order_no,
           CAST(existing.order_id AS TEXT) AS order_id,
           existing.record_uid, existing.stat_date, existing.order_no,
           existing.source_workbook, existing.source_sheet, batch.module AS import_module
      FROM fact_revenue_order existing
      LEFT JOIN import_batch batch ON batch.batch_id = existing.import_batch_id
      JOIN (SELECT jsonb_array_elements_text(?::jsonb) AS order_no) candidate
        ON lower(candidate.order_no) = lower(existing.order_no)
       FOR UPDATE OF existing
  `, [candidates]);
  const conflict = existing.find((row) => !ownsJuneOrder(row) && !isWebCorrectionOrder(row));
  if (conflict) {
    throw orderConflict(
      `订单号 ${conflict.order_no} 已属于 ${conflict.source_workbook || '其他来源'} / ${conflict.source_sheet || '未知工作表'}，禁止覆盖`,
    );
  }
  return new Map(existing
    .filter(isWebCorrectionOrder)
    .map((row) => [String(row.candidate_order_no), row]));
}

async function juneOrderCorrectionCoverage(connection, orderNos) {
  return queryRows(connection, `
    SELECT item.record_uid,
           item.before_json->>'stat_date' AS before_date,
           item.after_json->>'stat_date' AS after_date
      FROM business_daily_change_set cs
      JOIN business_daily_change_item item ON item.change_set_id = cs.change_set_id
      LEFT JOIN import_batch before_batch
        ON CAST(before_batch.batch_id AS TEXT) = item.before_json->>'import_batch_id'
      LEFT JOIN import_batch after_batch
        ON CAST(after_batch.batch_id AS TEXT) = item.after_json->>'import_batch_id'
     WHERE item.dataset_key = 'revenue_order'
       AND cs.kind IN ('manual_insert', 'manual_update', 'manual_delete', 'manual_batch')
       AND cs.reverted_by_change_set_id IS NULL
       AND item.superseded_at IS NULL
       AND (EXISTS (
             SELECT 1
               FROM jsonb_array_elements_text(?::jsonb) AS candidate(order_no)
              WHERE lower(candidate.order_no) = lower(item.before_json->>'order_no')
                 OR lower(candidate.order_no) = lower(item.after_json->>'order_no')
           )
           OR before_batch.module = ? OR after_batch.module = ?)
       FOR UPDATE OF item, cs
  `, [
    JSON.stringify(orderNos), ORDER_BATCH_MODULE, ORDER_BATCH_MODULE,
  ]);
}

function addRevenueYear(years, value) {
  const match = String(value ?? '').match(/^(\d{4})-/);
  if (match) years.add(match[1]);
}

async function assertJuneOrderSchemaSafe(connection) {
  const columns = await queryRows(connection, `
    SELECT column_name, is_nullable
      FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'fact_revenue_order'
       AND column_name IN ('order_no', 'record_uid', 'import_batch_id')
  `);
  const byName = new Map(columns.map((row) => [String(row.column_name), row]));
  const orderNo = byName.get('order_no');
  const recordUid = byName.get('record_uid');
  if (!orderNo || String(orderNo.is_nullable).toUpperCase() !== 'NO'
      || !recordUid || String(recordUid.is_nullable).toUpperCase() !== 'NO'
      || !byName.has('import_batch_id')) {
    throw new JuneBusinessImportError(
      '数据库尚未启用安全订单键迁移，拒绝执行 6 月业务明细替换',
      'JUNE_SCHEMA_UNSAFE',
    );
  }
  const indexes = await queryRows(connection, `
    SELECT idx.indisunique AS is_unique,
           array_to_string(array_agg(att.attname ORDER BY col.ord), ',') AS column_names
      FROM pg_index idx
      JOIN pg_class ic ON ic.oid = idx.indexrelid
      JOIN pg_namespace ns ON ns.oid = ic.relnamespace
      JOIN pg_class tc ON tc.oid = idx.indrelid
      JOIN LATERAL unnest(idx.indkey) WITH ORDINALITY AS col(attnum, ord) ON TRUE
      JOIN pg_attribute att ON att.attrelid = idx.indrelid AND att.attnum = col.attnum
     WHERE ns.nspname = current_schema()
       AND tc.relname = 'fact_revenue_order'
       AND ic.relname = 'uq_fact_revenue_order_order_no'
     GROUP BY idx.indisunique
  `);
  const hasExactUniqueOrderNo = indexes.length === 1
    && indexes[0].is_unique === true
    && String(indexes[0].column_names) === 'order_no';
  if (!hasExactUniqueOrderNo) {
    throw new JuneBusinessImportError(
      '数据库缺少全局订单号唯一约束，拒绝执行 6 月业务明细替换',
      'JUNE_SCHEMA_UNSAFE',
    );
  }
}

async function persistOrders(connection, rows, staffMap, channelMap, versionMap, batchId, webCorrections) {
  for (const row of rows) {
    const values = [
      row.stat_date, staffMap.get(row.sales_name_raw) ?? null, row.sales_name_raw,
      channelMap.get(row.channel_key) ?? null, row.channel_name_raw,
      versionMap.get(row.version_name_raw) ?? null, row.version_name_raw, row.order_no,
      row.customer_name, row.wechat_group_name, row.system_owner_name, row.sales_amount_yuan,
      row.price_amount_yuan, row.refund_amount_yuan, row.order_type, row.remark, row.other_note,
      row.source_workbook, row.source_sheet, row.source_row_no, String(batchId), row.source_row_hash,
    ];
    try {
      const webCorrection = webCorrections.get(row.order_no);
      if (webCorrection) {
        await connection.execute(`
          UPDATE fact_revenue_order
             SET stat_date = ?, staff_id = ?, sales_name_raw = ?, channel_id = ?, channel_name_raw = ?,
                 version_id = ?, version_name_raw = ?, order_no = ?, customer_name = ?,
                 wechat_group_name = ?, system_owner_name = ?, sales_amount_yuan = ?, price_amount_yuan = ?,
                 refund_amount_yuan = ?, order_type = ?, remark = ?, other_note = ?, source_workbook = ?,
                 source_sheet = ?, source_row_no = ?, import_batch_id = ?, source_row_hash = ?
           WHERE order_id = ?
        `, [...values, webCorrection.order_id]);
      } else {
        await connection.execute(`
          INSERT INTO fact_revenue_order (
            stat_date, staff_id, sales_name_raw, channel_id, channel_name_raw, version_id, version_name_raw,
            order_no, customer_name, wechat_group_name, system_owner_name, sales_amount_yuan, price_amount_yuan,
            refund_amount_yuan, order_type, remark, other_note, source_workbook, source_sheet, source_row_no,
            import_batch_id, source_row_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, values);
      }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw orderConflict(`订单号 ${row.order_no} 在预检后发生并发冲突，整批导入已回滚`);
    }
  }
}

async function persistTrials(connection, trials, behaviorRows, staffMap, channelMap, versionMap) {
  for (const trial of trials) {
    await connection.execute(`
      INSERT INTO fact_presale_trial (
        trial_code, customer_code, customer_name, channel_id, config_owner_id,
        account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan,
        trial_start_date, base_expiry_date, current_expiry_date, total_extension_days,
        trial_completed_at, deal_at, cancelled_at, lost_at, actual_deal_amount_yuan, status, data_origin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (trial_code) DO UPDATE SET
        customer_code = EXCLUDED.customer_code, customer_name = EXCLUDED.customer_name,
        channel_id = EXCLUDED.channel_id, config_owner_id = EXCLUDED.config_owner_id,
        account_opened_date = EXCLUDED.account_opened_date, expected_version_id = EXCLUDED.expected_version_id,
        purchased_version_id = EXCLUDED.purchased_version_id, expected_price_yuan = EXCLUDED.expected_price_yuan,
        trial_start_date = EXCLUDED.trial_start_date, base_expiry_date = EXCLUDED.base_expiry_date,
        current_expiry_date = EXCLUDED.current_expiry_date, trial_completed_at = EXCLUDED.trial_completed_at,
        deal_at = EXCLUDED.deal_at, cancelled_at = EXCLUDED.cancelled_at, lost_at = EXCLUDED.lost_at,
        actual_deal_amount_yuan = EXCLUDED.actual_deal_amount_yuan, status = EXCLUDED.status, data_origin = EXCLUDED.data_origin
    `, [
      trial.trial_code, trial.customer_code, trial.customer_name, channelMap.get(trial.channel_key) ?? null,
      staffMap.get(trial.config_owner_name) ?? null, trial.account_opened_date,
      versionMap.get(trial.expected_version_name) ?? null, versionMap.get(trial.purchased_version_name) ?? null,
      trial.expected_price_yuan, trial.trial_start_date, trial.base_expiry_date, trial.current_expiry_date,
      trial.trial_completed_at, trial.deal_at, trial.cancelled_at, trial.lost_at,
      trial.actual_deal_amount_yuan, trial.status, TRIAL_DATA_ORIGIN,
    ]);
  }

  const trialCodes = [...new Set(behaviorRows.map((trial) => trial.trial_code))];
  if (!trialCodes.length) return;
  const ids = await queryRows(connection, `
    SELECT CAST(trial_id AS TEXT) AS trial_id, trial_code FROM fact_presale_trial
    WHERE trial_code IN (${trialCodes.map(() => '?').join(', ')})
  `, trialCodes);
  const trialIds = new Map(ids.map((row) => [row.trial_code, decimalId(row.trial_id, '试用主键')]));
  for (const trial of behaviorRows) {
    const trialId = trialIds.get(trial.trial_code);
    if (!trialId) continue;
    await connection.execute(`
      INSERT INTO fact_presale_trial_behavior (trial_id, behavior_type, behavior_at, source, payload_json)
      VALUES (?, ?, ?, ?, ?::jsonb)
      ON CONFLICT (trial_id, behavior_type, behavior_at) DO UPDATE SET source = EXCLUDED.source, payload_json = EXCLUDED.payload_json
    `, [trialId, trial.behavior_type, trial.behavior_at, TRIAL_DATA_ORIGIN, trial.payload_json]);
  }
}

async function persistRefunds(connection, rows, staffMap) {
  for (const row of rows) {
    await connection.execute(`
      INSERT INTO fact_customer_refund (
        customer_name, customer_name_normalized, refund_at, payment_at, refund_amount_yuan,
        sales_staff_id, sales_name_raw, manager_name_raw,
        sales_commission_deduction_yuan, manager_commission_deduction_yuan,
        data_origin, source_workbook, source_sheet, source_row_no, source_row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (source_row_hash) DO UPDATE SET
        customer_name = EXCLUDED.customer_name, customer_name_normalized = EXCLUDED.customer_name_normalized,
        refund_at = EXCLUDED.refund_at, payment_at = EXCLUDED.payment_at, refund_amount_yuan = EXCLUDED.refund_amount_yuan,
        sales_staff_id = EXCLUDED.sales_staff_id, sales_name_raw = EXCLUDED.sales_name_raw,
        manager_name_raw = EXCLUDED.manager_name_raw,
        sales_commission_deduction_yuan = EXCLUDED.sales_commission_deduction_yuan,
        manager_commission_deduction_yuan = EXCLUDED.manager_commission_deduction_yuan,
        source_row_no = EXCLUDED.source_row_no
    `, [
      row.customer_name, row.customer_name_normalized, row.refund_at, row.payment_at, row.refund_amount_yuan,
      staffMap.get(row.sales_name_raw) ?? null, row.sales_name_raw, row.manager_name_raw,
      row.sales_commission_deduction_yuan, row.manager_commission_deduction_yuan,
      REFUND_DATA_ORIGIN, row.source_workbook, row.source_sheet, row.source_row_no, row.source_row_hash,
    ]);
  }
}

export async function persistJuneBusinessDetails(connection, parsed) {
  const payload = validateJuneBusinessPayload(parsed);
  await assertJuneOrderSchemaSafe(connection);
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
      const webCorrections = await assertJuneOrderNosAvailable(connection, payload.orders);
      const replacedOrders = await queryRows(connection, `
        SELECT revenue_order.record_uid, revenue_order.stat_date
          FROM fact_revenue_order revenue_order
          JOIN import_batch batch ON batch.batch_id = revenue_order.import_batch_id
         WHERE batch.module = ?
           AND (
             revenue_order.source_workbook = ?
             OR (revenue_order.source_workbook = ? AND revenue_order.source_sheet = ?)
           )
         FOR UPDATE
      `, [ORDER_BATCH_MODULE, AGENT_WORKBOOK, PAYMENT_WORKBOOK, PAYMENT_ORDER_SHEET]);
      const correctionCoverage = await juneOrderCorrectionCoverage(
        connection,
        payload.orders.map((row) => row.order_no),
      );
      const affectedOrderRecordUids = new Set();
      const affectedRevenueYears = new Set();
      for (const row of replacedOrders) {
        if (row.record_uid) affectedOrderRecordUids.add(String(row.record_uid));
        addRevenueYear(affectedRevenueYears, row.stat_date);
      }
      for (const row of correctionCoverage) {
        if (row.record_uid) affectedOrderRecordUids.add(String(row.record_uid));
        addRevenueYear(affectedRevenueYears, row.before_date);
        addRevenueYear(affectedRevenueYears, row.after_date);
      }
      for (const row of webCorrections.values()) {
        if (row.record_uid) affectedOrderRecordUids.add(String(row.record_uid));
        addRevenueYear(affectedRevenueYears, row.stat_date);
      }
      payload.orders.forEach((row) => addRevenueYear(affectedRevenueYears, row.stat_date));

      const channelMap = new Map();
      for (const channelKey of new Set([
        ...payload.orders.map((row) => row.channel_key),
        ...payload.trials.map((row) => row.channel_key),
      ])) {
        channelMap.set(channelKey, await ensureChannel(connection, channelKey));
      }

      const namesByChannel = new Map();
      payload.orders.forEach((row) => namesByChannel.set(row.sales_name_raw, row.channel_key));
      payload.trials.forEach((row) => namesByChannel.set(row.config_owner_name, row.channel_key));
      payload.refunds.forEach((row) => namesByChannel.set(row.sales_name_raw, 'online'));
      const staffMap = await ensureStaff(connection, namesByChannel);

      const versionMap = new Map();
      for (const rawName of new Set(payload.orders.map((row) => row.version_name_raw).filter(Boolean))) {
        versionMap.set(rawName, await ensureVersion(connection, rawName));
      }
      for (const rawName of new Set([
        ...payload.trials.map((row) => row.expected_version_name),
        ...payload.trials.map((row) => row.purchased_version_name),
      ].filter(Boolean))) {
        if (!versionMap.has(rawName)) versionMap.set(rawName, await ensureVersion(connection, rawName, { trial: /试用/.test(rawName) }));
      }

      await connection.execute(`
        DELETE FROM fact_revenue_order revenue_order
         USING import_batch batch
         WHERE batch.batch_id = revenue_order.import_batch_id
           AND batch.module = ?
           AND (
             revenue_order.source_workbook = ?
             OR (revenue_order.source_workbook = ? AND revenue_order.source_sheet = ?)
           )
      `, [ORDER_BATCH_MODULE, AGENT_WORKBOOK, PAYMENT_WORKBOOK, PAYMENT_ORDER_SHEET]);
      if (payload.refunds.length) {
        await connection.execute('DELETE FROM fact_customer_refund WHERE data_origin = ? AND source_workbook = ?', [REFUND_DATA_ORIGIN, PAYMENT_WORKBOOK]);
      }
      if (payload.trials.length) {
        await connection.execute('DELETE FROM fact_presale_trial WHERE data_origin = ?', [TRIAL_DATA_ORIGIN]);
      }

      const [batchResult] = await connection.execute(
        'INSERT INTO import_batch (module, file_name, total_rows, success_rows, failed_rows, created_at) VALUES (?, ?, ?, ?, 0, NOW())',
        [ORDER_BATCH_MODULE, `${AGENT_WORKBOOK} + ${PAYMENT_WORKBOOK}`, payload.orders.length, payload.orders.length],
      );
      const batchId = requiredInsertId(batchResult, 'import_batch');

      await persistOrders(
        connection,
        payload.orders,
        staffMap,
        channelMap,
        versionMap,
        batchId,
        webCorrections,
      );
      await persistTrials(connection, payload.trials, payload.trialBehaviors, staffMap, channelMap, versionMap);
      await persistRefunds(connection, payload.refunds, staffMap);
      const importedOrders = await queryRows(connection, `
        SELECT record_uid, stat_date
          FROM fact_revenue_order
         WHERE import_batch_id = ?
         FOR UPDATE
      `, [batchId]);
      for (const row of importedOrders) {
        if (row.record_uid) affectedOrderRecordUids.add(String(row.record_uid));
        addRevenueYear(affectedRevenueYears, row.stat_date);
      }
      const datasets = ['revenue_order'];
      const coverageByDataset = {
        revenue_order: { recordUids: [...affectedOrderRecordUids].sort() },
      };
      if (affectedRevenueYears.size) {
        datasets.push('revenue_daily');
        coverageByDataset.revenue_daily = { years: [...affectedRevenueYears].sort() };
      }
      await supersedeCorrectionsForDatasets(connection, {
        datasets,
        source: `${ORDER_BATCH_MODULE}:${batchId}`,
        actorUserId: null,
        auditId: null,
        coverageByDataset,
      });
      await connection.commit();
      return { batchId, importedOrders: payload.orders.length, importedTrials: payload.trials.length, importedRefunds: payload.refunds.length };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

function summarizeOrders(rows) {
  return rows.reduce((acc, row) => {
    acc[row.channel_key] ??= { rows: 0, gross: 0, refund: 0 };
    acc[row.channel_key].rows += 1;
    acc[row.channel_key].gross += row.sales_amount_yuan;
    acc[row.channel_key].refund += row.refund_amount_yuan;
    return acc;
  }, {});
}

function summarizeTrials(rows) {
  return rows.reduce((acc, row) => {
    acc[row.channel_key] ??= { rows: 0 };
    acc[row.channel_key].rows += 1;
    return acc;
  }, {});
}

const args = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && args.length >= 2) {
  loadLocalEnv(path.resolve('.'));
  const parsed = parseJuneBusinessWorkbooks(await fs.readFile(args[0]), await fs.readFile(args[1]));
  const connection = await createDbConnection();
  try {
    const result = await persistJuneBusinessDetails(connection, parsed);
    console.log(JSON.stringify({
      ...result,
      orders: summarizeOrders(parsed.orders),
      trials: summarizeTrials(parsed.trials),
      trialBehaviors: parsed.trialBehaviors.length,
      refundsTotal: parsed.refunds.reduce((sum, row) => sum + row.refund_amount_yuan, 0),
      skipped: parsed.skipped,
    }, null, 2));
  } finally {
    await connection.end();
  }
}
