# 驾驶舱数据可信度与运行可靠性修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复已确认的七项行为 Bug：KPI 日期伪缩放、版本环比恒零、刷新失败无提示、健康检查不连库、算力调度漏跑、审计失败静默和中文页面元信息错误。

**Architecture:** 保持现有 MySQL 单连接、双服务入口（生产 Node + Vite）和数据库表结构不变。每项修复都先补行为测试，再做最小生产改动，并单独提交；共享逻辑只在确实需要保证双入口一致时抽取（健康检查）。

**Tech Stack:** Node.js ESM、React 19、Vite 8、mysql2/promise、Node `node:test`、oxlint。

## Global Constraints

- 仓库根目录：`C:\Users\10185\.codex\visualizations\2026\07\23\019f8cb9-35ba-75c1-bfff-f84a31720c74\dashboard-trust-bugs`
- 本计划中的 Node/npm 命令从 `cockpit` 子目录运行；Git 与文档命令从仓库根目录运行。
- 分支：`codex/fix-dashboard-trust-bugs`；不修改 `main`，不触碰基础目录中的未跟踪数据库包。
- 严格按 Red → Green → Refactor 执行；每次 Red 必须确认失败原因就是待修缺陷。
- 不实现 `withRoute`、通用请求日志、未匹配 API 404、连接池、查询缓存、读权限分层或月份选择器。
- 不新增数据库迁移，不修改真实业务数据。
- 每个任务完成后只暂存该任务列出的文件，并创建一个聚焦提交。

---

### Task 1: 删除 KPI 日期范围伪缩放

**Interfaces**

- Consumes: `getFilteredKpiCards({ dim, dateRange, channel })`、已加载到 `mock.js` 的数据库快照。
- Produces: 相同维度和渠道下，完整月与 D-1 月内范围得到相同事实、目标、成本和续费；日期参数继续兼容调用方。

**Files:**

- Modify: `cockpit/src/lib/filterKpiCards.test.js`
- Modify: `cockpit/src/lib/filterKpiCards.js`

- [ ] **Step 1: 用不变量测试替换错误的“日期变化必须改金额”断言**

把 `changes KPI card values when the calendar range changes` 替换为：

```js
test('keeps snapshot facts and targets unchanged for an in-month D-1 range', () => {
  const fullMonth = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const monthToDate = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-22'] });

  for (const key of ['month', 'year', 'cost', 'renewal']) {
    assert.deepEqual(byKey(monthToDate, key), byKey(fullMonth, key));
  }
});
```

- [ ] **Step 2: 运行单测并确认 Red**

Run: `node --test src/lib/filterKpiCards.test.js`

Expected: 新测试在 `month.value`（当前约为 447，而完整月为 486）等字段处失败。

- [ ] **Step 3: 删除日期因子及其派生缩放**

在 `getFilteredKpiCards` 中保留参数兼容，但用下面这段声明替换从 `const dimConfig` 到 `const cost` 的日期因子声明：

```js
void dateRange;
const dimConfig = getDimConfig();
const safeDim = DIM_KEYS.has(dim) ? dim : 'month';
const channelContext = getChannelContext(channel);
const config = getScopedDimConfig(safeDim, channelContext, dimConfig);

const recovered = round0(config.recovered);
const target = round0(config.target);
const previous = round0(config.previous);
const cumulativeRecovered = safeDim === 'month'
  ? round0(KPI.yearRecovered * channelContext.recoveredRatio)
  : round0(config.recovered);
const cumulativeTarget = safeDim === 'month'
  ? round0(KPI.yearTarget * channelContext.targetRatio)
  : round0(config.target);
const cumulativePrevious = safeDim === 'month'
  ? round0(KPI.lastYearSameRecovered * channelContext.recoveredRatio)
  : round0(config.previous);
const cost = round0(config.cost);
```

把 `createRenewalCard` 改为直接使用真实 overview，不再接收 `factor`：

```js
function createRenewalCard(baseCard, dim, channelKey) {
  const dimConfig = getDimConfig();
  const config = dimConfig[dim] ?? dimConfig.month;
  const overview = getRenewalModalData('all', config.renewalPeriod, channelKey).overview;

  return {
    ...baseCard,
    title: dim === 'month' ? baseCard.title : `${config.label}续费率`,
    value: overview.rate,
    sub: `到期 ${overview.due} 单 · 已续 ${overview.renewed} 单 · 续费 ${overview.revenue} 万`,
    progress: overview.rate,
    delta: round1(overview.rate - overview.prevRate),
    channelKey,
  };
}
```

删除仅服务日期伪缩放的 `DAY_MS`、`parseDateKey`、`isFullMonthRange`、`getDateRangeFactor` 和未再使用的 `round2`/`clamp`；保留 `scaled`，因为渠道与年/日维度仍使用它。调用处改为 `createRenewalCard(renewalCard, safeDim, channelContext.channelKey)`。

- [ ] **Step 4: 验证 Green 与维度/渠道回归**

