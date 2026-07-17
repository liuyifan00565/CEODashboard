# 数据更新看板状态卡片改版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将“数据组更新状态”四张汇总卡片改为已确认的 A 方案，使状态、数量和筛选动作更易扫读，同时保持现有数据逻辑不变。

**Architecture:** 继续由 `UpdateMonitorMaintenancePage` 读取 `monitor.summary` 并维护 `selectedFilters`，不新增组件或数据层。只调整该页面的状态配置和语义化 JSX，再用现有玻璃与语义色变量重写对应 CSS；静态布局测试负责锁定文案、可访问筛选结构和视觉约束。

**Tech Stack:** React 19、CSS、Node.js `node:test`、Vite 8、oxlint

## Global Constraints

- 使用 A 方案“语义状态卡”，四张卡片宽屏保持一行四列。
- 删除卡片底部解释小字；数字后保留“个数据组”。
- 状态名称固定为“已到数 / 更新延迟 / 暂无数据 / 检查异常”。
- `increase` 仍等于 `updated + currentMonth`，其余状态计数、筛选逻辑、接口和刷新机制不变。
- 卡片必须使用 `var(--line-2)`、`var(--glass-blur)`、`var(--glass-shadow)` 和透明背景，不新增独立深色底板、渐变或发光装饰。
- 原生 checkbox 必须保留可访问语义和键盘操作，但视觉改为“＋ 筛选 / ✓ 已筛选”胶囊。
- 视口宽度不超过 `720px` 时改为两列。
- 不修改与本功能无关的 `AGENTS.md` 基线测试失败。

---

## File Structure

- Modify: `cockpit/src/components/MaintenancePage.jsx` — 状态文案、筛选胶囊与数量单位结构。
- Modify: `cockpit/src/components/MaintenancePage.css` — 玻璃卡片、语义色标、筛选胶囊、焦点态和两列响应式。
- Modify: `cockpit/src/App.layout.test.js` — 锁定状态卡片的文案、结构、玻璃变量、语义色和响应式规则。
- Reference: `docs/superpowers/specs/2026-07-17-update-monitor-status-cards-design.md` — 已批准设计范围。

### Task 1: 实现语义状态卡并保持筛选行为

**Files:**
- Modify: `cockpit/src/App.layout.test.js:395-420`
- Modify: `cockpit/src/components/MaintenancePage.jsx:373-463`
- Modify: `cockpit/src/components/MaintenancePage.css:1448-1529,1575-1579`

**Interfaces:**
- Consumes: `monitor.summary`, `selectedFilters`, `getUpdateMonitorSummaryValue(summary, key)` 和 `toggleStatusFilter(key)`。
- Produces: 保留 `<input type="checkbox">` 的四张可点击筛选卡片；新增 `.mnt-update-summary-filter`、`.mnt-update-summary-value` 和 `.mnt-update-summary-unit` 展示结构。
- Invariants: `getUpdateMonitorSummaryValue` 与 `isUpdateMonitorGroupInFilter` 的函数体不修改。

- [ ] **Step 1: 先更新静态布局测试，使新设计在现有代码上失败**

在 `adds a readonly data update monitor page to maintenance mode` 测试中替换旧状态文案断言，并追加结构与 CSS 断言：

```js
assert.match(
  maintenancePageSource,
  /\{ key: 'increase', label: '已到数' \},\s*\n\s*\{ key: 'stale', label: '更新延迟' \},\s*\n\s*\{ key: 'empty', label: '暂无数据' \},\s*\n\s*\{ key: 'error', label: '检查异常' \}/,
);
assert.match(maintenancePageSource, /className="mnt-update-summary-filter" aria-hidden="true"/);
assert.match(maintenancePageSource, /\{selected \? '✓ 已筛选' : '＋ 筛选'\}/);
assert.match(maintenancePageSource, /className="mnt-update-summary-value"/);
assert.match(maintenancePageSource, /className="mnt-update-summary-unit">个数据组<\/span>/);
assert.match(maintenancePageSource, /className="mnt-update-summary-check"/);
assert.match(maintenancePageSource, /type="checkbox"/);
assert.doesNotMatch(maintenancePageSource, /mnt-update-summary-description/);

const updateSummaryCardBlock = cssRuleBody(maintenancePageCss, '.mnt-update-summary-card');
assert.match(updateSummaryCardBlock, /border:\s*1px solid var\(--line-2\);/);
assert.match(updateSummaryCardBlock, /background:\s*transparent;/);
assert.match(updateSummaryCardBlock, /backdrop-filter:\s*var\(--glass-blur\);/);
assert.match(updateSummaryCardBlock, /box-shadow:\s*var\(--glass-shadow\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-card::before\s*\{[\s\S]*?background:\s*var\(--mnt-update-tone\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-card--increase\s*\{\s*--mnt-update-tone:\s*var\(--semantic-success-muted\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-card--stale\s*\{\s*--mnt-update-tone:\s*var\(--accent-gold-soft\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-card--empty\s*\{\s*--mnt-update-tone:\s*var\(--muted\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-card--error\s*\{\s*--mnt-update-tone:\s*var\(--semantic-risk\);/);
assert.match(maintenancePageCss, /\.mnt-update-summary-check\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?clip:\s*rect\(0,\s*0,\s*0,\s*0\);/);
assert.match(maintenancePageCss, /@media \(max-width:\s*720px\)\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
```

