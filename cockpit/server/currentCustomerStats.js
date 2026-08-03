/*
 更新时间: 2026-07-30 CST
 更新内容: "在试账号按开通月份"只返回在试数；成交与转化率改在前端按成交日期算（同源于售前明细）。
          "成交版本占比""当前试用用户分布"口径不变。
 注意: 渠道读取时按最新人员/代称映射解析；解析不到即待归属，不使用历史猜测渠道兜底。
*/
import { queryRows } from './db.js';
import { TRIAL_LEVEL, loadSalesChannelResolver, resolveSalesChannel } from './currentCustomerSync.js';
import { CONVERSION_EVENTS_SQL, FIRST_CONVERSION_PER_ACCOUNT_SQL, readMonthlyConversions } from './conversionEvents.js';
import { OFFICIAL_LEVELS } from './openingMetricTypes.js';
import { ACCOUNT_LEVEL_NAMES } from './currentCustomersApi.js';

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
 * 账号按**开通月份**归队，每队按当前去向拆成四段，旧月份在前。
 * 同一个 x 位置只代表一批账号，柱子的分段就是这批账号的去向，转化率是这根柱自己的算术，
 * 不需要跨月对照——这正是它取代「左柱按开通月 / 右柱按成交月」那张合并图的原因。
 *
 * 四段：
 * - still_trial 仍在试：谓词必须与 readCurrentTrialChannelCounts 完全一致，否则各月之和
 *   不等于顶部「当前试用用户」KPI。本地库全部在试账号的 opened_at 都非空。
 * - won 已成交：有「试用版 → 正式版」跃迁记录的账号，按**开通月**归队（不是成交月）。
 * - lapsed 试用到期未成交：仍停在试用版且已过期/停用，没有成交记录。
 * - official_unknown 正式版·无成交记录：当前是正式版但查不到跃迁日。既可能是从没试用过的
 *   直签，也可能是等级历史（2026-07-27 起）和售前 deal_at（2026-05 起）都覆盖不到的旧成交。
 *   两者在现有数据里分不开，所以单独画一段，不并进分子也不并进分母——这段有多高，
 *   转化率的不确定性就有多大。
 *
 * 个人版(1)/免费版(5) 且无成交记录的账号从不进试用漏斗，四段都不计。
 */
export async function readTrialCohortsByOpenedMonth(connection, { snapshotDate }) {
  if (!snapshotDate) return [];
  const alive = '(p.status = 1 AND COALESCE(p.expires_at >= ?, FALSE))';
  const rows = await queryRows(connection, `
    WITH conv AS (${FIRST_CONVERSION_PER_ACCOUNT_SQL})
    SELECT to_char(p.opened_at, 'YYYY-MM') AS opened_month,
           COUNT(*) FILTER (WHERE c.account_id IS NULL AND l.level = ? AND ${alive}) AS still_trial,
           COUNT(*) FILTER (WHERE c.account_id IS NOT NULL) AS won,
           COUNT(*) FILTER (WHERE c.account_id IS NULL AND l.level = ? AND NOT ${alive}) AS lapsed,
           COUNT(*) FILTER (WHERE c.account_id IS NULL AND l.level IN (${OFFICIAL_LEVELS.join(', ')})) AS official_unknown
    FROM fact_account_level_daily l
    JOIN dim_platform_account p ON p.account_id = l.account_id
    LEFT JOIN conv c ON c.account_id = p.account_id
    WHERE l.stat_date = ?
      AND p.opened_at IS NOT NULL
    GROUP BY to_char(p.opened_at, 'YYYY-MM')
    ORDER BY to_char(p.opened_at, 'YYYY-MM')
  `, [TRIAL_LEVEL, snapshotDate, TRIAL_LEVEL, snapshotDate, snapshotDate]);
  return rows.map((row) => ({
    monthKey: String(row.opened_month),
    stillTrial: Number(row.still_trial || 0),
    won: Number(row.won || 0),
    lapsed: Number(row.lapsed || 0),
    officialUnknown: Number(row.official_unknown || 0),
  }));
}

