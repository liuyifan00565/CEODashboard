import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';

import {
  CUSTOMER_WORKBOOK_SCHEMA,
  normalizeCustomerName,
  parseCustomerWorkbook,
} from '../src/lib/customerWorkbookSchema.js';
import { acquireBusinessWriteLock, releaseBusinessWriteLock } from './businessWriteLock.js';
import { createDbConnection, queryRows } from './db.js';
import { readBinaryRequest, requestWorkbookFileName } from './adminDataWorkbook.js';
import { invalidateDailyDatasetPreviews } from './dailyDataCorrectionState.js';
import { sendJson } from './maintenanceImport.js';
import { chinaToday } from './reportingCutoff.js';

const CUSTOMER_WORKBOOK_MAX_BYTES = 25 * 1024 * 1024;
const ONLINE_CHANNEL_KEY = 'online';
const DATA_ORIGIN = 'customer_workbook';
const DAY_MS = 86400000;

export class CustomerWorkbookImportError extends Error {
  constructor(message, { code = 'CUSTOMER_WORKBOOK_INVALID', statusCode = 400, errors = [], warnings = [], rowCounts = {} } = {}) {
    super(message);
    this.name = 'CustomerWorkbookImportError';
    this.code = code;
    this.statusCode = statusCode;
    this.errors = errors;
    this.warnings = warnings;
    this.rowCounts = rowCounts;
  }
}

function hashText(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function stableCode(prefix, value, length = 20) {
  return `${prefix}-${hashText(value).slice(0, length)}`;
}

function rowHash(sheetName, row, fileName) {
  return hashText(JSON.stringify([fileName, sheetName, row.rowNumber, row.customerNameKey, row]));
}

function normalizeRoleName(value) {
  return String(value || '').normalize('NFKC').trim();
}

function exactNameKey(value) {
  return normalizeCustomerName(value);
}

function isTruthy(value) {
  if (value === true || value === 1) return true;
  return /^(是|有|已|true|yes|y|1|停止|需要|过期)$/i.test(String(value || '').trim());
}

function dateTime(date) {
  return date ? `${String(date).slice(0, 10)} 00:00:00` : null;
}

function stringifyProfilePayload(raw) {
  return JSON.stringify(raw, function replaceWorkbookDate(key, value) {
    const sourceValue = key ? this[key] : value;
    if (!(sourceValue instanceof Date) || Number.isNaN(sourceValue.getTime())) return value;
    const utcDay = Math.round(sourceValue.getTime() / DAY_MS);
    return new Date(utcDay * DAY_MS).toISOString().slice(0, 10);
  });
}

function orderType(value, trialConversion) {
  const text = `${value || ''} ${trialConversion || ''}`;
  if (/续费/.test(text)) return 'renewal';
  if (/增购|充值|算力/.test(text)) return 'recharge';
  if (/试用(?!转正式)/.test(text)) return 'trial';
  if (/新签|转正|试用转正式/.test(text)) return 'new';
  return 'self_operated';
}

function trialStatus(row) {
  if (isTruthy(row.stopService)) return 'cancelled';
  if (row.purchasedVersion || Number(row.paymentAmountYuan) > 0 || row.upgradeDate) return 'won';
  if (row.raw?.['未转化原因'] || isTruthy(row.raw?.['是否申请剔除'])) return 'lost';
  if (isTruthy(row.raw?.['是否过期'])) return 'completed';
  return 'active';
}

function workbookFromBuffer(buffer) {
  try {
    return XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: false, raw: true });
  } catch (error) {
    throw new CustomerWorkbookImportError(`无法读取 XLSX 工作簿：${error.message}`);
  }
}

const OPERATIONAL_FACT_CUTOFF_CODE = 'FACT_DATE_AFTER_OPERATIONAL_CUTOFF';