Run: `node --test src/lib/filterKpiCards.test.js src/data/channelViews.test.js`

Expected: 全部通过。

- [ ] **Step 5: 提交**

```powershell
git add cockpit/src/lib/filterKpiCards.js cockpit/src/lib/filterKpiCards.test.js
git commit -m "fix: keep KPI snapshots invariant across date ranges"
```

---

### Task 2: 计算订单权威分支的真实版本环比

**Interfaces**

- Consumes: `fact_revenue_order` 当前业务月（截止 D-1）与上一自然月、现有 `normalizeVersion`。
- Produces: 渠道 × 主版本的当前套数/回款、`previousRecovered` 和真实 `mom`；无上期或上期为零时 `mom: null`，前端显示 `—`。

**Files:**

- Modify: `cockpit/server/dashboardData.test.js`
- Modify: `cockpit/server/dashboardData.js`
- Modify: `cockpit/src/data/channelViews.test.js`
- Modify: `cockpit/src/data/mock.js`
- Create: `cockpit/src/lib/format.test.js`
- Modify: `cockpit/src/lib/format.js`
- Modify: `cockpit/src/components/VersionFinancePanel.test.js`
- Modify: `cockpit/src/components/VersionFinancePanel.jsx`

- [ ] **Step 1: 新增后端行为测试和 SQL 窗口断言**

在 `dashboardData.test.js` 新增归一化后的正、负和空基线测试：

```js
test('computes order-backed version MoM after normalizing main versions', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    versionSales: [
      { comparison_period: 'current', version_key: 'july-qihang', version_name: '启航版', channel_key: 'online', units: 6, recovered_wan: 60 },
      { comparison_period: 'previous', version_key: 'june-qihang', version_name: '启航版+算力充值', channel_key: 'online', units: 4, recovered_wan: 40 },
      { comparison_period: 'current', version_key: 'july-custom', version_name: '创世版', channel_key: 'east', units: 1, recovered_wan: 20 },
      { comparison_period: 'previous', version_key: 'june-custom', version_name: '定制版', channel_key: 'east', units: 2, recovered_wan: 40 },
      { comparison_period: 'current', version_key: 'july-zhuoyue', version_name: '卓越版', channel_key: 'south', units: 1, recovered_wan: 15 },
    ],
  });

  assert.deepEqual(
    snapshot.versions.map((row) => [row.key, row.units, row.recovered, row.previousRecovered, row.mom]),
    [
      ['qihang', 6, 60, 40, 50],
      ['custom', 1, 20, 40, -50],
      ['zhuoyue', 1, 15, 0, null],
    ],
  );
});

test('keeps legacy fact_version_sales_daily mom_rate behavior', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    versionSales: [
      { version_key: 'qihang', version_name: '启航版', channel_key: 'online', units: 2, recovered_wan: 20, mom_rate: 8.2 },
    ],
  });
  assert.equal(snapshot.versions[0].mom, 8.2);
  assert.equal(Object.hasOwn(snapshot.versions[0], 'previousRecovered'), false);
});
```

同时把 `order and authoritative monthly branches bind...` 中版本查询参数期望改为：

```js
['2026-07-01', '2026-08-01', '2026-06-01', '2026-08-01']
```

- [ ] **Step 2: 新增前端空基线与跨渠道合并测试**

在 `format.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtNullableDelta } from './format.js';

test('formats missing comparison as an em dash without inventing zero growth', () => {
  assert.equal(fmtNullableDelta(null), '—');
  assert.equal(fmtNullableDelta(undefined), '—');
  assert.equal(fmtNullableDelta(0), '↑0%');
});
```

在 `channelViews.test.js` 通过导出的 `combineVersionRows` 验证跨渠道以回款基线重算：

```js
assert.deepEqual(
  combineVersionRows([
    { key: 'qihang', units: 2, recovered: 30, previousRecovered: 20 },
    { key: 'qihang', units: 3, recovered: 20, previousRecovered: 30 },
  ]).map((row) => [row.recovered, row.previousRecovered, row.mom]),
  [[50, 50, 0]],
);
assert.equal(
  combineVersionRows([{ key: 'qihang', units: 1, recovered: 10, previousRecovered: 0 }])[0].mom,
  null,
);
```

在 `VersionFinancePanel.test.js` 增加静态接线断言：表格使用 `fmtNullableDelta(row.mom)`，且空值不附加 `up/down` 类。

- [ ] **Step 3: 运行相关测试并确认 Red**

Run: `node --test server/dashboardData.test.js src/data/channelViews.test.js src/lib/format.test.js src/components/VersionFinancePanel.test.js`

Expected: 后端仍输出 0、合并函数未导出、nullable formatter 不存在，测试失败。

- [ ] **Step 4: 扩展订单查询到当前与上月并标记期间**

把订单版本 SQL 改为以连续窗口查询并按别名分组：

