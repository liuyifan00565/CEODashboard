# 算力 Token 用量建表说明

更新时间: 2026-07-29 CST
更新内容: 定时落库主窗口由「本月至今」改为**近 30 个完整日**（至 D-1），与后台管理系统「近 30 日」同口径；
          30 天客户列表复用主窗口结果不再重复请求；同报告日清理条件不再锁 `start_time`。

更新时间: 2026-07-27 CST
更新内容: `fact_compute_customer_snapshot` 增列健康分输入——`user_id`、近 7/30 天用量、
          `last_used_date`、近 365 天算力充值聚合（迁移 `20260727_compute_customer_health`）；
          客户明细改单次大页拉取，不再翻页。

更新时间: 2026-07-17 11:50:00 CST
更新内容: 定时落库窗口固定截止北京时间 D-1 完整日，月初自动回落到上月完整月。

更新时间: 2026-07-09 18:26:37 CST
更新内容: 根据外部 token/算力接口建表说明新增本地 MySQL 落库表结构，并说明与现有算力页展示表的兼容关系。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 新增外部算力 API 定时落库脚本说明；客户快照唯一键加入 `level`，缺失版本等级按 0 落库，避免重复同步和试用/正式版本合并误判。

更新时间: 2026-07-16 12:06:00 CST
更新内容: 定时落库脚本默认窗口改为本月自然月至当前时间，和首页本月开户数口径保持一致。

## 建表脚本

建表脚本位于 `scripts/create_compute_token_usage_tables.sql`，可在 `ceo_dashboard` 库重复执行。

脚本来源字段对应桌面文档 `token_usage_api_readme.md` 中两个接口：

- `GET /api/v1/customer-management/getPlatformBoard`
- `GET /api/v1/customer-management/getCustomerBoardList`

## 表结构

本次新增/补齐以下表：

- `dim_compute_level`：版本等级枚举，记录 1 到 10 的版本名称。
- `fact_compute_platform_period`：平台周期汇总，对应 `getPlatformBoard.data` 的 `total`、`incr`、`deduct` 等周期字段。
- `fact_compute_usage_daily`：日维度算力明细，对应 `last_30_day_details` 与 `last_30_day_pool`；保留现有算力页使用的 `usage_points`、`added_points`、`capacity_points`、`target_points`，并补充接口原始字段 `deduct_points`、`incr_points`、`pool_points`、`ocr_deduct_points`、`voc_deduct_points`、`video_deduct_points`、`reply_intercept_deduct_points`、`dialogue_test_deduct_points`。
- `fact_compute_customer_summary_period`：客户周期汇总，对应 `getCustomerBoardList.data` 顶层汇总字段和 `customer_list.total`。
- `fact_compute_customer_snapshot`：客户排行/快照，对应 `customer_list.list`。
- `fact_compute_level_deduct_period`：版本等级周期消耗，对应 `level_deduct_details.details`。
- `fact_compute_usage_range_period`：用量区间客户数，对应 `range_customer_details.details`。

## 主键与 Upsert 口径

- `fact_compute_platform_period` 使用 `(start_time, end_time)` 作为周期唯一键。
- `fact_compute_usage_daily` 新库使用 `stat_date` 唯一键；旧库如果已存在该表，脚本只补字段和索引，不强制重建数据。
- `fact_compute_customer_summary_period` 使用 `(start_time, end_time)` 作为周期唯一键。
- `fact_compute_customer_snapshot` 另存健康分输入列：`user_id`（外部平台稳定主键，也是关联充值流水的唯一途径）、`deduct_points_7d` / `deduct_points_30d`（近 7/30 个完整日窗口用量，与整月累计 `deduct_points` 并存）、`last_used_date`（来自 `/api/v1/power/unused-customers`，NULL 表示开户后从未使用）、`recharge_points_365d` / `recharge_count` / `last_recharged_at`（来自 `/api/v1/recharge/history`，只统计 `recharge_type = 充值点数` 且金额为正的流水）。口径与用途见 `compute-customer-health-score.md`。
- `fact_compute_customer_snapshot` 使用 `(snapshot_date, phone, nick_name, level)` 做客户快照唯一键，兼容手机号已脱敏但客户名可区分的场景，同时保留同一客户在试用版和正式版之间的合法差异；接口未返回 `level` 时统一写入 0，避免唯一键中的 `NULL` 失效。
- `fact_compute_level_deduct_period` 使用 `(start_time, end_time, level)` 作为唯一键。
- `fact_compute_usage_range_period` 使用 `(start_time, end_time, usage_range)` 作为唯一键。

## 展示兼容关系

现有算力页后端查询仍使用以下旧展示字段：

- `usage_points`：算力用量
- `added_points`：新增算力
- `capacity_points`：容量/余额
- `target_points`：目标用量

外部接口同步任务写入 `fact_compute_usage_daily` 时，应同步写入：

- `deduct_points` 与 `usage_points`
- `incr_points` 与 `added_points`
- `pool_points` 与 `capacity_points`

这样可以让新接口原始字段和现有算力页展示同时可用。`avg_ai_reply_rate` 在新周期/快照表中保留接口原始值；若接口返回 0 到 1 的小数，展示层统一乘以 100。

## 定时同步脚本

服务端配置好 `COMPUTE_API_BASE_URL`、`COMPUTE_API_TOKEN`、数据库连接变量后，可在 `cockpit/` 目录执行：

```bash
npm run sync:compute -- --page-size=500
```

脚本默认读取北京时间 **D-1 23:59:59 往前数 30 个完整日**的滚动窗口（`buildComputeSyncWindow`），写入上述周期、日级、客户快照、版本消耗和用量区间表。该窗口与后台管理系统 `/lmr/hmanager/#/computingDashboard` 的「近 30 日」、以及接口自身的 `last_30_day_details` 同口径；窗口长度恒为 30 天，不再随月份长短变化，也不再出现每月 1 日只有 1 天的极端窗口。

主窗口既是平台周期汇总的窗口，也直接作为客户健康分的「近 30 天」输入，因此不再单独请求一次 30 天客户列表（`board30d` 复用主窗口结果）。**若日后再改主窗口口径，必须把 30 天客户列表改回独立请求**——健康分、归因与到期冻结全部建在滚动 30 天上。

所有写入均使用唯一键 upsert，重复执行同一窗口不会重复插入同一条业务记录。周期汇总表主键是 `(start_time, end_time)`，因此同一报告日再次执行时会按报告日整天清理、只保留本次写入的那一行——口径变更导致同一天出现两行 `end_time` 相同而 `start_time` 不同的记录时，读取侧（`ORDER BY end_time DESC LIMIT 1`）会在两套口径间随机取值。
