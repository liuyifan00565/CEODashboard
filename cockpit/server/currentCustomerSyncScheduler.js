/*
 更新时间: 2026-07-28 CST
 更新内容: 新增当前客户快照的每日定时同步。与算力同步同为北京时间 06:00：上游客户管理系统
          按自然日结算，06:00 之后再抓可以拿到前一天收盘后的稳定状态。
          当日快照已存在即跳过（手动补跑过就不重复抓），失败后 30 分钟重试一次，
          再失败则等待次日——与算力定时器保持同一套容错行为，避免两套语义。
*/
import { createDbConnection } from './db.js';
import { sendJson } from './auth.js';
import { msUntilBeijingTimeToday, msUntilNextBeijingTime } from './computeSyncScheduler.js';
import {
  beijingDateString,
  hasCurrentCustomerConfig,
  hasCurrentCustomerSnapshot,
  runCurrentCustomerSync,
} from './currentCustomerSync.js';

const RETRY_DELAY_MS = 30 * 60 * 1000;
const DAILY_HOUR = 6;
const DAILY_MINUTE = 0;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function beijingNowString(now = new Date()) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19);
}

export async function hasPersistedCurrentCustomerSnapshot({
  now = new Date(),
  connectionFactory = createDbConnection,
} = {}) {
  const connection = await connectionFactory();
  try {
    return await hasCurrentCustomerSnapshot(connection, beijingDateString(now));
  } finally {
    await connection.end();
  }
}

export async function runScheduledCurrentCustomerSync({ now = new Date() } = {}) {
  const connection = await createDbConnection();
  try {
    return await runCurrentCustomerSync(connection, { now });
  } finally {
    await connection.end();
  }
}

let manualSyncInFlight = null;

export async function handleCurrentCustomerSyncRequest(_req, res) {
  if (!hasCurrentCustomerConfig()) {
    sendJson(res, 503, { error: '未配置当前客户接口（COMPUTE_API_BASE_URL/TOKEN），无法手动同步。' });
    return;
  }
  if (manualSyncInFlight) {
    sendJson(res, 409, { error: '当前客户同步正在进行中，请稍后重试。' });
    return;
  }
  manualSyncInFlight = runScheduledCurrentCustomerSync();
  try {
    const result = await manualSyncInFlight;
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, 500, { error: `当前客户手动同步失败：${err.message}` });
  } finally {
    manualSyncInFlight = null;
  }
}

export function startCurrentCustomerSyncScheduler({
  hour = DAILY_HOUR,
  minute = DAILY_MINUTE,
  now = () => new Date(),
  hasConfig = hasCurrentCustomerConfig,
  snapshotExists = hasPersistedCurrentCustomerSnapshot,
  runSync = runScheduledCurrentCustomerSync,
  setTimeoutFn = setTimeout,
} = {}) {
  if (!hasConfig()) {
    console.log('[current-customer-sync] 未配置当前客户接口（COMPUTE_API_BASE_URL/TOKEN），跳过定时同步。');
    return null;
  }

  let retried = false;

  function schedule(delayMs) {
    const timer = setTimeoutFn(async () => {
      try {
        const attemptNow = now();
        const alreadySynced = await snapshotExists({ now: attemptNow });
        if (!alreadySynced) {
          const result = await runSync({ now: attemptNow });
          console.log(`[current-customer-sync] ${beijingNowString()} 定时同步完成：${JSON.stringify(result)}`);
        }
        retried = false;
        schedule(msUntilNextBeijingTime(hour, minute, now()));
      } catch (err) {
        console.error(`[current-customer-sync] ${beijingNowString()} 定时同步失败：${err.message}`);
        if (!retried) {
          retried = true;
          console.log('[current-customer-sync] 30 分钟后重试一次。');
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
  console.log(`[current-customer-sync] 定时同步已启动，下次运行：北京时间每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}（${Math.round(firstDelay / 60000)} 分钟后）。`);
  return schedule(firstDelay);
}