```sql
SELECT CASE
         WHEN o.stat_date >= ? AND o.stat_date < ? THEN 'current'
         ELSE 'previous'
       END AS comparison_period,
       v.version_key,
       COALESCE(v.version_name, o.version_name_raw, '未标记版本') AS version_name,
       COALESCE(v.standard_price_yuan, AVG(NULLIF(o.price_amount_yuan, 0)), 0) AS standard_price_yuan,
       ${STAFF_OR_FACT_CHANNEL_KEY_SQL} AS channel_key,
       COUNT(*) AS units,
       ROUND(SUM(o.net_amount_yuan) / 10000, 2) AS recovered_wan,
       0 AS current_renewal_due,
       0 AS current_renewal_paid
FROM fact_revenue_order o
LEFT JOIN dim_product_version v ON v.version_id = o.version_id
LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
LEFT JOIN dim_department d ON d.department_id = s.department_id
LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
WHERE o.stat_date >= ? AND o.stat_date < ?
GROUP BY comparison_period, v.version_key,
         COALESCE(v.version_name, o.version_name_raw, '未标记版本'),
         v.standard_price_yuan, ${STAFF_OR_FACT_CHANNEL_KEY_SQL}
ORDER BY comparison_period, recovered_wan DESC
```

绑定：

```js
[
  factWindow.monthStart,
  factWindow.monthEndExclusive,
  factWindow.previousMonthStart,
  factWindow.monthEndExclusive,
]
```

- [ ] **Step 5: 在版本归一化后计算环比，并保留 legacy 分支**

扩展 `makeVersionRows` 的聚合状态：

```js
const current = grouped.get(groupKey) ?? {
  key,
  name: normalized?.name || row.version_name,
  channelKey,
  price: normalized?.price || round0(row.standard_price_yuan),
  units: 0,
  recovered: 0,
  previousRecovered: 0,
  hasComparisonPeriods: false,
  hasCurrentPeriod: false,
  mom: 0,
  momWeight: 0,
  currentRenewalDue: 0,
  currentRenewalPaid: 0,
};

if (row.comparison_period === 'previous') {
  current.hasComparisonPeriods = true;
  current.previousRecovered += num(row.recovered_wan);
} else {
  if (row.comparison_period === 'current') {
    current.hasComparisonPeriods = true;
    current.hasCurrentPeriod = true;
  }
  const units = num(row.units);
  current.units += units;
  current.recovered += num(row.recovered_wan);
  current.currentRenewalDue += num(row.current_renewal_due);
  current.currentRenewalPaid += num(row.current_renewal_paid);
  if (!current.hasComparisonPeriods) {
    current.mom += num(row.mom_rate) * units;
    current.momWeight += units;
  }
}
```

映射前过滤订单比较中仅上月存在、当前月不存在的组；映射时：

```js
const comparisonRecovered = round2(row.recovered);
const previousRecovered = round2(row.previousRecovered);
const result = {
  key: row.key,
  name: row.name,
  channelKey: row.channelKey,
  price: round0(row.price),
  units: round0(row.units),
  recovered: round0(row.recovered),
  mom: row.hasComparisonPeriods
    ? (previousRecovered ? round1(((row.recovered - row.previousRecovered) / row.previousRecovered) * 100) : null)
    : (row.momWeight ? round1(row.mom / row.momWeight) : 0),
  currentRenewalDue: round0(row.currentRenewalDue),
  currentRenewalPaid: round0(row.currentRenewalPaid),
  currentRenewalRate: pct(row.currentRenewalPaid, row.currentRenewalDue),
};
if (row.hasComparisonPeriods) {
  result.comparisonRecovered = comparisonRecovered;
  result.previousRecovered = previousRecovered;
}
return result;
```

- [ ] **Step 6: 修复前端聚合与空值呈现**

在 `mock.js` 导出 `combineVersionRows`，若输入含 `previousRecovered` 就分别累加当前/上期回款，再重算合并环比；若没有该字段则保留现有 mock/legacy `mom`：

```js
export function combineVersionRows(rows) {
  const grouped = new Map();

  rows.forEach((row) => {
    const key = row.key;
    if (!key) return;
    const current = grouped.get(key) ?? {
      ...row,
      units: 0,
      recovered: 0,
      comparisonRecovered: 0,
      previousRecovered: 0,
      hasComparableRecovery: false,
      legacyMom: null,
      currentRenewalDue: 0,
      currentRenewalPaid: 0,
    };

    current.units += Number(row.units) || 0;
    current.recovered += Number(row.recovered) || 0;
    current.currentRenewalDue += Number(row.currentRenewalDue) || 0;
    current.currentRenewalPaid += Number(row.currentRenewalPaid) || 0;
    current.price = Number(row.price) || current.price || 0;
    if (Object.hasOwn(row, 'previousRecovered')) {
      current.hasComparableRecovery = true;
      current.comparisonRecovered += Number(row.comparisonRecovered ?? row.recovered) || 0;
      current.previousRecovered += Number(row.previousRecovered) || 0;
    } else if (row.mom != null && Number.isFinite(Number(row.mom))) {
      current.legacyMom = Number(row.mom);
    }
    grouped.set(key, current);
  });

  return [...grouped.values()].map((row) => {
    const result = {
      ...row,
      units: round0(row.units),
      recovered: round0(row.recovered),
      mom: row.hasComparableRecovery
        ? (row.previousRecovered
            ? +(((row.comparisonRecovered - row.previousRecovered) / row.previousRecovered) * 100).toFixed(1)
            : null)
        : (row.legacyMom ?? 0),
      currentRenewalDue: round0(row.currentRenewalDue),
      currentRenewalPaid: round0(row.currentRenewalPaid),
      currentRenewalRate: renewalRate(row.currentRenewalDue, row.currentRenewalPaid),
    };
    delete result.hasComparableRecovery;
    delete result.legacyMom;
    if (!row.hasComparableRecovery) {
      delete result.comparisonRecovered;
      delete result.previousRecovered;
    }
    return result;
  });
}
```

