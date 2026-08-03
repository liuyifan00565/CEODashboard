更新时间: 2026-08-03 CST
更新内容: 明确空卷种子的内容边界（只允许结构和参考数据），并新增 pre-commit 门禁
          `cockpit/scripts/check_seed_business_data.mjs` 拦截业务数据行。

更新时间: 2026-08-03 CST
更新内容: 新增 CRM 上游缺失标记与目标来源字段；2026-08 起 CRM 原子发布经营回款与目标，人工目标写入被拒绝。

更新时间: 2026-07-31 CST
更新内容: 对齐运行库与空卷种子结构。删除孤儿表 `ai_user_profile`（直接建在运行库、无迁移脚本、全仓库零引用）；
          修正 `docker/db-init-pg/ceo_dashboard_full.sql` 里两处与迁移链不一致的残留——移除已被
          `20260728_drop_superseded_compute_tables` 下线的 `fact_compute_usage_range_period`，并把
          `fact_current_customer_deal.detected_at` 改回 `20260728_reconcile_account_level_history` 定义的 `synced_at`。
          两处的台账行都已存在，迁移不会重跑，因此只能在种子文件里直接修。
          现空卷种子含 50 张表、6 个视图，与运行库结构逐列一致。

更新时间: 2026-07-31 CST
更新内容: 目标维护读取各部门原始月度目标以支持父子部门分别填写；全年输入保留已有月份并只向空白月份分配余额，经营汇总继续用 v_target_monthly_effective 避免重复。

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17（`pgvector/pgvector:pg17` 镜像，向量能力留给后续 RAG 层，当前未使用）；空卷种子改为 `docker/db-init-pg/ceo_dashboard_full.sql`，结构基线为 `scripts/postgres/baseline.sql`，自增主键改为 identity，备份改用 `pg_dump`，验收 SQL 转为 Postgres 方言。

更新时间: 2026-07-21 CST
更新内容: 新增数据维护完整性、稳定客户身份、账号人员关联和历史事实归属迁移；删除废弃人员月表，修复正式交付目标唯一键，并同步 fresh init 与 manifest。

更新时间: 2026-07-21
更新内容: 迁移 `20260721_drop_dead_tables` 与 `20260721_drop_legacy_compute_tables` 删除 16 张无引用死表/旧积分表；新增 `scripts/check_init_drift.sh` 漂移检查——初始化 dump 装载后重放全部 manifest 迁移必须零结构变化，改动任一侧后本地执行 `bash scripts/check_init_drift.sh` 验证两者同步。

更新时间: 2026-07-17 23:40 CST
更新内容: 人员级目标口径移除，渠道人员下钻只展示人员回款。

更新时间: 2026-07-17 16:50 CST
更新内容: 目标维护补齐金额、开户数、订单数闭环，并在公司月度/真实订单权威年份禁止写入不会生效的实际覆盖值。

更新时间: 2026-07-17 16:40 CST
更新内容: `20260717_operating_maintenance_health` 引入人工退款 NULL/0 语义、事实退款兜底、来源 RESTRICT 外键及维护删除引用保护。

更新时间: 2026-07-17 15:40 CST
更新内容: v_target_monthly_effective 改为仅非空父组织目标行覆盖后代；全 0 父行不再遮蔽子组织目标。

更新时间: 2026-07-17 14:50 CST
更新内容: 完整初始化补齐外部积分周期汇总、客户快照和用量分布终态表；结构检查新增积分迁移版本与运行时列，确保新库和清空后看板可渲染合法空态。

更新时间: 2026-07-17 12:15 CST
更新内容: 登录体系升级为超级管理员、管理员、员工三角色，增加强制改密、账户生命周期、显式能力位和管理审计；生产环境默认关闭自动登录。

更新时间: 2026-07-15 16:25 CST
更新内容: 数据库结构改为统一迁移命令管理；生产、开发和导入请求不再执行 DDL，启动前校验迁移版本。

# 数据库完整性与统一回款聚合

更新时间: 2026-07-15 15:18:00 CST
更新内容: 登录无会话时默认自动进入有权限的 `admin` 账号；退出登录后临时跳过自动登录，方便手动测试 `lyf` 等其它账号。