/**
 * 成交跃迁日的覆盖窗口。队列成交率只有在队列的成交窗口落进这个区间时才算得准：
 * 早于 start 的队列，它们的成交发生在追踪开始之前，全部掉进 official_unknown，
 * 画出来会是一条假的 0% 线；晚于 end 的队列还在继续成交，当前值只是下限。
 */
export async function readDealTrackingRange(connection) {
  const rows = await queryRows(connection, `
    SELECT MIN(deal_date) AS start_date, MAX(deal_date) AS end_date
    FROM (${CONVERSION_EVENTS_SQL}) AS all_events
  `);
  return {
    start: rows[0]?.start_date ? String(rows[0].start_date).slice(0, 10) : '',
    end: rows[0]?.end_date ? String(rows[0].end_date).slice(0, 10) : '',
  };
}

/**
 * 月度成交率的分子与分母，按**成交月**归月（队列图按开通月，两条轴含义不同，所以是两张图）。
 *
 * `分母 = 该月内任一时刻是试用账号的去重账号`，也就是「这个月所有可能发生的成交」：
 * - 仍是试用等级的：试用窗口与该月有交集（`opened_at <= 月末 AND expires_at >= 月初`）。
 *   已到期的试用账号保留着自己的试用到期日，所以历史月份能真的还原出来，
 *   不像 `fact_account_level_daily`（只有两天）根本回溯不了。
 * - 已成交的：成交前那段仍然算试用（`opened_at <= 月末 AND deal_date >= 月初`），
 *   成交当月计入，成交之后的月份不再计入。
 *
 * **分子必然是分母的子集**，这是选这个分母的唯一理由。试过「按当月到期的试用」当分母，
 * 更贴近「决策时点」，但 6 月 50 笔成交里只有 22 笔的试用到期日在 6 月——24 笔在试用期
 * 走完之前就成交了，分子会掉到分母外面，正是队列图刚拆掉的那个毛病。
 *
 * 按账龄分档返回：6 月的分母里有 991 个开通超半年的试用，成交率 0.1%，把新开试用真实的
 * 15–17% 摊薄成 3.9%。分母不能为此收窄（收窄就破坏子集关系），只能把账龄摊开给人看。
 *
 * 当前等级已经不是试用、又查不到成交记录的账号（正式版 1539 个、个人版/免费版 1102 个）
 * 进不了分母：它们的试用窗口已经不可还原（`expires_at` 现在是付费到期日）。分母因此是下限。
 */
