// 更新时间: 2026-08-03 CST
// 更新内容: 修正 toStatDate 的时区口径。CRM 纯日期字段存北京时间零点，原实现按 UTC 取日期，
//          回款日期整体早一天，每月 1 号的回款会被算进上个月。
// 更新时间: 2026-07-23 16:30:00 CST
// 更新内容: 新增 CRM 回款 → fact_revenue_order 映射。口径：以回款（PaymentObj）确认收入，
//          金额取含税 amount，仅计 life_status=normal；归因信息从关联的销售合同带出。

import { createHash } from 'node:crypto';

import { queryRows } from './db.js';
import { CRM_DASHBOARD_CUTOVER_DATE } from './crmDashboardSourcePolicy.js';

/*
 * CRM 成为经营回款与目标权威来源的起始日期。此前月份保留既有历史口径；
 * 2026-08-01 起仅发布 life_status=normal 的 CRM 回款，并拒绝覆盖同月非 CRM 月度事实。
 */
export const CRM_REVENUE_CUTOVER_DATE = CRM_DASHBOARD_CUTOVER_DATE;

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * CRM 毫秒时间戳 → YYYY-MM-DD。部分日期字段直接是 YYYY-MM-DD 字符串，原样返回。
 * CRM 的纯日期字段（如 payment_time）存的是北京时间零点，直接按 UTC 取日期会整体早一天，
 * 每月 1 号的回款还会被算进上个月，因此先加北京时区偏移再取日期。
 */