function validDateKey(value) {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function assertOperationalCutoff(operationalCutoff) {
  if (validDateKey(operationalCutoff)) return;
  throw new CustomerWorkbookImportError('客户工作簿导入截止日无效', {
    code: 'INVALID_OPERATIONAL_CUTOFF',
    errors: [{
      code: 'INVALID_OPERATIONAL_CUTOFF',
      sheetName: null,
      rowNumber: null,
      field: 'operationalCutoff',
      message: 'operationalCutoff 必须是有效的 YYYY-MM-DD 日期',
    }],
  });
}

function operationalCutoffIssue(sheetName, row, field, value, cutoffDate, message = null) {
  return {
    code: OPERATIONAL_FACT_CUTOFF_CODE,
    sheetName,
    rowNumber: row.rowNumber,
    field,
    message: message || `已发生事实「${field}」为 ${value}，晚于北京时间今天 ${cutoffDate}；日常存量导入不能写入明天及未来事实。`,
  };
}

function addOperationalCutoffErrors(parsed, errors, cutoffDate) {
  const addFields = (sheetName, rows, fields) => {
    for (const row of rows) {
      for (const [property, field] of fields) {
        const value = row[property];
        if (value && String(value).slice(0, 10) > cutoffDate) {
          errors.push(operationalCutoffIssue(sheetName, row, field, value, cutoffDate));
        }
      }
    }
  };

  addFields(CUSTOMER_WORKBOOK_SCHEMA.payments.sheetName, parsed.payments, [
    ['statDate', '发放日期'],
  ]);
  addFields(CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName, parsed.trials, [
    ['accountOpenedDate', '开户日期'],
    ['assignedDate', '这个客户从几号开始接入你手上的'],
    ['paymentDate', '付款日期'],
    ['upgradeDate', '升级日期'],
    ['transferDate', '实际转接售中日期（落实到有售中具体人员接手的日期，进群）'],
  ]);
  addFields(CUSTOMER_WORKBOOK_SCHEMA.refunds.sheetName, parsed.refunds, [
    ['refundDate', '退款时间'],
    ['paymentDate', '回款时间'],
  ]);

  for (const row of parsed.trials) {
    const status = trialStatus(row);
    if (['completed', 'cancelled', 'lost'].includes(status)
        && row.trialExpiryDate
        && row.trialExpiryDate > cutoffDate) {
      errors.push(operationalCutoffIssue(
        CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName,
        row,
        '试用到期日期',
        row.trialExpiryDate,
        cutoffDate,
        `试用到期日期 ${row.trialExpiryDate} 晚于北京时间今天 ${cutoffDate}，不能据此生成「${status}」已发生终态；未来到期计划仅能保持非终态。`,
      ));
    }
  }
}

function addServerValidationErrors(parsed, cutoffDate) {
  const errors = [...parsed.errors];
  const totalRows = parsed.payments.length + parsed.trials.length + parsed.refunds.length;
  if (totalRows === 0) {
    errors.push({
      code: 'EMPTY_CUSTOMER_WORKBOOK',
      sheetName: null,
      rowNumber: null,
      field: null,
      message: '三张业务表都没有数据行，已拒绝空导入',
    });
  }
  addOperationalCutoffErrors(parsed, errors, cutoffDate);
  return errors;
}

export function parseCustomerWorkbookBuffer(buffer, { operationalCutoff = chinaToday() } = {}) {
  assertOperationalCutoff(operationalCutoff);
  const parsed = parseCustomerWorkbook(workbookFromBuffer(buffer));
  const errors = addServerValidationErrors(parsed, operationalCutoff);
  if (errors.length) {
    throw new CustomerWorkbookImportError(`客户工作簿校验失败，共 ${errors.length} 个问题`, {
      errors,
      warnings: parsed.warnings,
      rowCounts: parsed.rowCounts,
    });
  }
  return parsed;
}

async function requireWritePermission(connection, actorUserId) {
  const rows = await queryRows(connection, `
    SELECT u.is_enabled, u.must_change_password, r.role_key, r.can_write_business_data
    FROM dim_user u
    JOIN dim_role r ON r.role_key = u.role
    WHERE u.user_id = ?
    FOR UPDATE
  `, [actorUserId]);
  const actor = rows[0];
  if (!actor || Number(actor.is_enabled) !== 1 || Number(actor.must_change_password) !== 0
      || Number(actor.can_write_business_data) !== 1 || !['super_admin', 'admin'].includes(actor.role_key)) {
    throw new CustomerWorkbookImportError('当前账号没有客户工作簿导入权限', { code: 'CUSTOMER_IMPORT_PERMISSION_REVOKED', statusCode: 403 });
  }
}

async function ensureOnlineChannel(connection) {
  const rows = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [ONLINE_CHANNEL_KEY]);
  if (rows[0]) return rows[0].channel_id;
  await connection.execute(
    'INSERT INTO dim_channel (channel_key, channel_name, parent_id, sort_order, is_enabled) VALUES (?, ?, NULL, 999, 1)',
    [ONLINE_CHANNEL_KEY, '线上'],
  );
  const created = await queryRows(connection, 'SELECT channel_id FROM dim_channel WHERE channel_key = ? LIMIT 1', [ONLINE_CHANNEL_KEY]);
  return created[0]?.channel_id;
}

