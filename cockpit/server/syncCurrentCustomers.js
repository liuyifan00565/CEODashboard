// 更新时间: 2026-07-28 CST
// 更新内容: 新增当前客户快照的手动同步入口（npm run sync:current-customers）。
//          定时器每天 06:00 自动跑一次；这个入口用于首次上线立即建立第一份快照，
//          或服务器停机漏跑后补一份——比对成交需要连续两天的快照，缺一天就少一天的成交识别。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { runCurrentCustomerSync } from './currentCustomerSync.js';

function parsePositiveIntArg(name, fallback) {
  const prefix = `--${name}=`;
  const raw = process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function main() {
  loadLocalEnv(path.resolve('.'));
  const connection = await createDbConnection();
  try {
    const result = await runCurrentCustomerSync(connection, {
      pageSize: parsePositiveIntArg('page-size', 100),
    });
    console.log(`当前客户快照同步完成：${JSON.stringify(result)}`);
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`当前客户快照同步失败：${err.message}`);
  process.exitCode = 1;
});
