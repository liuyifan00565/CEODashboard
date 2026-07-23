// 更新时间: 2026-07-23 16:30:00 CST
// 更新内容: 新增 CRM 回款 → fact_revenue_order 映射。口径：以回款（PaymentObj）确认收入，
//          金额取含税 amount，仅计 life_status=normal；归因信息从关联的销售合同带出。

import { createHash } from 'node:crypto';

import { queryRows } from './db.js';

/** CRM 成为收入口径来源的起始日期。此前的数据仍以 Excel 导入为准，不参与映射。 */
export const CRM_REVENUE_CUTOVER_DATE = '2026-07-01';

/** CRM 毫秒时间戳 → YYYY-MM-DD。部分日期字段直接是 YYYY-MM-DD 字符串，原样返回。 */
export function toStatDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return new Date(numeric).toISOString().slice(0, 10);
}

function jsonText(payload, key) {
  const value = payload?.[key];
  if (value == null) return null;
  const text = String(value);
  return text === '' ? null : text;
}

/** owner__r 是对象而非字符串，员工姓名在 name 字段里。 */
function ownerName(payload) {
  const owner = payload?.owner__r;
  if (!owner) return null;
  if (typeof owner === 'string') return owner || null;
  if (Array.isArray(owner)) return owner[0]?.name ?? null;
  return owner.name ?? null;
}

async function loadDimensionIndex(connection, sql, keyColumn, idColumn) {
  const rows = await queryRows(connection, sql);
  const index = new Map();
  for (const row of rows) {
    const key = String(row[keyColumn] ?? '').trim();
    if (key) index.set(key, row[idColumn]);
  }
  return index;
}

/**
 * 把 CRM 回款映射成订单级收入行。
 * 收入 = 回款金额（含税），归因（产品版本 / 渠道来源 / 销售 / 客户）取自关联销售合同。
 */
export function buildRevenueOrderRows({ payments, contractsById, dimensions, cutoverDate }) {
  const rows = [];
  const skipped = [];

  for (const payment of payments) {
    const payload = payment.payload;
    if (jsonText(payload, 'life_status') !== 'normal') {
      skipped.push({ recordId: payment.record_id, reason: 'life_status 非 normal' });
      continue;
    }

    const statDate = toStatDate(payload?.payment_time);
    if (!statDate || statDate < cutoverDate) {
      skipped.push({ recordId: payment.record_id, reason: `回款日期 ${statDate ?? '缺失'} 早于切换日` });
      continue;
    }

    const amount = Number(payload?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      skipped.push({ recordId: payment.record_id, reason: '回款金额缺失' });
      continue;
    }

    const contract = contractsById.get(jsonText(payload, 'contract_number__c')) ?? null;
    const contractPayload = contract?.payload ?? {};

    const versionName = jsonText(contractPayload, 'product_version__c__r');
    const sourceName = jsonText(contractPayload, 'customer_source__c__r');
    const staffName = ownerName(contractPayload) ?? ownerName(payload);
    const customerName = jsonText(contractPayload, 'customer_name__c__r')
      ?? jsonText(payload, 'account_id__r');

    rows.push({
      orderNo: jsonText(payload, 'name') ?? payment.record_id,
      statDate,
      amount,
      customerName,
      customerId: customerName ? dimensions.customers.get(customerName) ?? null : null,
      versionId: versionName ? dimensions.versions.get(versionName) ?? null : null,
      versionNameRaw: versionName,
      channelSourceId: sourceName ? dimensions.channelSources.get(sourceName) ?? null : null,
      channelNameRaw: sourceName,
      staffId: staffName ? dimensions.staff.get(staffName) ?? null : null,
      salesNameRaw: staffName,
      contractNo: jsonText(contractPayload, 'name'),
      contractType: jsonText(contractPayload, 'contract_type__c__r'),
      sourceRowHash: `crm:PaymentObj:${payment.record_id}`,
    });
  }

  return { rows, skipped };
}

async function loadCrmRecords(connection, apiName) {
  return queryRows(
    connection,
    'SELECT record_id, payload FROM crm_object_record WHERE object_api_name = ?',
    [apiName],
  );
}