export async function readMonthlyConversionPool(connection, { fromMonth, toMonth }) {
  if (!fromMonth || !toMonth) return [];
  const rows = await queryRows(connection, `
    WITH conv AS (${FIRST_CONVERSION_PER_ACCOUNT_SQL}),
    months AS (
      SELECT generate_series(
        date_trunc('month', ?::date), date_trunc('month', ?::date), '1 month'
      )::date AS month_start
    ),
    pool AS (
      SELECT m.month_start,
             p.opened_at::date AS opened_date,
             (m.month_start - p.opened_at::date) AS age_days,
             c.deal_date
      FROM months m
      CROSS JOIN dim_platform_account p
      LEFT JOIN conv c ON c.account_id = p.account_id
      WHERE p.opened_at IS NOT NULL
        AND p.opened_at::date <= (m.month_start + interval '1 month' - interval '1 day')
        AND (
          (c.account_id IS NULL AND p.level = ? AND p.expires_at >= m.month_start)
          OR (c.account_id IS NOT NULL AND c.deal_date >= m.month_start)
        )
    )
    SELECT to_char(month_start, 'YYYY-MM') AS month_key,
           CASE WHEN age_days < 0 THEN 'new'
                WHEN age_days < 60 THEN 'd60'
                WHEN age_days < 180 THEN 'd180'
                ELSE 'old' END AS age_band,
           COUNT(*) AS pool_count,
           COUNT(*) FILTER (
             WHERE deal_date >= month_start
               AND deal_date < month_start + interval '1 month'
           ) AS deal_count,
           COALESCE(SUM(deal_date - opened_date) FILTER (
             WHERE deal_date >= month_start
               AND deal_date < month_start + interval '1 month'
               AND deal_date >= opened_date
           ), 0) AS trial_days_total,
           COUNT(*) FILTER (
             WHERE deal_date >= month_start
               AND deal_date < month_start + interval '1 month'
               AND deal_date >= opened_date
           ) AS trial_days_count
    FROM pool
    GROUP BY 1, 2
    ORDER BY 1, 2
  `, [fromMonth, toMonth, TRIAL_LEVEL]);
  return rows.map((row) => ({
    monthKey: String(row.month_key),
    ageBand: String(row.age_band),
    poolCount: Number(row.pool_count || 0),
    dealCount: Number(row.deal_count || 0),
    trialDaysTotal: Number(row.trial_days_total || 0),
    trialDaysCount: Number(row.trial_days_count || 0),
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
 * 所选月的平台账号开户事实。这里展示的是“开户且当前处于某版本”，不是成交：
 * opened_at 只能证明账号何时创建，不能替代试用转正式的跃迁日期。
 */
export async function readMonthlyPlatformOpenings(connection, { monthStart, asOfDate, resolver }) {
  if (!monthStart || !asOfDate) return [];
  const levels = [TRIAL_LEVEL, ...OFFICIAL_LEVELS];
  const rows = await queryRows(connection, `
    SELECT p.account_id, p.level, p.nick_name, p.company_name,
           p.sales_manager, p.opened_at
    FROM dim_platform_account p
    WHERE p.opened_at::date >= ?
      AND p.opened_at::date <= ?
      AND p.level IN (${levels.join(', ')})
    ORDER BY p.opened_at, p.account_id
  `, [monthStart, asOfDate]);

  return rows.map((row) => ({
    accountKey: String(row.account_id),
    channelKey: resolveSalesChannel(row.sales_manager, resolver) || UNASSIGNED_CHANNEL_KEY,
    versionKey: `level-${Number(row.level) || 0}`,
    versionName: ACCOUNT_LEVEL_NAMES[Number(row.level)] || '未知版本',
    customerName: String(row.nick_name || row.company_name || ''),
    openedAt: String(row.opened_at || '').slice(0, 10) || '',
    level: Number(row.level || 0),
  }));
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
    return {
      available: false,
      snapshotDate: '',
      trialChannelCounts: [],
      trialCohortsByMonth: [],
      dealTrackingRange: { start: '', end: '' },
      monthlyConversionPool: [],
      deals: [],
      monthlyPlatformOpenings: [],
    };
  }

  const resolver = await loadSalesChannelResolver(connection);
  const [trialChannelCounts, trialCohortsByMonth, dealTrackingRange, deals, monthlyPlatformOpenings] = await Promise.all([
    readCurrentTrialChannelCounts(connection, { snapshotDate, resolver }),
    readTrialCohortsByOpenedMonth(connection, { snapshotDate }),
    readDealTrackingRange(connection),
    readMonthlyCurrentCustomerDeals(connection, {
      monthStart,
      asOfDate,
      resolver,
    }),
    readMonthlyPlatformOpenings(connection, {
      monthStart,
      asOfDate,
      resolver,
    }),
  ]);

  // 月度成交率的月份轴与队列图对齐：起点取最早有账号的开通月，终点取统计日所在月。
  const monthlyConversionPool = await readMonthlyConversionPool(connection, {
    fromMonth: trialCohortsByMonth[0] ? `${trialCohortsByMonth[0].monthKey}-01` : '',
    toMonth: asOfDate,
  });

  return {
    available: true,
    snapshotDate,
    trialChannelCounts,
    trialCohortsByMonth,
    dealTrackingRange,
    monthlyConversionPool,
    deals,
    monthlyPlatformOpenings,
  };
}
