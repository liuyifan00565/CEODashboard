// 更新时间: 2026-07-17 12:00:00 CST
// 更新内容: 统一判断目标维护中的“实际完成”是否会被权威回款选源采用，禁止写入注定被忽略的覆盖值。
import { queryRows } from './db.js';

function normalizeYear(value) {
  const match = /^(\d{4})(?:-\d{2})?$/.exec(String(value || ''));
  if (!match) throw new Error(`实际完成写入年份非法：${value}`);
  return match[1];
}

const SOURCE_POLICY = {
  company_monthly: {
    writable: false,
    sourceKind: 'company_monthly',
    sourceLabel: '公司月度业绩',
    message: '该年度实际完成由公司月度业绩权威维护，请更新公司月度业绩来源；目标维护覆盖值不会被看板采用。',
  },
  order: {
    writable: false,
    sourceKind: 'order',
    sourceLabel: '真实订单明细',
    message: '该年度实际完成由真实订单明细权威维护，请更新订单来源；目标维护覆盖值不会被看板采用。',
  },
  manual: {
    writable: true,
    sourceKind: 'manual',
    sourceLabel: '日报/手工覆盖',
    message: '',
  },
};

export async function getRevenueActualWritePolicy(connection, yearOrMonth) {
  const year = normalizeYear(yearOrMonth);
  const range = [`${year}-01-01`, `${Number(year) + 1}-01-01`];
  const rows = await queryRows(connection, `
    SELECT DISTINCT source_kind
    FROM v_revenue_gross_canonical
    WHERE stat_date >= ? AND stat_date < ?
  `, range);
  const openingRows = await queryRows(connection, `
    SELECT EXISTS(
      SELECT 1 FROM fact_opening_account_daily
      WHERE stat_date >= ? AND stat_date < ?
    ) AS has_facts
  `, range);
  const orderRows = await queryRows(connection, `
    SELECT EXISTS(
      SELECT 1 FROM fact_revenue_order
      WHERE stat_date >= ? AND stat_date < ?
    ) AS has_facts
  `, range);
  const sourceKinds = new Set(rows.map((row) => String(row.source_kind || '')));
  const basePolicy = sourceKinds.has('company_monthly')
    ? SOURCE_POLICY.company_monthly
    : sourceKinds.has('order')
      ? SOURCE_POLICY.order
      : SOURCE_POLICY.manual;
  const hasOpeningFacts = Boolean(Number(openingRows[0]?.has_facts || 0));
  const hasOrderFacts = Boolean(Number(orderRows[0]?.has_facts || 0));
  const amount = { ...basePolicy };
  const openings = hasOpeningFacts
    ? {
      writable: false,
      sourceKind: 'opening_fact',
      sourceLabel: '开户日事实',
      message: '实际开户数由开户日事实权威维护，请更新开户数据来源；月度覆盖值不会被目标维护采用。',
    }
    : { ...basePolicy };
  const orders = hasOrderFacts
    ? {
      writable: false,
      sourceKind: 'order_fact',
      sourceLabel: '真实订单明细',
      message: '实际订单数由真实订单明细权威维护，请更新订单来源；月度覆盖值不会被目标维护采用。',
    }
    : { ...basePolicy };
  return {
    year,
    ...basePolicy,
    writable: amount.writable && openings.writable && orders.writable,
    fields: { amount, openings, orders },
  };
}
