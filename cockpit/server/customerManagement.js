import { normalizeCustomerName } from '../src/lib/customerWorkbookSchema.js';
import { createDbConnection, queryRows } from './db.js';
import { sendJson } from './maintenanceImport.js';

function datePart(value) {
  return value ? String(value).slice(0, 10) : '';
}

function dateTimePart(value) {
  return value ? String(value).slice(0, 19) : '';
}

function numericValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function customerDisplayName(row) {
  return String(row?.system_owner_name || row?.customer_name || '').trim();
}

function ensureCustomer(groups, rawName, source) {
  const customerName = String(rawName || '').trim();
  const key = normalizeCustomerName(customerName);
  if (!key) return null;
  if (!groups.has(key)) {
    groups.set(key, {
      id: key,
      customerName,
      customerNameKey: key,
      lifecycleStatus: 'unknown',
      salesOwner: '',
      configOwner: '',
      openingDate: '',
      trialExpiryDate: '',
      purchasedVersion: '',
      cumulativePaymentYuan: 0,
      cumulativeRefundYuan: 0,
      netPaymentYuan: 0,
      payments: [],
      refunds: [],
      trials: [],
      matchSources: [],
      latestActivityAt: '',
    });
  }
  const customer = groups.get(key);
  if (source === 'trial' || !customer.customerName) customer.customerName = customerName;
  if (source && !customer.matchSources.includes(source)) customer.matchSources.push(source);
  return customer;
}

function later(left, right) {
  return String(left || '') > String(right || '') ? String(left || '') : String(right || '');
}

function mapTrial(row) {
  let profile = row.profile_payload;
  if (typeof profile === 'string') {
    try { profile = JSON.parse(profile); } catch { profile = null; }
  }
  if (!profile || typeof profile !== 'object') profile = {};
  return {
    id: String(row.trial_id),
    trialCode: row.trial_code,
    status: row.status,
    salesOwner: profile['销售'] || '',
    configOwner: row.config_owner_name || '',
    openingDate: datePart(row.account_opened_date),
    trialStartDate: datePart(row.trial_start_date),
    baseExpiryDate: datePart(row.base_expiry_date),
    trialExpiryDate: datePart(row.current_expiry_date),
    purchasedVersion: row.purchased_version_name || '',
    previousConfigOwner: profile['前配置员是谁'] || '',
    assignedDate: datePart(profile['这个客户从几号开始接入你手上的']),
    upgradeDate: datePart(profile['升级日期']),
    paymentDate: datePart(profile['付款日期']) || dateTimePart(row.deal_at),
    transferDate: datePart(profile['实际转接售中日期（落实到有售中具体人员接手的日期，进群）']),
    paidAmountYuan: row.actual_deal_amount_yuan == null ? null : numericValue(row.actual_deal_amount_yuan),
    conversionProbability: profile['转化概率'] ?? '',
    serviceStopped: profile['是否停止服务'] ?? ['lost', 'cancelled'].includes(row.status),
    note: profile['对接情况备注'] || profile['接入后核心的点'] || '',
  };
}

