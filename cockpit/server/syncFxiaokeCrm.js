// 更新时间: 2026-07-23 15:40:00 CST
// 更新内容: 新增纷享销客 CRM 同步脚本入口，供定时任务调用。
//          用法: npm run sync:crm [--objects=AccountObj,SaleContractObj]

import path from 'node:path';

import { executeCrmSync } from './crmSyncService.js';
import { loadLocalEnv } from './env.js';
import { DEFAULT_CRM_OBJECTS } from './fxiaokeSync.js';

function argValue(name) {
  const prefix = `--${name}=`;
  return process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name) {
  return process.argv.slice(2).includes(`--${name}`);
}

async function main() {
  loadLocalEnv(path.resolve('.'));

  const objectsArg = argValue('objects');
  const objects = objectsArg ? objectsArg.split(',').map((item) => item.trim()).filter(Boolean) : DEFAULT_CRM_OBJECTS;

  const result = await executeCrmSync({
    objects,
    skipMapping: hasFlag('skip-mapping'),
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'partial' || result.status === 'failed') process.exitCode = 1;
}

main().catch((err) => {
  console.error(`纷享销客 CRM 同步失败：${err.message}`);
  process.exitCode = 1;
});