/** 读取 crm_object_record，写入 fact_revenue_order。按 order_no 幂等更新。 */
export async function mapCrmRevenueToOrders(connection, { cutoverDate = CRM_REVENUE_CUTOVER_DATE } = {}) {
  const [payments, contracts] = await Promise.all([
    loadCrmRecords(connection, 'PaymentObj'),
    loadCrmRecords(connection, 'SaleContractObj'),
  ]);

  const contractsById = new Map(contracts.map((row) => [row.record_id, row]));
  const dimensions = {
    versions: await loadDimensionIndex(connection, 'SELECT version_id, version_name FROM dim_product_version', 'version_name', 'version_id'),
    channelSources: await loadDimensionIndex(connection, 'SELECT source_id, source_name FROM dim_channel_source', 'source_name', 'source_id'),
    staff: await loadDimensionIndex(connection, 'SELECT staff_id, staff_name FROM dim_staff', 'staff_name', 'staff_id'),
    customers: await loadDimensionIndex(connection, 'SELECT customer_id, canonical_name FROM dim_customer', 'canonical_name', 'customer_id'),
  };

  const { rows, skipped } = buildRevenueOrderRows({ payments, contractsById, dimensions, cutoverDate });

  for (const row of rows) {
    await connection.execute(`
      INSERT INTO fact_revenue_order
        (stat_date, order_no, customer_name, customer_id, staff_id, sales_name_raw,
         channel_source_id, channel_name_raw, version_id, version_name_raw,
         sales_amount_yuan, price_amount_yuan, refund_amount_yuan, source_row_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?)
      ON CONFLICT (order_no) DO UPDATE SET
        stat_date = EXCLUDED.stat_date,
        customer_name = EXCLUDED.customer_name,
        customer_id = EXCLUDED.customer_id,
        staff_id = EXCLUDED.staff_id,
        sales_name_raw = EXCLUDED.sales_name_raw,
        channel_source_id = EXCLUDED.channel_source_id,
        channel_name_raw = EXCLUDED.channel_name_raw,
        version_id = EXCLUDED.version_id,
        version_name_raw = EXCLUDED.version_name_raw,
        sales_amount_yuan = EXCLUDED.sales_amount_yuan,
        price_amount_yuan = EXCLUDED.price_amount_yuan
    `, [
      row.statDate, row.orderNo, row.customerName, row.customerId, row.staffId, row.salesNameRaw,
      row.channelSourceId, row.channelNameRaw, row.versionId, row.versionNameRaw,
      row.amount, row.amount, row.sourceRowHash,
    ]);
  }

  const refunds = await loadCrmRecords(connection, 'RefundObj');
  const monthly = await upsertMonthlyTotals(connection, rows, refunds, cutoverDate);

  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return { cutoverDate, mapped: rows.length, skipped, totalAmountYuan: total, monthly };
}

/** 按月汇总退款：同样只计 life_status=normal。 */
export function sumRefundsByMonth(refunds, cutoverDate) {
  const byMonth = new Map();
  for (const refund of refunds) {
    const payload = refund.payload;
    if (jsonText(payload, 'life_status') !== 'normal') continue;
    const date = toStatDate(payload?.original_repayment_date__c) ?? toStatDate(payload?.create_time);
    if (!date || date < cutoverDate) continue;
    const amount = Number(payload?.refunded_amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const month = date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + amount);
  }
  return byMonth;
}

/**
 * 写月度合计行。
 * 看板的 v_revenue_gross_canonical 对同一年份优先取月度来源，订单级行会被整年屏蔽，
 * 因此 CRM 收入必须同时落到 fact_revenue_channel_monthly 才会在看板上出现。
 */
async function upsertMonthlyTotals(connection, orderRows, refunds, cutoverDate) {
  const grossByMonth = new Map();
  for (const row of orderRows) {
    const month = row.statDate.slice(0, 7);
    grossByMonth.set(month, (grossByMonth.get(month) ?? 0) + row.amount);
  }
  const refundByMonth = sumRefundsByMonth(refunds, cutoverDate);

  const written = [];
  for (const [yearMonth, gross] of grossByMonth) {
    const refund = refundByMonth.get(yearMonth) ?? 0;
    const hash = createHash('sha256').update(`crm:monthly:${yearMonth}:total`).digest('hex');
    await connection.execute(`
      INSERT INTO fact_revenue_channel_monthly
        (year_month, record_level, channel_id, source_name_raw, gross_amount_yuan, refund_amount_yuan,
         source_workbook, source_sheet, source_row_no, source_row_hash)
      VALUES (?, 'total', NULL, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT ON CONSTRAINT fact_revenue_channel_monthly_uq_month_level_scope DO UPDATE SET
        gross_amount_yuan = EXCLUDED.gross_amount_yuan,
        refund_amount_yuan = EXCLUDED.refund_amount_yuan,
        source_name_raw = EXCLUDED.source_name_raw,
        updated_at = CURRENT_TIMESTAMP
    `, [yearMonth, 'CRM', gross, refund, 'CRM:纷享销客', 'PaymentObj', hash]);
    written.push({ yearMonth, gross, refund });
  }
  return written;
}