export function buildCustomerManagementPayload({ trialRows = [], orderRows = [], refundRows = [] } = {}) {
  const groups = new Map();
  const authoritativeRefundCustomerKeys = new Set(
    refundRows
      .filter((row) => numericValue(row.refund_amount_yuan) > 0)
      .map((row) => normalizeCustomerName(row.customer_name))
      .filter(Boolean),
  );

  for (const row of trialRows) {
    const customer = ensureCustomer(groups, row.customer_name, 'trial');
    if (!customer) continue;
    const trial = mapTrial(row);
    customer.trials.push(trial);
    customer.latestActivityAt = later(customer.latestActivityAt, row.updated_at || row.deal_at || row.trial_start_date);
  }

  for (const row of orderRows) {
    const customer = ensureCustomer(groups, customerDisplayName(row), 'payment');
    if (!customer) continue;
    const amountYuan = numericValue(row.sales_amount_yuan);
    const refundAmountYuan = numericValue(row.refund_amount_yuan);
    if (row.order_type !== 'refund' || amountYuan !== 0) {
      customer.payments.push({
        id: String(row.order_id),
        date: datePart(row.stat_date),
        orderNo: row.order_no || '',
        purchaseType: row.order_type || '',
        version: row.version_name_raw || '',
        salesOwner: row.sales_name_raw || '',
        amountYuan,
        note: row.remark || row.other_note || '',
      });
      customer.cumulativePaymentYuan += amountYuan;
    }
    if (refundAmountYuan > 0 && !authoritativeRefundCustomerKeys.has(customer.customerNameKey)) {
      customer.refunds.push({
        id: `order-${row.order_id}`,
        date: datePart(row.stat_date),
        originalPaymentDate: datePart(row.stat_date),
        orderNo: row.order_no || '',
        salesOwner: row.sales_name_raw || '',
        managerName: '',
        amountYuan: refundAmountYuan,
        salesCommissionDeductionYuan: null,
        managerCommissionDeductionYuan: null,
        reason: row.remark || '',
      });
      customer.cumulativeRefundYuan += refundAmountYuan;
      if (!customer.matchSources.includes('refund')) customer.matchSources.push('refund');
    }
    if (!customer.salesOwner && row.sales_name_raw) customer.salesOwner = row.sales_name_raw;
    customer.latestActivityAt = later(customer.latestActivityAt, row.updated_at || row.stat_date);
  }

  for (const row of refundRows) {
    const amountYuan = numericValue(row.refund_amount_yuan);
    if (amountYuan <= 0) continue;
    const customer = ensureCustomer(groups, row.customer_name, 'refund');
    if (!customer) continue;
    customer.refunds.push({
      id: String(row.refund_id),
      date: dateTimePart(row.refund_at),
      originalPaymentDate: dateTimePart(row.payment_at),
      orderNo: '',
      salesOwner: row.sales_name_raw || '',
      managerName: row.manager_name_raw || '',
      amountYuan,
      salesCommissionDeductionYuan: row.sales_commission_deduction_yuan == null
        ? null
        : numericValue(row.sales_commission_deduction_yuan),
      managerCommissionDeductionYuan: row.manager_commission_deduction_yuan == null
        ? null
        : numericValue(row.manager_commission_deduction_yuan),
      reason: '',
    });
    customer.cumulativeRefundYuan += amountYuan;
    if (!customer.salesOwner && row.sales_name_raw) customer.salesOwner = row.sales_name_raw;
    customer.latestActivityAt = later(customer.latestActivityAt, row.updated_at || row.refund_at);
  }

  const rows = [...groups.values()].map((customer) => {
    customer.trials.sort((left, right) => String(right.paymentDate || right.trialStartDate).localeCompare(String(left.paymentDate || left.trialStartDate)));
    customer.payments.sort((left, right) => String(right.date).localeCompare(String(left.date)));
    customer.refunds.sort((left, right) => String(right.date).localeCompare(String(left.date)));
    const primaryTrial = customer.trials[0];
    if (primaryTrial) {
      customer.lifecycleStatus = primaryTrial.status || 'unknown';
      if (!customer.salesOwner) customer.salesOwner = primaryTrial.salesOwner || '';
      customer.configOwner = primaryTrial.configOwner;
      customer.openingDate = primaryTrial.openingDate;
      customer.trialExpiryDate = primaryTrial.trialExpiryDate;
      customer.purchasedVersion = primaryTrial.purchasedVersion;
      if (!customer.payments.length && Number.isFinite(primaryTrial.paidAmountYuan)) {
        customer.cumulativePaymentYuan = numericValue(primaryTrial.paidAmountYuan);
      }
    }
    customer.cumulativePaymentYuan = Number(customer.cumulativePaymentYuan.toFixed(2));
    customer.cumulativeRefundYuan = Number(customer.cumulativeRefundYuan.toFixed(2));
    customer.netPaymentYuan = Number((customer.cumulativePaymentYuan - customer.cumulativeRefundYuan).toFixed(2));
    customer.matchSources.sort();
    return customer;
  }).sort((left, right) => (
    String(right.latestActivityAt).localeCompare(String(left.latestActivityAt))
    || left.customerName.localeCompare(right.customerName, 'zh-CN')
  ));

  return {
    source: 'mysql',
    total: rows.length,
    updatedAt: rows.reduce((latest, row) => later(latest, row.latestActivityAt), ''),
    rows,
  };
}

export async function readCustomerManagementPayload(connection) {
  const [trialRows, orderRows, refundRows] = await Promise.all([
    queryRows(connection, `
      SELECT trial.trial_id, trial.trial_code, trial.customer_name,
             trial.account_opened_date, trial.trial_start_date,
             trial.base_expiry_date, trial.current_expiry_date,
             trial.deal_at, trial.actual_deal_amount_yuan, trial.status,
             trial.updated_at, owner.staff_name AS config_owner_name,
             profile.payload_json AS profile_payload,
             version.version_name AS purchased_version_name
      FROM fact_presale_trial trial
      LEFT JOIN dim_staff owner ON owner.staff_id = trial.config_owner_id
      LEFT JOIN fact_presale_trial_behavior profile
        ON profile.trial_id = trial.trial_id AND profile.behavior_type = 'customer_workbook_profile'
      LEFT JOIN dim_product_version version ON version.version_id = trial.purchased_version_id
      ORDER BY trial.trial_start_date DESC, trial.trial_id DESC
    `),
    queryRows(connection, `
      SELECT order_id, stat_date, order_no, order_type, version_name_raw,
             sales_name_raw, sales_amount_yuan, refund_amount_yuan,
             remark, other_note, customer_name, system_owner_name, updated_at
      FROM fact_revenue_order
      WHERE NULLIF(TRIM(customer_name), '') IS NOT NULL
         OR NULLIF(TRIM(system_owner_name), '') IS NOT NULL
      ORDER BY stat_date DESC, order_id DESC
    `),
    queryRows(connection, `
      SELECT refund_id, customer_name, refund_at, payment_at,
             refund_amount_yuan, sales_name_raw, manager_name_raw,
             sales_commission_deduction_yuan, manager_commission_deduction_yuan,
             updated_at
      FROM fact_customer_refund
      ORDER BY refund_at DESC, refund_id DESC
    `),
  ]);
  return buildCustomerManagementPayload({ trialRows, orderRows, refundRows });
}

/** GET /api/customer-management */
export async function handleCustomerManagementRequest(_req, res) {
  let connection;
  try {
    connection = await createDbConnection();
    sendJson(res, 200, await readCustomerManagementPayload(connection));
  } catch (error) {
    if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: `全量用户数据接口异常：${error.message}` });
  } finally {
    await connection?.end();
  }
}
