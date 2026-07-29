# 数据更新看板十二组结构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将数据更新看板从 10 个旧硬编码数据组调整为与当前运行库一致的 12 个业务数据组，并在数据组副标题中显示数据库结构类型与更新粒度。

**Architecture:** 后端继续使用显式白名单，但每个数据组改为一个或多个 `sources`；多表组分别执行现有年度聚合查询，再按最差状态、最早最新值和记录数合计聚合成一行。前端只消费后端返回的 `structureLabel`，保持现有只读表格、筛选和隐藏数据表列的行为不变。

**Tech Stack:** Node.js、原生 `node:test`、MySQL 8.4、React 19、Vite 8、Docker Compose。

## Global Constraints

- 只监控设计规范列出的 17 张业务表，并归并为 12 个数据组。
- `fact_revenue_monthly_override` 与 `fact_sales_member_monthly` 不成为独立监控数据组。
- 不执行数据库 DDL/DML，不修改维护保存、Excel 导入、权限和经营看板取数。
- 保持“数据表”展示列隐藏，不新增视觉样式、卡片、按钮或筛选。
- 所有实现遵循测试先行；同一功能的代码迭代使用一个实现提交并在后续任务中 amend。

---

### Task 1: 后端十二组映射与多表状态聚合

**Files:**
- Modify: `cockpit/server/maintenanceUpdateMonitor.test.js:21-63`
- Modify: `cockpit/server/maintenanceUpdateMonitor.js:3-134`

**Interfaces:**
- Consumes: `queryRows(connection, sql, params)`，现有 `daily`/`monthly` 年份过滤规则。
- Produces: `buildUpdateMonitorSnapshot(connection, options)` 返回 12 个组；每组包含 `key`、`name`、`structureLabel`、`table`、`tables`、`type`、`latestValue`、`rowCount`、`status`、`statusLabel`、`lagDays`。

- [ ] **Step 1: 写十二组映射和多表合并的失败测试**

在 `maintenanceUpdateMonitor.test.js` 中保留 `makeConnection`，新增以下断言：

```js
test('buildUpdateMonitorSnapshot follows the 12 live-schema business groups', async () => {
  const connection = makeConnection();
  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });

  assert.deepEqual(snapshot.groups.map(({ key, name, structureLabel }) => ({ key, name, structureLabel })), [
    { key: 'revenue', name: '日级经营回款', structureLabel: '事实表 · 日级数据' },
    { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · 月度数据' },
    { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · 日级数据' },
    { key: 'target', name: '目标数据', structureLabel: '业务表 · 月度数据' },
    { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 月度数据' },
    { key: 'opening', name: '开户数', structureLabel: '事实表 · 日级数据' },
    { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · 日级数据' },
    { key: 'renewal', name: '续费数据', structureLabel: '事实表 · 日级数据' },
    { key: 'computeTarget', name: '积分目标', structureLabel: '业务表 · 月度数据' },
    { key: 'computeSync', name: '积分同步数据', structureLabel: '5 张事实表 · 日级数据' },
    { key: 'delivery', name: '交付订单', structureLabel: '事实表 · 日级数据' },
    { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 月度数据' },
  ]);

  const calledTables = new Set(connection.calls.map((call) => call.table));
  assert.equal(calledTables.size, 17);
  assert.equal(calledTables.has('fact_revenue_monthly_override'), false);
  assert.equal(calledTables.has('fact_sales_member_monthly'), false);
});

test('buildUpdateMonitorSnapshot merges multi-table groups by the weakest source', async () => {
  const connection = makeConnection({
    biz_channel_cost_monthly: { latest_value: '2026-07', row_count: 3 },
    biz_labor_cost_monthly: { latest_value: '2026-06', row_count: 4 },
    fact_compute_usage_daily: { latest_value: '2026-07-14', row_count: 10 },
    fact_compute_customer_snapshot: { latest_value: '2026-07-14', row_count: 8 },
    fact_compute_resource_health_daily: { latest_value: '2026-07-14', row_count: 6 },
    fact_compute_usage_distribution_daily: { latest_value: null, row_count: 0 },
    fact_compute_version_consumption_daily: { latest_value: '2026-07-14', row_count: 5 },
  });

  const snapshot = await buildUpdateMonitorSnapshot(connection, {
    year: 2026,
    now: new Date('2026-07-14T02:00:00Z'),
  });
  const cost = snapshot.groups.find((group) => group.key === 'cost');
  const compute = snapshot.groups.find((group) => group.key === 'computeSync');

  assert.equal(cost.rowCount, 7);
  assert.equal(cost.latestValue, '2026-06');
  assert.equal(cost.status, 'stale');
  assert.equal(compute.rowCount, 29);
  assert.equal(compute.latestValue, '');
  assert.equal(compute.status, 'empty');
});
```

把原状态测试的 `summary.empty` 期望从 `6` 调整为 `8`，其它 `updated/currentMonth/stale/error` 期望保持为 `1`。

- [ ] **Step 2: 运行测试确认因缺少十二组和多表聚合而失败**

Run: `node --test server/maintenanceUpdateMonitor.test.js`