async function ensureStaff(connection, roleByName) {
  const currentRows = await queryRows(connection, 'SELECT staff_id, staff_name FROM dim_staff');
  const mapping = new Map(currentRows.map((row) => [exactNameKey(row.staff_name), row.staff_id]));
  for (const [name, roles] of roleByName) {
    const key = exactNameKey(name);
    if (!key) continue;
    const staffId = mapping.get(key);
    if (staffId) {
      await connection.execute(
        'UPDATE dim_staff SET is_sales = GREATEST(is_sales, ?), is_delivery = GREATEST(is_delivery, ?), is_enabled = 1 WHERE staff_id = ?',
        [Number(roles.sales), Number(roles.delivery), staffId],
      );
      continue;
    }
    const staffCode = stableCode('cw-staff', key);
    await connection.execute(
      `INSERT INTO dim_staff (staff_code, staff_name, channel_key, is_sales, is_delivery, is_success, is_enabled)
       VALUES (?, ?, ?, ?, ?, 0, 1)
       ON DUPLICATE KEY UPDATE staff_name = VALUES(staff_name), is_sales = GREATEST(is_sales, VALUES(is_sales)),
         is_delivery = GREATEST(is_delivery, VALUES(is_delivery)), is_enabled = 1`,
      [staffCode, name, roles.sales ? ONLINE_CHANNEL_KEY : null, Number(roles.sales), Number(roles.delivery)],
    );
  }
  const refreshed = await queryRows(connection, 'SELECT staff_id, staff_name FROM dim_staff');
  return new Map(refreshed.map((row) => [exactNameKey(row.staff_name), row.staff_id]));
}

async function ensureVersions(connection, names) {
  const currentRows = await queryRows(connection, 'SELECT version_id, version_name FROM dim_product_version');
  const mapping = new Map(currentRows.map((row) => [exactNameKey(row.version_name), row.version_id]));
  for (const name of names) {
    const key = exactNameKey(name);
    if (!key || mapping.has(key)) continue;
    const versionKey = stableCode('cw-version', key);
    await connection.execute(
      `INSERT INTO dim_product_version
         (version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled)
       VALUES (?, ?, 0, ?, 999, ?, 1)
       ON DUPLICATE KEY UPDATE version_name = VALUES(version_name), is_enabled = 1`,
      [versionKey, name, /试用/.test(name) ? 'trial' : 'main', Number(/试用/.test(name))],
    );
  }
  const refreshed = await queryRows(connection, 'SELECT version_id, version_name FROM dim_product_version');
  return new Map(refreshed.map((row) => [exactNameKey(row.version_name), row.version_id]));
}

async function ensureSources(connection, names, channelId) {
  const currentRows = await queryRows(connection, 'SELECT source_id, source_name FROM dim_channel_source');
  const mapping = new Map(currentRows.map((row) => [exactNameKey(row.source_name), row.source_id]));
  for (const name of names) {
    const key = exactNameKey(name);
    if (!key || mapping.has(key)) continue;
    await connection.execute(
      `INSERT INTO dim_channel_source (source_code, source_name, channel_id, is_excluded)
       VALUES (?, ?, ?, 0)
       ON DUPLICATE KEY UPDATE source_name = VALUES(source_name), channel_id = VALUES(channel_id), is_excluded = 0`,
      [stableCode('cw-source', key), name, channelId],
    );
  }
  const refreshed = await queryRows(connection, 'SELECT source_id, source_name FROM dim_channel_source');
  return new Map(refreshed.map((row) => [exactNameKey(row.source_name), row.source_id]));
}