更新时间: 2026-07-15 12:08:00 CST
更新内容: 登录权限新增 `dim_role` 角色表，`admin` 可访问数据维护，`lyf` 不可访问数据维护；登录返回权限用于隐藏入口并保护维护接口。

更新时间: 2026-07-14 19:02:00 CST
更新内容: 公司月度事实新增每月一个 `structure` 展示项；它只展示已包含在 total 中的特殊渠道金额，不参与主 KPI、统一回款选源、退款分摊或渠道成本。

更新时间: 2026-07-14 18:32:40 CST
更新内容: 新增父组织优先的有效目标视图；按自然年统一三类回款来源，建立金额守恒分摊与“成本维护优先、导入退款兜底”的统一退款视图；显式零值 total 同样会锁定该年公司月度来源。

更新时间: 2026-07-14 17:09:11 CST
更新内容: 建立部门月度回款覆盖表、组织闭包与统一毛回款视图，补齐自然唯一键、迁移台账和应用写入表自增主键。

## 本次解决的问题

- 目标维护曾同时读取 `fact_revenue_daily` 和 `fact_sales_member_monthly`，人员月表会覆盖日报，导致目标页与成本页、经营总览不一致。
- 目标维护的部门月度完成值曾作为 `manual_department` 汇总行写进日报事实表；成本页和看板直接汇总时，会把汇总行与人员明细重复相加。
- 退款按渠道分摊后曾把负数截断为 0，退款大于毛回款时总额不守恒。
- 公司月度事实只按来源行哈希去重，更换文件名后可能写入同月多个 total 或重复渠道行。
- 多张写入表由应用执行 `MAX(id)+1` 生成主键，并发保存或导入可能拿到相同 ID。
- 运行库与空库初始化结构存在漂移，且没有迁移台账。

## 统一业务口径

1. `biz_target_monthly.target_amount_yuan` 是部门月度目标。
2. `fact_revenue_channel_monthly` 是公司月度导入事实：`total` 行是月度毛回款和退款权威总额，`channel` 行只提供四渠道原始占比，`structure` 行只记录已包含在 total 中的特殊渠道展示金额。
3. `fact_revenue_order.sales_amount_yuan` 是真实订单毛回款，`refund_amount_yuan` 是订单导入退款。
4. `fact_revenue_daily.recovered_amount_yuan` 是日级毛回款明细。
5. `fact_revenue_monthly_override.recovered_amount_yuan` 是目标维护录入的部门月度毛回款覆盖值。

从 2026-08 起，`biz_target_monthly.source_system='crm'` 标识纷享销客目标，`source_row_hash` 记录参与汇总的目标记录。CRM 发布前会清除该月及之后的旧目标；页面保存和 Excel 导入不得写入 CRM 权威月份。`crm_object_record.source_absent_at` 保留全量查询中已不再出现记录的审计状态，经营映射只读取当前仍存在的记录。
6. `biz_channel_cost_monthly.refund_amount_yuan` 是可空的人工退款覆盖：非 `NULL` 时优先（包括明确 `0`），`NULL` 时回退已选收入事实中的退款。
7. 净实际回款 = 统一毛回款 - 统一退款。
8. 运营成本和人力成本不从实际回款中扣减，只参与总成本和费比。

`fact_revenue_channel_monthly` 只允许三种层级/渠道组合：`total + channel_id IS NULL`、`channel + channel_id IS NOT NULL` 或 `structure + channel_id IS NULL`。虚拟列 `scope_channel_id` 将 total/structure 固定映射为 `0`、channel 映射为真实渠道 ID，唯一键 `year_month + record_level + scope_channel_id` 保证每月只有一个 total、每月每渠道只有一行且每月最多一个 structure。渠道外键使用 `ON DELETE RESTRICT`，避免渠道删除后产生不合法的空渠道明细。

## 部门月度覆盖表

`fact_revenue_monthly_override` 以 `year_month + department_id` 为唯一业务键。页面保存和 Excel 导入都使用原子 upsert，不再执行“先查最大主键再插入”，也不再在业务请求中修改表结构。

覆盖规则：

- 某部门某月没有覆盖值时，使用该部门及人员的日报明细。
- 有覆盖值时，该值替代本部门及所有下级组织同月日报明细。
- 父、子组织同月都存在覆盖值时，只采用最上层父组织覆盖值，避免重复。
- 覆盖值为 0 仍表示明确覆盖，不能回退到日报。