在 `format.js`：

```js
export const fmtNullableDelta = (value) => (
  value == null || !Number.isFinite(Number(value)) ? '—' : fmtDelta(value)
);
```

在版本表 JSX：

```jsx
<span className={`vf-version-table__mom${row.mom == null ? '' : Number(row.mom) >= 0 ? ' up' : ' down'}`}>
  {fmtNullableDelta(row.mom)}
</span>
```

详情弹窗继续使用 `fmtDelta`，因为它的环比来自真实序列且始终为数值。

- [ ] **Step 7: 验证 Green 并提交**

Run: `node --test server/dashboardData.test.js src/data/channelViews.test.js src/lib/format.test.js src/components/VersionFinancePanel.test.js`

Expected: 全部通过。

```powershell
git add cockpit/server/dashboardData.js cockpit/server/dashboardData.test.js cockpit/src/data/mock.js cockpit/src/data/channelViews.test.js cockpit/src/lib/format.js cockpit/src/lib/format.test.js cockpit/src/components/VersionFinancePanel.jsx cockpit/src/components/VersionFinancePanel.test.js
git commit -m "fix: calculate order-backed version MoM"
```

---

### Task 3: 刷新失败时保留快照并显示可重试警告

**Interfaces**

- Consumes: `dashboardDataState`、已有 `dashboardDataVersion` 重载触发器。
- Produces: 首次失败仍阻断；成功后失败显示固定脱敏警告和重试按钮，不清空旧快照。

**Files:**

- Create: `cockpit/src/lib/dashboardRefreshNotice.js`
- Create: `cockpit/src/lib/dashboardRefreshNotice.test.js`
- Modify: `cockpit/src/App.jsx`
- Modify: `cockpit/src/liveDashboardData.test.js`
- Modify: `cockpit/src/dashboard.css`

- [ ] **Step 1: 新增状态模型行为测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardRefreshNotice } from './dashboardRefreshNotice.js';

test('only exposes a stale-data notice when a ready snapshot refresh fails', () => {
  assert.equal(getDashboardRefreshNotice({ status: 'loading', error: '' }), null);
  assert.equal(getDashboardRefreshNotice({ status: 'error', error: 'table secret' }), null);
  assert.deepEqual(getDashboardRefreshNotice({ status: 'ready', error: 'table secret' }), {
    message: '数据刷新失败，当前仍显示上次成功数据',
    retryLabel: '重新尝试',
  });
});
```

在 `liveDashboardData.test.js` 加接线断言：App 渲染 `role="alert"` 警告、调用 `setDashboardDataVersion((version) => version + 1)`，并且警告正文不渲染 `dashboardDataState.error`。

- [ ] **Step 2: 运行并确认 Red**

Run: `node --test src/lib/dashboardRefreshNotice.test.js src/liveDashboardData.test.js`

Expected: 新模块不存在或 App 未接线。

- [ ] **Step 3: 实现纯状态模型与 App 警告**

`dashboardRefreshNotice.js`：

```js
const STALE_DATA_MESSAGE = '数据刷新失败，当前仍显示上次成功数据';

