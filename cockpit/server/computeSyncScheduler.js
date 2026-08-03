/*
 更新时间: 2026-08-03 CST
 更新内容: 每次夜间同步先检查健康分完整连续 180 日窗口，自动回拉并补齐缺失日期；
          完成标记也要求窗口完整，避免漏天后永久跳过。
 更新时间: 2026-07-31 CST
 更新内容: 夜间完成标记同时要求 D-1 账号等级快照；账号快照失败触发 30 分钟重试，
          平台同步不再生成试用版、正式版或其它版本的开户日报。
 更新时间: 2026-07-31 CST
 更新内容: 账号与 D-1 消耗同步成功后写入当日健康分快照。
 更新时间: 2026-07-28 CST
 更新内容: 平台账号同步同时写入 fact_platform_account_daily 的 D-1 逐日消耗，并重新解析 customer_id。
 更新时间: 2026-07-28 CST
 更新内容: 每日定时同步在积分落库之后追加平台账号主表同步（dim_platform_account），
          当前客户页直读该表，因此它必须和积分事实表在同一次任务里刷新。
          账号同步失败不回滚已完成的积分落库，只在结果里带回 platformAccountError。
 更新时间: 2026-07-27 CST
 更新内容: 定时同步时间从北京时间 00:10 调整为 06:00。00:10 距报告日（D-1）收盘仅 10 分钟，
          外部平台尚未完成 D-1 日聚合，导致每次都把 D-1 落成空值并写入完成标记，当日不再补跑，
          形成永远滞后一天的空尾（次日才被 last_30_day 全量回填修正）。06:00 已在上游收盘之后，
          可一次性拿到 D-1 的真实数据。
 更新时间: 2026-07-17 10:32:43 CST
 更新内容: 新增生产环境内置的积分同步定时器——server.js 启动后每天北京时间 00:10 自动执行一次
          外部积分 API 落库（等价于 npm run sync:compute --backfill-openings 的本月范围），
          随镜像打包部署到阿里云后无需宿主机 crontab。开户数按"本月 1 日至昨日"逐日回填，
          服务器停机漏跑的日子会在下一次运行时自动补齐（跨月缺口仍需手动回填）。
          未配置外部积分接口时跳过并打印提示。失败后 30 分钟重试一次，再失败则等待次日。
*/
import { createDbConnection } from './db.js';
import { computeApiConfigFromEnv, hasExternalComputeConfig } from './computeApi.js';
import { sendJson } from './auth.js';
import {
  buildComputeSyncWindow,
  loadExternalComputeTokenUsageSnapshot,
  persistComputeSync,
} from './computeUsageSync.js';
import { detectCurrentCustomerDeals } from './currentCustomerSync.js';
import {
  loadPlatformAccountDaily,
  loadPlatformAccountSnapshot,
  persistPlatformAccountDaily,
  persistPlatformAccounts,
  platformAccountConfigFromEnv,
  yesterdayBeijingDate,
} from './platformAccountSync.js';
import { persistCurrentComputeHealthSnapshot } from './computeHealthSnapshot.js';
import { HEALTH_WINDOWS, loadHealthWindowIntegrity } from './computeHealthDb.js';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 60 * 1000;
const DAILY_HOUR = 6;
const DAILY_MINUTE = 0;

function beijingNowString(now = new Date()) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19);
}

export function msUntilNextBeijingTime(hour, minute, now = new Date()) {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  let target = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), hour, minute, 0, 0);
  if (target <= shifted.getTime()) {
    target += 24 * 60 * 60 * 1000;
  }
  return target - shifted.getTime();
}

export function msUntilBeijingTimeToday(hour, minute, now = new Date()) {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  const target = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    hour,
    minute,
    0,
    0,
  );
  return Math.max(0, target - shifted.getTime());
}

export async function hasPersistedComputeSyncWindow({
  now = new Date(),
  connectionFactory = createDbConnection,
  loadIntegrity = loadHealthWindowIntegrity,
} = {}) {
  const window = buildComputeSyncWindow(now);
  const connection = await connectionFactory();
  try {
    const [rows] = await connection.execute(
      `SELECT EXISTS (
         SELECT 1 FROM fact_compute_platform_period
         WHERE start_time = ? AND end_time = ?
       ) AS compute_exists,
       EXISTS (
         SELECT 1 FROM fact_account_level_daily
         WHERE stat_date = ?
       ) AS account_snapshot_exists`,
      [window.start_time, window.end_time, window.snapshot_date],
    );
    if (!rows[0]?.compute_exists || !rows[0]?.account_snapshot_exists) return false;
    const integrity = await loadIntegrity(connection, HEALTH_WINDOWS, { now });
    return Boolean(integrity?.windowComplete);
  } finally {
    await connection.end();
  }
}

export async function repairMissingPlatformAccountDaily({
  connection,
  config,
  now = new Date(),
  loadIntegrity = loadHealthWindowIntegrity,
  loadDaily = loadPlatformAccountDaily,
  persistDaily = persistPlatformAccountDaily,
} = {}) {
  const before = await loadIntegrity(connection, HEALTH_WINDOWS, { now });
  const repaired = [];
  if (before.missingDates?.length) {
    console.log(`[compute-sync] 发现健康分日表缺失：${before.missingDates.join('、')}，开始自动补齐。`);
  }
  for (const statDate of before.missingDates ?? []) {
    const result = await persistDaily(
      connection,
      await loadDaily({ ...config, statDate }),
    );
    repaired.push(result);
  }
  const after = repaired.length
    ? await loadIntegrity(connection, HEALTH_WINDOWS, { now })
    : before;
  if (!after.windowComplete) {
    throw new Error(`健康分日表仍缺少：${(after.missingDates ?? []).join('、') || after.expectedAnchorDate}`);
  }
  if (repaired.length) {
    console.log(`[compute-sync] 健康分日表自动补齐完成：${repaired.map((item) => item.statDate).join('、')}。`);
  }
  return {
    detectedDates: before.missingDates ?? [],
    repairedDates: repaired.map((item) => item.statDate),
    repairedRows: repaired.reduce((sum, item) => sum + Number(item.dailyRows || 0), 0),
  };
}

