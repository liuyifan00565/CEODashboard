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
  assert.match(menuSource, /\{ key: 'current-customers', name: '客户概览', channelKey: 'all', icon: 'accounts' \}/);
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

test('omits linked accounts and phone from the customer table', () => {
  assert.doesNotMatch(pageSource, /key: 'assignedAccounts'|row\.assignedAccounts|label: '关联账号'/);
  assert.doesNotMatch(pageSource, /key: 'phone', label: '手机号'|row\.phone/);
  // 手机号仍可作为搜索条件，底层字段和现有查询能力不因隐藏展示列而改变。
  assert.match(pageSource, /\{ value: 'phone', label: '手机号' \}/);
});

test('keeps dropdowns, search input, and compact buttons aligned', () => {
  // 显示列的触发器和其它下拉共用同一条规则，保证高度、圆角、边框完全一致。
  assert.match(pageCss, /\.cc-filters select,\s*\.cc-columns > summary,\s*\.cc-search input\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;/);
  assert.match(pageCss, /\.cc-refresh,[\s\S]*?\.cc-pagination button:not\(\.cc-page-no\)\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;/);
  // 页码按钮与跳页输入框同为 32px，和翻页按钮落在同一条基线上。
  assert.match(pageCss, /\.cc-page-no,\s*\.cc-page-gap\s*\{[\s\S]*?width:\s*40px;/);
  assert.match(pageCss, /\.cc-page-jump input\s*\{[\s\S]*?height:\s*32px;/);
});

// 选择列面板在 .cc-filters 内部，`.cc-filters label { display: grid }` 和
// `.cc-columns__panel label` 特异性相同且位置更靠后，会把复选框拉成整行、文字挤到下一行。
// 因此面板内的行必须用更具体的选择器锁住 flex 布局。
test('keeps the column picker rows on one line despite the filter-bar label rule', () => {
  assert.match(pageCss, /\.cc-columns__panel ul label\s*\{[\s\S]*?display:\s*flex;[\s\S]*?align-items:\s*center;/);
  assert.doesNotMatch(pageCss, /\.cc-columns__panel label\s*\{/);
});

// 免费版本开关排在「显示列」和「状态」之间，并且和状态筛选共用同一套按钮样式，
// 同一条筛选栏里的两排开关不该长得不一样。
test('offers a free-tier switch between the column picker and the status filter', () => {
  assert.match(pageSource, /const FREE_LEVEL_FILTERS = \[\s*\{ value: 2, label: '试用版', tone: 'trial' \},\s*\{ value: 5, label: '免费版', tone: 'free' \},/);
  assert.match(
    pageSource,
    /className="cc-filters__columns"[\s\S]*?className="cc-versions"[\s\S]*?className="cc-statuses"/,
  );
  // 默认两档都开着：只有被显式关掉的等级才进 excludedLevels。
  assert.match(pageSource, /excludedLevels: \[\],/);
  assert.match(pageSource, /const on = !filters\.excludedLevels\.includes\(option\.value\);/);
  assert.match(pageCss, /\.cc-status-filter,\s*\.cc-level-filter\s*\{/);
  assert.match(pageCss, /\.cc-status-filter--on,\s*\.cc-level-filter--on\s*\{/);
  assert.match(pageCss, /\.cc-statuses,\s*\.cc-versions\s*\{[\s\S]*?display:\s*grid;/);
  // 开关颜色跟着表格里的版本徽章走，不另起一套配色。
  assert.match(pageCss, /\.cc-level-filter--trial\s*\{\s*--tone:\s*var\(--brand-ice\);/);
  assert.match(pageCss, /\.cc-level-filter--free\s*\{\s*--tone:\s*var\(--muted\);/);
});

test('labels KPI scope so page-only aggregates are not confused with all customers', () => {
  assert.match(pageSource, /label="符合条件客户"[\s\S]*?note="上游接口总数"/);
  assert.match(pageSource, /label="本页正常客户"[\s\S]*?note=\{`本页 \$\{state\.rows\.length\} 条`\}/);
  assert.match(pageSource, /label="本页待关注"/);
  assert.match(pageSource, /label="本页积分余额"/);
});

test('keeps the sticky name column opaque while hovered so horizontal scrolling cannot bleed through', () => {
  // 行悬浮规则（.cc-table-scroll tbody tr:hover td）比 .cc-table-scroll .cc-sticky 更具体，
  // 会把固定列的不透明底色换成半透明色，横向滚动时右侧内容从客户名下方透出。
  assert.match(
    pageCss,
    /\.cc-table-scroll tbody tr:hover \.cc-sticky\s*\{[\s\S]*?background:[\s\S]*?var\(--glass-cell-hover\)[\s\S]*?var\(--bg\);/,
  );
});

// 翻页按钮位置不能随页码变化：条目数由 paginationItems 恒定为 7，
// 宽度则靠固定 width + 等宽数字锁住（1 位数和 3 位数占同样宽度）。
test('keeps pagination controls from shifting as the page number changes', () => {
  assert.match(pageCss, /\.cc-page-no,\s*\.cc-page-gap\s*\{[\s\S]*?width:\s*40px;[\s\S]*?font-variant-numeric:\s*tabular-nums;/);
  assert.match(pageCss, /\.cc-page-step\s*\{[\s\S]*?width:\s*32px;/);
  // 换行会把整行高度撑开，同样造成位移。
  assert.match(pageCss, /\.cc-pagination__controls\s*\{[\s\S]*?flex-wrap:\s*nowrap;/);
});

// 符号本身没有语义，必须留 aria-label / title，否则读屏和悬浮提示都读不出来。
test('uses symbol pager buttons that still expose their meaning', () => {
  for (const [symbol, label] of [['«', '首页'], ['‹', '上一页'], ['›', '下一页'], ['»', '末页']]) {
    assert.ok(pageSource.includes(`aria-label="${label}" title="${label}"`), `${label} 应保留无障碍标签`);
    assert.ok(pageSource.includes(`>${symbol}<`), `${label} 应渲染为符号 ${symbol}`);
  }
  assert.doesNotMatch(pageSource, />首页</);
  assert.doesNotMatch(pageSource, />上一页</);
});

// 本地分页查询通常几十毫秒，立刻渲染加载提示只会闪一下；
// 而且它原本在文档流里，出现/消失还会把表格推上推下。
test('debounces the loading hint and keeps it out of the layout flow', () => {
  assert.match(pageSource, /const LOADING_HINT_DELAY_MS = \d+;/);
  // 渲染条件必须是延迟后的 showLoading，而不是直接看 status
  assert.match(pageSource, /\{showLoading && <div className="cc-loading">/);
  assert.doesNotMatch(pageSource, /\{state\.status === 'loading' && <div className="cc-loading">/);
  // 计时器要在状态变化时清掉，否则请求早已返回还会把提示点亮
  assert.match(pageSource, /setTimeout\(\(\) => setShowLoading\(true\), LOADING_HINT_DELAY_MS\)/);
  assert.match(pageSource, /return \(\) => clearTimeout\(timer\);/);
  // 绝对定位：提示出现不再挤动表格
  assert.match(pageCss, /\.cc-loading\s*\{[\s\S]*?position:\s*absolute;/);
});
