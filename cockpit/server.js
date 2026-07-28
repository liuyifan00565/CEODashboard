import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { handleAiAnalyzeRequest } from './server/dashscope.js';
import { handleAiHoverCueRequest } from './server/hoverCue.js';
import { handleComputeDataRequest, handleComputeCustomersRequest } from './server/computeDb.js';
import { handleDashboardDataRequest } from './server/dashboardData.js';
import { handleMaintenanceImportRequest } from './server/maintenanceImport.js';
import { handleMaintenanceDataRequest } from './server/maintenanceData.js';
import { handleMaintenanceSaveRequest } from './server/maintenanceSave.js';
import {
  handlePendingRevenueAssignRequest,
  handlePendingRevenueListRequest,
} from './server/revenueAttribution.js';
import {
  handleAuthChangePasswordRequest,
  handleAuthLoginRequest,
  handleAuthLogoutRequest,
  handleAuthMeRequest,
  requireAccountManagement,
  requireAuth,
  requireBulkImportAccess,
  requireClearDataAccess,
  requireMaintenanceAccess,
  requireMaintenanceWriteAccess,
  requireStrictSuperAdminMaintenanceWriteAccess,
  requireSuperAdminMaintenanceWriteAccess,
  requireSuperAdminRole,
  requireWriteBusinessData,
} from './server/auth.js';
import {
  handleTotpDeviceAddRequest,
  handleTotpDeviceConfirmRequest,
  handleTotpDeviceRemoveRequest,
  handleTotpDevicesRequest,
  handleTotpToggleRequest,
} from './server/totpAuth.js';
import {
  handleAdminAccountsRequest,
  handleAdminAccountDeleteRequest,
  handleAdminAccountResetPasswordRequest,
  handleAdminAccountUpdateRequest,
} from './server/adminAccounts.js';
import {
  handleAdminDataClearAllPreviewRequest,
  handleAdminDataClearAllRequest,
  handleAdminDataClearPreviewRequest,
  handleAdminDataClearRequest,
  handleAdminDataImportRequest,
  handleAdminDataTemplateRequest,
} from './server/adminData.js';
import {
  handleAdminDataRollbackExecuteRequest,
  handleAdminDataRollbackPreviewRequest,
  handleAdminDataRollbackStatusRequest,
} from './server/adminDataRollback.js';
import { handlePresaleTrialDataRequest, handlePresaleTrialExtensionRequest } from './server/presaleTrialApi.js';
import { handleCustomerManagementRequest } from './server/customerManagement.js';
import { handleCurrentCustomersRefreshRequest, handleCurrentCustomersRequest } from './server/platformAccountDb.js';
import { handleCustomerWorkbookImportRequest } from './server/customerWorkbookImport.js';
import {
  handleDailyDataCorrectionRequest,
  startDailyDataCorrectionCleanupScheduler,
} from './server/dailyDataCorrection.js';
import { loadLocalEnv } from './server/env.js';
import { handleHealthRequest } from './server/health.js';
import { verifyDatabaseSchema } from './server/schemaVersion.js';
import { handleComputeSyncRequest, startComputeSyncScheduler } from './server/computeSyncScheduler.js';
import {
  handleCurrentCustomerSyncRequest,
} from './server/currentCustomerSyncScheduler.js';
import { handleCrmSyncStartRequest, handleCrmSyncStatusRequest } from './server/crmSyncApi.js';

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

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') {
    void handleHealthRequest(req, res);
    return;
  }

  if (url.pathname === '/api/ai/analyze') {
    requireAuth(handleAiAnalyzeRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end(`AI 分析接口异常：${err.message}`);
    });
    return;
  }

  if (url.pathname === '/api/dashboard-data') {
    requireAuth(handleDashboardDataRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `经营数据接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/presale-trials' && req.method === 'GET') {
    requireAuth(handlePresaleTrialDataRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `售前试用数据接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/presale-trial-extensions' && req.method === 'POST') {
    requireWriteBusinessData(handlePresaleTrialExtensionRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `试用延期接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/customer-management' && req.method === 'GET') {
    requireAuth(handleCustomerManagementRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `全量用户数据接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/current-customers' && req.method === 'GET') {
    requireAuth(handleCurrentCustomersRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `当前客户接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/current-customers/refresh' && req.method === 'POST') {
    requireAuth(handleCurrentCustomersRefreshRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `新客户刷新接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/compute-data') {
    requireAuth(handleComputeDataRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `算力数据接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/compute-customers') {
    requireAuth(handleComputeCustomersRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `算力客户接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/compute-sync' && req.method === 'POST') {
    requireWriteBusinessData(handleComputeSyncRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `算力手动同步接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/current-customer-sync' && req.method === 'POST') {
    requireWriteBusinessData(handleCurrentCustomerSyncRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `当前客户手动同步接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/crm-sync/status' && req.method === 'GET') {
    requireStrictSuperAdminMaintenanceWriteAccess(handleCrmSyncStatusRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `CRM sync status request failed: ${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/crm-sync' && req.method === 'POST') {
    requireStrictSuperAdminMaintenanceWriteAccess(handleCrmSyncStartRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `CRM sync request failed: ${err.message}` }));
    });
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
    requireMaintenanceWriteAccess(handleMaintenanceImportRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `数据维护导入接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/save' && req.method === 'POST') {
    requireMaintenanceWriteAccess(handleMaintenanceSaveRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `数据维护保存接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/pending-revenue' && req.method === 'GET') {
    requireMaintenanceAccess(handlePendingRevenueListRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `待归属明细接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/pending-revenue/assign' && req.method === 'POST') {
    requireMaintenanceWriteAccess(handlePendingRevenueAssignRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `待归属标注接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/ai/hover-cue') {
    requireAuth(handleAiHoverCueRequest)(req, res).catch((err) => {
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

  if (url.pathname === '/api/auth/change-password' && req.method === 'POST') {
    handleAuthChangePasswordRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `修改密码接口异常：${err.message}` }));
    });
    return;
  }

  {
    const totpRoutes = [
      ['/api/auth/totp/devices', 'GET', handleTotpDevicesRequest, '两步验证设备列表'],
      ['/api/auth/totp/devices', 'POST', handleTotpDeviceAddRequest, '两步验证添加设备'],
      ['/api/auth/totp/confirm-device', 'POST', handleTotpDeviceConfirmRequest, '两步验证确认设备'],
      ['/api/auth/totp/remove-device', 'POST', handleTotpDeviceRemoveRequest, '两步验证删除设备'],
      ['/api/auth/totp/toggle', 'POST', handleTotpToggleRequest, '两步验证开关'],
    ];
    const totpRoute = totpRoutes.find(([path, method]) => url.pathname === path && req.method === method);
    if (totpRoute) {
      const [, , handler, label] = totpRoute;
      requireSuperAdminRole(handler)(req, res).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        }
        res.end(JSON.stringify({ error: `${label}接口异常：${err.message}` }));
      });
      return;
    }
  }

  if (url.pathname === '/api/admin/accounts' && (req.method === 'GET' || req.method === 'POST')) {
    requireAccountManagement(handleAdminAccountsRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `账户管理接口异常：${err.message}` }));
    });
    return;
  }

  if (/^\/api\/admin\/accounts\/\d+$/.test(url.pathname) && req.method === 'PATCH') {
    requireAccountManagement(handleAdminAccountUpdateRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `账户更新接口异常：${err.message}` }));
    });
    return;
  }

  if (/^\/api\/admin\/accounts\/\d+$/.test(url.pathname) && req.method === 'DELETE') {
    requireAccountManagement(handleAdminAccountDeleteRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `账户删除接口异常：${err.message}` }));
    });
    return;
  }

  if (/^\/api\/admin\/accounts\/\d+\/reset-password$/.test(url.pathname) && req.method === 'POST') {
    requireAccountManagement(handleAdminAccountResetPasswordRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `密码重置接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/template' && req.method === 'GET') {
    requireBulkImportAccess(handleAdminDataTemplateRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `完整模板接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/import' && req.method === 'POST') {
    requireBulkImportAccess(handleAdminDataImportRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `完整导入接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/customer-workbook/import' && req.method === 'POST') {
    requireMaintenanceWriteAccess(handleCustomerWorkbookImportRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `客户工作簿导入接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/clear/preview' && req.method === 'POST') {
    requireClearDataAccess(handleAdminDataClearPreviewRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `业务数据清除预览接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/clear' && req.method === 'POST') {
    requireClearDataAccess(handleAdminDataClearRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `业务数据清空接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/clear-all/preview' && req.method === 'GET') {
    requireClearDataAccess(handleAdminDataClearAllPreviewRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `全部业务数据清空影响预览接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/clear-all' && req.method === 'POST') {
    requireClearDataAccess(handleAdminDataClearAllRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `全部业务数据清空接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/rollback/status' && req.method === 'GET') {
    requireClearDataAccess(handleAdminDataRollbackStatusRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `业务数据回退状态接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/rollback/preview' && req.method === 'POST') {
    requireClearDataAccess(handleAdminDataRollbackPreviewRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `业务数据回退预览接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/admin/data/rollback/execute' && req.method === 'POST') {
    requireClearDataAccess(handleAdminDataRollbackExecuteRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `业务数据回退执行接口异常：${err.message}` }));
    });
    return;
  }

  if (url.pathname === '/api/maintenance/daily-data'
    || url.pathname.startsWith('/api/maintenance/daily-data/')) {
    requireSuperAdminMaintenanceWriteAccess(handleDailyDataCorrectionRequest)(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: `日数据修正接口异常：${err.message}` }));
    });
    return;
  }

  serveStatic(req, res);
});

export async function startServer() {
  await verifyDatabaseSchema();
  server.listen(port, '0.0.0.0', () => {
    console.log(`CEO cockpit server listening on http://127.0.0.1:${port}`);
    // 生产容器内置算力同步定时器：每天北京时间 00:10 自动落库，部署后无需宿主机 crontab。
    startComputeSyncScheduler();
    // 当前客户快照定时器：每天北京时间 06:00 全量落一份账号版本，供成交版本占比比对使用。
    // 日数据行级前后值每日清理；定时器不阻止进程退出，也不会创建业务快照。
    startDailyDataCorrectionCleanupScheduler();
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  startServer().catch((err) => {
    console.error(`CEO cockpit startup failed: ${err.message}`);
    process.exitCode = 1;
  });
}
