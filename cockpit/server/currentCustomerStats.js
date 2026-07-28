/*
 更新时间: 2026-07-28 CST
 更新内容: 售前看板两张饼图改读当前客户每日快照——"当前试用用户分布"取最新快照日的试用版账号，
          "成交版本占比"取本月的成交事件。两者都由 06:00 定时同步产出，不再依赖手工导入。
 注意: 渠道在读取时按最新的人员/代称映射重新解析，而不是直接用成交事件里落库的 channel_key。
      这样后补一条代称映射，历史成交的归属会立刻跟着修正，不需要回刷数据。
      落库的 channel_key 仅作为解析不到时的兜底。
*/
import { queryRows } from './db.js';
import { ACCOUNT_LEVEL_NAMES } from './currentCustomersApi.js';
import { TRIAL_LEVEL, loadSalesChannelResolver, resolveSalesChannel } from './currentCustomerSync.js';

/** 解析不到销售归属时的占位渠道；不并入任何真实渠道，避免把数字算错。 */
export const UNASSIGNED_CHANNEL_KEY = 'unassigned';
export const UNASSIGNED_CHANNEL_NAME = '待归属';

function versionKeyOf(level) {
  return `level-${Number(level) || 0}`;
}

function versionNameOf(level) {
  return ACCOUNT_LEVEL_NAMES[Number(level)] || '未知版本';
}

export async function readLatestSnapshotDate(connection) {
  const rows = await queryRows(connection, `
    SELECT MAX(stat_date) AS latest_date
    FROM fact_account_level_daily
  `);
  return rows[0]?.latest_date ? String(rows[0].latest_date).slice(0, 10) : '';
}

/**
 * 最新快照日的试用版账号按渠道汇总。
 * 先在库里按销售负责人聚合（几百行），再在应用层解析渠道，避免把几千行明细拉进内存。
 */
export async function readCurrentTrialChannelCounts(connection, { snapshotDate, resolver }) {
  if (!snapshotDate) return [];
  const rows = await queryRows(connection, `
    SELECT COALESCE(p.sales_manager, '') AS sales_manager, COUNT(*) AS trial_count
    FROM fact_account_level_daily l
    JOIN dim_platform_account p ON p.account_id = l.account_id
    WHERE l.stat_date = ? AND l.level = ?
    GROUP BY COALESCE(p.sales_manager, '')
  `, [snapshotDate, TRIAL_LEVEL]);

  const totals = new Map();
  for (const row of rows) {
    const channelKey = resolveSalesChannel(row.sales_manager, resolver) || UNASSIGNED_CHANNEL_KEY;
    totals.set(channelKey, (totals.get(channelKey) || 0) + Number(row.trial_count || 0));
  }
  return [...totals].map(([channelKey, count]) => ({ channelKey, count }));
}

/** 本月成交事件明细；每条 = 一个账号首次从试用版转正式版。 */
export async function readMonthlyCurrentCustomerDeals(connection, { monthStart, asOfDate, resolver }) {
  const rows = await queryRows(connection, `
    SELECT account_id, deal_date, to_level, sales_manager, channel_key, nick_name, company_name
    FROM fact_current_customer_deal
    WHERE deal_date >= ? AND deal_date <= ?
    ORDER BY deal_date, account_id
  `, [monthStart, asOfDate]);

  return rows.map((row) => ({
    accountKey: String(row.account_id),
    dealDate: String(row.deal_date).slice(0, 10),
    channelKey: resolveSalesChannel(row.sales_manager, resolver)
      || String(row.channel_key || '')
      || UNASSIGNED_CHANNEL_KEY,
    versionKey: versionKeyOf(row.to_level),
    versionName: versionNameOf(row.to_level),
    customerName: String(row.nick_name || row.company_name || ''),
  }));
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
    readMonthlyCurrentCustomerDeals(connection, { monthStart, asOfDate, resolver }),
  ]);

  return { available: true, snapshotDate, trialChannelCounts, deals };
}
