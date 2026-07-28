import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

import { handleAiAnalyzeRequest } from './server/dashscope.js'
import { handleAiHoverCueRequest } from './server/hoverCue.js'
import { handleComputeDataRequest, handleComputeCustomersRequest } from './server/computeDb.js'
import { handleComputeSyncRequest } from './server/computeSyncScheduler.js'
import { handleCurrentCustomerSyncRequest } from './server/currentCustomerSyncScheduler.js'
import { handleCrmSyncStartRequest, handleCrmSyncStatusRequest } from './server/crmSyncApi.js'
import { handleDashboardDataRequest } from './server/dashboardData.js'
import { handleMaintenanceImportRequest } from './server/maintenanceImport.js'
import { handleMaintenanceDataRequest } from './server/maintenanceData.js'
import { handleMaintenanceSaveRequest } from './server/maintenanceSave.js'
import {
  handlePendingRevenueAssignRequest,
  handlePendingRevenueListRequest,
} from './server/revenueAttribution.js'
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
} from './server/auth.js'
import {
  handleTotpDeviceAddRequest,
  handleTotpDeviceConfirmRequest,
  handleTotpDeviceRemoveRequest,
  handleTotpDevicesRequest,
  handleTotpToggleRequest,
} from './server/totpAuth.js'
import {
  handleAdminAccountsRequest,
  handleAdminAccountDeleteRequest,
  handleAdminAccountResetPasswordRequest,
  handleAdminAccountUpdateRequest,
} from './server/adminAccounts.js'
import {
  handleAdminDataClearAllPreviewRequest,
  handleAdminDataClearAllRequest,
  handleAdminDataClearPreviewRequest,
  handleAdminDataClearRequest,
  handleAdminDataImportRequest,
  handleAdminDataTemplateRequest,
} from './server/adminData.js'
import {
  handleAdminDataRollbackExecuteRequest,
  handleAdminDataRollbackPreviewRequest,
  handleAdminDataRollbackStatusRequest,
} from './server/adminDataRollback.js'
import { handlePresaleTrialDataRequest, handlePresaleTrialExtensionRequest } from './server/presaleTrialApi.js'
import { handleCustomerManagementRequest } from './server/customerManagement.js'
import { handleCurrentCustomersRefreshRequest, handleCurrentCustomersRequest } from './server/platformAccountDb.js'
import { handleCustomerWorkbookImportRequest } from './server/customerWorkbookImport.js'
import {
  handleDailyDataCorrectionRequest,
  startDailyDataCorrectionCleanupScheduler,
  stopDailyDataCorrectionCleanupScheduler,
} from './server/dailyDataCorrection.js'
import { loadLocalEnv } from './server/env.js'
import { handleHealthRequest } from './server/health.js'
import { verifyDatabaseSchema } from './server/schemaVersion.js'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
loadLocalEnv(projectRoot)

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    watch: {
      // Windows + Docker Desktop bind mount 下 inotify 不传播，改用轮询保证 HMR 触发
      usePolling: true,
      interval: 500,
    },
  },
  plugins: [
    react(),
    {
      name: 'ceo-ai-analysis-api',
      async configureServer(server) {
        await verifyDatabaseSchema()
        startDailyDataCorrectionCleanupScheduler()
        server.httpServer?.once('close', stopDailyDataCorrectionCleanupScheduler)
        server.middlewares.use('/api/health', (req, res) => {
          void handleHealthRequest(req, res, { imageTag: process.env.APP_IMAGE_TAG || 'development' })
        })
        server.middlewares.use('/api/ai/analyze', (req, res) => {
          requireAuth(handleAiAnalyzeRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
            }
            res.end(`AI 分析接口异常：${err.message}`)
          })
        })
        server.middlewares.use('/api/ai/hover-cue', (req, res) => {
          requireAuth(handleAiHoverCueRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `AI 悬浮气泡接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/dashboard-data', (req, res) => {
          requireAuth(handleDashboardDataRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `经营数据接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/presale-trials', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireAuth(handlePresaleTrialDataRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `售前试用数据接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/presale-trial-extensions', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireWriteBusinessData(handlePresaleTrialExtensionRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `试用延期接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/customer-management', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireAuth(handleCustomerManagementRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `全量用户数据接口异常：${err.message}` }))
          })
        })
        // 必须排在 /api/current-customers 之前：connect 按前缀顺序匹配，
        // 否则刷新请求会先落进上面那条只收 GET 的路由并被 405 挡掉。
        server.middlewares.use('/api/current-customers/refresh', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireAuth(handleCurrentCustomersRefreshRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `新客户刷新接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/current-customers', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireAuth(handleCurrentCustomersRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `当前客户接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/compute-data', (req, res) => {
          requireAuth(handleComputeDataRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `算力数据接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/compute-customers', (req, res) => {
          requireAuth(handleComputeCustomersRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `算力客户接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/compute-sync', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireWriteBusinessData(handleComputeSyncRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `算力手动同步接口异常：${err.message}` }))
          })
        })
        // 定时器与算力同步一致：开发环境（vite）不启动，只保留手动入口，避免本地反复打上游接口。
        server.middlewares.use('/api/current-customer-sync', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireWriteBusinessData(handleCurrentCustomerSyncRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `当前客户手动同步接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/crm-sync/status', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireStrictSuperAdminMaintenanceWriteAccess(handleCrmSyncStatusRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `CRM sync status request failed: ${err.message}` }))
          })
        })
        server.middlewares.use('/api/crm-sync', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireStrictSuperAdminMaintenanceWriteAccess(handleCrmSyncStartRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `CRM sync request failed: ${err.message}` }))
          })
        })
        server.middlewares.use('/api/maintenance/data', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireMaintenanceAccess(handleMaintenanceDataRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `数据维护读取接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/maintenance/import', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireMaintenanceWriteAccess(handleMaintenanceImportRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `数据维护导入接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/maintenance/save', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireMaintenanceWriteAccess(handleMaintenanceSaveRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `数据维护保存接口异常：${err.message}` }))
          })
        })
        // 注意：/assign 更具体，必须先于列表路由注册（connect 按前缀匹配）。
        server.middlewares.use('/api/maintenance/pending-revenue/assign', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireMaintenanceWriteAccess(handlePendingRevenueAssignRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `待归属标注接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/maintenance/pending-revenue', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          requireMaintenanceAccess(handlePendingRevenueListRequest)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `待归属明细接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/auth/login', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          handleAuthLoginRequest(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `登录接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/auth/logout', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          handleAuthLogoutRequest(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `登出接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/auth/me', (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          handleAuthMeRequest(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `登录状态查询接口异常：${err.message}` }))
          })
        })
        server.middlewares.use('/api/auth/change-password', (req, res) => {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'Method Not Allowed' }))
            return
          }
          handleAuthChangePasswordRequest(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `修改密码接口异常：${err.message}` }))
          })
        })
        for (const [path, method, handler, label] of [
          ['/api/auth/totp/devices', 'GET', handleTotpDevicesRequest, '两步验证设备列表'],
          ['/api/auth/totp/devices', 'POST', handleTotpDeviceAddRequest, '两步验证添加设备'],
          ['/api/auth/totp/confirm-device', 'POST', handleTotpDeviceConfirmRequest, '两步验证确认设备'],
          ['/api/auth/totp/remove-device', 'POST', handleTotpDeviceRemoveRequest, '两步验证删除设备'],
          ['/api/auth/totp/toggle', 'POST', handleTotpToggleRequest, '两步验证开关'],
        ]) {
          server.middlewares.use(path, (req, res, next) => {
            if (req.method !== method) {
              next()
              return
            }
            requireSuperAdminRole(handler)(req, res).catch((err) => {
              if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
              }
              res.end(JSON.stringify({ error: `${label}接口异常：${err.message}` }))
            })
          })
        }
        server.middlewares.use((req, res, next) => {
          const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname
          let handler = null
          let guard = null
          let label = ''

          if (pathname === '/api/admin/accounts' && (req.method === 'GET' || req.method === 'POST')) {
            handler = handleAdminAccountsRequest
            guard = requireAccountManagement
            label = '账户管理接口异常'
          } else if (/^\/api\/admin\/accounts\/\d+$/.test(pathname) && req.method === 'PATCH') {
            handler = handleAdminAccountUpdateRequest
            guard = requireAccountManagement
            label = '账户更新接口异常'
          } else if (/^\/api\/admin\/accounts\/\d+$/.test(pathname) && req.method === 'DELETE') {
            handler = handleAdminAccountDeleteRequest
            guard = requireAccountManagement
            label = '账户删除接口异常'
          } else if (/^\/api\/admin\/accounts\/\d+\/reset-password$/.test(pathname) && req.method === 'POST') {
            handler = handleAdminAccountResetPasswordRequest
            guard = requireAccountManagement
            label = '密码重置接口异常'
          } else if (pathname === '/api/admin/data/template' && req.method === 'GET') {
            handler = handleAdminDataTemplateRequest
            guard = requireBulkImportAccess
            label = '完整模板接口异常'
          } else if (pathname === '/api/admin/data/import' && req.method === 'POST') {
            handler = handleAdminDataImportRequest
            guard = requireBulkImportAccess
            label = '完整导入接口异常'
          } else if (pathname === '/api/admin/customer-workbook/import' && req.method === 'POST') {
            handler = handleCustomerWorkbookImportRequest
            guard = requireMaintenanceWriteAccess
            label = '客户工作簿导入接口异常'
          } else if (pathname === '/api/admin/data/clear/preview' && req.method === 'POST') {
            handler = handleAdminDataClearPreviewRequest
            guard = requireClearDataAccess
            label = '业务数据清除预览接口异常'
          } else if (pathname === '/api/admin/data/clear' && req.method === 'POST') {
            handler = handleAdminDataClearRequest
            guard = requireClearDataAccess
            label = '业务数据清空接口异常'
          } else if (pathname === '/api/admin/data/clear-all/preview' && req.method === 'GET') {
            handler = handleAdminDataClearAllPreviewRequest
            guard = requireClearDataAccess
            label = '全部业务数据清空影响预览接口异常'
          } else if (pathname === '/api/admin/data/clear-all' && req.method === 'POST') {
            handler = handleAdminDataClearAllRequest
            guard = requireClearDataAccess
            label = '全部业务数据清空接口异常'
          } else if (pathname === '/api/admin/data/rollback/status' && req.method === 'GET') {
            handler = handleAdminDataRollbackStatusRequest
            guard = requireClearDataAccess
            label = '业务数据回退状态接口异常'
          } else if (pathname === '/api/admin/data/rollback/preview' && req.method === 'POST') {
            handler = handleAdminDataRollbackPreviewRequest
            guard = requireClearDataAccess
            label = '业务数据回退预览接口异常'
          } else if (pathname === '/api/admin/data/rollback/execute' && req.method === 'POST') {
            handler = handleAdminDataRollbackExecuteRequest
            guard = requireClearDataAccess
            label = '业务数据回退执行接口异常'
          } else if (pathname === '/api/maintenance/daily-data'
            || pathname.startsWith('/api/maintenance/daily-data/')) {
            handler = handleDailyDataCorrectionRequest
            guard = requireSuperAdminMaintenanceWriteAccess
            label = '日数据修正接口异常'
          }

          if (!handler) {
            next()
            return
          }

          guard(handler)(req, res).catch((err) => {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            }
            res.end(JSON.stringify({ error: `${label}：${err.message}` }))
          })
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