export function toStatDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return new Date(numeric + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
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
export function buildRevenueOrderRows({ payments, contractsById, dimensions, cutoverDate, departmentParents = new Map() }) {
  const rows = [];
  const skipped = [];
  const unmappedDepartments = new Map();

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

    const deptRaw = contractPayload?.data_own_department ?? payload?.data_own_department;
    const departmentId = Array.isArray(deptRaw) ? deptRaw[0] : deptRaw;
    const channelKey = resolveChannelKey(departmentId, departmentParents);
    if (departmentId && !channelKey) {
      const label = contractPayload?.data_own_department__r?.deptName ?? String(departmentId);
      unmappedDepartments.set(String(departmentId), label);
    }

    rows.push({
      orderNo: jsonText(payload, 'name') ?? payment.record_id,
      statDate,
      amount,
      channelKey,
      channelId: channelKey ? dimensions.channels.get(channelKey) ?? null : null,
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

  return {
    rows,
    skipped,
    unmappedDepartments: [...unmappedDepartments].map(([id, name]) => ({ id, name })),
  };
}

/**
 * CRM 部门树 → 看板渠道。取合同所属部门，沿 parent_id 上溯到渠道根部门之一。
 * 未落到任何根部门的（如售前解决方案部、全国新业务营销部）保持未映射，由调用方显式暴露。
 */
export const DEPARTMENT_CHANNEL_ROOTS = Object.freeze({
  1000: 'online', // 线上营销中心
  1006: 'south',  // 华南销售组
  1007: 'east',   // 华东销售组
  1008: 'agent',  // 渠道部
  // 黄俊伟代理部挂在线下营销中心 (1001) 下，与渠道部平级而不在其子树里，
  // 沿 parent_id 上溯落不到 1008。这是业务上明确的代理团队，按代理渠道口径显式归并，
  // 不是按名称猜测；若后续在 CRM 里改挂到渠道部下，这一行可以删掉。
  1034: 'agent',  // 黄俊伟代理部
});

export function resolveChannelKey(departmentId, parentById) {
  let current = String(departmentId ?? '');
  const seen = new Set();
  while (current && !seen.has(current)) {
    if (DEPARTMENT_CHANNEL_ROOTS[current]) return DEPARTMENT_CHANNEL_ROOTS[current];
    seen.add(current);
    current = String(parentById.get(current) ?? '');
  }
  return null;
}

/** 部门记录 → { deptId: parentId }。parent_id 在 payload 里是数组。 */
export function buildDepartmentParentIndex(departments) {
  const index = new Map();
  for (const row of departments) {
    const deptId = jsonText(row.payload, 'dept_id');
    const parentRaw = row.payload?.parent_id;
    const parentId = Array.isArray(parentRaw) ? parentRaw[0] : parentRaw;
    if (deptId) index.set(String(deptId), parentId == null ? null : String(parentId));
  }
  return index;
}

/** 用 AccountObj.account_source 的选项集填充 dim_channel_source（该表原本为空）。 */
async function seedChannelSources(connection) {
  const rows = await queryRows(
    connection,
    "SELECT options FROM crm_object_schema WHERE object_api_name = 'AccountObj' AND field_api_name = 'account_source'",
  );
  const options = rows[0]?.options ?? [];
  let seeded = 0;
  for (const option of options) {
    const label = String(option?.label ?? '').trim();
    const value = String(option?.value ?? '').trim();
    if (!label || !value) continue;
    await connection.execute(`
      INSERT INTO dim_channel_source (source_code, source_name)
      VALUES (?, ?)
      ON CONFLICT (source_code) DO UPDATE SET source_name = EXCLUDED.source_name
    `, [`crm-account-source-${value}`, label]);
    seeded += 1;
  }
  return seeded;
}

async function loadCrmRecords(connection, apiName) {
  return queryRows(
    connection,
    `SELECT record_id, payload
     FROM crm_object_record
     WHERE object_api_name = ? AND source_absent_at IS NULL`,
    [apiName],
  );
}

async function assertRevenueOwnershipAvailable(connection, rows, cutoverDate) {
  const existingOrders = await queryRows(connection, `
    SELECT order_no
    FROM fact_revenue_order
    WHERE COALESCE(source_row_hash, '') NOT LIKE 'crm:PaymentObj:%'
  `);
  const existingOrderNos = new Set(existingOrders.map((row) => String(row.order_no)));
  const conflictingOrder = rows.find((row) => existingOrderNos.has(String(row.orderNo)));
  if (conflictingOrder) {
    const error = new Error('CRM 回款单号与现有非 CRM 收入订单冲突；未切换收入来源。');
    error.code = 'CRM_REVENUE_ORDER_CONFLICT';
    throw error;
  }

  const monthlyConflicts = await queryRows(connection, `
    SELECT year_month
    FROM fact_revenue_channel_monthly
    WHERE year_month >= ?
      AND COALESCE(source_workbook, '') <> 'CRM:纷享销客'
    LIMIT 1
  `, [cutoverDate.slice(0, 7)]);
  if (monthlyConflicts.length) {
    const error = new Error(
      `${monthlyConflicts[0].year_month} 已存在非 CRM 公司月度回款；请先对账并清除冲突来源。`,
    );
    error.code = 'CRM_REVENUE_MONTH_CONFLICT';
    throw error;
  }
}

function monthsBetween(startMonth, endMonth) {
  if (!/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth) || endMonth < startMonth) {
    return [];
  }
  const result = [];
  let year = Number(startMonth.slice(0, 4));
  let month = Number(startMonth.slice(5, 7));
  const endYear = Number(endMonth.slice(0, 4));
  const endMonthNumber = Number(endMonth.slice(5, 7));
  while (year < endYear || (year === endYear && month <= endMonthNumber)) {
    result.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month === 13) {
      year += 1;
      month = 1;
    }
  }
  return result;
}

/** 读取 crm_object_record，写入 fact_revenue_order。按 order_no 幂等更新。 */
export async function mapCrmRevenueToOrders(connection, {
  cutoverDate = CRM_REVENUE_CUTOVER_DATE,
  asOfDate = toStatDate(Date.now()),
} = {}) {
  const [payments, contracts] = await Promise.all([
    loadCrmRecords(connection, 'PaymentObj'),
    loadCrmRecords(connection, 'SaleContractObj'),
  ]);

  const contractsById = new Map(contracts.map((row) => [row.record_id, row]));
  const seededSources = await seedChannelSources(connection);
  const departmentParents = buildDepartmentParentIndex(await loadCrmRecords(connection, 'DepartmentObj'));

  const dimensions = {
    versions: await loadDimensionIndex(connection, 'SELECT version_id, version_name FROM dim_product_version', 'version_name', 'version_id'),
    channelSources: await loadDimensionIndex(connection, 'SELECT source_id, source_name FROM dim_channel_source', 'source_name', 'source_id'),
    staff: await loadDimensionIndex(connection, 'SELECT staff_id, staff_name FROM dim_staff', 'staff_name', 'staff_id'),
    customers: await loadDimensionIndex(connection, 'SELECT customer_id, canonical_name FROM dim_customer', 'canonical_name', 'customer_id'),
    channels: await loadDimensionIndex(connection, 'SELECT channel_id, channel_key FROM dim_channel', 'channel_key', 'channel_id'),
  };

  const { rows, skipped, unmappedDepartments } = buildRevenueOrderRows({
    payments, contractsById, dimensions, cutoverDate, departmentParents,
  });

  await assertRevenueOwnershipAvailable(connection, rows, cutoverDate);
  await connection.execute(
    "DELETE FROM fact_revenue_order WHERE source_row_hash LIKE 'crm:PaymentObj:%'",
  );
  await connection.execute(
    "DELETE FROM fact_revenue_channel_monthly WHERE year_month >= ? AND source_workbook = 'CRM:纷享销客'",
    [cutoverDate.slice(0, 7)],
  );

  for (const row of rows) {
    await connection.execute(`
      INSERT INTO fact_revenue_order
        (stat_date, order_no, customer_name, customer_id, staff_id, sales_name_raw,
         channel_id, channel_source_id, channel_name_raw, version_id, version_name_raw,
         sales_amount_yuan, price_amount_yuan, refund_amount_yuan, source_row_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?)
      ON CONFLICT (order_no) DO UPDATE SET
        stat_date = EXCLUDED.stat_date,
        customer_name = EXCLUDED.customer_name,
        customer_id = EXCLUDED.customer_id,
        staff_id = EXCLUDED.staff_id,
        sales_name_raw = EXCLUDED.sales_name_raw,
        channel_id = EXCLUDED.channel_id,
        channel_source_id = EXCLUDED.channel_source_id,
        channel_name_raw = EXCLUDED.channel_name_raw,
        version_id = EXCLUDED.version_id,
        version_name_raw = EXCLUDED.version_name_raw,
        sales_amount_yuan = EXCLUDED.sales_amount_yuan,
        price_amount_yuan = EXCLUDED.price_amount_yuan,
        refund_amount_yuan = 0.00,
        source_row_hash = EXCLUDED.source_row_hash
    `, [
      row.statDate, row.orderNo, row.customerName, row.customerId, row.staffId, row.salesNameRaw,
      row.channelId, row.channelSourceId, row.channelNameRaw, row.versionId, row.versionNameRaw,
      row.amount, row.amount, row.sourceRowHash,
    ]);
  }

  const refunds = await loadCrmRecords(connection, 'RefundObj');
  const authoritativeMonths = monthsBetween(cutoverDate.slice(0, 7), String(asOfDate).slice(0, 7));
  const monthly = await upsertMonthlyTotals(
    connection,
    rows,
    refunds,
    cutoverDate,
    dimensions.channels,
    authoritativeMonths,
  );

  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return {
    cutoverDate,
    mapped: rows.length,
    skipped,
    totalAmountYuan: total,
    monthly,
    seededChannelSources: seededSources,
    unmappedDepartments,
  };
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
async function upsertMonthlyTotals(
  connection,
  orderRows,
  refunds,
  cutoverDate,
  channelIndex,
  authoritativeMonths = [],
) {
  const grossByMonth = new Map();
  const grossByMonthChannel = new Map();
  for (const row of orderRows) {
    const month = row.statDate.slice(0, 7);
    grossByMonth.set(month, (grossByMonth.get(month) ?? 0) + row.amount);
    if (!row.channelKey) continue;
    const key = `${month}|${row.channelKey}`;
    grossByMonthChannel.set(key, (grossByMonthChannel.get(key) ?? 0) + row.amount);
  }
  const refundByMonth = sumRefundsByMonth(refunds, cutoverDate);
  for (const yearMonth of authoritativeMonths) {
    if (!grossByMonth.has(yearMonth)) grossByMonth.set(yearMonth, 0);
  }
  for (const yearMonth of refundByMonth.keys()) {
    if (!grossByMonth.has(yearMonth)) grossByMonth.set(yearMonth, 0);
  }

  const writeRow = async (yearMonth, level, channelId, sourceName, gross, refund) => {
    const hash = createHash('sha256')
      .update(`crm:monthly:${yearMonth}:${level}:${channelId ?? 0}`)
      .digest('hex');
    await connection.execute(`
      INSERT INTO fact_revenue_channel_monthly
        (year_month, record_level, channel_id, source_name_raw, gross_amount_yuan, refund_amount_yuan,
         source_workbook, source_sheet, source_row_no, source_row_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT ON CONSTRAINT fact_revenue_channel_monthly_uq_month_level_scope DO UPDATE SET
        gross_amount_yuan = EXCLUDED.gross_amount_yuan,
        refund_amount_yuan = EXCLUDED.refund_amount_yuan,
        source_name_raw = EXCLUDED.source_name_raw,
        source_workbook = EXCLUDED.source_workbook,
        source_sheet = EXCLUDED.source_sheet,
        source_row_no = EXCLUDED.source_row_no,
        source_row_hash = EXCLUDED.source_row_hash,
        updated_at = CURRENT_TIMESTAMP
    `, [yearMonth, level, channelId, sourceName, gross, refund, 'CRM:纷享销客', 'PaymentObj', hash]);
  };

  const written = [];
  for (const [yearMonth, gross] of grossByMonth) {
    const refund = refundByMonth.get(yearMonth) ?? 0;
    await writeRow(yearMonth, 'total', null, 'CRM', gross, refund);
    written.push({ yearMonth, level: 'total', gross, refund });
  }
  /*
   * v_revenue_company_monthly_allocated 会把合计行金额按渠道行比例重新分摊：
   * 若只有部分收入能归到渠道，剩余部分会被并进已有渠道，看板上该渠道会被虚增。
   * 因此只有当某月渠道行金额之和等于合计时才写渠道行，否则整月只保留合计行。
   */
  const channelTotalByMonth = new Map();
  for (const [key, gross] of grossByMonthChannel) {
    const yearMonth = key.split('|')[0];
    channelTotalByMonth.set(yearMonth, (channelTotalByMonth.get(yearMonth) ?? 0) + gross);
  }

  // 渠道级退款暂不拆分：退款对象没有可靠的渠道归属字段，只在合计行体现。
  for (const [key, gross] of grossByMonthChannel) {
    const [yearMonth, channelKey] = key.split('|');
    const channelId = channelIndex.get(channelKey);
    if (!channelId) continue;
    if (channelTotalByMonth.get(yearMonth) !== grossByMonth.get(yearMonth)) {
      written.push({ yearMonth, level: 'channel', channelKey, gross, skipped: '渠道归属不完整，未写入' });
      continue;
    }
    await writeRow(yearMonth, 'channel', channelId, `CRM:${channelKey}`, gross, 0);
    written.push({ yearMonth, level: 'channel', channelKey, gross });
  }
  return written;
}
