// 更新时间: 2026-07-28 CST
// 更新内容: 新增账号逐日消耗落库与 --backfill-from/--backfill-to 历史回填。
// 更新时间: 2026-07-28 CST
// 更新内容: 新增平台账号主表同步入口，供 npm run sync:platform-accounts 调用。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import {
  beijingDateRange,
  loadPlatformAccountDaily,
  loadPlatformAccountSnapshot,
  persistPlatformAccountDaily,
  persistPlatformAccounts,
  platformAccountConfigFromEnv,
  yesterdayBeijingDate,
} from './platformAccountSync.js';

function argValue(name) {
  const prefix = `--${name}=`;
  return process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name) {
  return process.argv.slice(2).includes(`--${name}`);
}

async function backfill(config, from, to) {
  const dates = beijingDateRange(from, to);
  if (!dates.length) throw new Error(`回填区间为空：${from} → ${to}`);

  const connection = await createDbConnection();
  const written = [];
  try {
    for (const statDate of dates) {
      const daily = await loadPlatformAccountDaily({ ...config, statDate });
      const result = await persistPlatformAccountDaily(connection, daily);
      written.push(result);
      console.log(`${statDate} 落库 ${result.dailyRows} 行`);
    }
  } finally {
    await connection.end();
  }
  return written;
}

async function main() {
  loadLocalEnv(path.resolve('.'));
  const config = platformAccountConfigFromEnv();

  const from = argValue('backfill-from');
  if (from) {
    const to = argValue('backfill-to') || from;
    const written = await backfill(config, from, to);
    console.log(JSON.stringify({
      backfilledDays: written.length,
      dailyRows: written.reduce((sum, entry) => sum + entry.dailyRows, 0),
    }, null, 2));
    return;
  }

  const snapshot = await loadPlatformAccountSnapshot(config);
  const connection = await createDbConnection();
  try {
    const result = await persistPlatformAccounts(connection, snapshot);
    let daily = null;
    if (!hasFlag('skip-daily')) {
      const statDate = argValue('daily-date') || yesterdayBeijingDate();
      daily = await persistPlatformAccountDaily(
        connection,
        await loadPlatformAccountDaily({ ...config, statDate }),
      );
    }
    console.log(JSON.stringify({
      window: {
        start: snapshot.rows[0]?.usageWindowStart ?? null,
        end: snapshot.rows[0]?.usageWindowEnd ?? null,
      },
      accountTotal: snapshot.accountTotal,
      matched: snapshot.matched,
      unmatchedAccounts: snapshot.unmatchedAccounts,
      unmatchedBoardRows: snapshot.unmatchedBoardRows,
      ...result,
      ...(daily ?? {}),
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`平台账号同步失败：${err.message}`);
  process.exitCode = 1;
});