function collectRoleNames(parsed) {
  const roles = new Map();
  const add = (name, role) => {
    const text = normalizeRoleName(name);
    if (!text) return;
    if (!roles.has(text)) roles.set(text, { sales: false, delivery: false });
    roles.get(text)[role] = true;
  };
  parsed.payments.forEach((row) => add(row.salesName, 'sales'));
  parsed.trials.forEach((row) => {
    add(row.salesName, 'sales');
    add(row.currentOwnerName, 'delivery');
    add(row.previousOwnerName, 'delivery');
  });
  parsed.refunds.forEach((row) => add(row.salesName, 'sales'));
  return roles;
}

async function replaceWorkbookRows(connection, fileName, { replaceTrials }) {
  await connection.execute(
    'DELETE FROM fact_customer_refund WHERE data_origin = ? AND source_workbook = ?',
    [DATA_ORIGIN, fileName],
  );
  await connection.execute(
    "DELETE FROM fact_revenue_order WHERE source_workbook = ? AND source_sheet = '销售回款表明细' AND import_batch_id IS NULL",
    [fileName],
  );
  if (replaceTrials) {
    await connection.execute('DELETE FROM fact_presale_trial WHERE data_origin = ?', [DATA_ORIGIN]);
  }
}

function paymentOrderNo(row, fileName) {
  const value = row.orderNo || stableCode('cw-order', `${fileName}|${row.rowNumber}|${row.customerNameKey}`, 28);
  return String(value).normalize('NFKC').trim();
}

function customerOrderConflict(message, rows) {
  return new CustomerWorkbookImportError(message, {
    code: 'CUSTOMER_ORDER_NO_CONFLICT',
    statusCode: 409,
    errors: rows.map((row) => ({
      code: 'CUSTOMER_ORDER_NO_CONFLICT',
      sheetName: '销售回款表明细',
      rowNumber: row.rowNumber ?? null,
      field: '订单号',
      message: row.message,
    })),
  });
}

async function assertPaymentOrderNosAvailable(connection, rows, fileName) {
  const orderNos = rows.map((row) => paymentOrderNo(row, fileName));
  if (!orderNos.length) return orderNos;
  const orderNosJson = JSON.stringify(orderNos);
  const duplicates = await queryRows(connection, `
    SELECT candidate.order_no COLLATE utf8mb4_0900_ai_ci AS order_no
    FROM JSON_TABLE(?, '$[*]' COLUMNS (order_no varchar(100) PATH '$')) candidate
    GROUP BY candidate.order_no COLLATE utf8mb4_0900_ai_ci
    HAVING COUNT(*) > 1
  `, [orderNosJson]);
  if (duplicates.length) {
    throw customerOrderConflict('客户工作簿内存在重复订单号，未写入任何数据', duplicates.map((row) => ({
      message: `订单号 ${row.order_no} 在本次工作簿中重复`,
    })));
  }

  const conflicts = await queryRows(connection, `
    SELECT existing.order_no, existing.source_workbook, existing.source_sheet
    FROM fact_revenue_order existing
    JOIN JSON_TABLE(?, '$[*]' COLUMNS (order_no varchar(100) PATH '$')) candidate
      ON candidate.order_no COLLATE utf8mb4_0900_ai_ci = existing.order_no
  `, [orderNosJson]);
  if (conflicts.length) {
    throw customerOrderConflict('订单号已被其他数据来源占用，未写入任何数据', conflicts.map((row) => ({
      message: `订单号 ${row.order_no} 已存在于 ${row.source_workbook || '其他来源'} / ${row.source_sheet || '未知工作表'}`,
    })));
  }
  return orderNos;
}

