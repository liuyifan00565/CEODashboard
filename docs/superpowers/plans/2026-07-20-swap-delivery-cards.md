# 交付看板卡片换位 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将“成交版本占比”和“试用阶段与风险”两张完整卡片互换位置，同时保留全部数据、交互和响应式行为。

**Architecture:** 保持现有两个双列网格和四张 `Panel` 的实现不变，只把两张目标卡片的完整 JSX 节点移动到对方所在网格。先修改静态布局顺序断言使其失败，再移动节点使测试通过。

**Tech Stack:** React 19、Node.js 内置测试运行器、Vite 8、现有 `DeliveryPanel`/`Panel` 组件与 CSS Grid。

## Global Constraints

- 上排固定为“当前试用用户分布、试用阶段与风险”。
- 下排固定为“成交版本占比、按渠道试用转化率”。
- 不修改 CSS、接口、数据库、统计计算、图表配置、卡片样式或事件处理。
- 窄屏继续由现有 `@media (max-width: 1200px)` 规则按新 DOM 顺序显示单列卡片。

---

### Task 1: 交换交付看板卡片并锁定布局顺序

**Files:**
- Modify: `cockpit/src/App.layout.test.js:1159`
- Modify: `cockpit/src/components/DeliveryPanel.jsx:716-849`
- Verify unchanged: `cockpit/src/components/DeliveryPanel.css:371-398,1686-1693`

**Interfaces:**
- Consumes: `snapshot.stages`、`snapshot.riskAlerts`、`conversionVersionOption`、`conversionVersionRows`、`conversionChannel` 和现有 `Panel` 属性。
- Produces: 新的 DOM 顺序；所有组件属性、元素 ID `delivery-conversion-version-card`、ARIA 关联和状态更新函数保持原签名。

- [x] **Step 1: 写入新的失败布局断言**

将 `cockpit/src/App.layout.test.js:1159` 替换为：

```js
  assert.match(deliveryPanelSource, /<div className="dlv-kpi-grid"[\s\S]*?<ComparisonBand[\s\S]*?<div className="dlv-overview-grid">[\s\S]*?当前试用用户分布[\s\S]*?试用阶段与风险[\s\S]*?<DistributionDetailPanel[\s\S]*?<div className="dlv-execution-grid">[\s\S]*?成交版本占比[\s\S]*?按渠道试用转化率[\s\S]*?<ExtensionPanel/);
```

- [x] **Step 2: 运行定向测试并确认红灯**

Run:

```powershell
node --test --test-name-pattern="renders the presale trial delivery dashboard as a compact decision workspace" src/App.layout.test.js
```

Expected: 目标测试以 `AssertionError` 失败，因为 JSX 仍按旧顺序渲染“成交版本占比”和“试用阶段与风险”。

- [x] **Step 3: 移动两张完整卡片**

在 `cockpit/src/components/DeliveryPanel.jsx` 中执行以下两次完整块移动，块内代码不做任何编辑：

```text
1. 将当前 768-797 行、以 className="dlv-card--version-share" 标识的完整 <Panel> 块，
   移到 dlv-execution-grid 的开始位置，位于 className="dlv-card--conversion" 的 <Panel> 之前。
2. 将当前 809-849 行、以 className="dlv-card--stage" 标识的完整 <Panel> 块，
   移到 dlv-overview-grid 的第二项，位于 className="dlv-card--distribution" 的 <Panel> 之后。
3. 保持 DistributionDetailPanel 位于 dlv-overview-grid 与 dlv-execution-grid 之间。
```

完成后的四张卡片顺序必须满足：

```text
dlv-overview-grid
  dlv-card--distribution
  dlv-card--stage
DistributionDetailPanel
dlv-execution-grid
  dlv-card--version-share
  dlv-card--conversion
ExtensionPanel
```

- [x] **Step 4: 运行定向测试并确认绿灯**

Run:

```powershell
node --test --test-name-pattern="renders the presale trial delivery dashboard as a compact decision workspace" src/App.layout.test.js
```

Expected: 目标测试通过，其他因名称过滤而加载的测试显示为跳过，失败数为 0。

- [x] **Step 5: 运行完整自动验证**

Run:

```powershell
npm.cmd test
npm.cmd run build
git diff --check
```

Expected: 完整测试失败数为 0；Vite 构建退出码为 0；`git diff --check` 无输出。

- [x] **Step 6: 检查页面顺序和响应式行为**

Run:

```powershell
npm.cmd run dev -- --host 127.0.0.1
```

在浏览器中进入交付看板并检查：桌面宽度下两排各两张卡片，顺序与目标一致；宽度小于等于 1200px 时四张卡片按“当前试用用户分布、试用阶段与风险、成交版本占比、按渠道试用转化率”依次单列显示；点击渠道后“成交版本占比”仍更新。

- [x] **Step 7: 提交同一功能的完整变更**

```powershell
git add -- cockpit/src/App.layout.test.js cockpit/src/components/DeliveryPanel.jsx docs/superpowers/plans/2026-07-20-swap-delivery-cards.md
git commit --amend -m "feat: 调整交付看板卡片顺序"
```

Expected: 分支仍只有一个聚焦于卡片换位的功能提交，提交中包含设计、计划、测试与实现。