同时把文件顶部更新时间更新为 `2026-07-17`，更新内容写为“覆盖数据更新看板语义状态卡片、筛选胶囊和响应式布局”。

- [ ] **Step 2: 运行聚焦测试，确认因新设计尚未实现而失败**

Run:

```powershell
node --test --test-name-pattern "adds a readonly data update monitor page to maintenance mode" src/App.layout.test.js
```

Expected: FAIL；首个失败应指出源文件仍包含“增加 / 延迟 / 无数据 / 异常”或缺少 `.mnt-update-summary-filter`，而不是语法错误。

- [ ] **Step 3: 修改 JSX 文案和筛选卡片结构**

将 `UPDATE_MONITOR_SUMMARY` 改为：

```jsx
const UPDATE_MONITOR_SUMMARY = [
  { key: 'increase', label: '已到数' },
  { key: 'stale', label: '更新延迟' },
  { key: 'empty', label: '暂无数据' },
  { key: 'error', label: '检查异常' },
];
```

将每张卡片内部替换为以下结构，保留 `label` 包裹和原生 checkbox：

```jsx
<span className="mnt-update-summary-card-head">
  <span>{item.label}</span>
  <span className="mnt-update-summary-filter" aria-hidden="true">
    {selected ? '✓ 已筛选' : '＋ 筛选'}
  </span>
  <input
    className="mnt-update-summary-check"
    type="checkbox"
    checked={selected}
    onChange={() => toggleStatusFilter(item.key)}
    aria-label={`筛选${item.label}数据组`}
  />
</span>
<span className="mnt-update-summary-value">
  <strong>{getUpdateMonitorSummaryValue(summary, item.key)}</strong>
  <span className="mnt-update-summary-unit">个数据组</span>
</span>
```

不要改动 `getUpdateMonitorSummaryValue`、`isUpdateMonitorGroupInFilter`、`selectedFilters` 或 `toggleStatusFilter`。

- [ ] **Step 4: 用项目玻璃变量实现 A 方案视觉**

用以下规则替换当前 `.mnt-update-summary-card` 到 `.mnt-update-summary-card--empty strong` 的卡片样式；表格中的 `.mnt-update-status--*` 状态颜色继续保留：

```css
.mnt-update-summary-card {
  --mnt-update-tone: var(--muted);
  position: relative;
  min-width: 0;
  min-height: 88px;
  padding: 14px 14px 13px 17px;
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: 15px;
  background: transparent;
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color .18s ease, background-color .18s ease, box-shadow .18s ease, transform .18s ease;
}

.mnt-update-summary-card::before {
  content: '';
  position: absolute;
  inset: 13px auto 13px 0;
  width: 3px;
  border-radius: 0 4px 4px 0;
  background: var(--mnt-update-tone);
}

.mnt-update-summary-card:hover {
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--mnt-update-tone) 34%, var(--line-2));
  background: var(--glass-cell-hover);
}

.mnt-update-summary-card--selected {
  border-color: color-mix(in srgb, var(--mnt-update-tone) 44%, var(--line-2));
  background: var(--glass-cell-hover);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mnt-update-tone) 16%, transparent), var(--glass-shadow);
}

.mnt-update-summary-card:has(.mnt-update-summary-check:focus-visible) {
  outline: 2px solid var(--focus-outline);
  outline-offset: 2px;
}

.mnt-update-summary-card--increase {
  --mnt-update-tone: var(--semantic-success-muted);
}

.mnt-update-summary-card--stale {
  --mnt-update-tone: var(--accent-gold-soft);
}

.mnt-update-summary-card--empty {
  --mnt-update-tone: var(--muted);
}

.mnt-update-summary-card--error {
  --mnt-update-tone: var(--semantic-risk);
}

.mnt-update-summary-card .mnt-update-summary-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.mnt-update-summary-card-head > span:first-child {
  color: var(--faint);
  font-size: 13px;
  font-weight: 650;
}

.mnt-update-summary-filter {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  margin-left: auto;
  padding: 0 7px;
  border: 1px solid color-mix(in srgb, var(--mnt-update-tone) 26%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mnt-update-tone) 9%, transparent);
  color: var(--mnt-update-tone);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.mnt-update-summary-value {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin-top: 13px;
}

.mnt-update-summary-value strong {
  margin: 0;
  color: var(--mnt-update-tone);
  font-size: 30px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.mnt-update-summary-unit {
  color: var(--faint);
  font-size: 10px;
  white-space: nowrap;
}

.mnt-update-summary-check {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
```