async function insertPayments(connection, rows, refs, fileName, orderNos) {
  for (const [index, row] of rows.entries()) {
    try {
      await connection.execute(`
        INSERT INTO fact_revenue_order (
          stat_date, staff_id, sales_name_raw, channel_id, channel_source_id, channel_name_raw,
          version_id, version_name_raw, order_no, customer_name, wechat_group_name, system_owner_name,
          sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type, remark, other_note,
          source_workbook, source_sheet, source_row_no, source_row_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '销售回款表明细', ?, ?)
      `, [
        row.statDate,
        refs.staff.get(exactNameKey(row.salesName)) ?? null,
        row.salesName,
        refs.channelId,
        refs.sources.get(exactNameKey(row.leadSource)) ?? null,
        row.leadSource,
        refs.versions.get(exactNameKey(row.versionName)) ?? null,
        row.versionName,
        orderNos[index],
        row.customerName,
        row.wechatGroupName,
        row.systemOwnerName || row.customerName,
        Number(row.amountYuan || 0),
        Math.max(0, Number(row.amountYuan || 0)),
        orderType(row.purchaseType, row.trialConversion),
        row.remark,
        [row.trialConversion, row.managerName].filter(Boolean).join(' · ') || null,
        fileName,
        row.rowNumber,
        rowHash('销售回款表明细', row, fileName),
      ]);
    } catch (error) {
      if (error?.code !== 'ER_DUP_ENTRY') throw error;
      throw customerOrderConflict('订单号在预检后发生并发冲突，未写入任何数据', [{
        rowNumber: row.rowNumber,
        message: `订单号 ${orderNos[index]} 已被占用，请重新加载后再导入`,
      }]);
    }
  }
}

async function insertTrials(connection, rows, refs) {
  if (!rows.length) return;
  const trialCodes = [];
  for (const row of rows) {
    const trialStartDate = row.accountOpenedDate || row.assignedDate || row.paymentDate || row.upgradeDate;
    const codeSeed = `${row.customerNameKey}|${trialStartDate}|${row.trialExpiryDate}`;
    const trialCode = stableCode('cw-trial', codeSeed, 32);
    const customerCode = stableCode('cw-customer', row.customerNameKey, 32);
    const status = trialStatus(row);
    trialCodes.push({ row, trialCode, trialStartDate, status });
    await connection.execute(`
      INSERT INTO fact_presale_trial (
        trial_code, customer_code, customer_name, channel_id, config_owner_id,
        account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan,
        trial_start_date, base_expiry_date, current_expiry_date, total_extension_days,
        trial_completed_at, deal_at, cancelled_at, lost_at, actual_deal_amount_yuan, status, data_origin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        customer_code = VALUES(customer_code), customer_name = VALUES(customer_name),
        channel_id = VALUES(channel_id), config_owner_id = VALUES(config_owner_id),
        account_opened_date = VALUES(account_opened_date), expected_version_id = VALUES(expected_version_id),
        purchased_version_id = VALUES(purchased_version_id), expected_price_yuan = VALUES(expected_price_yuan),
        trial_start_date = VALUES(trial_start_date), base_expiry_date = VALUES(base_expiry_date),
        current_expiry_date = VALUES(current_expiry_date), trial_completed_at = VALUES(trial_completed_at),
        deal_at = VALUES(deal_at), cancelled_at = VALUES(cancelled_at), lost_at = VALUES(lost_at),
        actual_deal_amount_yuan = VALUES(actual_deal_amount_yuan), status = VALUES(status), data_origin = VALUES(data_origin)
    `, [
      trialCode,
      customerCode,
      row.customerName,
      refs.channelId,
      refs.staff.get(exactNameKey(row.currentOwnerName)) ?? null,
      row.accountOpenedDate,
      refs.versions.get(exactNameKey(row.purchasedVersion)) ?? null,
      refs.versions.get(exactNameKey(row.purchasedVersion)) ?? null,
      row.paymentAmountYuan,
      trialStartDate,
      row.trialExpiryDate,
      row.trialExpiryDate,
      status === 'completed' ? dateTime(row.trialExpiryDate) : null,
      status === 'won' ? dateTime(row.upgradeDate || row.paymentDate) : null,
      status === 'cancelled' ? dateTime(row.trialExpiryDate) : null,
      status === 'lost' ? dateTime(row.trialExpiryDate) : null,
      row.paymentAmountYuan,
      status,
      DATA_ORIGIN,
    ]);
  }

  const ids = await queryRows(connection, `
    SELECT trial_id, trial_code FROM fact_presale_trial
    WHERE trial_code IN (${trialCodes.map(() => '?').join(', ')})
  `, trialCodes.map((item) => item.trialCode));
  const trialIds = new Map(ids.map((row) => [row.trial_code, row.trial_id]));
  for (const item of trialCodes) {
    const { row, trialCode, trialStartDate } = item;
    const trialId = trialIds.get(trialCode);
    if (!trialId) continue;
    const currentStaffId = refs.staff.get(exactNameKey(row.currentOwnerName));
    const previousStaffId = refs.staff.get(exactNameKey(row.previousOwnerName));
    if (previousStaffId && row.assignedDate && row.assignedDate > trialStartDate) {
      await connection.execute(`
        INSERT INTO fact_presale_trial_assignment (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE ended_at = VALUES(ended_at), created_by = VALUES(created_by)
      `, [trialId, refs.channelId, previousStaffId, dateTime(trialStartDate), dateTime(row.assignedDate), DATA_ORIGIN]);
    }
    if (currentStaffId) {
      await connection.execute(`
        INSERT INTO fact_presale_trial_assignment (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
        VALUES (?, ?, ?, ?, NULL, ?)
        ON DUPLICATE KEY UPDATE ended_at = NULL, created_by = VALUES(created_by)
      `, [trialId, refs.channelId, currentStaffId, dateTime(row.assignedDate || trialStartDate), DATA_ORIGIN]);
    }
    await connection.execute(`
      INSERT INTO fact_presale_trial_behavior (trial_id, behavior_type, behavior_at, source, payload_json)
      VALUES (?, 'customer_workbook_profile', ?, ?, ?)
      ON DUPLICATE KEY UPDATE source = VALUES(source), payload_json = VALUES(payload_json)
    `, [trialId, dateTime(trialStartDate), DATA_ORIGIN, stringifyProfilePayload(row.raw)]);
  }
}

