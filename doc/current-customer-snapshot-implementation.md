<!-- Update time: 2026-07-31 CST | Update content: Nightly completion now requires the D-1 account-level snapshot and retries account-stage failures so adjacent-day conversion detection is not silently skipped. -->
<!-- Update time: 2026-07-31 CST | Update content: 历史售前成交优先使用导入渠道，并通过明确客户别名补齐 2026 年 6 月两条账号关联。 -->
<!-- Update time: 2026-07-29 CST | Update content: 当前试用统计全部月份中状态正常且未过期的账号，无法解析销售归属时继续进入待归属。 -->
<!-- Update time: 2026-07-28 CST | Update content: 该实现已与 dim_platform_account 模型合并，详见 platform-account-table.md。 -->
<!-- Update time: 2026-07-28 CST | Update content: 成交版本恢复为环形占比图，按 dim_platform_account.opened_at 统计正式版成交；当前试用只统计未过期账号。 -->

> **已于 2026-07-28 合并**：本文描述的 `fact_current_customer_snapshot` 已下线。
> 档案字段统一存放在 `dim_platform_account`，每日等级历史改存窄表 `fact_account_level_daily`
> (`stat_date, account_id, level`)，成交表 `fact_current_customer_deal` 的键由 `account_key`
> (VARCHAR) 改为 `account_id` (BIGINT)。等级快照不再单独全量拉取 `get-list`，改由平台账号同步
> 一并写入。成交判定规则、渠道解析顺序、空快照与分页上限两条保护均保持不变。
> 迁移细节见 `platform-account-table.md`。

<!-- Update time: 2026-07-28 CST | Update content: 当前客户每日快照与成交识别的完整实施方案；快照写入与成交识别在同一事务内完成。 -->

# 当前客户每日快照与成交版本占比 — 实施方案

> **当前生效口径（2026-07-29 修订）**：业务已确认页面「开通时间」即试用转正式的成交时间。成交版本占比读取 `dim_platform_account`，筛选正式等级 `3,4,6,7,8,9,10,11`，按 `opened_at` 归入月份。当前试用读取最新 `fact_account_level_daily` 快照，统计 `level = 2`、`dim_platform_account.expires_at >= stat_date` 且 `dim_platform_account.status = 1` 的账号，不限制 `opened_at` 月份；更早开通但仍有效的正常试用账号也计入。销售负责人无法解析时归入「待归属」。下文的旧全量快照及 `fact_current_customer_deal` 是早期实施与兼容链路，当前看板不再读取。

## 1. 背景与要解决的问题

「售前与试用」看板上有两张饼图：**当前试用用户分布**、**成交版本占比**。它们目前的数据来自 `fact_presale_trial`（售前试用生命周期表），靠人工导入维护，不会自动更新。

需求是让这两张图**像积分看板一样每天自动更新**。

### 为什么不能直接接现有接口

页面上的「当前客户」用的是 `GET /api/current-customers`，它是 Node 服务端对上游客户管理系统（`COMPUTE_API_BASE_URL` + `x-token`）的**实时代理，不落任何库**：

- 每次请求现问上游，返回后即丢弃，`Cache-Control: no-store`
- 只能回答"这个账号**此刻**是什么版本"
- **无法回答"这个账号哪天从试用版变成正式版"**

而「成交版本占比」恰恰需要后者。732 个启航版客户里，本月新成交的可能只有 5 个，其余是历史存量——不知道变更日期就无法把这 5 个挑出来。

### 当前为何使用「开通时间」作为成交日期

业务重新核对上游字段后确认：当前客户页面的 `created_at`（落库为 `opened_at`）就是试用版转正式版的成交时间。因此 5–7 月历史成交可以从 `dim_platform_account` 中的正式版账号按 `opened_at` 统计，不需要等待连续两天快照。

### 结论

每天由平台账号同步刷新 `dim_platform_account`，并把等级固化到 `fact_account_level_daily`；成交版本占比直接使用维表的 `opened_at`。跨日版本变化识别继续保留，但不再是当前看板成交数据源。

---

## 2. 已确认的业务口径（不得自行更改）

