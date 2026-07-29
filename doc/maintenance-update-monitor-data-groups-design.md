<!-- Update time: 2026-07-22 CST | Update content: Retire the unused compute monthly target table; keep monitoring the synchronized compute fact group. -->
<!-- Update time: 2026-07-21 CST | Update content: Align the monitor with 16 live groups and 18 tables, including four presale lifecycle freshness groups; clarify that formal delivery remains separately monitored. -->
<!-- Update time: 2026-07-21 | Update content: computeSync group narrowed to 2 tables after legacy compute tables were dropped; removed dropped dead tables (sys_*, operation_log, import_error, AI config/interaction) from the exclusion notes. -->

# 数据更新看板数据组设计

更新时间: 2026-07-22 CST

更新内容: 按当前运行库的事实表与业务表整理数据更新看板，将 17 张需要检查更新时效的业务表归并为 15 个业务数据组，正式交付与售前生命周期分组监控，排除人工纠正表的独立告警。

## 目标

数据更新看板用于判断预期按日或按月更新的业务数据是否到数，不承担数据库全部对象的结构盘点。数据组名称面向业务人员，副标题同时说明数据库结构类型和更新粒度。

更新看板始终只读，不修改数据库表结构、维护页保存、Excel 导入、权限或经营看板取数口径。

## 当前数据库结构

运行库对象会随迁移演进，更新看板不依赖数据库对象总数。基础表主要按前缀分为：

- `fact_*`：业务事实或业务事件数据。
- `biz_*`：目标、成本等业务配置数据。
- `dim_*`：部门、人员、渠道、版本等维度数据。
- `import_batch`、`admin_audit_log`、`user_session`、`schema_migrations`：导入、审计、会话和迁移数据。

只有具备明确日级或月度到数预期的 `fact_*` 和 `biz_*` 表进入更新看板。维度、系统、日志、会话、迁移和视图不进入更新看板。

## 数据组

| 数据组 | 结构与粒度 | 监控表 |
|---|---|---|
| 日级经营回款 | 事实表 · 日级数据 | `fact_revenue_daily.stat_date` |
| 公司月度回款 | 事实表 · 月度数据 | `fact_revenue_channel_monthly.year_month` |
| 回款订单 | 事实表 · 日级数据 | `fact_revenue_order.stat_date` |
| 目标数据 | 业务表 · 月度数据 | `biz_target_monthly.year_month` |
| 渠道及人力成本 | 2 张业务表 · 月度数据 | `biz_channel_cost_monthly.year_month`、`biz_labor_cost_monthly.year_month` |
| 开户数 | 事实表 · 日级数据 | `fact_opening_account_daily.stat_date` |
| 版本销售 | 事实表 · 日级数据 | `fact_version_sales_daily.stat_date` |
| 续费数据 | 事实表 · 日级数据 | `fact_renewal_daily.stat_date` |
| 积分同步数据 | 2 张事实表 · 日级数据 | `fact_compute_usage_daily.stat_date`、`fact_compute_customer_snapshot.snapshot_date` |
| 交付订单 | 事实表 · 日级数据 | `fact_delivery_order.delivery_date` |
| 交付目标 | 业务表 · 月度数据 | `biz_delivery_target_monthly.year_month` |
| 售前试用主记录 | 事实表 · 生命周期数据 | `fact_presale_trial.updated_at` |
| 售前试用行为 | 事实表 · 生命周期数据 | `fact_presale_trial_behavior.created_at` |
| 售前人员归属 | 事实表 · 生命周期数据 | `fact_presale_trial_assignment.created_at` |
| 售前延期流水 | 事实表 · 生命周期数据 | `fact_presale_trial_extension.created_at` |

不单独监控：

- `fact_revenue_monthly_override`：目标维护产生的部门月度实际回款人工纠正记录，没有固定自动更新频率。
- 废弃的 `fact_sales_member_monthly` 已由迁移删除，不存在独立数据组，也不再被运行时、清除或导入链路访问。
- 维度、导入日志、审计日志、会话、迁移台账和数据库视图。

## 后端数据模型

每个数据组显式配置：

- `key`、业务名称、数据库结构说明。
- `type`：`daily`、`monthly` 或售前生命周期使用的 `freshness`。
- 一个或多个数据源，每个数据源包含表名和日期/月字段。

单表数据组沿用现有查询。多表数据组分别执行只读聚合查询，再合并为一行：

- 任一表查询失败，数据组状态为“异常”。
- 任一必需表当年无记录，数据组状态为“无数据”。
- 任一必需表落后，数据组状态为“延迟”。
- 全部必需表达到当前日期或月份，数据组状态为“已更新”或“本月有数据”。
- 记录数为各表当年记录数之和。
- 最新日期/月显示所有必需表中最早的最新值，以暴露最慢的数据源。

查询保持按用户选择年份过滤，不读取其它年份记录数。配置采用显式白名单，不从 `information_schema` 自动生成，避免把日志、维度或未来临时表误判为必须更新的数据组。

## 前端展示

- 数据组列继续显示业务名称。
- 第二行改为数据库结构和粒度，例如“事实表 · 日级数据”“2 张业务表 · 月度数据”“5 张事实表 · 日级数据”。
- 沿用现有状态、最新日期/月、记录数和落后天数列。
- 保持当前隐藏“数据表”列的界面决定，不恢复底层表名列。
- 不新增卡片、按钮、筛选或视觉变体，继续复用现有维护页玻璃表格样式。

## 测试与验证

- 后端测试覆盖 15 个数据组的名称、结构说明和 17 张表映射，并确认已删除的旧版兼容表未成为独立数据组。
- 新增多表数据组测试，覆盖记录数求和、最早最新值、任一表为空、延迟和异常的最差状态合并规则。
- 保留按年份查询、日级、月度、空数据和异常状态测试。
- 前端回归测试确认数据组副标题读取后端结构说明，且“数据表”列仍然隐藏。
- 运行专项测试、全量测试、lint 和生产构建。
- 前端更新后刷新 Docker 中运行的 `ceodashboard-cockpit` 页面，验证数据更新看板真实接口和页面展示；不修改数据库数据。