async function insertRefunds(connection, rows, refs, fileName) {
  for (const row of rows) {
    await connection.execute(`
      INSERT INTO fact_customer_refund (
        customer_name, customer_name_normalized, refund_at, payment_at, refund_amount_yuan,
        sales_staff_id, sales_name_raw, manager_name_raw,
        sales_commission_deduction_yuan, manager_commission_deduction_yuan,
        data_origin, source_workbook, source_sheet, source_row_no, source_row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '退款明细', ?, ?)
      ON DUPLICATE KEY UPDATE
        customer_name = VALUES(customer_name), customer_name_normalized = VALUES(customer_name_normalized),
        refund_at = VALUES(refund_at), payment_at = VALUES(payment_at), refund_amount_yuan = VALUES(refund_amount_yuan),
        sales_staff_id = VALUES(sales_staff_id), sales_name_raw = VALUES(sales_name_raw),
        manager_name_raw = VALUES(manager_name_raw),
        sales_commission_deduction_yuan = VALUES(sales_commission_deduction_yuan),
        manager_commission_deduction_yuan = VALUES(manager_commission_deduction_yuan),
        source_row_no = VALUES(source_row_no)
    `, [
      row.customerName,
      row.customerNameKey,
      dateTime(row.refundDate),
      dateTime(row.paymentDate),
      Number(row.refundAmountYuan || 0),
      refs.staff.get(exactNameKey(row.salesName)) ?? null,
      row.salesName,
      row.managerName,
      row.salesCommissionDeductionYuan,
      row.managerCommissionDeductionYuan,
      DATA_ORIGIN,
      fileName,
      row.rowNumber,
      rowHash('退款明细', row, fileName),
    ]);
  }
}