Expected: FAIL，十二组映射仍只有 10 组，且 `cost`/`computeSync` 不具备多表合并结果。

- [ ] **Step 3: 实现显式十二组配置**

把 `DATA_GROUPS` 改为：

```js
const DATA_GROUPS = [
  { key: 'revenue', name: '日级经营回款', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_revenue_daily', dateColumn: 'stat_date' }] },
  { key: 'companyRevenue', name: '公司月度回款', structureLabel: '事实表 · 月度数据', type: 'monthly', sources: [{ table: 'fact_revenue_channel_monthly', dateColumn: 'year_month' }] },
  { key: 'revenueOrder', name: '回款订单', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_revenue_order', dateColumn: 'stat_date' }] },
  { key: 'target', name: '目标数据', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_target_monthly', dateColumn: 'year_month' }] },
  { key: 'cost', name: '渠道及人力成本', structureLabel: '2 张业务表 · 月度数据', type: 'monthly', sources: [
    { table: 'biz_channel_cost_monthly', dateColumn: 'year_month' },
    { table: 'biz_labor_cost_monthly', dateColumn: 'year_month' },
  ] },
  { key: 'opening', name: '开户数', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_opening_account_daily', dateColumn: 'stat_date' }] },
  { key: 'versionSales', name: '版本销售', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_version_sales_daily', dateColumn: 'stat_date' }] },
  { key: 'renewal', name: '续费数据', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_renewal_daily', dateColumn: 'stat_date' }] },
  { key: 'computeTarget', name: '积分目标', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_compute_target_monthly', dateColumn: 'year_month' }] },
  { key: 'computeSync', name: '积分同步数据', structureLabel: '5 张事实表 · 日级数据', type: 'daily', sources: [
    { table: 'fact_compute_usage_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_customer_snapshot', dateColumn: 'snapshot_date' },
    { table: 'fact_compute_resource_health_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_usage_distribution_daily', dateColumn: 'stat_date' },
    { table: 'fact_compute_version_consumption_daily', dateColumn: 'stat_date' },
  ] },
  { key: 'delivery', name: '交付订单', structureLabel: '事实表 · 日级数据', type: 'daily', sources: [{ table: 'fact_delivery_order', dateColumn: 'delivery_date' }] },
  { key: 'deliveryTarget', name: '交付目标', structureLabel: '业务表 · 月度数据', type: 'monthly', sources: [{ table: 'biz_delivery_target_monthly', dateColumn: 'year_month' }] },
];
```

- [ ] **Step 4: 实现多数据源读取和最差状态合并**

将单表读取函数参数改为 `source`，并用以下逻辑替换 `buildGroupSnapshot`：

```js
async function readDailySource(connection, source, year) {
  const start = `${year}-01-01`;
  const end = addOneYear(year);
  const rows = await queryRows(
    connection,
    `SELECT DATE_FORMAT(MAX(\`${source.dateColumn}\`), '%Y-%m-%d') AS latest_value, COUNT(*) AS row_count FROM \`${source.table}\` WHERE \`${source.dateColumn}\` >= ? AND \`${source.dateColumn}\` < ?`,
    [start, end],
  );
  return rows[0] ?? {};
}

async function readMonthlySource(connection, source, year) {
  const rows = await queryRows(
    connection,
    `SELECT MAX(\`${source.dateColumn}\`) AS latest_value, COUNT(*) AS row_count FROM \`${source.table}\` WHERE \`${source.dateColumn}\` LIKE ?`,
    [`${year}-%`],
  );
  return rows[0] ?? {};
}

