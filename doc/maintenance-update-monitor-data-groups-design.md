<!-- Update time: 2026-08-03 CST | Update content: Reclassify CRM as production business data and make its independent sync publish revenue and targets from the August cutover. -->
<!-- Update time: 2026-07-31 CST | Update content: Drop the unrendered structureLabel and the redundant updateKind from the group payload; the row button now renders the backend updateLabel instead of re-deriving its text on the client. -->
<!-- Update time: 2026-07-31 CST | Update content: Treat department labor costs as an optional supplement so an empty supplement table does not erase valid channel-cost status. -->
<!-- Update time: 2026-07-31 CST | Update content: Retire the trial-extension feature — drop the delivery-panel extend action, POST /api/presale-trial-extensions, workbook sheet 33_试用延期, fact_presale_trial_extension and fact_presale_trial.total_extension_days. Trial expiry now has a single source: the imported base expiry date. -->
<!-- Update time: 2026-07-31 CST | Update content: Platform synchronization no longer writes derived opening facts; the monitor tracks only its compute, customer-account, daily usage, level snapshot, and conversion outputs. -->
<!-- Update time: 2026-07-31 CST | Update content: Shorten row actions to two Chinese characters and remove database-structure subtext from data-group names. -->
<!-- Update time: 2026-07-31 CST | Update content: Align the monitor with the current PostgreSQL business tables, add per-group actions and a production API update-all action, and isolate CRM as test-only. -->
<!-- Update time: 2026-07-22 CST | Update content: Retire the unused compute monthly target table; keep monitoring the synchronized compute fact group. -->
<!-- Update time: 2026-07-21 CST | Update content: Align the monitor with 16 live groups and 18 tables, including four presale lifecycle freshness groups; clarify that formal delivery remains separately monitored. -->
<!-- Update time: 2026-07-21 | Update content: computeSync group narrowed to 2 tables after legacy compute tables were dropped; removed dropped dead tables (sys_*, operation_log, import_error, AI config/interaction) from the exclusion notes. -->

# 数据更新看板数据组设计

更新时间: 2026-08-03 CST

更新内容: 按当前 PostgreSQL 结构整理 15 个业务数据组，并为每组提供平台同步、CRM 经营同步或对应维护入口。CRM 单独同步 23 类对象，并发布 2026 年 8 月起的回款与目标。

## 目标

数据更新看板用于判断预期按日或按月更新的业务数据是否到数，不承担数据库全部对象的结构盘点。数据组名称面向业务人员，副标题同时说明数据库结构类型和更新粒度。

更新看板不直接编辑表数据。API 数据组可从本页发起同步；Excel 或人工维护的数据组跳转到已有维护入口，不在监控表内另造一套编辑能力。

## 当前数据库结构

运行库对象会随迁移演进，更新看板不依赖数据库对象总数。基础表主要按前缀分为：

- `fact_*`：业务事实或业务事件数据。
- `biz_*`：目标、成本等业务配置数据。
- `dim_*`：部门、人员、渠道、版本等维度数据。
- `import_batch`、`admin_audit_log`、`user_session`、`schema_migrations`：导入、审计、会话和迁移数据。

只有具备明确更新责任的业务表进入更新看板。平台账号维表和 CRM 原始镜像作为同步任务的结构成员显示；CRM 成功同步还负责刷新对应经营事实。系统日志、会话、权限、迁移和视图不进入更新看板。

## 数据组

| 数据组 | 结构与来源 | 状态表 | 更新操作 |
|---|---|---|---|
| 日级经营回款 | 3 张经营事实表 · Excel | `v_revenue_gross_canonical` | 全量数据导入 |
| 公司月度回款 | 事实表 · Excel | `fact_revenue_channel_monthly.year_month` | 全量数据导入 |
| 回款订单 | 事实表 · Excel | `fact_revenue_order.stat_date` | 全量数据导入 |
| 目标数据 | 业务表 · 历史人工 / CRM | `biz_target_monthly.year_month` | 目标与预期（CRM 月份只读） |
| 渠道及人力成本 | 2 张业务表 · 人工维护 | `biz_channel_cost_monthly.year_month`、`biz_labor_cost_monthly.year_month` | 成本维护 |
| 版本销售 | 事实表 · Excel | `fact_version_sales_daily.stat_date` | 全量数据导入 |
| 续费数据 | 事实表 · Excel | `fact_renewal_daily.stat_date` | 全量数据导入 |
| 积分用量同步 | 3 张事实表 · 平台 API | `fact_compute_usage_daily.stat_date` | 同步平台 |
| 客户账号与转化识别 | 1 张维度表 + 4 张事实表 · 平台 API | `fact_platform_account_daily.stat_date`、`fact_account_level_daily.stat_date` | 同步平台 |
| CRM 经营数据 | 3 张镜像表 + 回款/目标映射 · CRM API | `crm_object_record.synced_at`、`crm_object_schema.captured_at`、`crm_sync_run.finished_at` | 单独同步经营数据 |
| 交付订单 | 事实表 · Excel | `fact_delivery_order.delivery_date` | 全量数据导入 |
| 交付目标 | 业务表 · 人工维护 | `biz_delivery_target_monthly.year_month` | 全量数据导入 |
| 售前试用主记录 | 事实表 · Excel | `fact_presale_trial.updated_at` | 售前试用维护 |
| 售前试用行为 | 事实表 · Excel | `fact_presale_trial_behavior.created_at` | 售前试用维护 |
| 售前人员归属 | 事实表 · Excel | `fact_presale_trial_assignment.created_at` | 售前试用维护 |

