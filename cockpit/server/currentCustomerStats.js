/*
 更新时间: 2026-07-30 CST
 更新内容: "成交版本占比"改按成交日期（试用版→正式版跃迁日）统计，不再用账号开通时间 opened_at；
          取数移交 conversionEvents.js。"当前试用用户分布"口径不变。
 注意: 渠道读取时按最新人员/代称映射解析；解析不到即待归属，不使用历史猜测渠道兜底。
*/
import { queryRows } from './db.js';
import { TRIAL_LEVEL, loadSalesChannelResolver, resolveSalesChannel } from './currentCustomerSync.js';
import { readMonthlyConversions } from './conversionEvents.js';

/** 解析不到销售归属时的占位渠道；不并入任何真实渠道，避免把数字算错。 */
export const UNASSIGNED_CHANNEL_KEY = 'unassigned';
export const UNASSIGNED_CHANNEL_NAME = '待归属';

export async function readLatestSnapshotDate(connection) {
  const rows = await queryRows(connection, `
    SELECT MAX(stat_date) AS latest_date
    FROM fact_account_level_daily
  `);
  return rows[0]?.latest_date ? String(rows[0].latest_date).slice(0, 10) : '';
}

/**
 * 最新快照日状态正常且尚未过期的试用版账号按渠道汇总，不限制账号开通月份。
 * 先在库里按销售负责人聚合（几百行），再在应用层解析渠道，避免把几千行明细拉进内存。
 */
export async function readCurrentTrialChannelCounts(connection, { snapshotDate, resolver }) {
  if (!snapshotDate) return [];
  const rows = await queryRows(connection, `
    SELECT COALESCE(p.sales_manager, '') AS sales_manager, COUNT(*) AS trial_count
    FROM fact_account_level_daily l
    JOIN dim_platform_account p ON p.account_id = l.account_id
    WHERE l.stat_date = ?
      AND l.level = ?
      AND p.expires_at >= ?
      AND p.status = 1
    GROUP BY COALESCE(p.sales_manager, '')
  `, [snapshotDate, TRIAL_LEVEL, snapshotDate]);

  const totals = new Map();
  for (const row of rows) {
    const channelKey = resolveSalesChannel(row.sales_manager, resolver) || UNASSIGNED_CHANNEL_KEY;
    totals.set(channelKey, (totals.get(channelKey) || 0) + Number(row.trial_count || 0));
  }
  return [...totals].map(([channelKey, count]) => ({ channelKey, count }));
}

/**
 * 所选月的成交明细，成交日期取「试用版 → 正式版」的跃迁日。
 * 实现搬到 conversionEvents.js，这里保留同名导出，调用方契约不变。
 */
export async function readMonthlyCurrentCustomerDeals(connection, options) {
  return readMonthlyConversions(connection, options);
}

/**
 * 售前看板需要的当前客户口径数据。
 * 尚未产生任何快照时返回 available=false，前端据此继续显示原有的手工导入口径，
 * 不会因为功能刚上线就把两张图清空。
 */
export async function readCurrentCustomerDelivery(connection, { monthStart, asOfDate }) {
  const snapshotDate = await readLatestSnapshotDate(connection);
  if (!snapshotDate) {
    return { available: false, snapshotDate: '', trialChannelCounts: [], deals: [] };
  }

  const resolver = await loadSalesChannelResolver(connection);
  const [trialChannelCounts, deals] = await Promise.all([
    readCurrentTrialChannelCounts(connection, { snapshotDate, resolver }),
    readMonthlyCurrentCustomerDeals(connection, {
      monthStart,
      asOfDate,
      resolver,
    }),
  ]);

  return { available: true, snapshotDate, trialChannelCounts, deals };
}
