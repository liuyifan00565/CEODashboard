// 更新时间: 2026-07-20 17:03:00 CST
// 更新内容: 锁定前端默认最新经营月、截止日期展示，以及积分独立同步的副作用边界。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteConfigSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
const computePageSource = readFileSync(new URL('./components/ComputeUsagePage.jsx', import.meta.url), 'utf8');

test('loads mysql dashboard data before rendering dashboard content', () => {
  assert.match(appSource, /import \{ loadComputeCustomerPage, loadComputeData, loadDashboardData \} from '\.\/data\/liveData';/);
  assert.match(appSource, /useEffect\(\(\) => \{[\s\S]*?loadDashboardData\(\{[\s\S]*?signal: controller\.signal,[\s\S]*?applySnapshot: false,[\s\S]*?\}\)[\s\S]*?applyBusinessDashboardSnapshot\(payload\)[\s\S]*?setDashboardDataState\(\{ status: 'ready', error: '' \}\)/);
  assert.match(appSource, /dashboardDataState\.status === 'loading'/);
  assert.match(appSource, /dashboardDataState\.status === 'error'/);
  assert.match(appSource, /isDashboardDataReady/);
  assert.match(appSource, /className="dash-data-state"/);
});

test('shows a safe retryable warning when refreshing a ready dashboard snapshot fails', () => {
  assert.match(appSource, /import \{ getDashboardRefreshNotice \} from '\.\/lib\/dashboardRefreshNotice';/);
  assert.match(appSource, /const dashboardRefreshNotice = getDashboardRefreshNotice\(dashboardDataState\);/);
  assert.match(appSource, /<div className="dash-refresh-warning" role="alert">[\s\S]*?setDashboardDataVersion\(\(version\) => version \+ 1\)[\s\S]*?<\/div>/);
  const refreshWarning = appSource.match(/<div className="dash-refresh-warning" role="alert">[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.doesNotMatch(refreshWarning, /dashboardDataState\.error/);
});

test('registers the same live dashboard data api in production and vite dev servers', () => {
  assert.match(serverSource, /handleDashboardDataRequest/);
  assert.match(serverSource, /url\.pathname === '\/api\/dashboard-data'/);
  assert.match(viteConfigSource, /handleDashboardDataRequest/);
  assert.match(viteConfigSource, /server\.middlewares\.use\('\/api\/dashboard-data'/);
});

test('registers the shared database health handler in production and vite dev servers', () => {
  assert.match(serverSource, /import \{ handleHealthRequest \} from '\.\/server\/health\.js';/);
  assert.match(serverSource, /void handleHealthRequest\(req, res\);/);
  assert.doesNotMatch(serverSource, /function handleHealthRequest\(/);
  assert.match(viteConfigSource, /import \{ handleHealthRequest \} from '\.\/server\/health\.js'/);
  assert.match(viteConfigSource, /void handleHealthRequest\(req, res, \{ imageTag: process\.env\.APP_IMAGE_TAG \|\| 'development' \}\)/);
  assert.doesNotMatch(viteConfigSource, /function handleHealthRequest\(/);
});

test('preloads compute data as soon as authentication is ready, in parallel with dashboard data', () => {
  assert.match(appSource, /const \[computeDataState, setComputeDataState\] = useState\(\{ status: 'idle', error: '' \}\);/);
  assert.match(appSource, /if \(authState\.status !== 'authenticated'\s*\|\| authState\.user\?\.mustChangePassword === true\) return undefined;/);
  assert.match(appSource, /loadComputeData\(\)[\s\S]*?setComputeDataState\(\{ status: 'ready', error: '' \}\)/);
  const computeEffect = appSource.match(/setComputeDataState\(\{ status: 'loading', error: '' \}\);[\s\S]*?loadComputeData\(\)[\s\S]*?\n  \}, \[\s*authState\.status,[\s\S]*?authState\.user\?\.mustChangePassword,\s*\]\);/)?.[0] ?? '';
  assert.ok(computeEffect);
  assert.doesNotMatch(computeEffect, /dashboardDataState/);
  assert.doesNotMatch(computeEffect, /dashboardDataVersion/);
  assert.match(appSource, /<ComputeUsagePage[\s\S]*?computeDataState=\{computeDataState\}[\s\S]*?customerSyncState=\{computeCustomerSyncState\}[\s\S]*?\/>/);
});

test('keeps the latest business month across dashboard and AI, while delivery and compute stay independent', () => {
  assert.match(appSource, /const \[analysisMeta, setAnalysisMeta\] = useState\(\{/);
  assert.match(appSource, /businessAsOfDate: ''/);
  assert.match(appSource, /loadDashboardData\(\{[\s\S]*?signal: controller\.signal,[\s\S]*?applySnapshot: false/);
  assert.match(appSource, /const controller = new AbortController\(\);[\s\S]*?signal: controller\.signal[\s\S]*?controller\.abort\(\);/);
  // 试用转化自己选月份：全局经营月份取「最近有实收的月份」，收入没导到本月就会把本页拉回上个月。
  assert.doesNotMatch(appSource, /<DeliveryPanel[\s\S]*?analysisMonthKey=/);
  assert.match(appSource, /<AIAnalysisWidget[\s\S]*?businessMonth=\{analysisMeta\.businessMonth\}/);
  assert.match(appSource, /formatBusinessAsOfDate\(analysisMeta\.businessAsOfDate\)/);
  assert.doesNotMatch(appSource, /AnalysisMonthSwitch|analysisMonthRequest|brandControl=/);
  assert.doesNotMatch(appSource, /loadComputeData\(\{[^}]*month/);
  assert.doesNotMatch(appSource, /loadComputeCustomerPage\(\{[^}]*month/);
});

test('registers compute-only data api in production and vite dev servers', () => {
  assert.match(serverSource, /handleComputeDataRequest/);
  assert.match(serverSource, /url\.pathname === '\/api\/compute-data'/);
  assert.match(viteConfigSource, /handleComputeDataRequest/);
  assert.match(viteConfigSource, /server\.middlewares\.use\('\/api\/compute-data'/);
});

test('registers paginated compute customers api in production and vite dev servers', () => {
  assert.match(serverSource, /handleComputeCustomersRequest/);
  assert.match(serverSource, /url\.pathname === '\/api\/compute-customers'/);
  assert.match(viteConfigSource, /handleComputeCustomersRequest/);
  assert.match(viteConfigSource, /server\.middlewares\.use\('\/api\/compute-customers'/);
});

test('syncs all compute customers in the background via pagination instead of waiting for the compute page', () => {
  assert.match(appSource, /const CUSTOMER_SYNC_PAGE_SIZE = 10_000;/);
  assert.match(appSource, /const \[computeCustomerSyncState, setComputeCustomerSyncState\] = useState\(\{ status: 'idle', total: 0 \}\);/);
  assert.match(appSource, /appendComputeCustomerRows,/);
  assert.match(appSource, /if \(computeDataState\.status !== 'ready' \|\| computeCustomerSyncState\.status !== 'idle'\) return undefined;/);
  assert.match(appSource, /loadComputeCustomerPage\(\{ page, pageSize: CUSTOMER_SYNC_PAGE_SIZE \}\)/);
  assert.match(appSource, /customerSyncState=\{computeCustomerSyncState\}/);
  assert.doesNotMatch(computePageSource, /import \{[\s\S]*?loadComputeCustomerPage[\s\S]*?\} from/);
});

test('gates compute page content on real compute data while loading', () => {
  assert.match(computePageSource, /if \(computeDataState\.status === 'idle' \|\| computeDataState\.status === 'loading'\) \{/);
  assert.match(computePageSource, /className="cpu-skeleton-grid"/);
  assert.match(computePageSource, /className="cpu-sync cpu-sync--loading"/);
  assert.match(computePageSource, /正在加载积分用量数据/);
  assert.doesNotMatch(computePageSource, /正在同步 token 用量数据/);
});

test('shows the compute api error instead of rendering bundled example metrics', () => {
  assert.match(computePageSource, /if \(computeDataState\.status === 'error'\) \{/);
  assert.match(computePageSource, /className="cpu-sync cpu-sync--error" role="alert"/);
  assert.match(computePageSource, /\{computeDataState\.error \|\| '请稍后重试，或联系管理员检查积分同步任务。'\}/);
});