export function getDashboardRefreshNotice(state = {}) {
  if (state.status !== 'ready' || !state.error) return null;
  return { message: STALE_DATA_MESSAGE, retryLabel: '重新尝试' };
}
```

App 中计算 `const dashboardRefreshNotice = getDashboardRefreshNotice(dashboardDataState);`，在 `.dash-main` 顶部、`.dash-content` 之前渲染：

```jsx
{dashboardRefreshNotice && (
  <div className="dash-refresh-warning" role="alert">
    <span>{dashboardRefreshNotice.message}</span>
    <button type="button" onClick={() => setDashboardDataVersion((version) => version + 1)}>
      {dashboardRefreshNotice.retryLabel}
    </button>
  </div>
)}
```

CSS 只使用现有 token，并加入以下规则：

```css
.dash-refresh-warning{
  display:flex;align-items:center;justify-content:space-between;gap:16px;
  padding:12px 16px;border-radius:14px;
  color:var(--warn);
  background:var(--dashboard-card-bg);
  border:1px solid color-mix(in srgb, var(--warn) 34%, var(--dashboard-card-border));
  backdrop-filter:var(--dashboard-card-blur);
  -webkit-backdrop-filter:var(--dashboard-card-blur);
  box-shadow:var(--dashboard-card-shadow);
}
.dash-refresh-warning span{font-size:14px;line-height:1.5}
.dash-refresh-warning button{
  flex:none;padding:7px 12px;border-radius:9px;cursor:pointer;
  color:var(--txt);background:var(--glass-cell);
  border:1px solid var(--line-2);
}
.dash-refresh-warning button:hover{background:var(--glass-cell-hover)}
@media (max-width:760px){
  .dash-refresh-warning{align-items:flex-start;flex-wrap:wrap}
}
```

- [ ] **Step 4: 验证 Green 并提交**

Run: `node --test src/lib/dashboardRefreshNotice.test.js src/liveDashboardData.test.js`

Expected: 全部通过。

```powershell
git add cockpit/src/lib/dashboardRefreshNotice.js cockpit/src/lib/dashboardRefreshNotice.test.js cockpit/src/App.jsx cockpit/src/liveDashboardData.test.js cockpit/src/dashboard.css
git commit -m "fix: surface stale dashboard refresh failures"
```

---

### Task 4: 让健康检查真实探测数据库

**Interfaces**

- Consumes: `createDbConnection()`、HTTP response。
- Produces: DB 可查询时 200/`ok`/`dbReachable: true`；连接或 `SELECT 1` 失败时 503/`degraded`/`dbReachable: false`；生产与 Vite 共用同一处理器。

**Files:**

- Create: `cockpit/server/health.js`
- Create: `cockpit/server/health.test.js`
- Modify: `cockpit/server.js`
- Modify: `cockpit/vite.config.js`
- Modify: `cockpit/src/liveDashboardData.test.js`

- [ ] **Step 1: 新增可控连接和响应测试**

测试辅助 response 收集 `statusCode`、headers 和 JSON body。覆盖：成功执行精确 `SELECT 1` 且关闭连接；查询失败返回 503、仍关闭连接、body 不含模拟错误文本/DB 配置。

```js
await handleHealthRequest({}, response, {
  connectionFactory: async () => ({
    execute: async (sql) => { assert.equal(sql, 'SELECT 1'); return [[{ 1: 1 }], []]; },
    end: async () => { ended += 1; },
  }),
});
assert.equal(response.statusCode, 200);
assert.equal(response.json().dbReachable, true);
```

失败用 `throw new Error('secret-db-host fact_private')`，断言响应序列化结果不包含该文本。

- [ ] **Step 2: 运行并确认 Red**

Run: `node --test server/health.test.js src/liveDashboardData.test.js`

Expected: 共享处理器不存在，双入口仍各自只判断环境变量。

- [ ] **Step 3: 实现共享异步处理器**

`server/health.js`：

```js
import { createDbConnection } from './db.js';

export async function probeDatabase(connectionFactory = createDbConnection) {
  let connection;
  try {
    connection = await connectionFactory();
    await connection.execute('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    if (connection) {
      try { await connection.end(); } catch { /* health result is already determined */ }
    }
  }
}

export async function handleHealthRequest(_req, res, {
  connectionFactory = createDbConnection,
  imageTag = process.env.APP_IMAGE_TAG || 'unknown',
} = {}) {
  const dbReachable = await probeDatabase(connectionFactory);
  res.writeHead(dbReachable ? 200 : 503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({
    status: dbReachable ? 'ok' : 'degraded',
    service: 'ceodashboard-cockpit',
    timestamp: new Date().toISOString(),
    aiAvailable: Boolean(process.env.DASHSCOPE_API_KEY || process.env.ALIBABA_API_KEY),
    computeConfigured: Boolean(process.env.COMPUTE_API_BASE_URL && process.env.COMPUTE_API_TOKEN),
    dbReachable,
    imageTag,
  }));
}
```

删除 `server.js`/`vite.config.js` 的重复本地实现，导入共享函数。生产路由调用 `void handleHealthRequest(req, res)`；Vite 路由调用 `void handleHealthRequest(req, res, { imageTag: process.env.APP_IMAGE_TAG || 'development' })`。不得重新暴露 `dbConfigured`。

- [ ] **Step 4: 验证 Green、双入口静态接线并提交**

Run: `node --test server/health.test.js src/liveDashboardData.test.js`

Expected: 全部通过。

```powershell
git add cockpit/server/health.js cockpit/server/health.test.js cockpit/server.js cockpit/vite.config.js cockpit/src/liveDashboardData.test.js
git commit -m "fix: probe mysql in health checks"
```

---

### Task 5: 算力调度器启动时补跑缺失窗口

**Interfaces**

- Consumes: `buildComputeSyncWindow(now)`、`fact_compute_platform_period(start_time,end_time)` 完成标记、现有同步函数和单次 30 分钟重试。
- Produces: 00:10 前等待当天；00:10 后立即检查并在缺标记时补跑；已有标记则等次日；未配置外部 API 时不连 DB。

**Files:**

- Modify: `cockpit/server/computeSyncScheduler.test.js`
- Modify: `cockpit/server/computeSyncScheduler.js`

- [ ] **Step 1: 新增标记查询与调度行为测试**

新增测试覆盖：

1. `hasPersistedComputeSyncWindow` 使用 `buildComputeSyncWindow` 的精确 `start_time/end_time` 查询并关闭连接。
2. 北京时间 00:09 首次 timer delay 为 1 分钟。
3. 北京时间 00:20 首次 timer delay 为 0；标记缺失时执行一次同步。
4. 00:20 标记存在时不执行同步并安排下一天。
5. 8 月 1 日 00:20 检查的是 7 月 1 日至 7 月 31 日窗口。
6. 无外部配置时 `connectionFactory` 与 timer 都不调用。
7. 首次补跑失败时仍只安排一次 30 分钟重试。

通过注入 `now`, `setTimeoutFn`, `hasConfig`, `markerExists`, `runSync` 捕获回调并 `await callback()`，不使用真实 timer 或外部 API。

核心测试代码如下（保留已有 `msUntilNextBeijingTime` 四个测试）：

```js
import {
  hasPersistedComputeSyncWindow,
  startComputeSyncScheduler,
} from './computeSyncScheduler.js';

