// 更新时间: 2026-07-31 CST
// 更新内容: 普通 D-1 同步完成后保存健康分快照，历史日期与回填不使用当前余额造快照。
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
import { persistCurrentComputeHealthSnapshot } from './computeHealthSnapshot.js';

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
    let computeHealthSnapshot = null;
    if (!hasFlag('skip-daily')) {
      const currentSnapshotDate = yesterdayBeijingDate();
      const statDate = argValue('daily-date') || currentSnapshotDate;
      daily = await persistPlatformAccountDaily(
        connection,
        await loadPlatformAccountDaily({ ...config, statDate }),
      );
      computeHealthSnapshot = statDate === currentSnapshotDate
        ? await persistCurrentComputeHealthSnapshot(connection)
        : { status: 'skipped', reason: 'historical-daily-date', statDate };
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
      computeHealthSnapshot,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`平台账号同步失败：${err.message}`);
  process.exitCode = 1;
});
