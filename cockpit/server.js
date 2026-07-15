/*
 更新时间: 2026-07-15 17:45:00 CST
 更新内容: 合并 cleanup-audit 分支——启动前校验数据库迁移版本（verifyDatabaseSchema）。
*/
/*
 更新时间: 2026-07-15 12:08:00 CST
 更新内容: 数据维护相关接口接入登录角色权限，无数据维护权限账号直接返回 403。
*/
/*
 更新时间: 2026-07-14 11:00:00 CST
 更新内容: 生产服务新增登录接口 /api/auth/login、/api/auth/logout、/api/auth/me。
*/
/*
 更新时间: 2026-07-10 17:20:59 CST
 更新内容: 新增 /api/health 轻量健康检查端点，供阿里云 Docker 部署脚本等待服务就绪并确认运行时密钥状态。
*/
/*
 更新时间: 2026-07-09 21:15:00 CST
 更新内容: 生产服务新增 /api/compute-customers 分页接口，供算力页后台全量同步客户列表。
*/
/*
 更新时间: 2026-07-09 17:05:00 CST
 更新内容: 生产服务新增 /api/compute-data 外部算力独立接口，供全量数据库接口失败时单独加载 token 用量。
*/
/*
 更新时间: 2026-07-07 14:30:00 CST
 更新内容: 生产服务新增 POST /api/maintenance/save 数据维护页内编辑保存接口，按页执行部分列 upsert 写库。
*/
/*
 更新时间: 2026-07-07 11:00:00 CST
 更新内容: 生产服务新增 GET /api/maintenance/data 数据维护读接口，返回四个维护页的真实 MySQL 快照。
*/
/*
 更新时间: 2026-07-07 10:00:00 CST
 更新内容: 生产服务新增 POST /api/maintenance/import 数据维护 Excel 导入空跑校验接口。
*/
/*
 更新时间: 2026-07-06 18:37:58 CST
 更新内容: 生产服务新增 /api/dashboard-data 真实 MySQL 数据接口，供前端替换 mock 数据。
*/
/*
 更新时间: 2026-07-01 11:19:49 CST
 更新内容: 生产服务入口新增 /api/ai/hover-cue 千问悬浮气泡接口，并保留静态 dist 与 AI 分析接口。
*/
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { handleAiAnalyzeRequest } from './server/dashscope.js';
import { handleAiHoverCueRequest } from './server/hoverCue.js';
import { handleComputeDataRequest, handleComputeCustomersRequest } from './server/computeApi.js';
import { handleDashboardDataRequest } from './server/dashboardData.js';
import { handleMaintenanceImportRequest } from './server/maintenanceImport.js';
import { handleMaintenanceDataRequest } from './server/maintenanceData.js';
import { handleMaintenanceSaveRequest } from './server/maintenanceSave.js';
import { handleAuthLoginRequest, handleAuthLogoutRequest, handleAuthMeRequest, requireMaintenanceAccess } from './server/auth.js';
import { loadLocalEnv } from './server/env.js';
import { verifyDatabaseSchema } from './server/schemaVersion.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.dirname(__filename);
const distRoot = path.join(projectRoot, 'dist');
const port = Number(process.env.PORT || 4173);

loadLocalEnv(projectRoot);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
};

function isInsideDist(filePath) {
  const relative = path.relative(distRoot, filePath);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function serveStatic(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const decodedPath = decodeURIComponent(url.pathname);
  const requested = decodedPath === '/' ? '/index.html' : decodedPath;
  let filePath = path.join(distRoot, requested);

  if (!isInsideDist(filePath)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distRoot, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('请先执行 npm run build 生成 dist。');
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(filePath).pipe(res);
}

function writeJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function handleHealthRequest(_req, res) {
  writeJson(res, 200, {
    status: 'ok',
    service: 'ceodashboard-cockpit',
    timestamp: new Date().toISOString(),
    aiAvailable: Boolean(process.env.DASHSCOPE_API_KEY || process.env.ALIBABA_API_KEY),
    computeConfigured: Boolean(process.env.COMPUTE_API_BASE_URL && process.env.COMPUTE_API_TOKEN),
    dbConfigured: Boolean(process.env.DB_HOST && process.env.DB_PORT && process.env.DB_USERNAME && process.env.DB_PASSWORD && process.env.DB_NAME),
    imageTag: process.env.APP_IMAGE_TAG || 'unknown',
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') {
    handleHealthRequest(req, res);
    return;
  }

  if (url.pathname === '/api/ai/analyze') {
    handleAiAnalyzeRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end(`AI 分析接口异常：${err.message}`);
    });
    return;
  }

  if (url.pathname === '/api/dashboard-data') {
    handleDashboardDataRequest(req, res);
    return;
  }

  if (url.pathname === '/api/compute-data') {
    handleComputeDataRequest(req, res);
    return;
  }

  if (url.pathname === '/api/compute-customers') {
    handleComputeCustomersRequest(req, res);
    return;
  }

  if (url.pathname === '/api/maintenance/data' && req.method === 'GET') {
    requireMaintenanceAccess(handleMaintenanceDataRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `数据维护读取接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/import' && req.method === 'POST') {
    requireMaintenanceAccess(handleMaintenanceImportRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `数据维护导入接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/save' && req.method === 'POST') {
    requireMaintenanceAccess(handleMaintenanceSaveRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `数据维护保存接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/ai/hover-cue') {
    handleAiHoverCueRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `AI 悬浮气泡接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    handleAuthLoginRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `登录接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    handleAuthLogoutRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `登出接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    handleAuthMeRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `登录状态查询接口异常：${err.message}` }));
    });
    return;
  }

  serveStatic(req, res);
});

export async function startServer() {
  await verifyDatabaseSchema();
  server.listen(port, '0.0.0.0', () => {
    console.log(`CEO cockpit server listening on http://127.0.0.1:${port}`);
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  startServer().catch((err) => {
    console.error(`CEO cockpit startup failed: ${err.message}`);
    process.exitCode = 1;
  });
}
