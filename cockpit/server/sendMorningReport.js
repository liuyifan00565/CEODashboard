/*
 更新时间: 2026-07-27 CST
 更新内容: 钉钉经营早报手动触发入口(npm run report:morning),用于配置好
          DINGTALK_WEBHOOK_URL/SECRET 后立即实测一条,不必等到 08:30。
*/
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadLocalEnv } from './env.js';
import { runMorningReportPush } from './morningReport.js';

loadLocalEnv(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

try {
  const { text, ...summary } = await runMorningReportPush();
  console.log('——— 已推送内容 ———');
  console.log(text);
  console.log('——————————————');
  console.log(`钉钉早报推送成功:${JSON.stringify(summary)}`);
} catch (err) {
  console.error(`钉钉早报推送失败:${err.message}`);
  process.exitCode = 1;
}
