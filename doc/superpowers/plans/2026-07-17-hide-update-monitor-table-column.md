# 数据更新看板隐藏“数据表”列 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 从数据更新看板状态表中删除“数据表”展示列，同时保留后端监控字段和查询逻辑。

**Architecture:** 仅调整 `UpdateMonitorMaintenancePage` 的表格 JSX，并用现有静态源码回归测试锁定该列不再渲染。数据源、接口响应、数据库表和 CSS 均保持不变。

**Tech Stack:** React 19、Node.js 内置测试运行器、oxlint、Vite 8。

## Global Constraints

- 只删除前端“数据表”表头和 `group.table` 单元格。
- 不修改后端监控配置、接口字段、数据库结构、其它表格列或样式。
- 在独立工作树中完成，并只提交本任务文件。

---

### Task 1: 删除数据更新看板“数据表”列

**Files:**
- Modify: `cockpit/src/App.layout.test.js`
- Modify: `cockpit/src/components/MaintenancePage.jsx`

**Interfaces:**
- Consumes: `maintenancePageSource` 静态源码字符串和 `UpdateMonitorMaintenancePage` 现有表格结构。
- Produces: 不含“数据表”表头和 `group.table` 单元格的五列表格；不改变任何对外接口。

- [ ] **Step 1: 写入失败回归断言**

在 `adds a readonly data update monitor page to maintenance mode` 测试中加入：

```js
assert.doesNotMatch(maintenancePageSource, /<th>数据表<\/th>/);
assert.doesNotMatch(maintenancePageSource, /<td><code>\{group\.table\}<\/code><\/td>/);
```

- [ ] **Step 2: 运行定向测试并确认失败**

Run: `node --test --test-name-pattern="adds a readonly data update monitor page" src/App.layout.test.js`

Expected: FAIL，指出 `MaintenancePage.jsx` 仍匹配“数据表”表头或 `group.table` 单元格。

- [ ] **Step 3: 完成最小实现**

从 `UpdateMonitorMaintenancePage` 的表头删除：

```jsx
<th>数据表</th>
```

从每行末尾删除：

```jsx
<td><code>{group.table}</code></td>
```

- [ ] **Step 4: 运行定向测试并确认通过**

Run: `node --test --test-name-pattern="adds a readonly data update monitor page" src/App.layout.test.js`

Expected: PASS，失败数为 0。

- [ ] **Step 5: 运行完整前端校验**

Run: `npm run lint`

Expected: exit code 0。

Run: `npm test`

Expected: 全部测试通过，失败数为 0。

Run: `npm run build`

Expected: Vite 构建成功，exit code 0。

- [ ] **Step 6: 检查并提交本任务改动**

```bash
git diff -- cockpit/src/App.layout.test.js cockpit/src/components/MaintenancePage.jsx
git add cockpit/src/App.layout.test.js cockpit/src/components/MaintenancePage.jsx doc/superpowers/plans/2026-07-17-hide-update-monitor-table-column.md
git commit -m "fix: 隐藏数据更新看板数据表列"
```