| # | 决策项 | 结论 |
|---|---|---|
| 1 | 成交定义 | `dim_platform_account` 中的正式版账号计入成交；成交日 = `opened_at`；正式等级 = `3,4,6,7,8,9,10,11` |
| 2 | 正式版之间升级 | 启航版 → 卓越版**不计**成交 |
| 3 | 无试用直购 | 业务确认不存在，无需处理该分支 |
| 4 | 更新时间 | 每天**北京时间 06:00**，统计截至前一天的完整数据（与积分同步一致） |
| 5 | 渠道归属 | 按「销售负责人」关联人员渠道；姓名对不上查代称表；代称**可以只绑渠道**不绑人；两处都解析不到归「待归属」，**绝不模糊匹配** |
| 6 | 未确认渠道的花名 | 只接受销售花名册精确姓名；备注以「渠道未确认，暂归代理」开头的旧代称不参与解析，统一归「待归属」 |
| 7 | 复合写法 | `犀牛-代理（雪姐讲）` 这类算**前面那个主体**，括号里只是"谁讲的产品" |
| 8 | 地域团队名 | 华南直营 → 华南线下；杭州直营 / 武汉宸策 → 华东线下 |
| 9 | 饼图「按金额」 | **继续用旧的售前手工导入口径**（意向版本 × 标准价）。当前客户接口没有意向版本，算不出金额 |

### 正式版等级枚举

上游 `level` 字段映射见 `cockpit/server/currentCustomersApi.js` 的 `ACCOUNT_LEVEL_NAMES`：

```
1 个人版   2 试用版   3 企业版   4 旗舰版    5 免费版    6 卓越版
7 创世版   8 至尊版ultra   9 启航版   10 定制尊享版   11 双年版
```

- **试用版** = `2`
- **正式版（付费）** = `3, 4, 6, 7, 8, 9, 10, 11`
- **不算正式版** = `0`（上游未返回）、`1` 个人版、`2` 试用版、`5` 免费版

---

## 3. 数据库设计

迁移文件：`scripts/migrations/20260728_current_customer_snapshot.sql`
清单登记：`cockpit/server/migration-manifest.tsv`，插在 `20260724_crm_manual_sync_progress` 之后，phase = `customer`，required。

> 迁移执行器按分号切分语句，**不能使用 `DO $$` 块**，用 `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT` 保证幂等。

### 3.1 `fact_current_customer_snapshot` — 每日快照

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT identity | 主键 |
| `snapshot_date` | DATE NOT NULL | 快照日（北京自然日） |
| `account_key` | VARCHAR(120) NOT NULL | 上游账号标识，优先 `id`，缺失回落手机号 |
| `phone` | VARCHAR(50) | |
| `nick_name` | VARCHAR(200) | 负责人/账号名 |
| `company_name` | VARCHAR(200) | |
| `level` | SMALLINT NOT NULL | 版本等级 |
| `sales_manager` | VARCHAR(80) NULL | 销售负责人（可能是代称） |
| `customer_manager` | VARCHAR(80) NULL | 客成负责人 |
| `opened_at` | TIMESTAMP(0) NULL | 开通时间 |
| `expires_at` | TIMESTAMP(0) NULL | 服务到期 |
| `customer_id` | BIGINT NULL | 挂接 `dim_customer` 稳定客户身份 |
| `synced_at` | TIMESTAMP(0) NOT NULL | |

索引与约束：

- `UNIQUE (snapshot_date, account_key)` — 同日重复执行按此覆盖，手动补跑不产生重复行
- `INDEX (snapshot_date, level)` — 支撑按版本聚合
- `INDEX (customer_id)`，外键 → `dim_customer(customer_id)` `ON DELETE SET NULL`

### 3.2 `fact_current_customer_deal` — 兼容保留的成交事件

该表仍由同步链路维护，便于排查跨日版本变化，但当前看板不再读取。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT identity | 主键 |
| `account_key` | VARCHAR(120) NOT NULL | |
| `deal_date` | DATE NOT NULL | 成交日 = 观察到变化的快照日 |
| `from_level` / `to_level` | SMALLINT | 变化前后版本 |
| `nick_name` / `company_name` | VARCHAR | 便于回查 |
| `sales_manager` | VARCHAR(80) NULL | 保留原始写法，供读取时重新解析渠道 |
| `channel_key` | VARCHAR(50) NULL | 落库时解析的渠道，仅作兜底 |
| `customer_id` | BIGINT NULL | |
| `detected_at` | TIMESTAMP(0) NOT NULL | |

- **`UNIQUE (account_key)`** — 关键：保证同一账号只记首次成交
- `INDEX (deal_date)`

