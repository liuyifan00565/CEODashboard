# 积分 Token 用量建表说明

更新时间: 2026-07-23 CST
更新内容: 客户快照新增 `customer_id` 外键，与客户主档共用同一套稳定客户身份；同一客户的多个积分账号共享同一 ID。

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17；本文的积分表结构与唯一键口径不变，但
          `scripts/create_compute_token_usage_tables.sql` 是迁移前的 MySQL 建表脚本，Postgres
          库的现行结构以 `scripts/postgres/baseline.sql` 为准。

更新时间: 2026-07-17 11:50:00 CST
更新内容: 定时落库窗口固定截止北京时间 D-1 完整日，月初自动回落到上月完整月。

更新时间: 2026-07-09 18:26:37 CST
更新内容: 根据外部 token/积分接口建表说明新增本地 MySQL 落库表结构，并说明与现有积分页展示表的兼容关系。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 新增外部积分 API 定时落库脚本说明；客户快照唯一键加入 `level`，缺失版本等级按 0 落库，避免重复同步和试用/正式版本合并误判。

更新时间: 2026-07-16 12:06:00 CST
更新内容: 定时落库脚本默认窗口改为本月自然月至当前时间，和首页本月开户数口径保持一致。

## 建表脚本

建表脚本位于 `scripts/create_compute_token_usage_tables.sql`，是迁移到 Postgres 之前的 MySQL 建表脚本；Postgres 库的现行结构基线为 `scripts/postgres/baseline.sql`。

脚本来源字段对应桌面文档 `compute_points_api_readme.md` 中两个接口：

- `GET /api/v1/customer-management/getPlatformBoard`
- `GET /api/v1/customer-management/getCustomerBoardList`

## 表结构

本次新增/补齐以下表：

- `dim_compute_level`：版本等级枚举，记录 1 到 10 的版本名称。
- `fact_compute_platform_period`：平台周期汇总，对应 `getPlatformBoard.data` 的 `total`、`incr`、`deduct` 等周期字段。
- `fact_compute_usage_daily`：日维度积分明细，对应 `last_30_day_details` 与 `last_30_day_pool`；保留现有积分页使用的 `usage_points`、`added_points`、`capacity_points`、`target_points`，并补充接口原始字段 `deduct_points`、`incr_points`、`pool_points`、`ocr_deduct_points`、`voc_deduct_points`、`video_deduct_points`、`reply_intercept_deduct_points`、`dialogue_test_deduct_points`。
- `fact_compute_customer_summary_period`：客户周期汇总，对应 `getCustomerBoardList.data` 顶层汇总字段和 `customer_list.total`。
- `fact_compute_customer_snapshot`：客户排行/快照，对应 `customer_list.list`。
- `fact_compute_level_deduct_period`：版本等级周期消耗，对应 `level_deduct_details.details`。
- `fact_compute_usage_range_period`：用量区间客户数，对应 `range_customer_details.details`。

## 主键与 Upsert 口径

- `fact_compute_platform_period` 使用 `(start_time, end_time)` 作为周期唯一键。
- `fact_compute_usage_daily` 新库使用 `stat_date` 唯一键；旧库如果已存在该表，脚本只补字段和索引，不强制重建数据。
- `fact_compute_customer_summary_period` 使用 `(start_time, end_time)` 作为周期唯一键。
- `fact_compute_customer_snapshot` 使用 `(snapshot_date, phone, nick_name, level)` 做客户快照唯一键，兼容手机号已脱敏但客户名可区分的场景，同时保留同一客户在试用版和正式版之间的合法差异；接口未返回 `level` 时统一写入 0，避免唯一键中的 `NULL` 失效。
- `fact_compute_level_deduct_period` 使用 `(start_time, end_time, level)` 作为唯一键。
- `fact_compute_usage_range_period` 使用 `(start_time, end_time, usage_range)` 作为唯一键。

## 与客户主档的客户身份对齐

迁移 `20260723_compute_customer_identity`（PostgreSQL）给 `fact_compute_customer_snapshot` 增加可空外键 `customer_id`，指向 `dim_customer`，`ON DELETE SET NULL ON UPDATE CASCADE`；`docker/db-init-pg/ceo_dashboard_full.sql` 的全量种子同步补齐同一结构，空数据卷首次初始化即带该列。积分页展示的客户 ID 与客户主档是同一个稳定身份，客户主档的 ID 变化会级联到积分快照。

`customer_id` 不进入快照唯一键：快照仍以 `(snapshot_date, phone, nick_name, level)` 区分账号，同一签约客户名下的多个积分账号/店铺共享同一个 `customer_id`，形成一对多关系。

解析由 `server/computeCustomerIdentity.js` 的 `resolveComputeCustomerIds` 统一负责，迁移脚本本身不回填，避免出现第二套名称归一口径。规则与客户主档完全一致：积分客户名经 `normalizeCustomerName`（NFKC、去零宽、去全部空白、ASCII 转小写）归一后，在 `dim_customer.canonical_name` 与 `dim_customer_alias.alias_name` 中做精确查找，只有唯一命中才写入；未命中或归一后指向多个客户身份的名称保持为空，不按最早/最新记录或自增 ID 猜测。

每次解析都先把全表 `customer_id` 清空再重算，因此客户主档删除客户或改名后，旧关联会同步消失。解析在两个时机触发：

- 积分同步落库客户快照之后（`writeComputeTokenUsage`），定时任务每日自动生效。
- 客户业务工作簿导入写完主档之后（`persistCustomerWorkbook`），新导入的客户立即挂到已有积分快照上。

积分客户名多为店铺名（如 `一本官方旗舰店-开心图书-周维`），与签约客户名往往不同名，默认匹配不上属正常。要把某个积分账号挂到客户主档的客户上，在 `dim_customer_alias` 中把该店铺名登记为该客户的别名即可，下次同步或客户工作簿导入后自动生效。

## 展示兼容关系

现有积分页后端查询仍使用以下旧展示字段：

- `usage_points`：积分用量
- `added_points`：新增积分
- `capacity_points`：容量/余额
- `target_points`：目标用量

外部接口同步任务写入 `fact_compute_usage_daily` 时，应同步写入：

- `deduct_points` 与 `usage_points`
- `incr_points` 与 `added_points`
- `pool_points` 与 `capacity_points`

这样可以让新接口原始字段和现有积分页展示同时可用。`avg_ai_reply_rate` 在新周期/快照表中保留接口原始值；若接口返回 0 到 1 的小数，展示层统一乘以 100。

## 定时同步脚本

服务端配置好 `COMPUTE_API_BASE_URL`、`COMPUTE_API_TOKEN`、数据库连接变量后，可在 `cockpit/` 目录执行：

```bash
npm run sync:compute -- --page-size=500
```

脚本默认读取北京时间报告月首日至 D-1 23:59:59 的完整窗口，写入上述周期、日级、客户快照、版本消耗和用量区间表；每月 1 日的报告日属于上月，因此自动同步上月完整月。所有写入均使用唯一键 upsert，重复执行同一窗口不会重复插入同一条业务记录；同一报告日再次执行时，周期汇总表会替换该日旧 `end_time` 快照，避免定时任务多跑后堆叠同日周期记录。