async function buildGroupSnapshot(connection, group, { year, today, currentMonth }) {
  const tables = group.sources.map((source) => source.table);
  try {
    const rows = await Promise.all(group.sources.map((source) => (
      group.type === 'monthly'
        ? readMonthlySource(connection, source, year)
        : readDailySource(connection, source, year)
    )));
    const sourceSnapshots = rows.map((row) => ({
      latestValue: row.latest_value ? String(row.latest_value).slice(0, group.type === 'monthly' ? 7 : 10) : '',
      rowCount: Number(row.row_count || 0),
    }));
    const hasEmptySource = sourceSnapshots.some((source) => !source.rowCount || !source.latestValue);
    const rowCount = sourceSnapshots.reduce((sum, source) => sum + source.rowCount, 0);
    const latestValue = hasEmptySource
      ? ''
      : sourceSnapshots.map((source) => source.latestValue).sort()[0];
    const status = mapGroupStatus({
      group,
      latestValue,
      rowCount: hasEmptySource ? 0 : rowCount,
      today,
      currentMonth,
    });
    return {
      key: group.key,
      name: group.name,
      structureLabel: group.structureLabel,
      table: tables.join(', '),
      tables,
      type: group.type,
      latestValue,
      rowCount,
      ...status,
    };
  } catch (err) {
    return {
      key: group.key,
      name: group.name,
      structureLabel: group.structureLabel,
      table: tables.join(', '),
      tables,
      type: group.type,
      latestValue: '',
      rowCount: 0,
      status: 'error',
      statusLabel: STATUS_LABELS.error,
      lagDays: null,
      error: err.message,
    };
  }
}
```

- [ ] **Step 5: 运行后端专项测试确认通过**

Run: `node --test server/maintenanceUpdateMonitor.test.js`

Expected: PASS，4 个测试全部通过，十二组映射、17 张表白名单、多表最差状态和年份过滤均正确。

- [ ] **Step 6: 创建单一实现提交**

```bash
git add cockpit/server/maintenanceUpdateMonitor.js cockpit/server/maintenanceUpdateMonitor.test.js
git commit -m "fix: 对齐数据更新看板业务组"
```

### Task 2: 前端显示数据库结构与更新粒度

**Files:**
- Modify: `cockpit/src/App.layout.test.js:397-449`
- Modify: `cockpit/src/components/MaintenancePage.jsx:479-484`

**Interfaces:**
- Consumes: 后端数据组的 `structureLabel` 字段。
- Produces: 数据组第二行显示 `structureLabel`；旧接口没有该字段时继续回退到“月度数据”或“日级数据”。

- [ ] **Step 1: 写结构说明展示的失败测试**

在只读更新看板布局测试中加入：

```js
assert.match(
  maintenancePageSource,
  /\{group\.structureLabel \|\| \(group\.type === 'monthly' \? '月度数据' : '日级数据'\)\}/,
);
```

- [ ] **Step 2: 运行前端专项测试确认失败**

Run: `node --test src/App.layout.test.js`

Expected: FAIL，当前副标题只根据 `group.type` 显示日级/月度，没有使用 `structureLabel`。

- [ ] **Step 3: 最小修改数据组副标题**

将 `MaintenancePage.jsx` 的数据组副标题改为：

```jsx
<span className="mnt-update-name-meta">
  {group.structureLabel || (group.type === 'monthly' ? '月度数据' : '日级数据')}
</span>
```

不修改 `MaintenancePage.css`，不恢复“数据表”列。

- [ ] **Step 4: 运行前端专项测试确认通过**

Run: `node --test src/App.layout.test.js`

Expected: PASS，布局测试全部通过。

- [ ] **Step 5: 把前端变更并入同一个实现提交**

```bash
git add cockpit/src/App.layout.test.js cockpit/src/components/MaintenancePage.jsx
git commit --amend --no-edit
```

### Task 3: 全量验证和运行页面验收

**Files:**
- Verify: `cockpit/server/maintenanceUpdateMonitor.js`
- Verify: `cockpit/server/maintenanceUpdateMonitor.test.js`
- Verify: `cockpit/src/components/MaintenancePage.jsx`
- Verify: `cockpit/src/App.layout.test.js`
- Verify: `doc/maintenance-update-monitor-data-groups-design.md`

**Interfaces:**
- Consumes: Task 1 和 Task 2 完成后的单一实现提交。
- Produces: 可在 `http://127.0.0.1:5174/` 验收的只读十二组更新看板。

- [ ] **Step 1: 运行专项测试**

Run: `node --test server/maintenanceUpdateMonitor.test.js src/App.layout.test.js`

Expected: PASS，0 失败。

- [ ] **Step 2: 运行全量测试、lint 和构建**

Run: `npm test`

Expected: 287 通过、2 跳过、0 失败，或更多通过且 0 失败。

Run: `npm run lint`

Expected: exit 0，无 lint 错误。

Run: `npm run build`

Expected: exit 0，Vite 构建成功；允许现有的大 chunk 警告。

- [ ] **Step 3: 核对任务边界**

Run: `git diff 21ff833..HEAD --name-status`

Expected: 只包含以下实现文件：

```text
M cockpit/server/maintenanceUpdateMonitor.js
M cockpit/server/maintenanceUpdateMonitor.test.js
M cockpit/src/App.layout.test.js
M cockpit/src/components/MaintenancePage.jsx
A doc/superpowers/plans/2026-07-17-update-monitor-data-groups.md
```

Run: `git diff --check 21ff833..HEAD`

Expected: 无输出，exit 0。

- [ ] **Step 4: 让 Docker 运行隔离工作树代码**

在隔离工作树根目录运行：

```bash
docker compose up -d --build --force-recreate cockpit
docker compose ps
```

Expected: `ceodashboard-db` 为 healthy，`ceodashboard-cockpit` 为 Up，端口为 `5174`。

- [ ] **Step 5: 验证接口和实际页面**

Run: `curl.exe -fsS http://127.0.0.1:5174/api/health`

Expected: HTTP 200。

浏览器打开 `http://127.0.0.1:5174/`，进入“数据维护 → 数据更新看板”，确认：

- 共 12 个数据组。
- “渠道及人力成本”显示“2 张业务表 · 月度数据”。
- “积分同步数据”显示“5 张事实表 · 日级数据”。
- 页面没有“数据表”列。
- 目标、成本、组织和渠道维护入口与保存操作不变。

- [ ] **Step 6: 若验收产生修正，保持单一实现提交**

如需修正，只暂存本任务文件并执行：

```bash
git commit --amend --no-edit
```

最后再次运行专项测试、全量测试、lint、build 和页面验收。