### 3.3 `dim_sales_alias` — 销售代称映射

| 列 | 类型 | 说明 |
|---|---|---|
| `alias_id` | BIGINT identity | 主键 |
| `alias_name` | VARCHAR(80) NOT NULL | 上游填写的代称原文 |
| `staff_id` | BIGINT NULL | 对应人员，渠道由该人员 `channel_key` 带出 |
| `channel_key` | VARCHAR(50) NULL | 直接绑定渠道（代称只代表某代理/团队时用） |
| `note` | VARCHAR(200) NULL | 来源说明 |
| `is_enabled` | SMALLINT NOT NULL DEFAULT 1 | |

- `UNIQUE (alias_name)`
- `CHECK (staff_id IS NOT NULL OR channel_key IS NOT NULL)` — 两者不能都为空
- 外键 `staff_id` → `dim_staff(staff_id)` `ON DELETE SET NULL`

### 3.4 全量种子同步

`docker/db-init-pg/ceo_dashboard_full.sql` 是空卷首次启动的唯一种子，**必须同步补三样**，否则新环境会出现"台账写了迁移已应用、但表不存在"：

1. 三张表的 `CREATE TABLE` + identity 序列（按字母序插在 `dim_staff` 前、`fact_customer_refund` 前）
2. 三个 `PRIMARY KEY` 约束（约束区）
3. 文件末尾追加索引与外键；`COPY public.schema_migrations` 数据块追加一行 `20260728_current_customer_snapshot`

---

## 4. 后端实现

### 4.1 新增文件

| 文件 | 职责 |
|---|---|
| `cockpit/server/currentCustomerSync.js` | 同步核心：全量分页拉取、落快照、比对识别成交、渠道解析 |
| `cockpit/server/currentCustomerSyncScheduler.js` | 06:00 定时器、手动同步 HTTP 处理器 |
| `cockpit/server/syncCurrentCustomers.js` | CLI 入口（`npm run sync:current-customers`） |
| `cockpit/server/currentCustomerStats.js` | 读取侧：试用渠道分布、本月成交明细 |

### 4.2 `currentCustomerSync.js` 关键导出

```js
TRIAL_LEVEL = 2
PAID_LEVELS = [3, 4, 6, 7, 8, 9, 10, 11]
isTrialLevel(level) / isPaidLevel(level)
beijingDateString(now)              // 北京自然日 YYYY-MM-DD
accountKeyOf(row)                   // id → phone → ''
toSnapshotRow(row, snapshotDate)    // 归一化，空时间落 NULL，纯日期补到秒
loadAllCurrentCustomers({...})      // 按 total 翻页，返回 {rows, total, pages, truncated}
persistCurrentCustomerSnapshot(connection, {snapshotDate, rows})
findPreviousSnapshotDate(connection, snapshotDate)
loadSalesChannelResolver(connection) // {staffByName, aliasByName}
resolveSalesChannel(salesManager, resolver)
findNewDeals({previousRows, currentRows, dealDate})  // 纯函数，便于测试
detectCurrentCustomerDeals(connection, {snapshotDate})
hasCurrentCustomerSnapshot(connection, snapshotDate)
runCurrentCustomerSync(connection, {now, config, pageSize, ...})
```

**分页**：上游单页上限 100，按返回的 `total` 翻页；最多 500 页（`MAX_PAGES`）做失控保护。

**两条硬保护，不满足即抛错不落库**：

1. 拉回 **0 条** → 不落库（空快照会被次日读成"全员降级"）
2. 翻到上限仍未取完（`truncated`） → 不落库（残缺快照会被次日读成大批版本变化）

**落库**：只使用上游真实 `id`，缺失时回落手机号；页面展示用的 `customer-{index}` 临时行标识不得进入快照键。`account_key` 为空的行丢弃并计入 `skipped`。同日补跑先删除当天旧行，再逐行写入本次完整结果，因此当天快照是替换而不是多次结果的并集。快照替换与成交识别放在同一个数据库事务中；任一行写入或成交识别失败都会整批回滚，避免当天残缺快照被定时器误判为已完成。

**兼容成交事件识别**（`findNewDeals`，当前看板不读取）：

```
前一快照日 level == 2  AND  当日 level ∈ PAID_LEVELS  →  成交
```