## 数据库聚合视图

- `v_department_closure`：组织后代到祖先的闭包关系，包含组织自身。
- `v_target_monthly_effective`：只保留部门级月度目标；同月父、子组织都有目标时，父组织目标覆盖其所有后代目标——但仅限父行有实际内容（金额、开户目标、订单目标任一非 0）；全 0 的父组织行视同未设目标，不遮蔽子组织。经营总览和目标维护的「所有组织」汇总遵循该有效口径，避免父子目标重复累加；目标维护的部门输入行则读取 `biz_target_monthly` 原始部门记录，使父、子部门各自保存的 12 个月目标都能独立回显。
- `v_revenue_monthly_effective_override`：过滤掉已被上级覆盖的子组织月度覆盖值。
- `v_revenue_company_monthly_allocated`：先汇总每月 `total` 权威毛回款和退款，再按 `channel` 原始占比分配到渠道；`structure` 明确排除在权威总额与分摊权重之外。各渠道保留两位小数，按 `channel_id` 排序的最后一个渠道承接尾差，因此渠道合计与 total 精确相等。某指标的渠道权重合计为 0 时优先借用另一指标的渠道占比，两项权重都为 0 时由最后一渠道承接该指标总额。total 没有渠道行时一律生成 `channel_id/department_id = NULL` 的“未归属”记录；即使毛回款和退款都是 0，也作为显式事实保留并参与年度选源。
- `v_revenue_gross_canonical`：按自然年选择唯一毛回款源。该年存在有效公司月度分摊时，整年只使用公司月度源；否则该年存在 `stat_date` 非空的真实订单时，整年只使用订单 `sales_amount_yuan`；否则使用日报与有效部门月度覆盖。
- `v_revenue_refund_canonical`：按“月 + 渠道”优先读取成本表中非 `NULL` 的人工退款；成本行存在但退款为 `NULL` 仍回退当前自然年已选收入源。公司月度源使用分摊退款，订单源按月渠道聚合退款，日报源没有导入退款兜底。

目标维护、成本维护和经营总览只能从 `v_revenue_gross_canonical` 读取毛回款，并从 `v_revenue_refund_canonical` 读取退款；看板和公司合计的目标聚合读取 `v_target_monthly_effective`，目标维护部门输入行读取 `biz_target_monthly` 的原始部门记录。2026-08 前目标仍可按历史维护口径保存；2026-08 起页面和 Excel 均拒绝目标写入，只接受 CRM 同步。公司月度或真实订单一旦成为该自然年权威源，实际完成覆盖同样禁止写入，避免“保存成功但看板不变”。人员级目标不再导入、查询或展示；废弃的 `fact_sales_member_monthly` 已从数据库与运行时删除。

公司月度和真实订单事实表都保留自身退款用于导入审计与未维护月份兜底；两类收入导入不再写入 `biz_channel_cost_monthly`，因此不会覆盖人工退款。成本维护即使填写为 `0` 也表示明确覆盖，不能回退到导入退款。首次迁移会把旧结构中无法区分语义的默认零值转成 `NULL`；迁移版本登记后重复执行不会清除新录入的明确零值。

`fact_revenue_order.channel_source_id` 外键使用 `ON DELETE RESTRICT`。成本页和渠道页在停用渠道、解绑渠道来源或删除来源前，还会检查日报、月度、订单、开户、续费和版本等事实引用；存在引用时拒绝操作并返回错误，避免历史渠道/来源归因被置空。

公司月度行按渠道键映射组织。订单行的历史组织归属优先使用事实行已经保存的 `channel_key`；事实渠道缺失时才回退人员当前 `channel_key` 或所属部门映射：`online → online-sales`、`south → south-sales`、`east → east-sales`、`agent → agent-sales`。这样人员调岗不会反向改写旧订单的部门业绩；同时兼容历史/外部组织编码 `south-region` 与 `east-region`，但不修改现有组织种子。

## 登录角色权限

`dim_role` 保存固定角色和显式能力位，主键为 `role_key`。运行时只允许 `super_admin`、`admin`、`employee` 三种角色：

- `super_admin`：可写业务数据、进入数据维护、管理账户、完整导入和清空业务数据。
- `admin`：可写业务数据并进入现有数据维护页面，不可管理账户或执行完整导入、清空。
- `employee`：可读取经营、积分和交付看板，不可写业务数据或进入维护页面。

