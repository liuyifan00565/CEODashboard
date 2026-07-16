// 更新时间: 2026-07-16 14:24:00 CST
// 更新内容: 支持一次性回填逐日开户数，并在常规同步中写入昨日开户数。
// 更新时间: 2026-07-16 11:03:00 CST
// 更新内容: 新增定时任务可调用的外部算力 API 落库脚本入口。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { computeApiConfigFromEnv } from './computeApi.js';
import {
  buildOpeningBackfillRange,
  loadExternalComputeTokenUsageSnapshot,
  loadExternalOpeningDailyRows,
  persistComputeTokenUsage,
  persistOpeningDailyRows,
} from './computeTokenUsageSync.js';

function parsePositiveIntArg(name, fallback) {
  const prefix = `--${name}=`;
  const raw = process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function argValue(name) {
  const prefix = `--${name}=`;
  return process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name) {
  return process.argv.slice(2).includes(`--${name}`);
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
    let openingBackfill = null;
    if (hasFlag('backfill-openings')) {
      const fallbackRange = buildOpeningBackfillRange();
      const openingRows = await loadExternalOpeningDailyRows({
        ...config,
        startDate: argValue('opening-start') || fallbackRange.startDate,
        endDate: argValue('opening-end') || fallbackRange.endDate,
      });
      openingBackfill = await persistOpeningDailyRows(connection, openingRows);
    }
    console.log(JSON.stringify({
      window: snapshot.window,
      ...result,
      openingBackfill,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`外部算力数据同步失败：${err.message}`);
  process.exitCode = 1;
});
