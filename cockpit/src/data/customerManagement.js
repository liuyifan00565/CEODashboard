import { authAwareFetch } from '../lib/auth.js';

function firstValue(source, keys) {
  if (!source || typeof source !== 'object') return undefined;
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function textValue(source, keys, fallback = '') {
  const value = firstValue(source, keys);
  return value == null ? fallback : String(value).trim();
}

function numericValue(source, yuanKeys, wanKeys = []) {
  const yuan = firstValue(source, yuanKeys);
  if (yuan !== undefined) {
    const parsed = Number(String(yuan).replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  const wan = firstValue(source, wanKeys);
  if (wan === undefined) return null;
  const parsed = Number(String(wan).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed * 10000 : null;
}

function arrayValue(source, keys) {
  const value = firstValue(source, keys);
  return Array.isArray(value) ? value : [];
}

function normalizePayment(row, index) {
  return {
    id: textValue(row, ['id', 'paymentId', 'payment_id', 'orderId', 'order_id'], `payment-${index}`),
    date: textValue(row, ['paymentDate', 'payment_date', 'paymentAt', 'payment_at', 'recoveredAt', 'recovered_at', 'statDate', 'stat_date', 'grantDate', 'grant_date']),
    orderNo: textValue(row, ['orderNo', 'order_no', 'orderNumber', 'order_number']),
    purchaseType: textValue(row, ['purchaseType', 'purchase_type', 'orderType', 'order_type']),
    version: textValue(row, ['version', 'versionName', 'version_name', 'purchasedVersion', 'purchased_version']),
    salesOwner: textValue(row, ['salesOwner', 'sales_owner', 'salesName', 'sales_name', 'salesNameRaw', 'sales_name_raw']),
    amountYuan: numericValue(
      row,
      ['amountYuan', 'amount_yuan', 'paymentAmountYuan', 'payment_amount_yuan', 'recoveredAmountYuan', 'recovered_amount_yuan', 'salesAmountYuan', 'sales_amount_yuan', 'amount'],
      ['amountWan', 'amount_wan', 'paymentAmountWan', 'payment_amount_wan', 'recoveredAmountWan', 'recovered_amount_wan'],
    ),
    note: textValue(row, ['note', 'remark', 'remarks', 'otherNote', 'other_note']),
  };
}

function normalizeRefund(row, index) {
  return {
    id: textValue(row, ['id', 'refundId', 'refund_id'], `refund-${index}`),
    date: textValue(row, ['refundDate', 'refund_date', 'refundAt', 'refund_at', 'refundTime', 'refund_time', 'statDate', 'stat_date']),
    originalPaymentDate: textValue(row, ['originalPaymentDate', 'original_payment_date', 'paymentDate', 'payment_date', 'recoveredAt', 'recovered_at']),
    orderNo: textValue(row, ['orderNo', 'order_no', 'originalOrderNo', 'original_order_no']),
    salesOwner: textValue(row, ['salesOwner', 'sales_owner', 'salesName', 'sales_name']),
    managerName: textValue(row, ['managerName', 'manager_name', 'managerNameRaw', 'manager_name_raw']),
    amountYuan: numericValue(
      row,
      ['amountYuan', 'amount_yuan', 'refundAmountYuan', 'refund_amount_yuan', 'refundAmount', 'refund_amount', 'amount'],
      ['amountWan', 'amount_wan', 'refundAmountWan', 'refund_amount_wan'],
    ),
    salesCommissionDeductionYuan: numericValue(
      row,
      ['salesCommissionDeductionYuan', 'sales_commission_deduction_yuan'],
    ),
    managerCommissionDeductionYuan: numericValue(
      row,
      ['managerCommissionDeductionYuan', 'manager_commission_deduction_yuan'],
    ),
    reason: textValue(row, ['reason', 'refundReason', 'refund_reason', 'remark', 'note']),
  };
}

function normalizeTrial(row, index) {
  return {
    id: textValue(row, ['id', 'trialId', 'trial_id', 'trialCode', 'trial_code'], `trial-${index}`),
    trialCode: textValue(row, ['trialCode', 'trial_code', 'code']),
    status: textValue(row, ['lifecycleStatus', 'lifecycle_status', 'status', 'trialStatus', 'trial_status']),
    salesOwner: textValue(row, ['salesOwner', 'sales_owner', 'salesName', 'sales_name', 'sales']),
    configOwner: textValue(row, ['configOwner', 'config_owner', 'configOwnerName', 'config_owner_name', 'ownerName', 'owner_name']),
    openingDate: textValue(row, ['openingDate', 'opening_date', 'accountOpenedDate', 'account_opened_date']),
    trialStartDate: textValue(row, ['trialStartDate', 'trial_start_date', 'startDate', 'start_date']),
    baseExpiryDate: textValue(row, ['baseExpiryDate', 'base_expiry_date']),
    trialExpiryDate: textValue(row, ['trialExpiryDate', 'trial_expiry_date', 'currentExpiryDate', 'current_expiry_date', 'expiryDate', 'expiry_date']),
    purchasedVersion: textValue(row, ['purchasedVersion', 'purchased_version', 'purchasedVersionName', 'purchased_version_name', 'versionName', 'version_name']),
    paymentDate: textValue(row, ['paymentDate', 'payment_date', 'dealAt', 'deal_at']),
    paidAmountYuan: numericValue(
      row,
      ['paidAmountYuan', 'paid_amount_yuan', 'actualDealAmountYuan', 'actual_deal_amount_yuan', 'paymentAmountYuan', 'payment_amount_yuan'],
      ['paidAmountWan', 'paid_amount_wan', 'actualDealAmountWan', 'actual_deal_amount_wan'],
    ),
    conversionProbability: textValue(row, ['conversionProbability', 'conversion_probability']),
    serviceStopped: firstValue(row, ['serviceStopped', 'service_stopped', 'isServiceStopped', 'is_service_stopped']),
    note: textValue(row, ['note', 'remark', 'trialNote', 'trial_note', 'handoverNote', 'handover_note']),
  };
}

function hasTrialDetail(row) {
  return Boolean(
    row.trialCode
    || (row.status && row.status !== 'unknown')
    || row.trialStartDate
    || row.trialExpiryDate
    || row.openingDate
    || row.purchasedVersion,
  );
}

function sumKnownAmounts(rows) {
  const known = rows.map((row) => row.amountYuan).filter((value) => Number.isFinite(value));
  return known.length ? known.reduce((sum, value) => sum + value, 0) : 0;
}

function normalizeCustomer(row, index) {
  const payments = arrayValue(row, ['payments', 'paymentDetails', 'payment_details', 'paymentRows', 'payment_rows', 'revenueRows', 'revenue_rows'])
    .map(normalizePayment);
  const refunds = arrayValue(row, ['refunds', 'refundDetails', 'refund_details', 'refundRows', 'refund_rows'])
    .map(normalizeRefund);
  const explicitTrials = arrayValue(row, ['trials', 'trialDetails', 'trial_details', 'trialRows', 'trial_rows'])
    .map(normalizeTrial);
  const fallbackTrial = normalizeTrial(row, 0);
  const trials = explicitTrials.length ? explicitTrials : (hasTrialDetail(fallbackTrial) ? [fallbackTrial] : []);

  const cumulativePaymentYuan = numericValue(
    row,
    ['cumulativePaymentYuan', 'cumulative_payment_yuan', 'totalPaymentYuan', 'total_payment_yuan', 'cumulativeRecoveredYuan', 'cumulative_recovered_yuan', 'totalRecoveredAmountYuan', 'total_recovered_amount_yuan'],
    ['cumulativePaymentWan', 'cumulative_payment_wan', 'totalPaymentWan', 'total_payment_wan'],
  ) ?? sumKnownAmounts(payments);
  const cumulativeRefundYuan = numericValue(
    row,
    ['cumulativeRefundYuan', 'cumulative_refund_yuan', 'totalRefundYuan', 'total_refund_yuan', 'cumulativeRefundAmountYuan', 'cumulative_refund_amount_yuan'],
    ['cumulativeRefundWan', 'cumulative_refund_wan', 'totalRefundWan', 'total_refund_wan'],
  ) ?? sumKnownAmounts(refunds);
  const netPaymentYuan = numericValue(
    row,
    ['netPaymentYuan', 'net_payment_yuan', 'netRecoveredYuan', 'net_recovered_yuan', 'netAmountYuan', 'net_amount_yuan'],
    ['netPaymentWan', 'net_payment_wan', 'netRecoveredWan', 'net_recovered_wan'],
  ) ?? cumulativePaymentYuan - cumulativeRefundYuan;

  const primaryTrial = trials[0] || {};
  const customerName = textValue(row, ['customerName', 'customer_name', 'name', 'refundCustomer', 'refund_customer'], '未命名客户');

  return {
    id: textValue(row, ['id', 'customerId', 'customer_id', 'customerCode', 'customer_code'], `customer-${index}-${customerName}`),
    customerName,
    lifecycleStatus: textValue(row, ['lifecycleStatus', 'lifecycle_status', 'status', 'customerStatus', 'customer_status'], primaryTrial.status || 'unknown'),
    salesOwner: textValue(row, ['salesOwner', 'sales_owner', 'salesName', 'sales_name', 'sales'], primaryTrial.salesOwner || ''),
    configOwner: textValue(row, ['configOwner', 'config_owner', 'configOwnerName', 'config_owner_name', 'ownerName', 'owner_name'], primaryTrial.configOwner || ''),
    openingDate: textValue(row, ['openingDate', 'opening_date', 'accountOpenedDate', 'account_opened_date'], primaryTrial.openingDate || ''),
    trialExpiryDate: textValue(row, ['trialExpiryDate', 'trial_expiry_date', 'currentExpiryDate', 'current_expiry_date', 'expiryDate', 'expiry_date'], primaryTrial.trialExpiryDate || ''),
    purchasedVersion: textValue(row, ['purchasedVersion', 'purchased_version', 'purchasedVersionName', 'purchased_version_name', 'versionName', 'version_name'], primaryTrial.purchasedVersion || ''),
    cumulativePaymentYuan,
    cumulativeRefundYuan,
    netPaymentYuan,
    payments,
    refunds,
    trials,
  };
}

function payloadRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.rows)) return payload.rows;
  if (Array.isArray(payload?.customers)) return payload.customers;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.rows)) return payload.data.rows;
  if (Array.isArray(payload?.data?.customers)) return payload.data.customers;
  return [];
}

export function normalizeCustomerManagementPayload(payload = {}) {
  const rows = payloadRows(payload).map(normalizeCustomer);
  const totalValue = firstValue(payload, ['total', 'customerTotal', 'customer_total'])
    ?? firstValue(payload?.data, ['total', 'customerTotal', 'customer_total']);
  const total = Number(totalValue);

  return {
    rows,
    total: Number.isFinite(total) ? total : rows.length,
    updatedAt: textValue(payload, ['updatedAt', 'updated_at', 'generatedAt', 'generated_at'], textValue(payload?.data, ['updatedAt', 'updated_at', 'generatedAt', 'generated_at'])),
    source: textValue(payload, ['source'], textValue(payload?.data, ['source'], 'mysql')),
  };
}

export async function loadCustomerManagement(fetchImpl = authAwareFetch) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持加载全量用户数据。');
  const response = await fetchImpl('/api/customer-management', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(payload?.error || `全量用户数据加载失败（HTTP ${response.status}）`);
  }
  return normalizeCustomerManagementPayload(payload);
}
