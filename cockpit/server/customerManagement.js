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
  return String(row?.canonical_customer_name || row?.system_owner_name || row?.customer_name || '').trim();
}

function customerIdentityKey(row, rawName, stableCustomerIdsByName = new Map()) {
  if (row?.customer_id != null && String(row.customer_id) !== '') return `customer:${row.customer_id}`;
  const normalizedName = normalizeCustomerName(rawName);
  const stableIds = stableCustomerIdsByName.get(normalizedName);
  if (stableIds?.size === 1) return `customer:${[...stableIds][0]}`;
  return normalizedName ? `name:${normalizedName}` : '';
}

function ensureCustomer(groups, rawName, source, row = null, stableCustomerIdsByName = new Map()) {
  const customerName = String(rawName || '').trim();
  const key = normalizeCustomerName(customerName);
  const identityKey = customerIdentityKey(row, customerName, stableCustomerIdsByName);
  if (!key || !identityKey) return null;
  const stableCustomerId = identityKey.startsWith('customer:') ? identityKey.slice('customer:'.length) : null;
  if (!groups.has(identityKey)) {
    groups.set(identityKey, {
      id: stableCustomerId || key,
      customerId: stableCustomerId,
      customerName,
      customerNameKey: key,
      identityKey,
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
  const customer = groups.get(identityKey);
  if ((row?.customer_id != null && row?.canonical_customer_name) || source === 'trial' || !customer.customerName) {
    customer.customerName = customerName;
  }
  if (source && !customer.matchSources.includes(source)) customer.matchSources.push(source);
  return customer;
}

function addStableCustomerName(index, customerId, name) {
  if (customerId == null || String(customerId) === '') return;
  const normalizedName = normalizeCustomerName(name);
  if (!normalizedName) return;
  if (!index.has(normalizedName)) index.set(normalizedName, new Set());
  index.get(normalizedName).add(String(customerId));
}

function stableCustomerNameIndex({ customerIdentityRows, trialRows, orderRows, refundRows }) {
  const index = new Map();
  for (const row of customerIdentityRows) {
    addStableCustomerName(index, row.customer_id, row.normalized_name);
  }
  for (const row of trialRows) {
    addStableCustomerName(index, row.customer_id, row.canonical_customer_name);
    addStableCustomerName(index, row.customer_id, row.customer_name);
  }
  for (const row of orderRows) {
    addStableCustomerName(index, row.customer_id, row.canonical_customer_name);
    addStableCustomerName(index, row.customer_id, row.system_owner_name || row.customer_name);
  }
  for (const row of refundRows) {
    addStableCustomerName(index, row.customer_id, row.canonical_customer_name);
    addStableCustomerName(index, row.customer_id, row.customer_name);
  }
  return index;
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

export function buildCustomerManagementPayload({
  customerIdentityRows = [],
  trialRows = [],
  orderRows = [],
  refundRows = [],
} = {}) {
  const groups = new Map();
  const stableCustomerIdsByName = stableCustomerNameIndex({
    customerIdentityRows,
    trialRows,
    orderRows,
    refundRows,
  });
  const authoritativeRefundCustomerKeys = new Set(
    refundRows
      .filter((row) => numericValue(row.refund_amount_yuan) > 0)
      .map((row) => customerIdentityKey(
        row,
        row.canonical_customer_name || row.customer_name,
        stableCustomerIdsByName,
      ))
      .filter(Boolean),
  );

  for (const row of trialRows) {
    const customer = ensureCustomer(
      groups,
      row.canonical_customer_name || row.customer_name,
      'trial',
      row,
      stableCustomerIdsByName,
    );
    if (!customer) continue;
    const trial = mapTrial(row);
    customer.trials.push(trial);
    customer.latestActivityAt = later(customer.latestActivityAt, row.updated_at || row.deal_at || row.trial_start_date);
  }

  for (const row of orderRows) {
    const customer = ensureCustomer(groups, customerDisplayName(row), 'payment', row, stableCustomerIdsByName);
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
    if (refundAmountYuan > 0 && !authoritativeRefundCustomerKeys.has(customer.identityKey)) {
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
    const customer = ensureCustomer(
      groups,
      row.canonical_customer_name || row.customer_name,
      'refund',
      row,
      stableCustomerIdsByName,
    );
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
  const [customerIdentityRows, trialRows, orderRows, refundRows] = await Promise.all([
    queryRows(connection, `
      SELECT customer_id, normalized_name FROM dim_customer
      UNION ALL
      SELECT customer_id, normalized_name FROM dim_customer_alias
    `),
    queryRows(connection, `
      SELECT trial.trial_id, trial.trial_code, trial.customer_id, trial.customer_name,
             customer.canonical_name AS canonical_customer_name,
             trial.account_opened_date, trial.trial_start_date,
             trial.base_expiry_date, trial.current_expiry_date,
             trial.deal_at, trial.actual_deal_amount_yuan, trial.status,
             trial.updated_at, owner.staff_name AS config_owner_name,
             profile.payload_json AS profile_payload,
             version.version_name AS purchased_version_name
      FROM fact_presale_trial trial
      LEFT JOIN dim_customer customer ON customer.customer_id = trial.customer_id
      LEFT JOIN dim_staff owner ON owner.staff_id = trial.config_owner_id
      LEFT JOIN fact_presale_trial_behavior profile
        ON profile.trial_id = trial.trial_id AND profile.behavior_type = 'customer_workbook_profile'
      LEFT JOIN dim_product_version version ON version.version_id = trial.purchased_version_id
      ORDER BY trial.trial_start_date DESC, trial.trial_id DESC
    `),
    queryRows(connection, `
      SELECT orders.order_id, orders.customer_id, customer.canonical_name AS canonical_customer_name,
             orders.stat_date, orders.order_no, orders.order_type, orders.version_name_raw,
             orders.sales_name_raw, orders.sales_amount_yuan, orders.refund_amount_yuan,
             orders.remark, orders.other_note, orders.customer_name, orders.system_owner_name, orders.updated_at
      FROM fact_revenue_order orders
      LEFT JOIN dim_customer customer ON customer.customer_id = orders.customer_id
      WHERE orders.customer_id IS NOT NULL
         OR NULLIF(TRIM(customer_name), '') IS NOT NULL
         OR NULLIF(TRIM(system_owner_name), '') IS NOT NULL
      ORDER BY orders.stat_date DESC, orders.order_id DESC
    `),
    queryRows(connection, `
      SELECT refund.refund_id, refund.customer_id, customer.canonical_name AS canonical_customer_name,
             refund.customer_name, refund.refund_at, refund.payment_at,
             refund.refund_amount_yuan, refund.sales_name_raw, refund.manager_name_raw,
             refund.sales_commission_deduction_yuan, refund.manager_commission_deduction_yuan,
             refund.updated_at
      FROM fact_customer_refund refund
      LEFT JOIN dim_customer customer ON customer.customer_id = refund.customer_id
      ORDER BY refund.refund_at DESC, refund.refund_id DESC
    `),
  ]);
  return buildCustomerManagementPayload({ customerIdentityRows, trialRows, orderRows, refundRows });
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