export async function runScheduledComputeSync({ now = new Date() } = {}) {
  const config = computeApiConfigFromEnv();
  const snapshot = await loadExternalComputeTokenUsageSnapshot({ ...config, customerPageSize: 500, now });
  const connection = await createDbConnection();
  let result;
  try {
    result = await persistComputeSync(connection, snapshot);
  } finally {
    await connection.end();
  }
  // 客户账号与等级快照和积分事实使用同一报告日，完成积分落库后继续刷新。
  return { ...result, ...(await runPlatformAccountSync(now)) };
}

// 平台账号表是当前客户页的唯一数据源，和积分事实表同批刷新。
// 它的失败不能让已经成功的积分落库看起来像整体失败，因此单独捕获并回报。
async function runPlatformAccountSync(now) {
  const config = platformAccountConfigFromEnv();
  try {
    const snapshot = await loadPlatformAccountSnapshot({ ...config, now });
    const statDate = yesterdayBeijingDate(now);
    const daily = await loadPlatformAccountDaily({ ...config, statDate });
    const connection = await createDbConnection();
    try {
      const { accounts, linkedCustomers, levelDate, levelRows } = await persistPlatformAccounts(connection, snapshot);
      const { dailyRows } = await persistPlatformAccountDaily(connection, daily);
      const platformAccountDailyRepair = await repairMissingPlatformAccountDaily({
        connection,
        config,
        now,
      });
      // 成交识别必须排在等级快照之后：它比对相邻两天的 fact_account_level_daily，
      // 放在独立定时器里两者都在 06:00 触发，会出现「先比对、后落库」的竞态。
      const deals = levelDate
        ? await detectCurrentCustomerDeals(connection, { snapshotDate: levelDate })
        : null;
      let computeHealthSnapshot;
      try {
        computeHealthSnapshot = await persistCurrentComputeHealthSnapshot(connection);
      } catch (err) {
        console.error(`[compute-sync] 健康分快照失败：${err.message}`);
        computeHealthSnapshot = { status: 'error', error: err.message };
      }
      return {
        platformAccounts: accounts,
        platformAccountsMatched: snapshot.matched,
        platformAccountsLinkedCustomers: linkedCustomers,
        platformAccountLevelDate: levelDate,
        platformAccountLevelRows: levelRows,
        platformAccountDailyDate: statDate,
        platformAccountDailyRows: dailyRows,
        platformAccountDailyRepair,
        currentCustomerDeals: deals,
        computeHealthSnapshot,
      };
    } finally {
      await connection.end();
    }
  } catch (err) {
    console.error(`[compute-sync] 平台账号同步失败：${err.message}`);
    return { platformAccountError: err.message };
  }
}

let manualSyncInFlight = null;

export async function handleComputeSyncRequest(_req, res) {
  if (!hasExternalComputeConfig()) {
    sendJson(res, 503, { error: '未配置外部积分接口（COMPUTE_API_BASE_URL/TOKEN），无法手动同步。' });
    return;
  }
  if (manualSyncInFlight) {
    sendJson(res, 409, { error: '积分同步正在进行中，请稍后重试。' });
    return;
  }
  manualSyncInFlight = runScheduledComputeSync();
  try {
    const result = await manualSyncInFlight;
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, 500, { error: `积分手动同步失败：${err.message}` });
  } finally {
    manualSyncInFlight = null;
  }
}

export function startComputeSyncScheduler({
  hour = DAILY_HOUR,
  minute = DAILY_MINUTE,
  now = () => new Date(),
  hasConfig = hasExternalComputeConfig,
  markerExists = hasPersistedComputeSyncWindow,
  runSync = runScheduledComputeSync,
  setTimeoutFn = setTimeout,
} = {}) {
  if (!hasConfig()) {
    console.log('[compute-sync] 未配置外部积分接口（COMPUTE_API_BASE_URL/TOKEN），跳过定时同步。');
    return null;
  }

  let retried = false;

  function schedule(delayMs) {
    const timer = setTimeoutFn(async () => {
      try {
        const attemptNow = now();
        const alreadySynced = await markerExists({ now: attemptNow });
        if (!alreadySynced) {
          const result = await runSync({ now: attemptNow });
          if (result?.platformAccountError) {
            throw new Error(`客户账号夜间快照失败：${result.platformAccountError}`);
          }
          console.log(`[compute-sync] ${beijingNowString()} 定时同步完成：${JSON.stringify(result)}`);
        }
        retried = false;
        schedule(msUntilNextBeijingTime(hour, minute, now()));
      } catch (err) {
        console.error(`[compute-sync] ${beijingNowString()} 定时同步失败：${err.message}`);
        if (!retried) {
          retried = true;
          console.log(`[compute-sync] 30 分钟后重试一次。`);
          schedule(RETRY_DELAY_MS);
        } else {
          retried = false;
          schedule(msUntilNextBeijingTime(hour, minute, now()));
        }
      }
    }, delayMs);
    timer.unref?.();
    return timer;
  }

  const firstDelay = msUntilBeijingTimeToday(hour, minute, now());
  console.log(`[compute-sync] 定时同步已启动，下次运行：北京时间每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}（${Math.round(firstDelay / 60000)} 分钟后）。`);
  return schedule(firstDelay);
}