其余情况（新账号、正式版之间升级、仍是试用版）一律不算。写入时 `ON CONFLICT (account_key) DO NOTHING`，配合唯一键实现"只记首次"。

**渠道解析顺序**（`resolveSalesChannel`）：

```
1. dim_staff.staff_name 完全相等  → 该人员的 channel_key
2. dim_sales_alias.alias_name 完全相等，且备注不是「渠道未确认，暂归代理」 → 优先取所绑人员的 channel_key，否则取代称自身的 channel_key
3. 都没有 → null（待归属）
```

**不做任何模糊/包含匹配**。"陈总""吴总""雪姐"这类硬猜一次就会把几十上百个客户归错渠道。

### 4.3 `currentCustomerStats.js` 关键导出

```js
UNASSIGNED_CHANNEL_KEY = 'unassigned'   // 与前端常量保持一致
readLatestSnapshotDate(connection)
readCurrentTrialChannelCounts(connection, {snapshotDate, resolver})
readCurrentTrialOpenedByMonth(connection, {snapshotDate})
readMonthlyCurrentCustomerDeals(connection, {snapshotDate, monthStart, asOfDate, resolver})
readCurrentCustomerDelivery(connection, {monthStart, asOfDate})
```

三个设计要点：

- **试用分布统计最新 `fact_account_level_daily` 中 `level = 2`、`dim_platform_account.expires_at >= stat_date` 且 `dim_platform_account.status = 1` 的账号**，不限制 `opened_at` 月份；先在库里按 `sales_manager` 聚合（几百行），再在应用层解析渠道，避免把几千行明细拉进内存
- **按开通月份的明细是上面那批账号的重新分组**：`readCurrentTrialOpenedByMonth` 的谓词必须与 `readCurrentTrialChannelCounts` 逐条一致，只多一层 `GROUP BY to_char(opened_at,'YYYY-MM')`，否则各月之和不等于在试总数；`ORDER BY` 保证旧月份在前，前端据此把最近月份画在最右边
- **本月成交走 `conversionEvents.readMonthlyConversions`**，按「试用版 → 正式版」的跃迁日归月，不再用账号 `opened_at`
- **渠道在读取时重新解析**；只认人员表和花名册精确姓名，未确认简称留在「待归属」

`readCurrentCustomerDelivery` 返回：

```js
{
  available: bool,
  snapshotDate: 'YYYY-MM-DD',
  trialChannelCounts: [{channelKey, count}],
  trialOpenedByMonth: [{monthKey: 'YYYY-MM', count}],  // 旧月份在前
  deals: [...],
}
```

**尚无任何快照时 `available: false`**，前端据此继续走原有手工导入口径，功能刚上线不会把图清空。

### 4.4 接口接入

`cockpit/server/presaleTrialApi.js` 的 `readPresaleTrialPayload` 末尾追加：

```js
const currentCustomer = await readCurrentCustomerDelivery(connection, {
  monthStart: `${cutoffs.monthKey}-01`,
  asOfDate: cutoffs.asOfDate,
});
return { source: 'mysql', currentCustomer, ... };
```

`GET /api/presale-trials` 随之多返回 `currentCustomer` 块。

---

## 5. 定时任务与手动入口

`currentCustomerSyncScheduler.js` 复用 `computeSyncScheduler.js` 的 `msUntilNextBeijingTime` / `msUntilBeijingTimeToday`，行为与积分同步完全一致：

- 每天北京时间 **06:00** 触发
- 触发时先查当日快照是否已存在，存在则跳过（手动补跑过不重复抓）
- 失败后 **30 分钟重试一次**，再失败则等待次日
- 未配置 `COMPUTE_API_BASE_URL` / `COMPUTE_API_TOKEN` 时打印提示并跳过
- `timer.unref()`，不阻止进程退出

三个入口：

| 入口 | 位置 | 说明 |
|---|---|---|
| 定时器 | `cockpit/server.js` 的 `startServer()` 内调用 `startCurrentCustomerSyncScheduler()` | **仅生产（`node server.js`）生效** |
| CLI | `npm run sync:current-customers`（可加 `--page-size=`） | 首次建基线、补漏跑 |
| HTTP | `POST /api/current-customer-sync`，需业务数据写权限 | |