权限通过 `can_write_business_data`、`can_access_maintenance`、`can_manage_accounts`、`can_bulk_import`、`can_clear_data` 五个字段返回。应用只接受显式真值；角色缺失、未知或权限行无法关联时全部默认拒绝，不再使用 `COALESCE(..., 1)` 兼容放行。

账号继续存放在 `dim_user`，并通过外键关联 `dim_role`。迁移 `20260721_user_staff_identity` 增加可空唯一外键 `staff_id`，支持账号与 `dim_staff` 显式一对一关联或解除关联，不按姓名自动匹配。`must_change_password` 标记临时密码或迁移后的首次改密状态，`password_changed_at` 与 `updated_at` 记录密码和账号更新时间。`user_session.user_id` 关联账号并在账号删除时级联清理；应用层不提供物理删除账号，只通过 `is_enabled` 停用和恢复。

## 稳定客户身份与正式交付约束

迁移 `20260721_customer_master_identity` 创建 `dim_customer` 与 `dim_customer_alias`，并为回款订单、售前试用和客户退款事实增加可空 `customer_id` 外键。客户规范名称可以同名，别名归一键只能唯一映射一个客户；客户编码和归一名称列使用 `COLLATE "C"` 精确比较，与应用的确定性归一语义一致，不把重音、字符宽度归一后仍不同的键继续模糊折叠。旧事实只在编码或归一名称唯一时回填，歧义数据保留空值，不静默猜测。客户工作簿和售前导入新增事实时写入稳定身份，客户主档优先按 `customer_id` 聚合；空身份的旧事实只有在名称唯一指向该身份时才兼容并入。

迁移 `20260721_data_maintenance_integrity` 把 `biz_delivery_target_monthly.target_id` 统一为 `BIGINT` 自增标识列（Postgres 下为 `GENERATED BY DEFAULT AS IDENTITY`），要求 `engineer_id` 非空并建立 `(year_month, engineer_id)` 唯一键，保证每位工程师每月只有一个正式交付目标。维护接口回传并提交稳定 `delivery_target_id`：已有目标按主键原位更新，即使月份或工程师变化也不会留下旧目标；新目标才按唯一组合创建。迁移发现重复或无工程师的存量目标时明确中止，要求先治理异常数据，不静默丢行。

正式交付维护与超级管理员日级修正共用 `fact_delivery_order.record_uid`。维护页写入订单后，会在同一事务中更新交付数据集世代和受影响记录头，并把此前日级修正标记为已被后续维护覆盖；旧预览与撤销随之失效，后续日级修正从新的哈希和版本继续执行。

迁移 `20260717_account_system` 只把用户名为 `admin` 的账号提升为 `super_admin`，其它原管理员仍为 `admin`；`lyf` 和其它未知旧角色统一迁为 `employee`。所有存量账号首次登录必须修改密码。新建或重置账号由服务端生成只显示一次的临时密码，角色、状态或管理员设置密码后会注销目标账号已有会话。

生产环境没有无会话自动登录。只有非生产环境显式配置 `AUTH_DEV_AUTO_LOGIN=true` 时，才创建并自动登录开发用超级管理员账号；生产环境配置该值会被拒绝。`server/seedAuthUser.js` 只接受三种固定角色，可用于空生产库一次性创建首位超级管理员。

`admin_audit_log` 关联当前 `dim_user`，记录账户管理、完整导入和清空等管理操作的操作者、动作、状态和结构化元数据。审计不得记录密码或临时密码明文。

## 主键与唯一键

以下主键统一为 `BIGINT` 自增标识列（Postgres 下为 `GENERATED BY DEFAULT AS IDENTITY`）：

- `biz_target_monthly.target_id`
- `fact_revenue_daily.id`
- `dim_staff.staff_id`
- `dim_channel_source.source_id`
- `dim_product_version.version_id`
- `import_batch.batch_id`
- `dim_channel.channel_id`
- `dim_department.department_id`
- `biz_delivery_target_monthly.target_id`
- `dim_customer.customer_id`
- `dim_customer_alias.alias_id`

