// 更新时间: 2026-07-28 CST
// 更新内容: 等级快照改由 npm run sync:platform-accounts 一并写入，这里只做成交识别。
//          比对成交需要连续两天的等级快照，缺一天就少一天的成交识别。
import path from 'node:path';

import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { runCurrentCustomerSync } from './currentCustomerSync.js';

async function main() {
  loadLocalEnv(path.resolve('.'));
  const connection = await createDbConnection();
  try {
    const result = await runCurrentCustomerSync(connection);
    console.log(`当前客户成交识别完成：${JSON.stringify(result)}`);
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`当前客户快照同步失败：${err.message}`);
  process.exitCode = 1;
});