> **重要：开发环境（vite）不启动定时器。** 本地容器跑的是 `vite --host`，不执行 `server.js`，API 由 `cockpit/vite.config.js` 的中间件逐条注册。因此 HTTP 手动入口**必须同时注册到 `vite.config.js`**（与 `/api/compute-sync` 同款写法），否则本地调不通。定时器按积分同款保持开发环境不启动，避免本地反复打上游接口。

---

## 6. 前端改动

### 6.1 `cockpit/src/data/presaleTrialDelivery.js`

新增导出：

```js
UNASSIGNED_CHANNEL_KEY = 'unassigned'
applyCurrentTrialCounts(distribution, trialChannelCounts)
buildDealVersionBreakdown(deals)
```

`buildPresaleTrialSnapshot` 新增入参 `currentCustomer = null`，逻辑：

```js
const usesCurrentCustomerSnapshot = Boolean(currentCustomer?.available);
const distribution = usesCurrentCustomerSnapshot
  ? applyCurrentTrialCounts(baseDistribution, currentCustomer.trialChannelCounts)
  : baseDistribution;
```

`applyCurrentTrialCounts` 的三条规则：

1. **只覆盖 `count` 和 `currentTrials`**，`expectedAmountWan` 和 `versionBreakdown` 原样保留（金额沿用旧口径）
2. 快照里没出现的渠道**计 0**，而不是保留旧数量；真实快照中试用账号为 0 时，所有已有渠道同样归零，只有 `available: false` 才回退手工口径
3. 有待归属账号时**追加一个 `unassigned` 渠道**（名称「待归属」，金额 0），不摊进任何真实渠道

`conversionVersionBreakdown` 与 `conversionVersionBreakdownByChannel` 在快照可用时改由 `buildDealVersionBreakdown` 产出（`{key: 'level-9', name: '启航版', count: n}`，按数量降序）。

快照返回值新增 `usesCurrentCustomerSnapshot`、`currentCustomerSnapshotDate`、`currentCustomerDealCount`。

`loadPresaleTrialDashboard` 里构造**上月基线快照时显式传 `currentCustomer: null`**——快照口径只覆盖两张饼图，不参与环比。

### 6.2 `cockpit/src/components/DeliveryPanel.jsx`

只改两处副标题，让数据来源可见：

- 当前试用用户分布：`当前试用用户渠道构成 · 快照 {日期}`
- 成交版本占比：`{渠道} · 按当前客户开通时间统计本月成交 N个`；环形图中心显示总数，图例显示各正式版本数量与占比

### 6.3 历史成交渠道与客户身份修复（2026-07-31）

- `fact_presale_trial` 已维护 `channel_id` 的历史成交，渠道构成优先使用这条显式事实；平台
  `sales_manager` 只用于没有售前渠道事实的自动跃迁事件。这样 `代理-吴总`、`华南直营` 等
  平台代称不会把已知渠道降为「待归属」。
- 迁移 `20260731_presale_conversion_identity_channels` 为两条六月成交补充稳定客户别名：
  `广水乐尧纺织有限公司-主账号`、`杭州市第一人民医院&福客`。平台账号每日整表重建后，
  `resolveComputeCustomerIds` 会继续从别名表恢复 `customer_id`，不是一次性手改。
- 修复后六月成交渠道闭合为 52 个：线上 41、代理 7、华南线下 3、华东线下 1，待归属 0。

### 6.4 刻意**不改**的地方

- KPI「完成成交用户」仍走售前手工导入口径。它参与月度环比（`COMPARISON_DEFINITIONS`），换成新口径会让本月与上月跨两种口径比较
- 环图「按金额」及其下钻 `versionBreakdown` 保持旧口径
- 因此 **KPI 成交数与饼图成交数会不一致**，这是已知且刻意的，靠副标题区分

---

## 7. 代称映射数据

`scripts/migrations/20260728_sales_roster_channels.sql` 固化 2026-07-28 销售花名册中的 71 个精确姓名及渠道：线上 15 人、代理 5 人、华南线下 24 人、华东线下 27 人。迁移按 `alias_name` 幂等覆盖，同时同步已有同名 `dim_staff.channel_key`。

旧 `scripts/seed_sales_alias.sql` 数据仍保留审计痕迹，但备注以「渠道未确认，暂归代理」开头的行会被 `loadSalesChannelResolver` 排除，不再作为代理渠道兜底。待确认清单：

```sql
SELECT alias_name FROM dim_sales_alias WHERE note LIKE '渠道未确认，暂归代理%';
```