应用插入时省略这些主键；需要关联新记录时用 `RETURNING <主键列>` 取回新生成的 ID。自增 ID 出现空洞属于正常现象，不承载排序、年份或其它业务含义。

自然唯一键包括渠道键、来源编码、组织编码、人员编码、版本键和部门月度目标作用域。迁移发现已有重复时会终止并提示修复，不会静默删除业务数据。

## 迁移与回滚

现有数据卷在 `cockpit` 目录执行 `npm run db:migrate`；阿里云生产环境在交付包目录执行 `bash update.sh /opt/ceodashboard`。两条路径共用 `cockpit/server/migration-manifest.tsv`，按“基础表 → 完整性 → runtime → 经营维护 → 积分唯一键 → 售前 → account”执行，并用 `schema_migrations` 跳过已完成版本。交付脚本在查询版本前先创建迁移台账，因此可直接升级没有台账的旧卷。空数据卷由 `docker/db-init-pg/ceo_dashboard_full.sql`（`pg_dump` 导出，含 50 张表、6 个视图与参考数据，不含业务数据，见「种子文件内容边界」）建立主结构，再由本地 init 或交付 manifest 补齐增量结构。`scripts/migrations/*.sql` 与 manifest 中的建表脚本均为迁移到 Postgres 之前的 MySQL 历史文件；Postgres 库以 `scripts/postgres/baseline.sql` 为结构基线并沿用原有 `schema_migrations` 版本记录，因此在已迁移的库上执行 `npm run db:migrate` 不会再执行这些历史脚本。下列迁移记录的是历史结构演进过程：

1. 补齐日报组织与实际开户字段。
2. 将历史 `manual_department` 行按“同部门同月最新 ID”迁入覆盖表，再从日报事实表删除旧汇总行。
3. 建立组织覆盖视图、自然唯一键和自增主键。
4. 校验公司月度事实的层级/渠道组合和业务重复，发现问题即终止，不静默删除；校验通过后更新作用域唯一键与 CHECK 约束，使存量库合法支持每月一个 structure。
5. 建立公司月度金额守恒分摊、自然年毛回款选源和退款优先级视图。
6. 将退款精度统一为 `DECIMAL(18,2)`。
7. 写入 `schema_migrations` 版本 `20260714_database_integrity`。
8. 创建登录角色表 `dim_role`（含 `admin`/`lyf` 预置角色）、账号表 `dim_user` 与会话表 `user_session`，补齐订单导入兼容列，并写入 `20260715_runtime_schema`。
9. 运行 `20260717_operating_maintenance_health`：退款字段改为 `NULL=未维护、0=明确覆盖`，首次迁移历史默认零值，重建退款规范视图，并把订单来源外键改为 `ON DELETE RESTRICT`。
10. 运行 `20260717_revenue_reporting_cutoff`：把回款、版本、续费、交付、开户和积分事实统一限制到北京时间 D-1 报告截止日。
11. 创建售前生命周期、行为、人员归属与延期流水表，补齐开户日期、实际购买版本和可空实际付款，并写入 `20260716_presale_trial_lifecycle`、`20260717_presale_trial_customer_fields`。
12. 在 `account` 阶段将登录体系升级为三固定角色，增加显式能力位、首次改密字段、角色/会话外键和 `admin_audit_log`，迁移旧角色并写入 `20260717_account_system`。
13. 运行 `20260721_data_maintenance_integrity`：删除废弃人员月表、清理人员目标并加固正式交付目标主键与唯一键。
14. 运行 `20260721_customer_master_identity`：建立客户主档/别名及三张事实表的稳定客户外键，唯一确定时回填旧数据。
15. 运行 `20260721_user_staff_identity`：建立账号与人员的可空一对一外键，不自动猜测关联。
16. 运行 `20260721_revenue_fact_attribution`：重建统一回款视图，使订单事实渠道优先、人员当前归属仅作缺失兜底。

完整初始化 SQL 会在创建视图前补齐 `fact_revenue_order` 和 `fact_revenue_channel_monthly`，保证空库仅执行 `docker/db-init-pg/ceo_dashboard_full.sql` 也能得到可迁移的基础结构。现有数据卷必须按 shared manifest 的依赖顺序执行全部 required 迁移，不再依赖文件名排序或把完整性迁移固定到最后。

