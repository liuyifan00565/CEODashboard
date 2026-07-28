/*
 更新时间: 2026-07-28 CST
 更新内容: 新增当前客户每日快照同步。/api/current-customers 只是上游客户管理系统的实时代理，
          本身不保存任何历史，因此"本月成交版本占比"无法从中直接推导。这里每天把全量账号
          版本固化成一份快照，再与前一快照日比对，得到"首次试用版→正式版"的成交事件。
 口径: 成交 = 账号首次从试用版(level=2)变成正式版；正式版之间的升级(启航→卓越)不计成交。
      同一账号只记首次（成交事件表对 account_key 唯一）。
      渠道按销售负责人解析 dim_staff；姓名对不上时查 dim_sales_alias 代称表，
      代称可以只绑渠道（某代理/团队）而不绑具体人员。两处都解析不到即"待归属"（channel_key 为空）。
*/
import { queryRows } from './db.js';
import { currentCustomerConfigFromEnv } from './currentCustomersApi.js';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 试用版等级。上游枚举见 currentCustomersApi.ACCOUNT_LEVEL_NAMES。 */
export const TRIAL_LEVEL = 2;

/** 正式（付费）版本等级：企业版、旗舰版、卓越版、创世版、至尊版ultra、启航版、定制尊享版、双年版。 */
export const PAID_LEVELS = Object.freeze([3, 4, 6, 7, 8, 9, 10, 11]);

const PAID_LEVEL_SET = new Set(PAID_LEVELS);

export function isTrialLevel(level) {
  return Number(level) === TRIAL_LEVEL;
}

export function isPaidLevel(level) {
  return PAID_LEVEL_SET.has(Number(level));
}

/** 北京时间的当天日期（YYYY-MM-DD）；快照按北京自然日归档。 */
export function beijingDateString(now = new Date()) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

function text(value) {
  return String(value ?? '').trim();
}

/**
 * 上游账号标识：优先取上游 id，缺失时回落手机号。
 * 两者都为空的行无法跨日稳定对齐，直接丢弃——否则会被当成"每天新出现的账号"。
 */
export function accountKeyOf(row) {
  if (row && Object.hasOwn(row, 'snapshotAccountKey')) {
    return text(row.snapshotAccountKey);
  }
  return text(row?.id) || text(row?.phone);
}

/** 最新一个不晚于报告日的等级快照日。 */
export async function readLatestLevelDate(connection, asOfDate) {
  const rows = await queryRows(connection, `
    SELECT MAX(stat_date) AS latest_date
    FROM fact_account_level_daily
    WHERE stat_date <= ?
  `, [asOfDate]);
  return rows[0]?.latest_date ? String(rows[0].latest_date).slice(0, 10) : '';
}

/** 上一个快照日；没有则返回空，此时无法比对成交。 */
export async function findPreviousSnapshotDate(connection, snapshotDate) {
  const rows = await queryRows(connection, `
    SELECT MAX(stat_date) AS previous_date
    FROM fact_account_level_daily
    WHERE stat_date < ?
  `, [snapshotDate]);
  return rows[0]?.previous_date ? String(rows[0].previous_date).slice(0, 10) : '';
}

/**
 * 渠道解析表：正式姓名优先，代称兜底。
 * 绝不做模糊匹配——"陈总""吴总"这类代称硬猜会把渠道统计错。
 */
export async function loadSalesChannelResolver(connection) {
  const [staffRows, aliasRows] = await Promise.all([
    queryRows(connection, `
      SELECT staff_name, channel_key
      FROM dim_staff
      WHERE is_enabled = 1 AND channel_key IS NOT NULL
    `),
    queryRows(connection, `
      SELECT alias.alias_name, alias.channel_key AS alias_channel_key, staff.channel_key AS staff_channel_key
      FROM dim_sales_alias alias
      LEFT JOIN dim_staff staff ON staff.staff_id = alias.staff_id
      WHERE alias.is_enabled = 1
        AND COALESCE(alias.note, '') NOT LIKE '渠道未确认，暂归代理%'
    `),
  ]);

  const staffByName = new Map();
  for (const row of staffRows) {
    const name = text(row.staff_name);
    if (name && !staffByName.has(name)) staffByName.set(name, text(row.channel_key) || null);
  }

  const aliasByName = new Map();
  for (const row of aliasRows) {
    const name = text(row.alias_name);
    if (!name) continue;
    aliasByName.set(name, text(row.staff_channel_key) || text(row.alias_channel_key) || null);
  }

  return { staffByName, aliasByName };
}

