/*
 更新时间: 2026-07-30 CST
 更新内容: "在试账号按开通月份"只返回在试数；成交与转化率改在前端按成交日期算（同源于售前明细）。
          "成交版本占比""当前试用用户分布"口径不变。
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
 * 仍在试的账号按开通月份汇总，旧月份在前。
 * 谓词必须与 readCurrentTrialChannelCounts 完全一致，否则各月之和不等于顶部
 * 「当前试用用户」KPI。本地库全部在试账号的 opened_at 都非空；真为空也只会少一行。
 *
 * 这里**只出在试数**，不出成交数：成交要按成交日期归月，而成交日期只在售前明细里，
 * 与转化率的分母（当月在试的售前试用客户）同源，两者一起在前端算，见
 * presaleTrialDelivery.js 的 buildDealMonthSeries。
 */
export async function readTrialCohortsByOpenedMonth(connection, { snapshotDate }) {
  if (!snapshotDate) return [];
  const rows = await queryRows(connection, `
    SELECT to_char(p.opened_at, 'YYYY-MM') AS opened_month, COUNT(*) AS still_trial
    FROM fact_account_level_daily l
    JOIN dim_platform_account p ON p.account_id = l.account_id
    WHERE l.stat_date = ?
      AND l.level = ?
      AND p.expires_at >= ?
      AND p.status = 1
      AND p.opened_at IS NOT NULL
    GROUP BY to_char(p.opened_at, 'YYYY-MM')
    ORDER BY to_char(p.opened_at, 'YYYY-MM')
  `, [snapshotDate, TRIAL_LEVEL, snapshotDate]);
  return rows.map((row) => ({
    monthKey: String(row.opened_month),
    stillTrial: Number(row.still_trial || 0),
  }));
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
 * 试用侧只统计此刻仍在试的账号（到期停用的一个都不计），成交侧走 conversionEvents 的跃迁日。
 * 尚未产生任何快照时返回 available=false，前端据此继续显示原有的手工导入口径，
 * 不会因为功能刚上线就把两张图清空。
 */
export async function readCurrentCustomerDelivery(connection, { monthStart, asOfDate }) {
  const snapshotDate = await readLatestSnapshotDate(connection);
  if (!snapshotDate) {
    return { available: false, snapshotDate: '', trialChannelCounts: [], trialCohortsByMonth: [], deals: [] };
  }

  const resolver = await loadSalesChannelResolver(connection);
  const [trialChannelCounts, trialCohortsByMonth, deals] = await Promise.all([
    readCurrentTrialChannelCounts(connection, { snapshotDate, resolver }),
    readTrialCohortsByOpenedMonth(connection, { snapshotDate }),
    readMonthlyCurrentCustomerDeals(connection, {
      monthStart,
      asOfDate,
      resolver,
    }),
  ]);

  return { available: true, snapshotDate, trialChannelCounts, trialCohortsByMonth, deals };
}