迁移前必须使用 `pg_dump` 备份。迁移脚本可重复执行；已发布脚本不得原地改写，后续结构调整应新增迁移版本并向 manifest 追加一行。`npm run db:check` 只查询 manifest 中标记为 `required` 的版本，不修改数据库；当前强制完整性、runtime、经营维护健康、报告截止日、售前生命周期、售前客户字段和账号体系版本。生产 `server.js` 与 Vite 开发服务启动时执行同一版本检查。缺少版本时源码环境提示执行 `npm run db:migrate`，生产环境提示在交付包目录重新执行 `bash update.sh /opt/ceodashboard`。

## 种子文件内容边界

`docker/db-init*/` 下的种子 SQL 是**可跟踪文件**——空卷安装需要它，所以 `.gitignore` 里的 `*.dump.sql`、`*.backup.sql`、`backups/` 规则对它无效。这条路径是仓库里唯一「必须提交、又可能夹带真实数据」的口子。

允许随种子分发的只有两类内容：

1. 表结构、视图、约束、索引；
2. 参考数据：`schema_migrations`、`dim_product_version`、`dim_compute_level`、`dim_department`、`dim_channel`、`dim_channel_source`、`dim_role`。

其余任何表带数据行都不允许，特别是客户主档与别名、含手机号的算力客户快照、回款与目标、售前试用、人员、`dim_user`（口令散列）和 `user_session`（会话令牌）。

**原因**：Git 提交后即使后续把文件清空，旧内容仍永久留在历史里，凡能克隆仓库的人都能取回。仓库访问权就等于客户数据访问权。

### 门禁

`cockpit/scripts/check_seed_business_data.mjs` 同时解析 Postgres `COPY ... FROM stdin` 与 MySQL `INSERT INTO`，按上面的**参考表白名单**判定：白名单以外的表只要有数据行就退出码 1。用白名单而不是黑名单，是为了让以后新增的 `fact_*` 表默认被拦截，无需维护清单。

```bash
node cockpit/scripts/check_seed_business_data.mjs            # 检查工作区种子
node cockpit/scripts/check_seed_business_data.mjs --staged   # 检查暂存内容
bash scripts/githooks/install.sh                             # 安装 pre-commit 钩子
```

`core.hooksPath` 是本地配置、不随仓库分发，**每个克隆的人都要执行一次安装**。确认无业务数据时可用 `git commit --no-verify` 绕过。

已知：遗留的 MySQL 种子 `docker/db-init/ceo_dashboard_full.sql` 会被判定为违规。它带的是演示数据不是真实客户，且迁移到 Postgres 后已不再使用（见 `scripts/check_init_drift.sh` 头部说明）；只有在有人主动暂存该文件时才会触发，建议后续单独删除。

## 验收

迁移后至少验证：

```sql
SELECT table_name, column_name, is_identity, column_default
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND (is_identity = 'YES' OR column_default LIKE 'nextval%');

SELECT version, description, applied_at
FROM schema_migrations
ORDER BY applied_at;

SELECT to_char(stat_date, 'YYYY-MM') AS year_month,
       SUM(recovered_amount_yuan) AS gross_recovered_yuan
FROM v_revenue_gross_canonical
GROUP BY to_char(stat_date, 'YYYY-MM');

SELECT allocated.year_month,
       SUM(allocated.gross_amount_yuan) AS allocated_gross_yuan,
       SUM(allocated.refund_amount_yuan) AS allocated_refund_yuan,
       totals.total_gross_yuan,
       totals.total_refund_yuan
FROM v_revenue_company_monthly_allocated allocated
JOIN (
  SELECT year_month,
         SUM(gross_amount_yuan) AS total_gross_yuan,
         SUM(refund_amount_yuan) AS total_refund_yuan
  FROM fact_revenue_channel_monthly
  WHERE record_level = 'total'
  GROUP BY year_month
) totals ON totals.year_month = allocated.year_month
GROUP BY allocated.year_month, totals.total_gross_yuan, totals.total_refund_yuan;

SELECT year_month, channel_id, refund_amount_yuan, source_kind
FROM v_revenue_refund_canonical
ORDER BY year_month, channel_id;
```

接口对账必须满足：目标维护毛回款 = 成本维护毛回款，经营总览净实际回款 = 毛回款 - 退款。退款超过毛回款时净值可以为负数，不能被截断。