export async function persistCustomerWorkbook(connection, parsed, { fileName }) {
  const channelId = await ensureOnlineChannel(connection);
  if (!channelId) throw new CustomerWorkbookImportError('缺少线上渠道，无法写入客户工作簿');
  const staff = await ensureStaff(connection, collectRoleNames(parsed));
  const versions = await ensureVersions(connection, new Set([
    ...parsed.payments.map((row) => row.versionName),
    ...parsed.trials.map((row) => row.purchasedVersion),
  ].filter(Boolean)));
  const sources = await ensureSources(connection, new Set(parsed.payments.map((row) => row.leadSource).filter(Boolean)), channelId);
  const refs = { channelId, staff, versions, sources };
  await replaceWorkbookRows(connection, fileName, { replaceTrials: parsed.trials.length > 0 });
  const orderNos = await assertPaymentOrderNosAvailable(connection, parsed.payments, fileName);
  await insertPayments(connection, parsed.payments, refs, fileName, orderNos);
  await insertTrials(connection, parsed.trials, refs);
  await insertRefunds(connection, parsed.refunds, refs, fileName);
}

export async function importCustomerWorkbook(buffer, {
  actorUserId,
  fileName = 'customer-workbook.xlsx',
  connectionFactory = createDbConnection,
  now = Date.now(),
} = {}) {
  const binary = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const operationalCutoff = chinaToday(now);
  const parsed = parseCustomerWorkbookBuffer(binary, { operationalCutoff });
  const connection = await connectionFactory();
  let locked = false;
  let began = false;
  try {
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new CustomerWorkbookImportError('其他业务写入正在进行，请稍后重试', { code: 'BUSINESS_WRITE_LOCKED', statusCode: 409 });
    await connection.beginTransaction();
    began = true;
    await requireWritePermission(connection, actorUserId);
    const existingPaymentRows = await queryRows(connection,
      `SELECT COUNT(*) AS row_count
         FROM fact_revenue_order
        WHERE source_workbook = ? AND source_sheet = '销售回款表明细'
          AND import_batch_id IS NULL`,
      [fileName]);
    const changesProtectedRevenueOrders = parsed.payments.length > 0
      || Number(existingPaymentRows[0]?.row_count || 0) > 0;
    await persistCustomerWorkbook(connection, parsed, { fileName });
    const [auditResult] = await connection.execute(`
      INSERT INTO admin_audit_log
        (actor_user_id, action_type, status, target_type, target_id, metadata_json)
      VALUES (?, 'customer_workbook_import', 'success', 'customer_workbook', ?, ?)
    `, [
      actorUserId,
      hashText(binary),
      JSON.stringify({ fileName, rowCounts: parsed.rowCounts, warningCount: parsed.warnings.length }),
    ]);
    const auditId = String(auditResult?.insertId ?? '');
    if (!/^[1-9]\d*$/.test(auditId)) {
      throw new CustomerWorkbookImportError('客户工作簿导入审计未返回有效主键', {
        code: 'CUSTOMER_IMPORT_AUDIT_FAILED',
        statusCode: 500,
      });
    }
    if (changesProtectedRevenueOrders) {
      // Customer workbook rows are permanently excluded from the editable daily-order slice.
      // They may still change annual revenue authority, so active previews must go stale,
      // while unrelated webpage corrections remain pending and retain their undo history.
      await invalidateDailyDatasetPreviews(connection, {
        datasets: ['revenue_daily', 'revenue_order'],
      });
    }
    await connection.commit();
    began = false;
    return {
      ok: true,
      fileName,
      rowCounts: parsed.rowCounts,
      warnings: parsed.warnings,
      totalRows: parsed.payments.length + parsed.trials.length + parsed.refunds.length,
    };
  } catch (error) {
    if (began) await connection.rollback();
    throw error;
  } finally {
    if (locked) {
      try { await releaseBusinessWriteLock(connection); } catch { /* best effort */ }
    }
    await connection.end();
  }
}

/** POST /api/admin/customer-workbook/import */
export async function handleCustomerWorkbookImportRequest(req, res) {
  try {
    const buffer = await readBinaryRequest(req, CUSTOMER_WORKBOOK_MAX_BYTES);
    const result = await importCustomerWorkbook(buffer, {
      actorUserId: req.user?.id,
      fileName: requestWorkbookFileName(req),
    });
    sendJson(res, 200, result);
  } catch (error) {
    sendJson(res, error.statusCode || 500, {
      error: error.message,
      code: error.code,
      errors: error.errors,
      warnings: error.warnings,
      rowCounts: error.rowCounts,
    });
  }
}
