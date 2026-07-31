/*
 更新时间: 2026-07-30 CST
 更新内容: 新增「试用转正式」成交事件的统一取数口径，供成交版本占比和渠道构成共用。
 口径: 成交时间 = 账号从试用版变成正式版的那一天，不是账号开通时间。
      实测 51 条既有售前成交记录中，dim_platform_account.opened_at 全部等于试用开始日、
      无一等于成交日，其中 24 条（47%）落在与成交月不同的月份，因此开通时间不能当成交时间用。

 两个来源合并成同一种事件：
 1. fact_current_customer_deal —— 每晚比对相邻两天 fact_account_level_daily 自动识别，
    等级历史从 2026-07-27 才开始，只能覆盖此后发生的转化。
 2. fact_presale_trial.deal_at —— 人工维护的售前成交日期，补 2026-05/06 的历史。
    同一账号两边都有时以自动识别为准（它记的是真实跃迁日，人工表记的是付款日）。
    售前记录已有明确 channel_id，渠道构成优先使用该事实；只有自动事件才按平台销售负责人解析。

 售前侧的 to_level 取账号当前等级：该表的 purchased_version_id 走的是 dim_product_version，
 与平台账号 level 枚举不同源，无法直接换算；这批客户成交后至今只有一次转化，
 当前等级即成交时买的版本。若日后发生正式版之间的升级，这个近似会偏向新版本。
*/
import { queryRows } from './db.js';
import { resolveSalesChannel } from './currentCustomerSync.js';
import { ACCOUNT_LEVEL_NAMES } from './currentCustomersApi.js';
import { OFFICIAL_LEVELS } from './openingMetricTypes.js';

/** 解析不到销售负责人时的占位渠道；与 currentCustomerStats 共用同一个 key。 */
export const UNASSIGNED_CHANNEL_KEY = 'unassigned';

/**
 * 成交事件全集（子查询片段）。
 * 不建数据库视图：读取方需要按月和截止日组合查询，保留参数化子查询更直接。
 */
export const CONVERSION_EVENTS_SQL = `
  SELECT d.account_id, d.deal_date, d.to_level, NULL::varchar AS source_channel_key
  FROM fact_current_customer_deal d
  UNION ALL
  SELECT p.account_id, t.deal_at::date AS deal_date, p.level AS to_level,
         channel.channel_key AS source_channel_key
  FROM fact_presale_trial t
  JOIN dim_platform_account p ON p.customer_id = t.customer_id
  LEFT JOIN dim_channel channel ON channel.channel_id = t.channel_id
  WHERE t.deal_at IS NOT NULL
    AND COALESCE(t.data_origin, '') <> 'local_seed'
    AND NOT EXISTS (
      SELECT 1 FROM fact_current_customer_deal d2 WHERE d2.account_id = p.account_id
    )
`;

/**
 * 一个账号只保留最早的一次成交：账号维表当前是「一客户一账号」，
 * 但这里不依赖那个巧合——重复行会让环图人数大于实际成交客户数。
 */
export const FIRST_CONVERSION_PER_ACCOUNT_SQL = `
  SELECT DISTINCT ON (account_id) account_id, deal_date, to_level, source_channel_key
  FROM (${CONVERSION_EVENTS_SQL}) AS all_events
  ORDER BY account_id, deal_date
`;

function versionKeyOf(level) {
  return `level-${Number(level) || 0}`;
}

function versionNameOf(level) {
  return ACCOUNT_LEVEL_NAMES[Number(level)] || '未知版本';
}

/**
 * 所选月成交的客户明细。渠道在读取时解析，不用事件表里冻结的 channel_key——
 * 补一条代称映射就能立刻修正历史归属，不需要回刷数据。
 */
export async function readMonthlyConversions(connection, { monthStart, asOfDate, resolver }) {
  const rows = await queryRows(connection, `
    SELECT e.account_id, e.deal_date, e.to_level, e.source_channel_key,
           COALESCE(p.nick_name, '') AS nick_name,
           COALESCE(p.company_name, '') AS company_name,
           p.sales_manager,
           p.opened_at
    FROM (${FIRST_CONVERSION_PER_ACCOUNT_SQL}) AS e
    LEFT JOIN dim_platform_account p ON p.account_id = e.account_id
    WHERE e.deal_date >= ?
      AND e.deal_date <= ?
      AND e.to_level IN (${OFFICIAL_LEVELS.join(', ')})
    ORDER BY e.deal_date, e.account_id
  `, [monthStart, asOfDate]);

  return rows.map((row) => ({
    accountKey: String(row.account_id),
    dealDate: String(row.deal_date).slice(0, 10),
    channelKey: row.source_channel_key
      || resolveSalesChannel(row.sales_manager, resolver)
      || UNASSIGNED_CHANNEL_KEY,
    versionKey: versionKeyOf(row.to_level),
    versionName: versionNameOf(row.to_level),
    customerName: String(row.nick_name || row.company_name || ''),
    openedAt: String(row.opened_at || '').slice(0, 10) || '',
  }));
}