function captureTimers() {
  const timers = [];
  return {
    timers,
    setTimeoutFn(callback, delay) {
      const timer = { callback, delay, unref() {} };
      timers.push(timer);
      return timer;
    },
  };
}

test('checks the exact missed month-end window after a Beijing month rollover', async () => {
  const calls = [];
  let ended = 0;
  const exists = await hasPersistedComputeSyncWindow({
    now: new Date('2026-07-31T16:20:00Z'),
    connectionFactory: async () => ({
      async execute(sql, params) {
        calls.push({ sql, params });
        return [[], []];
      },
      async end() { ended += 1; },
    }),
  });
  assert.equal(exists, false);
  assert.deepEqual(calls[0].params, [
    Date.parse('2026-07-01T00:00:00+08:00') / 1000,
    Date.parse('2026-07-31T23:59:59+08:00') / 1000,
  ]);
  assert.equal(ended, 1);
});

test('waits until today target before checking the completion marker', () => {
  const clock = captureTimers();
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T16:09:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => ({}),
    setTimeoutFn: clock.setTimeoutFn,
  });
  assert.equal(clock.timers[0].delay, MINUTE);
});

test('runs immediately after target when the expected window marker is missing', async () => {
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => { syncCount += 1; return {}; },
    setTimeoutFn: clock.setTimeoutFn,
  });
  assert.equal(clock.timers[0].delay, 0);
  await clock.timers[0].callback();
  assert.equal(syncCount, 1);
  assert.equal(clock.timers[1].delay, DAY - 10 * MINUTE);
});

test('skips an already committed window after target', async () => {
  const clock = captureTimers();
  let syncCount = 0;
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => true,
    runSync: async () => { syncCount += 1; },
    setTimeoutFn: clock.setTimeoutFn,
  });
  await clock.timers[0].callback();
  assert.equal(syncCount, 0);
  assert.equal(clock.timers[1].delay, DAY - 10 * MINUTE);
});

test('does not touch timers or mysql without external compute config', () => {
  const clock = captureTimers();
  let markerChecks = 0;
  const result = startComputeSyncScheduler({
    hasConfig: () => false,
    markerExists: async () => { markerChecks += 1; return false; },
    setTimeoutFn: clock.setTimeoutFn,
  });
  assert.equal(result, null);
  assert.equal(markerChecks, 0);
  assert.equal(clock.timers.length, 0);
});

test('keeps exactly one thirty-minute retry after a catch-up failure', async () => {
  const clock = captureTimers();
  startComputeSyncScheduler({
    now: () => new Date('2026-07-16T16:20:00Z'),
    hasConfig: () => true,
    markerExists: async () => false,
    runSync: async () => { throw new Error('forced sync failure'); },
    setTimeoutFn: clock.setTimeoutFn,
  });
  await clock.timers[0].callback();
  assert.equal(clock.timers[1].delay, 30 * MINUTE);
  await clock.timers[1].callback();
  assert.equal(clock.timers[2].delay, DAY - 10 * MINUTE);
});
```

- [ ] **Step 2: 运行并确认 Red**

Run: `node --test server/computeSyncScheduler.test.js`

Expected: 00:20 的首次 delay 仍为 23 小时 50 分，且没有完成标记查询。

- [ ] **Step 3: 实现完成标记查询**

```js
import {
  buildComputeSyncWindow,
  buildOpeningBackfillRange,
  loadExternalComputeTokenUsageSnapshot,
  loadExternalOpeningDailyRows,
  persistComputeSync,
} from './computeTokenUsageSync.js';