export function resolveSalesChannel(salesManager, { staffByName, aliasByName } = {}) {
  const name = text(salesManager);
  if (!name) return null;
  if (staffByName?.has(name)) return staffByName.get(name);
  if (aliasByName?.has(name)) return aliasByName.get(name);
  return null;
}

/**
 * 比对两个快照日，找出"前一日试用版、当日正式版"的账号。
 * 只看这一种方向：正式版之间的升级不算成交（口径由用户确认）。
 */
export function findNewDeals({ previousRows = [], currentRows = [], dealDate }) {
  const previousLevelByAccount = new Map(
    previousRows.map((row) => [text(row.account_key), Number(row.level) || 0]),
  );

  return currentRows
    .filter((row) => {
      const previousLevel = previousLevelByAccount.get(text(row.account_key));
      return previousLevel !== undefined && isTrialLevel(previousLevel) && isPaidLevel(row.level);
    })
    .map((row) => ({
      accountKey: text(row.account_key),
      dealDate,
      fromLevel: TRIAL_LEVEL,
      toLevel: Number(row.level) || 0,
      nickName: text(row.nick_name).slice(0, 200),
      companyName: text(row.company_name).slice(0, 200),
      salesManager: text(row.sales_manager).slice(0, 80) || null,
      customerId: row.customer_id ?? null,
    }));
}

/** 识别并写入成交事件；同一账号已有记录时跳过（只记首次成交）。 */
export async function detectCurrentCustomerDeals(connection, { snapshotDate }) {
  const previousDate = await findPreviousSnapshotDate(connection, snapshotDate);
  if (!previousDate) {
    return { snapshotDate, previousDate: '', detected: 0, inserted: 0, unassigned: 0 };
  }

  const [previousRows, currentRows] = await Promise.all([
    queryRows(connection, `
      SELECT account_id AS account_key, level
      FROM fact_account_level_daily
      WHERE stat_date = ?
    `, [previousDate]),
    queryRows(connection, `
      SELECT l.account_id AS account_key, l.level,
             COALESCE(p.nick_name, '') AS nick_name,
             COALESCE(p.company_name, '') AS company_name,
             p.sales_manager, p.customer_id
      FROM fact_account_level_daily l
      LEFT JOIN dim_platform_account p ON p.account_id = l.account_id
      WHERE l.stat_date = ?
    `, [snapshotDate]),
  ]);

  const deals = findNewDeals({ previousRows, currentRows, dealDate: snapshotDate });
  const resolver = await loadSalesChannelResolver(connection);
  let inserted = 0;
  let unassigned = 0;

  for (const deal of deals) {
    const channelKey = resolveSalesChannel(deal.salesManager, resolver);
    if (!channelKey) unassigned += 1;
    const [result] = await connection.execute(`
      INSERT INTO fact_current_customer_deal (
        account_id, deal_date, from_level, to_level,
        nick_name, company_name, sales_manager, channel_key, customer_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (account_id) DO NOTHING
    `, [
      deal.accountKey,
      deal.dealDate,
      deal.fromLevel,
      deal.toLevel,
      deal.nickName,
      deal.companyName,
      deal.salesManager,
      channelKey,
      deal.customerId,
    ]);
    if (Number(result?.affectedRows || 0) > 0) inserted += 1;
  }

  return { snapshotDate, previousDate, detected: deals.length, inserted, unassigned };
}

/** 当日快照是否已经落过；定时器据此跳过重复运行。 */
export async function hasCurrentCustomerSnapshot(connection, snapshotDate) {
  const rows = await queryRows(connection, `
    SELECT 1 AS present
    FROM fact_account_level_daily
    WHERE stat_date = ?
    LIMIT 1
  `, [snapshotDate]);
  return rows.length > 0;
}

export function hasCurrentCustomerConfig(env = process.env) {
  const config = currentCustomerConfigFromEnv(env);
  return Boolean(config.baseUrl && config.token);
}

/** 一次完整同步：全量拉取 → 落当日快照 → 与前一快照日比对写成交事件。 */
export async function runCurrentCustomerSync(connection, { now = new Date() } = {}) {
  // 等级快照已随平台账号同步一起落库（persistPlatformAccounts → writeAccountLevelDaily），
  // 这里不再单独全量翻一遍 get-list，只负责比对相邻两天的等级变化并入账成交。
  const snapshotDate = await readLatestLevelDate(connection, beijingDateString(now));
  if (!snapshotDate) {
    throw new Error('尚无等级历史，请先执行 npm run sync:platform-accounts。');
  }
  await connection.beginTransaction();
  try {
    const deals = await detectCurrentCustomerDeals(connection, { snapshotDate });
    await connection.commit();
    return { snapshotDate, deals };
  } catch (err) {
    await connection.rollback();
    throw err;
  }
}