---

## 8. 测试

| 文件 | 覆盖 |
|---|---|
| `cockpit/server/currentCustomerSync.test.js` | 北京日期归档、等级判定、账号标识回落、快照归一化、成交判定（新账号/正式版升级都不算）、渠道解析优先级、分页、truncated 保护、未配置返回空 |
| `cockpit/server/currentCustomerStats.test.js` | 按销售聚合后解析渠道、待归属合并、无快照日不查库、读取时重新解析渠道、兜底回落、账号名为空回落公司名 |
| `cockpit/src/data/currentCustomerDelivery.test.js` | 数量覆盖但金额不变、缺席渠道计 0、待归属独立成渠道、空快照保持原分布、版本占比降序、快照可用/不可用两条路径 |

同时需**更新三处既有断言**（新增迁移必然触发）：

- `cockpit/scripts/migrate_database.test.js` 的迁移顺序期望数组，以及「下一条 phase 为 daily」改为「下一条为 `20260728_current_customer_snapshot`」
- `cockpit/server/migrationManifest.test.js` 的 `REQUIRED_SCHEMA_VERSIONS` 期望数组
- 种子完整性断言依赖 `docker/db-init-pg/ceo_dashboard_full.sql` 含新版本号（见 3.4）

验收标准：`cd cockpit && npm run verify`（lint + test + build）全绿。

---

## 9. 文档

- `doc/current-customer-dashboard.md` — 追加快照链路、成交口径、渠道归属、看板接线四节
- `doc/dashboard-data-aggregation.md` — 「售前与试用看板」段补一条口径说明
- `doc/README.md`、`cockpit/README.md` — 索引与运行说明

---

## 10. 上线步骤

```bash
# 1. 迁移（本地容器内，因为本机 env 指向 MySQL 口径）
docker exec -w /app ceodashboard2-cockpit-1 npm run db:migrate

# 2. 代称映射
docker exec -i ceodashboard-db psql -U postgres -d ceo_dashboard < scripts/seed_sales_alias.sql

# 3. 建立第一份快照（越早越好）
docker exec -w /app ceodashboard2-cockpit-1 npm run sync:current-customers
```

生产环境按交付包流程执行迁移，并**重新部署 `node server.js` 后定时器才生效**。

---

## 11. 已验证的实际结果（2026-07-28）

首次同步：58 页拉完 **5738 条**全部落库，0 条丢弃，与页面显示一致。

版本分布：

| 版本 | 数量 |
|---|---|
| 试用版 | 3036 |
| 免费版 | 1049 |
| 启航版 | 732 |
| 旗舰版 | 325 |
| 企业版 | 229 |
| 卓越版 | 220 |
| 其余 | 147 |

兼容成交事件表首次同步为 **0 条**（当时只有一份快照，无可比对项）。这不影响当前看板按 `opened_at` 读取历史月份成交。

试用版渠道分布（应用代称表后）：

| 渠道 | 数量 | 占比 |
|---|---|---|
| 线上 | 1030 | 33.9% |
| 待归属 | 1021 | 33.6% |
| 代理 | 925 | 30.5% |
| 华南线下 | 42 | 1.4% |
| 华东线下 | 18 | 0.6% |

待归属的 1021 条中 **1020 条是上游 `sales_manager` 为空**，另 1 条是演示账号。**只要上游填了名字，现在 100% 有归属。**

---

## 12. 遗留问题与风险

1. **历史月份受当前维表边界约束。** 看板能按 `opened_at` 统计 5–7 月，但只覆盖 `dim_platform_account` 中仍存在的正式版账号；已经从当前客户列表消失的账号无法补回。
2. **旧的未确认代理简称已改为待归属。** 因此代理数会下降、待归属会增加；不要为了追求渠道完整率恢复简称猜测。
3. **1020 个账号上游未填销售负责人**，占试用版三分之一。代称表救不了，需业务侧补录。
4. **KPI 成交数与饼图成交数不一致**（见 6.3），需要时另行决策是否统一。
5. **历史成交可以按开通时间回溯**，但受第 1 条“当前维表存量”限制，不等同于完整历史事件流水。
6. `dim_compute_level` 字典表缺 `11 双年版`，等级中文名以 `currentCustomersApi.ACCOUNT_LEVEL_NAMES` 为准，未依赖该字典表。
