// 更新时间: 2026-07-29 CST
// 更新内容: 移除逐日开户数回填参数——开户口径改由账号维表 opened_at 推导，
//          重建随 npm run sync:platform-accounts 一起完成，不再有覆盖不到的历史窗口。
// 更新时间: 2026-07-16 11:03:00 CST
// 更新内容: 新增定时任务可调用的外部积分 API 落库脚本入口。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { computeApiConfigFromEnv } from './computeApi.js';
import {
  loadExternalComputeTokenUsageSnapshot,
  persistComputeSync,
} from './computeUsageSync.js';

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
    const result = await persistComputeSync(connection, snapshot);
    console.log(JSON.stringify({
      window: snapshot.window,
      ...result,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`外部积分数据同步失败：${err.message}`);
  process.exitCode = 1;
});