不单独监控：

- `fact_revenue_monthly_override` 和 `fact_customer_refund` 作为日级经营回款的关联结构展示，不单独告警。
- `fact_compute_platform_period`、`fact_compute_customer_summary_period` 是积分同步的周期汇总结构；`dim_platform_account`、`fact_account_level_daily` 和 `fact_current_customer_deal` 是账号同步与转化识别的关联结构。
- 废弃的 `fact_sales_member_monthly` 已由迁移删除，不存在独立数据组，也不再被运行时、清除或导入链路访问。
- 维度、导入日志、审计日志、会话、迁移台账和数据库视图。

## 后端数据模型

每个数据组显式配置：

- `key` 和业务名称。
- `type`：`daily`、`monthly` 或售前生命周期使用的 `freshness`。
- 一个或多个数据源，每个数据源包含表名和日期/月字段。
- `updateLabel`（按钮文案）和维护页目标 `updateTarget` 或同步任务标识 `syncKey`。前端直接渲染 `updateLabel`，不再自行推导文案。

单表数据组沿用现有查询。多表数据组分别执行只读聚合查询，再合并为一行：

- 任一表查询失败，数据组状态为“异常”。
- 任一必需表当年无记录，数据组状态为“无数据”；可选补充表为空不影响状态。
- 任一必需表落后，数据组状态为“延迟”。
- 全部必需表达到当前日期或月份，数据组状态为“已更新”或“本月有数据”。
- 记录数为各表当年记录数之和。
- 最新日期/月显示所有必需表中最早的最新值，以暴露最慢的数据源。

成本组中，`biz_channel_cost_monthly` 是状态与最新月份的必需来源；`biz_labor_cost_monthly` 仅补充市场部、交付部等独立部门人力成本，其为空表示未单独维护部门成本，不代表渠道成本缺失。两表已有记录仍共同计入记录数。

查询保持按用户选择年份过滤，不读取其它年份记录数。配置采用显式白名单，不从 `information_schema` 自动生成，避免把日志、维度或未来临时表误判为必须更新的数据组。

## 前端展示

- 数据组列只显示业务名称，不显示数据库结构、来源或粒度副文案。
- 沿用现有状态、最新日期/月、记录数和落后天数列。
- “更新”列使用两个汉字的紧凑操作文案：`导入`、`同步`、`目标`、`成本`。API 行直接启动对应任务，Excel/人工行跳转到现有维护页。
- 页首“更新全部正式 API 数据”当前只启动平台完整同步。平台积分、客户账号、账号日级与等级快照和转化识别来自同一个上游任务，因此两个平台数据组共用同一按钮；该任务不写开户日报。
- CRM 显示为“CRM 经营数据”，使用独立同步按钮，不包含在平台“更新全部”；仅 23 类对象全部成功后原子刷新 2026-08 起的回款与目标。
- 保持当前隐藏“数据表”列的界面决定，不恢复底层表名列。
- 移除旧的大块 CRM 同步面板，只保留行内操作和简短状态反馈；继续复用现有维护页按钮和表格样式。

## 测试与验证

- 后端测试覆盖 15 个数据组、当前平台/CRM 结构和更新动作，并确认已删除的旧版兼容表未成为独立数据组。
- 新增多表数据组测试，覆盖记录数求和、最早最新值、任一表为空、延迟和异常的最差状态合并规则。
- 保留按年份查询、日级、月度、空数据和异常状态测试。
- 前端回归测试确认数据组副标题读取后端结构说明，且“数据表”列仍然隐藏。
- 运行专项测试、全量测试、lint 和生产构建。
- 前端更新后刷新 Docker 中运行的 `ceodashboard-cockpit` 页面，验证数据更新看板真实接口和页面展示；不修改数据库数据。
