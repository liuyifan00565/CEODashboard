import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
const menuSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');
const pageSource = readFileSync(new URL('./components/CurrentCustomersPage.jsx', import.meta.url), 'utf8');
const pageCss = readFileSync(new URL('./components/CurrentCustomersPage.css', import.meta.url), 'utf8');
const dataSource = readFileSync(new URL('./data/currentCustomers.js', import.meta.url), 'utf8');
const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('adds current customers as a separate lazy dashboard page', () => {
  assert.match(menuSource, /\{ key: 'current-customers', name: '当前客户', channelKey: 'all', icon: 'accounts' \}/);
  assert.match(appSource, /const loadCurrentCustomersPageChunk = \(\) => import\('\.\/components\/CurrentCustomersPage'\);/);
  assert.match(appSource, /const CurrentCustomersPage = lazy\(loadCurrentCustomersPageChunk\);/);
  assert.match(appSource, /const isCurrentCustomersPage = activeMenu === 'current-customers';/);
  assert.match(appSource, /isCurrentCustomersPage \? \(\s*<CurrentCustomersPage \/>/);
});

test('keeps the external token on the server and loads through the authenticated local route', () => {
  assert.match(dataSource, /fetchImpl\(`\/api\/current-customers\?\$\{params\}`/);
  assert.doesNotMatch(pageSource, /COMPUTE_API_TOKEN|CURRENT_CUSTOMER_LIST_PATH|x-token|sessionStorage/);
  assert.doesNotMatch(dataSource, /COMPUTE_API_TOKEN|x-token|sessionStorage|localStorage/);
  // 页面允许用 localStorage 记住「显示哪些列」，但只能存这一个 key——
  // 客户数据和上游凭证都不得落到浏览器存储里。
  const storageKeys = [...pageSource.matchAll(/localStorage,\s*([A-Z_]+)/g)].map((match) => match[1]);
  assert.ok(storageKeys.length > 0);
  assert.deepEqual([...new Set(storageKeys)], ['COLUMN_STORAGE_KEY']);
  assert.match(pageSource, /const COLUMN_STORAGE_KEY = 'ceo-cockpit\.currentCustomers\.columns\.v1';/);
  assert.match(serverSource, /requireAuth\(handleCurrentCustomersRequest\)/);
  assert.match(viteSource, /requireAuth\(handleCurrentCustomersRequest\)/);
});

test('uses existing dashboard and semantic color tokens', () => {
  assert.match(pageCss, /background:\s*var\(--dashboard-card-bg\);/);
  assert.match(pageCss, /border:\s*1px solid var\(--dashboard-card-border\);/);
  assert.match(pageCss, /backdrop-filter:\s*var\(--dashboard-card-blur\);/);
  assert.match(pageCss, /\.cc-change--up\s*\{\s*color:\s*var\(--warn\);/);
  assert.match(pageCss, /\.cc-change--down\s*\{\s*color:\s*var\(--good\);/);
  assert.doesNotMatch(pageCss, /#[0-9a-f]{3,8}/i);
});

test('gives each account version a distinct themed badge without coloring other table values', () => {
  assert.match(pageSource, /cc-level cc-level--\$\{accountLevelTone\(row\.accountLevel\)\}/);
  for (const tone of ['trial', 'enterprise', 'flagship', 'starter', 'excellent', 'genesis', 'ultra', 'custom', 'biennial']) {
    assert.match(pageCss, new RegExp(`\\.cc-level--${tone}`));
  }
  assert.doesNotMatch(pageSource, /cc-balance/);
});

test('keeps dropdowns, search input, and compact buttons aligned', () => {
  // 显示列的触发器和其它下拉共用同一条规则，保证高度、圆角、边框完全一致。
  assert.match(pageCss, /\.cc-filters select,\s*\.cc-columns > summary,\s*\.cc-search input\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;/);
  assert.match(pageCss, /\.cc-refresh,[\s\S]*?\.cc-pagination button\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;/);
});

// 选择列面板在 .cc-filters 内部，`.cc-filters label { display: grid }` 和
// `.cc-columns__panel label` 特异性相同且位置更靠后，会把复选框拉成整行、文字挤到下一行。
// 因此面板内的行必须用更具体的选择器锁住 flex 布局。
test('keeps the column picker rows on one line despite the filter-bar label rule', () => {
  assert.match(pageCss, /\.cc-columns__panel ul label\s*\{[\s\S]*?display:\s*flex;[\s\S]*?align-items:\s*center;/);
  assert.doesNotMatch(pageCss, /\.cc-columns__panel label\s*\{/);
});

test('labels KPI scope so page-only aggregates are not confused with all customers', () => {
  assert.match(pageSource, /label="符合条件客户"[\s\S]*?note="上游接口总数"/);
  assert.match(pageSource, /label="本页正常客户"[\s\S]*?note=\{`本页 \$\{state\.rows\.length\} 条`\}/);
  assert.match(pageSource, /label="本页待关注"/);
  assert.match(pageSource, /label="本页算力余额"/);
});

test('keeps the sticky name column opaque while hovered so horizontal scrolling cannot bleed through', () => {
  // 行悬浮规则（.cc-table-scroll tbody tr:hover td）比 .cc-table-scroll .cc-sticky 更具体，
  // 会把固定列的不透明底色换成半透明色，横向滚动时右侧内容从客户名下方透出。
  assert.match(
    pageCss,
    /\.cc-table-scroll tbody tr:hover \.cc-sticky\s*\{[\s\S]*?background:[\s\S]*?var\(--glass-cell-hover\)[\s\S]*?var\(--bg\);/,
  );
});
