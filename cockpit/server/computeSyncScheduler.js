/*
 更新时间: 2026-07-17 10:32:43 CST
 更新内容: 新增生产环境内置的算力同步定时器——server.js 启动后每天北京时间 00:10 自动执行一次
          外部算力 API 落库（等价于 npm run sync:compute --backfill-openings 的本月范围），
          随镜像打包部署到阿里云后无需宿主机 crontab。开户数按"本月 1 日至昨日"逐日回填，
          服务器停机漏跑的日子会在下一次运行时自动补齐（跨月缺口仍需手动回填）。
          未配置外部算力接口时跳过并打印提示。失败后 30 分钟重试一次，再失败则等待次日。
*/
import { createDbConnection } from './db.js';
import { computeApiConfigFromEnv, hasExternalComputeConfig } from './computeApi.js';
import { sendJson } from './auth.js';
import {
  buildOpeningBackfillRange,
  loadExternalComputeTokenUsageSnapshot,
  loadExternalOpeningDailyRows,
  persistComputeSync,
} from './computeTokenUsageSync.js';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 60 * 1000;
const DAILY_HOUR = 0;
const DAILY_MINUTE = 10;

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

export async function runScheduledComputeSync({ now = new Date() } = {}) {
  const config = computeApiConfigFromEnv();
  const snapshot = await loadExternalComputeTokenUsageSnapshot({ ...config, customerPageSize: 500, now });
  const openingRange = buildOpeningBackfillRange(now);
  const openingRows = await loadExternalOpeningDailyRows({ ...config, ...openingRange, now });
  const connection = await createDbConnection();
  try {
    return await persistComputeSync(connection, snapshot, openingRows);
  } finally {
    await connection.end();
  }
}

let manualSyncInFlight = null;

export async function handleComputeSyncRequest(_req, res) {
  if (!hasExternalComputeConfig()) {
    sendJson(res, 503, { error: '未配置外部算力接口（COMPUTE_API_BASE_URL/TOKEN），无法手动同步。' });
    return;
  }
  if (manualSyncInFlight) {
    sendJson(res, 409, { error: '算力同步正在进行中，请稍后重试。' });
    return;
  }
  manualSyncInFlight = runScheduledComputeSync();
  try {
    const result = await manualSyncInFlight;
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    sendJson(res, 500, { error: `算力手动同步失败：${err.message}` });
  } finally {
    manualSyncInFlight = null;
  }
}

export function startComputeSyncScheduler({ hour = DAILY_HOUR, minute = DAILY_MINUTE } = {}) {
  if (!hasExternalComputeConfig()) {
    console.log('[compute-sync] 未配置外部算力接口（COMPUTE_API_BASE_URL/TOKEN），跳过定时同步。');
    return null;
  }

  let retried = false;

  function schedule(delayMs) {
    const timer = setTimeout(async () => {
      try {
        const result = await runScheduledComputeSync();
        retried = false;
        console.log(`[compute-sync] ${beijingNowString()} 定时同步完成：${JSON.stringify(result)}`);
        schedule(msUntilNextBeijingTime(hour, minute));
      } catch (err) {
        console.error(`[compute-sync] ${beijingNowString()} 定时同步失败：${err.message}`);
        if (!retried) {
          retried = true;
          console.log(`[compute-sync] 30 分钟后重试一次。`);
          schedule(RETRY_DELAY_MS);
        } else {
          retried = false;
          schedule(msUntilNextBeijingTime(hour, minute));
        }
      }
    }, delayMs);
    timer.unref?.();
    return timer;
  }

  const firstDelay = msUntilNextBeijingTime(hour, minute);
  console.log(`[compute-sync] 定时同步已启动，下次运行：北京时间每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}（${Math.round(firstDelay / 60000)} 分钟后）。`);
  return schedule(firstDelay);
}
