// 更新时间: 2026-07-16 11:03:00 CST
// 更新内容: 新增定时任务可调用的外部算力 API 落库脚本入口。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { computeApiConfigFromEnv } from './computeApi.js';
import { loadExternalComputeTokenUsageSnapshot, persistComputeTokenUsage } from './computeTokenUsageSync.js';

function parsePositiveIntArg(name, fallback) {
  const prefix = `--${name}=`;
  const raw = process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function main() {
  loadLocalEnv(path.resolve('.'));
  const config = computeApiConfigFromEnv();
  const snapshot = await loadExternalComputeTokenUsageSnapshot({
    ...config,
    customerPageSize: parsePositiveIntArg('page-size', 200),
  });
  const connection = await createDbConnection();
  try {
    const result = await persistComputeTokenUsage(connection, snapshot);
    console.log(JSON.stringify({
      window: snapshot.window,
      ...result,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`外部算力数据同步失败：${err.message}`);
  process.exitCode = 1;
});