将表格状态颜色选择器整理为只作用于表格标签：

```css
.mnt-update-status--updated {
  color: rgba(73, 232, 155, .98);
}

.mnt-update-status--current_month {
  color: rgba(227, 210, 164, .96);
}

.mnt-update-status--stale,
.mnt-update-status--error {
  color: rgba(255, 158, 184, .98);
}

.mnt-update-status--empty {
  color: rgba(185, 194, 212, .72);
}
```

把底部无效的 `@media (max-width: 980px)` 四列重复规则替换为：

```css
@media (max-width: 720px) {
  .mnt-update-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
```

- [ ] **Step 5: 运行聚焦测试，确认状态卡片测试通过**

Run:

```powershell
node --test --test-name-pattern "adds a readonly data update monitor page to maintenance mode" src/App.layout.test.js
```

Expected: PASS；同文件未匹配该名称的其他测试显示为 skipped，不应出现新的失败。

- [ ] **Step 6: 运行静态检查、构建和完整测试**

Run:

```powershell
& 'C:\Program Files\nodejs\npm.cmd' run lint
& 'C:\Program Files\nodejs\npm.cmd' run build
& 'C:\Program Files\nodejs\npm.cmd' test
```

Expected:

- `lint` PASS。
- `build` PASS。
- 完整测试中本功能相关测试 PASS；允许且只允许已记录的 `AGENTS.md` 断言继续失败。如果出现其他失败，停止并排查。

- [ ] **Step 7: 在浏览器中检查真实页面交互与响应式**

启动本地开发服务器：

```powershell
& 'C:\Program Files\nodejs\npm.cmd' run dev -- --host 127.0.0.1
```

检查数据维护中的“数据更新看板”：

1. 宽屏四张卡片一行排列，状态名称、数字和“个数据组”无溢出。
2. 卡片没有底部解释小字。
3. 点击卡片后“＋ 筛选”切换为“✓ 已筛选”，下方表格只显示对应状态；再次点击恢复。
4. Tab 键可聚焦隐藏 checkbox，整张卡片显示焦点环，Space 可切换筛选。
5. 将视口缩小到 `720px` 及以下，卡片变为两列。
6. 暗色和浅色主题下卡片均使用透明玻璃底，语义色可读且不出现紫色渐变或发光斑。

- [ ] **Step 8: 检查差异并把同一功能提交整理为一个 commit**

Run:

```powershell
git status --short
git diff --check
git diff -- cockpit/src/App.layout.test.js cockpit/src/components/MaintenancePage.jsx cockpit/src/components/MaintenancePage.css docs/superpowers/specs/2026-07-17-update-monitor-status-cards-design.md docs/superpowers/plans/2026-07-17-update-monitor-status-cards.md
git add -- cockpit/src/App.layout.test.js cockpit/src/components/MaintenancePage.jsx cockpit/src/components/MaintenancePage.css docs/superpowers/specs/2026-07-17-update-monitor-status-cards-design.md docs/superpowers/plans/2026-07-17-update-monitor-status-cards.md
git commit --amend -m "feat: 优化数据更新状态卡片"
```

Expected: 最终 commit 只包含本次状态卡片的设计、计划、测试、JSX 和 CSS；不包含 `AGENTS.md`、数据库包或其他会话文件。