export async function hasPersistedComputeSyncWindow({
  now = new Date(),
  connectionFactory = createDbConnection,
} = {}) {
  const window = buildComputeSyncWindow(now);
  const connection = await connectionFactory();
  try {
    const [rows] = await connection.execute(
      'SELECT 1 FROM fact_compute_platform_period WHERE start_time = ? AND end_time = ? LIMIT 1',
      [window.start_time, window.end_time],
    );
    return rows.length > 0;
  } finally {
    await connection.end();
  }
}
```

新增“今天目标时间前还需多久，已过则为 0”的纯函数；保留 `msUntilNextBeijingTime` 用于成功/跳过后的次日安排。

```js
export function msUntilBeijingTimeToday(hour, minute, now = new Date()) {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  const target = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    hour,
    minute,
    0,
    0,
  );
  return Math.max(0, target - shifted.getTime());
}
```

- [ ] **Step 4: 把首次回调改为检查标记后补跑**

给 `startComputeSyncScheduler` 增加仅用于可测性的依赖注入默认值：

```js
export function startComputeSyncScheduler({
  hour = DAILY_HOUR,
  minute = DAILY_MINUTE,
  now = () => new Date(),
  hasConfig = hasExternalComputeConfig,
  markerExists = hasPersistedComputeSyncWindow,
  runSync = runScheduledComputeSync,
  setTimeoutFn = setTimeout,
} = {}) {
```

`hasConfig()` 为 false 时立即返回。timer 回调：

```js
const attemptNow = now();
const alreadySynced = await markerExists({ now: attemptNow });
if (!alreadySynced) await runSync({ now: attemptNow });
retried = false;
schedule(msUntilNextBeijingTime(hour, minute, now()));
```

首次 delay 使用“今天未到则等待，已到则 0”。catch 保留现有日志和 `RETRY_DELAY_MS` 单次重试；重试回调也重新查标记，避免第一次实际已提交但后续日志/连接关闭失败造成重复写。

- [ ] **Step 5: 验证 Green 并提交**

Run: `node --test server/computeSyncScheduler.test.js`

Expected: 全部通过，无真实 timer 残留。

```powershell
git add cockpit/server/computeSyncScheduler.js cockpit/server/computeSyncScheduler.test.js
git commit -m "fix: backfill missed compute sync windows on startup"
```

---

### Task 6: 审计写入失败必须落服务端错误日志

**Interfaces**

- Consumes: `safeRecordAudit(connection, details)`。
- Produces: 仍返回 `null`、仍抛原始业务异常；另外记录 action/status/error，不记录 metadata、密码或工作簿正文。

**Files:**

- Modify: `cockpit/server/adminData.test.js`
- Modify: `cockpit/server/adminData.js`

- [ ] **Step 1: 扩展 mock 并新增双失败测试**

给 `mockConnection` 增加 `failAudit = false`，并在默认审计成功分支前加入：

```js
if (failAudit && sql.includes('INSERT INTO admin_audit_log')) {
  throw new Error('forced audit failure');
}
```

把现有 `bulk import rolls back all writes...` 测试改为完整的双失败测试：

```js
test('bulk import preserves the business error and logs a failed audit write', async () => {
const connection = mockConnection({
  failOn: 'DELETE FROM `fact_revenue_order`',
  failAudit: true,
});
const matrices = validMatrices();
matrices['21_自营订单'].push(rowFor('21_自营订单', {
  stat_date: '2026-07-01', order_no: 'ORDER-1',
  sales_amount_yuan: 100, price_amount_yuan: 100, refund_amount_yuan: 0, order_type: 'new',
}));
const originalConsoleError = console.error;
const logged = [];
console.error = (...args) => logged.push(args);
try {
  await assert.rejects(
    importAdminDataWorkbook(workbookFromMatrices(matrices), {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    /forced write failure/,
  );
} finally {
  console.error = originalConsoleError;
}
assert.equal(connection.state.began, 1);
assert.equal(connection.state.committed, 0);
assert.equal(connection.state.rolledBack, 1);
assert.equal(logged.length, 1);
assert.match(String(logged[0][0]), /admin-audit/);
assert.deepEqual(logged[0][1].actionType, 'bulk_import');
assert.deepEqual(logged[0][1].status, 'failed');
assert.match(logged[0][1].error.message, /forced audit failure/);
assert.doesNotMatch(JSON.stringify(logged), /password|rowCounts|sha256/);
});
```

- [ ] **Step 2: 运行并确认 Red**

Run: `node --test server/adminData.test.js`

Expected: 当前 catch 静默，`logged.length` 为 0。

- [ ] **Step 3: 记录最小脱敏上下文**

```js
async function safeRecordAudit(connection, details) {
  try {
    return await recordAdminAudit(connection, details);
  } catch (error) {
    console.error('[admin-audit] write failed', {
      actionType: details?.actionType ?? 'unknown',
      status: details?.status ?? 'unknown',
      error,
    });
    return null;
  }
}
```

不要展开或序列化 `details.metadata`，不要改调用方异常处理。

- [ ] **Step 4: 验证 Green 并提交**

Run: `node --test server/adminData.test.js`

Expected: 全部通过。

```powershell
git add cockpit/server/adminData.js cockpit/server/adminData.test.js
git commit -m "fix: log failed admin audit writes"
```

---

### Task 7: 修正中文页面语言与标题

**Interfaces**

- Consumes: 浏览器静态 `index.html`。
- Produces: `lang="zh-CN"` 与标题“福客经营驾驶舱”。

**Files:**

- Create: `cockpit/src/indexHtml.test.js`
- Modify: `cockpit/index.html`

- [ ] **Step 1: 新增静态元信息测试并确认 Red**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('declares the Chinese cockpit language and product title', () => {
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>福客经营驾驶舱<\/title>/);
});
```

Run: `node --test src/indexHtml.test.js`

Expected: 当前 `lang="en"` 和 `cockpit` 导致失败。

- [ ] **Step 2: 修改元信息、验证并提交**

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>福客经营驾驶舱</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

Run: `node --test src/indexHtml.test.js`

Expected: 通过。

```powershell
git add cockpit/index.html cockpit/src/indexHtml.test.js
git commit -m "fix: localize cockpit page metadata"
```

---

### Task 8: 同步数据口径文档

**Interfaces**

- Consumes: 已通过测试的 KPI、版本环比和算力补跑行为。
- Produces: 维护者可按文档准确理解运行时口径。

**Files:**

- Modify: `doc/dashboard-data-aggregation.md`

- [ ] **Step 1: 更新文档顶部变更注释与三处正文**

必须明确：

- 前端任意日期范围都不再二次缩放数据库快照的事实、目标、成本或续费；日期只描述报告范围。
- 订单权威版本分支在主版本归一化后按当前月/上一自然月净回款计算环比；上期为零或缺失返回 `null`，页面显示 `—`；legacy `mom_rate` 不变。
- 00:10 后启动时，用 `buildComputeSyncWindow` 的 `start_time/end_time` 查询 `fact_compute_platform_period` 完成标记；缺失立即补跑，存在则等次日，失败保留一次 30 分钟重试。

- [ ] **Step 2: 检查文档 diff 并提交**

Run: `git diff --check -- doc/dashboard-data-aggregation.md`

Expected: 无输出，exit 0。

```powershell
git add doc/dashboard-data-aggregation.md
git commit -m "docs: clarify dashboard snapshot and sync behavior"
```

---

### Task 9: 全量验证与可见行为验收

**Interfaces**

- Consumes: 七项修复的全部提交。
- Produces: lint/test/build 全绿、独立预览可访问、健康接口真实返回、页面无明显回归。

**Files:**

- Verify only; 若发现缺陷，回到对应任务修复并追加/修正该聚焦提交，不创建“杂项修复”提交。

- [ ] **Step 1: 运行目标测试集合**

Run:

```powershell
node --test src/lib/filterKpiCards.test.js src/data/channelViews.test.js server/dashboardData.test.js src/lib/format.test.js src/components/VersionFinancePanel.test.js src/lib/dashboardRefreshNotice.test.js src/liveDashboardData.test.js server/health.test.js server/computeSyncScheduler.test.js server/adminData.test.js src/indexHtml.test.js
```

Expected: 0 fail。

- [ ] **Step 2: 运行全量验证**

Run: `npm.cmd run verify`

Expected: oxlint 0 error；全部 Node tests 通过（允许仓库既有 skip）；Vite build 成功。

- [ ] **Step 3: 启动独立预览并检查页面**

先确认 5174 未被本任务占用，然后 Run: `npm.cmd run dev -- --host 127.0.0.1`

Expected: Vite 提示 `http://127.0.0.1:5174/`。在已登录会话中检查：

- 首页 KPI 与同快照弹窗不再因 D-1 范围矛盾；
- 模拟刷新失败后旧数据保留，顶部出现固定警告并可重试；
- 版本缺少上期时显示 `—`，不是 `↑0%`；
- 浏览器标题为“福客经营驾驶舱”。

- [ ] **Step 4: 检查健康接口**

数据库正常时请求 `http://127.0.0.1:5174/api/health`，Expected: HTTP 200、`status=ok`、`dbReachable=true`。用 `server/health.test.js` 的注入失败用例作为 DB 故障的确定性验收，不人为停用户数据库容器。

- [ ] **Step 5: 清理本任务启动的预览进程并检查 Git 状态**

Run: `git status --short --branch`

Expected: 分支为 `codex/fix-dashboard-trust-bugs`，工作树干净；不包含 `.env.local`、`node_modules` 或用户数据库包。

- [ ] **Step 6: 最终自审**

逐项对照设计文档和非目标边界，确认没有 `createPool`、`withRoute`、通用日志、404、权限或缓存改动；检查每个提交只包含对应任务文件。
