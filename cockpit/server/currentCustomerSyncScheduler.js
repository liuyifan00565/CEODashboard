/*
 更新时间: 2026-07-28 CST
 更新内容: 新增当前客户快照的每日定时同步。与算力同步同为北京时间 06:00：上游客户管理系统
          按自然日结算，06:00 之后再抓可以拿到前一天收盘后的稳定状态。
          当日快照已存在即跳过（手动补跑过就不重复抓），失败后 30 分钟重试一次，
          再失败则等待次日——与算力定时器保持同一套容错行为，避免两套语义。
*/
import { createDbConnection } from './db.js';
import { sendJson } from './auth.js';
import {
  beijingDateString,
  hasCurrentCustomerConfig,
  hasCurrentCustomerSnapshot,
  runCurrentCustomerSync,
} from './currentCustomerSync.js';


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
