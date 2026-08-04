<!-- Update time: 2026-08-03 CST | Update content: 公司月回款导入支持「福客2026年1-7月业绩」同结构 Sheet；7 月新增的线下直营退款按华南/华东毛回款比例拆分，南棠退款归入代理。 -->
<!-- Update time: 2026-08-03 CST | Update content: 积分客户明细将主因、风险标签和建议动作合并为单一经营判断；移除旧固定阈值标签与行染色，正式健康、试用七档和续签机会统一由健康模型输出。 -->
<!-- Update time: 2026-08-03 CST | Update content: 日度积分用量 tooltip 恢复主对话与五项增值功能明细，并记录主对话差额、明细单位和占比口径。 -->
<!-- Update time: 2026-08-03 CST | Update content: 积分首包与经营总览并行预加载；全量客户健康数据按每页最多 10,000 条读取，当前客户规模只执行一次 180 天聚合，健康分仅在全量完成后计算一次；积分组件后台常驻预渲染，菜单切换不再卸载并重建健康面板和图表。 -->
<!-- Update time: 2026-08-03 CST | Update content: Added the separate CRM sales-pipeline page and documented its inventory-based lead/opportunity metrics and data-quality limits. -->
<!-- Update time: 2026-08-03 CST | Update content: Set Fxiaoke CRM as the authoritative revenue and target source from 2026-08, with no manual or Excel target fallback after cutover. -->
<!-- Update time: 2026-07-31 CST | Update content: 目标维护只展示月度金额，移除财务对账和待归属入口；所有部门可填写月度目标，全年目标保留已填月份并只向空白月份分配余额。 -->
<!-- Update time: 2026-07-29 CST | Update content: 首页两张开户卡改为「新增试用版」「新增正式版」；开户口径由积分看板 new_customer_num 换成账号维表 opened_at 逐日汇总，并按版本拆成三组存入 fact_opening_account_daily；卡内改显示户数增减，sparkline 改为补零后的近 15 个自然日。 -->
<!-- Update time: 2026-07-29 CST | Update content: 公司月度回款停止按渠道占比摊回；渠道行只保留自己的收入与退款，结构行金额和无渠道退款进入「未归属」行，只计入公司合计与退款合计，不影响渠道费比。 -->
<!-- Update time: 2026-07-28 CST | Update content: 当前试用用户分布只统计最新当前客户快照中到期日不早于快照日的试用版账号，排除已过期试用。 -->
<!-- Update time: 2026-07-28 CST | Update content: ROI 全面下线：不再计算，也不再由任何接口返回（移除 channelRoi 数组、kpiDerived.roi/channelRoi、channelExpenseRatio[].roi、成本维护 periods[].roi）。告警改按费比判定：>53% 标红，>0 且 ≤35.3% 标优。成本维护页 ROI 展示替换为费比。各渠道费比卡主数字固定一位小数，卡内不再展示产出比。 -->
<!-- Update time: 2026-07-28 CST | Update content: Presale deal version share now reads paid accounts from the latest current-customer snapshot by opened_at; exact roster names determine channels and unconfirmed temporary aliases remain unassigned. -->
<!-- Update time: 2026-07-31 CST | Update content: 试用转化率的环比差值统一使用 % 显示，不再写 pp；差值仍按两个转化率相减计算。 -->
<!-- Update time: 2026-07-31 CST | Update content: 首页「月度成交率」卡可点击打开近六个月同源 API 对比，弹窗逐月展示成交率、成交数、所有可能成交数与追踪覆盖状态。 -->
<!-- Update time: 2026-07-31 CST | Update content: 首页「月度成交率」卡与交付页顶部卡及月度图统一读取账号/API 月度成交率，并固定使用当前报告月，不再跟随收入业务月或使用 Excel 试用池口径。 -->
<!-- Update time: 2026-07-27 CST | Update content: 费比分母统一改为不含税回款（回款 ÷ 1.06）；首页总成本 ROI 卡替换为试用转化率卡，卡内展示近 6 个月月度转化率 sparkline。 -->
<!-- Update time: 2026-07-27 CST | Update content: 内置积分定时同步触发时间由北京时间 00:10 改为 06:00，避开上游平台尚未完成 D-1 日聚合的窗口，消除 D-1 长期落成空值、次日才回填的滞后。 -->
<!-- Update time: 2026-07-23 CST | Update content: Clarified date-range snapshot invariance, order-backed version MoM, and startup compute-sync catch-up behavior. -->
<!-- Update time: 2026-07-22 CST | Update content: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17，看板快照改为读取本地 Postgres 库 `ceo_dashboard`。 -->
<!-- Update time: 2026-07-20 CST | Update content: Clarify that future targets are explicit business plans and are never inferred from operational stock-data imports. -->
<!-- Update time: 2026-07-20 22:00 CST | Update content: 目标维护完成金额新增渠道销售人员回款下限，页内保存与 Excel 导入统一校验。 -->
<!-- Update time: 2026-07-21 CST | Update content: Separate formal delivery from presale/trial, drop the retired staff monthly fact, preserve historical fact attribution, and include delivery labor in company cost. -->
<!-- Update time: 2026-07-20 20:05 CST | Update content: 5 月订单导入明确为非删除式增量导入，只能更新自身历史批次，保护客户工作簿和其他来源，并与日数据修正失效处理同事务提交。 -->
<!-- Update time: 2026-07-20 18:40 CST | Update content: 6 月订单专项导入采用批次所有权、全局订单号冲突保护和跨年日数据修正失效，空正式订单不得替换旧数据。 -->
<!-- Update time: 2026-07-20 17:20 CST | Update content: 订单级回款启用时，首页版本情况和版本二级趋势改由 fact_revenue_order 聚合，并把导入产生的原始版本 key 归一到启航/卓越/至尊/定制四个主版本。 -->
<!-- Update time: 2026-07-20 17:03 CST | Update content: 侧边栏移除最新月/上月切换，前端固定加载最新业务月并显示数据截止日期；历史月份查询继续保留在接口层。 -->
<!-- Update time: 2026-07-21 13:55 CST | Update content: 渠道 ROI/费比卡告警阈值改为 roi<2 标红（费比>50%）、roi≥3 标优（费比≤33%），对齐 LTV/CAC≥3 行业基准；原 2.5/4 为演示期遗留值。 -->
<!-- Update time: 2026-07-20 16:35 CST | Update content: 新增 6 月订单级导入边界：Book3 作为代理订单源，6 月提成工作簿只导入线上/华南/华东订单，试用版行单独进试用链路。 -->
<!-- Update time: 2026-07-20 15:24 CST | Update content: 部门月度实际覆盖首次部分写入时，从事务内权威日报聚合补齐未提交指标；无可靠基线则拒绝，禁止默认 0 清空同月口径。 -->
<!-- Update time: 2026-07-20 13:50 CST | Update content: 5-6 月费用工作簿的“费用”按渠道作为 all-inclusive 费比分母导入，前端费比展示合并为单一费用口径。 -->
<!-- Update time: 2026-07-20 10:45 CST | Update content: 积分独立快照增加完整性、窗口一致性和 D-2 新鲜度底线；异常返回 503，积分页停止渲染示例指标。 -->
<!-- Update time: 2026-07-20 09:55 CST | Update content: 新增经营月份历史回看接口与侧边栏最新月/上月切换；业务事实严格截止所选月，迟到的积分响应也不得覆盖历史月开户数。 -->
<!-- Update time: 2026-07-17 18:30 CST | Update content: 数据库快照的回款、版本、续费、交付、开户详情和积分事实统一截到北京时间 D-1，业务月与覆盖参数不得越过报告月。 -->
<!-- Update time: 2026-07-17 16:40 CST | Update content: 人力成本仅在当月全部启用渠道配置完成后切换，退款 NULL/0 明确区分，ROI 统一为净回款/总成本。 -->
<!-- Update time: 2026-07-17 11:48 CST | Update content: 日级看板、前端默认日期范围与 mock 统一采用北京时间 D-1，月初和年初回落到 D-1 所属月。 -->
<!-- Update time: 2026-07-16 20:42 CST | Update content: 积分页高用量、低用量、零用量、低余额和低回复经营判断排除免费版、个人版和试用版，账号类型筛选仍展示全部版本。 -->
<!-- Update time: 2026-07-21 | Update content: 迁移 20260721_drop_legacy_compute_tables 删除旧版积分日表体系；/api/dashboard-data 积分段仅读周期/快照家族与共享表 fact_compute_usage_daily。 -->
<!-- Update time: 2026-07-16 20:21 CST | Update content: 本地库回退路径改读同步脚本落库表：客户排行/负责人来自 fact_compute_customer_snapshot（销售/客成负责人不再写死空串），版本消耗来自 fact_compute_level_deduct_period，用量分布来自 fact_compute_usage_range_period，overview 客户汇总来自 fact_compute_customer_summary_period，容量三数来自 fact_compute_platform_period，资源健康由 fact_compute_usage_daily 分项消耗按实时路径同款 buildResourceHealth 推导；不再读取 fact_compute_customer_daily、fact_compute_version_consumption_daily、fact_compute_usage_distribution_daily、fact_compute_resource_health_daily 演示种子表；同步脚本停写无数据源的 target_points。 -->
<!-- Update time: 2026-07-16 18:50 CST | Update content: 积分页高用量、低用量、低余额用户均改为按全部版本统计。 -->
<!-- Update time: 2026-07-16 17:15 CST | Update content: 首页开户卡把今日开户数改为昨日开户数；外部积分覆盖字段为 yesterdayOpeningCustomers，窗口为昨日完整日。 -->
<!-- Update time: 2026-07-16 14:24 CST | Update content: 开户二级趋势由同步脚本逐日写入 fact_opening_account_daily，常规同步补昨日，一次性回填补当前月历史。 -->
<!-- Update time: 2026-07-16 13:04 CST | Update content: 经营总览日视图禁止使用公司月度汇总伪装日级数据，优先订单日粒度，没有真实日粒度时返回空。 -->
<!-- Update time: 2026-07-16 16:58 CST | Update content: 积分页低余额/低用量统计判断限定启航版、卓越版、定制版、创世版四类客户。 -->
<!-- Update time: 2026-07-16 16:55 CST | Update content: 积分页账号类型筛选恢复展示接口返回的全部版本，低余额/低用量统计口径仍限定四类客户。 -->
<!-- Update time: 2026-07-16 16:52 CST | Update content: 积分页经营判断区六个小卡改为三列两行排列。 -->
<!-- Update time: 2026-07-16 16:50 CST | Update content: 积分页经营判断区保留低用量与零用量小卡，并新增高用量和可点击低余额小卡。 -->
<!-- Update time: 2026-07-16 16:45 CST | Update content: 积分页顶部移除低余额客户卡片，经营判断区展示高用量和可点击低余额小卡。 -->
<!-- Update time: 2026-07-16 14:40 CST | Update content: 积分页顶部移除低用量客户卡片，保留低用量经营判断与低余额卡片筛选。 -->
<!-- Update time: 2026-07-16 14:25 CST | Update content: 积分页账号类型筛选与低余额/低用量卡片统一限定为定制、启航、至尊、卓越四类客户。 -->
<!-- Update time: 2026-07-16 13:05 CST | Update content: 积分页高风险卡调整为低用量客户（排除试用版），新增低余额卡片联动客户明细筛选，并补充客户表去重数与接口总客户数差异说明。 -->
<!-- Update time: 2026-07-16 12:06 CST | Update content: 首页本月/今日开户数统一使用本月自然月至当前时间与今日至当前时间 getCustomerBoardList.new_customer_num；同步脚本默认窗口同步调整。 -->
<!-- Update time: 2026-07-15 17:24 CST | Update content: Moved the authoritative aggregation reference into the single /doc tree and removed embedded change-log history. -->

# Dashboard Data Aggregation

## API

<!-- Update time: 2026-07-17 23:40 CST | Update content: 渠道人员下钻改为只展示人员回款；人员级目标导入和人员目标 SQL 口径移除，目标继续只维护组织/渠道口径。 -->

`/api/dashboard-data` 读取本地 Postgres 兼容库 `ceo_dashboard`，返回前端运行时快照。前端通过 `src/data/liveData.js` 拉取接口，再由 `src/data/mock.js` 的 `applyBusinessDashboardSnapshot` 只覆盖经营数据。接口支持两种调用：

- `GET /api/dashboard-data`：自动选择 D-1 之前数据库中最新的真实业务月。
- `GET /api/dashboard-data?month=YYYY-MM`：严格查看指定经营月份；参数必须唯一且符合 `YYYY-MM`，空值、重复值、非法月份或晚于北京时间 D-1 所在月均返回 `400`。合法但没有业务事实的月份返回该月零值快照，不静默跳回其他月份。

响应 `meta` 除 `monthLabel`、`annualTarget` 外，还返回 `businessMonth`、`businessAsOfDate`、`latestAvailableMonth`、`previousAvailableMonth` 和 `isHistorical`。驾驶舱前端固定调用不带 `month` 的接口加载最新业务月，侧边栏只显示 `businessAsOfDate` 对应的数据截止日期，不再提供常驻的“最新月 / 上月”切换。`latestAvailableMonth`、`previousAvailableMonth` 和显式历史月份查询继续保留，供接口调用方和后续低频历史回看入口使用。

`/api/dashboard-data.deliveryRows` 返回 `fact_delivery_order` 与 `biz_delivery_target_monthly` 的正式交付订单 / 工程师目标聚合。独立的“售前与试用”看板通过 `/api/presale-trials` 读取售前生命周期，不读取、混合或回退到 `deliveryRows`；已交付订单不能替代当前试用客户，两类事实也分别在数据维护中维护。

`/api/dashboard-data` 不实时调用外部积分接口，避免首页等待 token 服务。身份确认后，`App` 会让 `/api/compute-data` 与经营总览并行预加载，并通过独立的 `applyComputeDashboardSnapshot` 覆盖 `computeOverview`、`computeUsageTrend`、`computeVersionConsumption`、`computeUsageDistribution`、`computeCustomerRows` 和 `computeResourceHealth`；随后按 `/api/compute-customers?page=&pageSize=10000` 读取全量客户明细并按手机号合并。当前约 5,770 个账号只需一次请求和一次 180 天健康窗口聚合；若未来超过 10,000 条，仍按服务端上限继续翻页。前端只在全量完成后计算一次健康分，避免每批客户到达都重算。积分组件在 dashboard 内容区后台保持挂载并预渲染，非积分页时用 `visibility:hidden` 隐藏，点击积分菜单只切换可见性，不再重新创建健康面板和 ECharts 实例。`/api/compute-data` 只接受平台汇总、客户汇总、日趋势（有客户时还包括客户快照）齐全、最新窗口一致且不早于北京时间 D-2 的终态快照；否则返回 503，积分页显示同步错误并停止渲染内置示例指标。前端经营驾驶舱始终加载最新业务月，不重置积分同步状态、不重复拉取积分接口，也不会用 dashboard 中的兼容积分字段覆盖已经同步的外部积分数据。接口层的历史快照仍与积分最新同步口径隔离；积分响应中的开户数只允许覆盖最新经营月。

业务月份 `latestMonth` 默认取 `v_revenue_gross_canonical` 中 `stat_date < 北京今日` 的最新事实月份，并只接受不晚于 D-1 所在报告月的月度退款事实；无有效事实时回退到 D-1 所在月，因此每月 1 日自然回退到上月。废弃的 `fact_sales_member_monthly` 已从数据库、运行时查询和清除链路删除。显式历史回看只接受 HTTP `month` 参数，不再依赖运行时月份覆盖变量，也不会把非法未来月份静默钳制成当前月。

数据库快照中的业务实际事实统一采用半开区间：所选月上界为 `min(所选月自然期末, 北京今日)`，年度累计上界与所选月上界一致。选择历史月份时，回款及订单人员、版本销售、续费、开户、详情和兼容交付全部收口到该月月末；历史月“昨日”类指标表示该月截止日，前日比较表示截止日前一日。目标和计划仍保留所选自然年的全年值，年度实际只累计到所选月。只有 `year_month`、没有业务日字段的公司月度事实和退款事实只能限制到所选月，导入侧必须保证月度汇总只含已闭合数据。积分不属于经营回退范围，始终保留外部接口最新同步 / 真实 D-1 窗口。

前端 KPI 默认日期范围为北京时间 D-1 所属月的第一天至 D-1；每月 1 日回落到上月完整月，每年 1 月 1 日回落到上一年 12 月完整月。mock 的报告月份和积分默认范围使用同一函数，避免空窗或提前包含 D0。前端任意日期范围仅描述报告范围，不会二次缩放数据库快照中的事实、目标、成本或续费；手动查看历史完整月份时仍按 100% 口径计算，不会因月份天数差异缩放 KPI。

## 经营目标与回款

- 目标维护页只跟踪部门月度回款金额与月度目标：2026-07 及以前的历史月份仍按既有维护口径回看；2026-08 起目标由纷享销客 CRM 独占，页面保存与 Excel 目标导入均拒绝写入，需在 CRM 修改后重新同步。CRM 同步按部门树汇总 `GoalValueObj` 月字段并写入 `biz_target_monthly.source_system='crm'`；0 条目标表示上游尚未配置，不回退旧目标。

- 自营收入真实明细：`scripts/create_self_operated_revenue_tables.sql` 创建 `fact_revenue_order`。`server/importSelfOperatedRevenue.js` 读取月表中的日期、销售、客户、企微群、福客系统负责人、版本、订单号、销售实际业绩、价格、退款、备注和其他说明，并以 `1-4月` 汇总表的同序行补齐线索来源。图片备注公式无法转成可搜索文本，保留来源工作表和行号供回查。
- 5 月 Book1/Book2 订单明细：`server/importMayOrderDetails.js` 只导入 `2026-05` 非 `试用/试用版` 行，保留来源工作簿、工作表和行号；Book1 归入 `代理`，Book2 默认归入 `线上`/`华南线下`，但行内明确标记 `代理` 的记录归入 `代理`。该脚本固定为“增量”模式，不按月份或文件删除、替换现有订单；同订单号只允许更新此前由 `may-order-details` 批次写入的 Book1/Book2 行，客户工作簿、网页修正、自营月表和无法确认来源的行均拒绝覆盖。空工作簿、重复或缺失订单号会在写入前整批拒绝。成功写入与 `revenue_order` 对应记录、旧手工删除记录及受影响年度 `revenue_daily` 的预览失效/撤销失效在同一事务完成。该明细用于人员下钻和人员排行，不填补公司月度权威总额与明细之间的缺口。
- 6 月订单明细：`server/importJuneBusinessDetails.js` 导入 `Book3.xlsx` 中去重后的代理订单，并用 `6月提成核算-回款明细（最终定版）.xlsx` 的 `销售回款表明细` 导入线上、华南线下和华东线下订单；其中 `渠道/南棠` 行已在 Book3 中覆盖，不重复导入。`购买类型=试用` 或零金额 `试用版` 行不写入收入；`试用转正式` 且有 `需计算回款` 的行属于正式回款，继续写入订单。两个正式订单来源必须分别非空，提成工作簿的回款、试用转正式、退款 Sheet 也必须通过必需表头校验；空试用/退款结果不会隐式清旧数据。旧库若未具备非空订单号、稳定 UID、导入批次列和全局订单号唯一索引，也会在锁和事务之前拒绝。缺号使用来源行稳定键，空号重复行先按原始业务键去重；批内重复、其他来源占号和并发唯一键冲突均整批回滚。旧数据只按 `june-business-details` 批次和固定来源白名单替换，网页修正同号行显式接管，客户工作簿和未知来源不得覆盖；完成后同事务使涉及订单及修改前后年份的日数据撤销失效，所有 BIGINT 关系键以十进制字符串传递。该明细仍只服务人员/订单下钻，不补齐公司月度权威总额与明细之间的缺口，也不写任何积分表。
- 公司级月度业绩：`scripts/create_revenue_monthly_tables.sql` 创建 `fact_revenue_channel_monthly`。`server/importCompanyRevenue.js` 读取 `福客2026年1-N月业绩` 同结构工作表，可用 `--months=YYYY-MM` 只替换指定月份；`直营` 映射线上，`代理 + 南棠渠道` 映射代理，`其中线下：华南/华东` 分别映射华南/华东。退款列按同名渠道写入；`南棠退款` 归入代理，`线下直营退款` 在没有华南/华东拆分列时按两地线下毛回款比例拆分，`玺承退款` 保留为未归属退款。2026-08 起 CRM 以 `PaymentObj.amount` 且 `life_status=normal` 的回款为收入，按月写 `source_workbook='CRM:纷享销客'` 的 `total`；无有效回款也显式写 0。同步发现同月非 CRM 月度事实或订单号冲突时整体失败，不覆盖其它来源。同一业务年份存在可分配的公司月度记录时，`total` 是公司毛回款权威值；各 `channel` 行只保留自己的收入和退款，差额进入 `channel_id IS NULL` 的「未归属」行。
- 未归属行承接结构行金额（玺承、特殊渠道）和没有渠道归属的退款（玺承退款）。它只进入公司月度/年度合计与退款合计，不出现在任何经营渠道、渠道费比、渠道 ROI 或人员下钻中；因此各渠道回款之和不再等于月度合计，这是预期结果。恒等式为：渠道行金额 + 未归属行金额 = `total` 行金额。
- 本月回款、年度累计回款、月趋势实际值：统一先读取 `v_revenue_gross_canonical` 的毛回款，再减 `v_revenue_refund_canonical`。来源按自然年依次选择公司月度、真实订单、日报/维护覆盖；公司月度启用时只统计具备完整渠道拆分的月份，不用只有线上范围的订单补齐公司总额。
- `/api/dashboard-data` 同时返回 `kpi.monthRefund` 和 `kpi.yearRefund`，月度和年度主卡在回款大数字右侧分别显示本月退款金额、年度累计退款金额。
- `v_revenue_refund_canonical` 以成本维护的非 `NULL` 月渠道退款为优先值；`0` 表示人工明确覆盖为零，`NULL` 表示未维护并回退公司月度或订单来源退款。收入导入只写事实表退款，不再改写人工退款。所有来源都只在统一聚合阶段扣减一次；退款允许超过毛回款，并按月渠道补齐分摊尾差，无毛回款渠道生成负向调整。
- 人员业绩不再读取废弃的人员月汇总表。当订单级真实表启用时，即使同时存在公司月度事实，`salesMemberRows` 仍按订单 `staff_id` 汇总本月/年度实际回款；人员目标不再导入、查询或展示。没有人员订单时人员下钻显示空状态。
- 历史订单的组织归属优先使用事实行保存的渠道，事实渠道缺失时才回退人员当前渠道/部门。因此人员调岗只改变后续事实默认归属，不会把历史业绩移动到新部门。
- 本月目标、年度目标和月趋势目标使用 `biz_target_monthly.target_amount_yuan`，仅取 `staff_id IS NULL` 的部门级目标；本次公司业绩工作簿不导入目标。
- 2026-08 之前的目标属于业务管理员明确维护的历史计划；2026-08 起未来经营目标只允许在 CRM 维护。客户工作簿、售前导入和系统级完整工作簿均不得覆盖 CRM 权威月份，也不得根据历史趋势、客户存量或导入月份自动推导目标。
- 系统级完整工作簿也执行北京时间 D-1 截止校验：组织实际、公司月回款和日级/订单事实不能以“恢复”名义写入 D0 或未来实际；成本和具有计划语义的售前到期字段不受该事实截止限制。组织目标仅允许恢复 2026-08 CRM 切换前的历史月份，切换后的目标不得通过工作簿写入。
- 目标维护同时读取部门目标与实际事实：2026-08 前目标可维护，2026-08 起目标输入为只读 CRM 值；手工实际覆盖仍受权威回款源与 D-1 截止校验。CRM 目标同一月份存在父、子部门记录时只采用最高层配置，避免重复汇总；统一收入视图输出毛回款，不包含运营或人力成本。

- 数据更新看板以所选年份计算要求日：当前报告年要求精确到 D-1，历史年要求到 12 月 31 日，未来年标记为未到统计期。D0/未来日事实不会算作“已更新”，而是单列为“超前数据异常”；月度目标、成本和交付目标检查要求月是否真实存在，不能再由预填的未来月份 `MAX(year_month)` 掩盖缺数。经营回款监控读取 `v_revenue_gross_canonical` 并显示 `source_kind`，同时反查日报、订单、公司月度和手工覆盖中的超前实际行。
- 渠道目标：`biz_target_monthly.channel_id` 直接关联 `dim_channel` 按渠道汇总，仅取 `staff_id IS NULL` 的部门级目标。
- 渠道二级明细：公司月度结构来自 `v_revenue_company_monthly_allocated`；订单模式保留人员级跟踪；没有订单时，本月/年度目标与毛回款分别来自 `biz_target_monthly` 和 `v_revenue_gross_canonical`，按部门目标完成率降序排列。
- 回款二级弹窗：公司月度事实启用时返回四个渠道月汇总；人员下钻仍读取订单级销售明细，避免把月汇总伪装成个人订单。成交来源环图继续只读取订单级真实来源，不把公司渠道汇总伪装为来源。
- 经营总览趋势图日视图：只展示真实日粒度事实。订单模式按 `fact_revenue_order.stat_date` 聚合订单净回款；没有订单但存在真实日报时按日报日期展示；只有公司月度汇总时返回空日序列，禁止把月度汇总放到月初伪装成日数据。无日粒度目标，只展示实际回款。
- 经营总览趋势图年视图：按自然年汇总已选来源的毛回款并扣减各年统一退款；目标来自 `biz_target_monthly` 的部门级目标。

## 版本与续费

- 版本套数、版本回款、环比：默认使用 `fact_version_sales_daily` 按 `version_id` 和 `channel_id` 先聚合；当订单级回款明细作为当前月份真实订单源启用时，首页版本情况改从 `fact_revenue_order` 聚合，和人员/订单下钻保持同一个订单事实来源。订单权威分支先归一到主版本，再以当前截断月份的净回款与上一自然月净回款计算环比；上一期缺失或为 0 时返回 `null`，页面显示 `—`。未启用订单权威分支时，保留旧 `mom_rate` 的计算口径。
- 订单导入产生的 `dim_product_version.version_key` 可能带有工作簿批次前缀，后端返回首页版本情况前统一按版本名归一到 `启航版(qihang)`、`卓越版(zhuoyue)`、`至尊版(zhizun)`、`定制版(custom)` 四个主版本；`创世/尊享/定制` 归入定制版，试用版不进入收入事实。
- 当前续费到期数、已续数：使用 `fact_renewal_daily` 按 `version_id` + `channel_id` 先聚合，再关联同粒度版本销售结果，避免跨渠道重复。
- 不允许直接把 `fact_version_sales_daily` 与 `fact_renewal_daily` 明细表一对多 JOIN 后再汇总，否则版本套数和回款会被续费行数放大。
- 版本二级趋势：`/api/dashboard-data.detailRows.versions` 默认来自 `fact_version_sales_daily` 日级明细聚合；订单级回款启用时改按 `fact_revenue_order.stat_date` 日级聚合，并使用与首页版本情况相同的主版本归一规则。前端只按年/月/日、渠道和版本重新分组，不再按月趋势比例或固定日权重拆分。
- 续费二级粒度：`fact_renewal_daily` 分别按截至 D-1 的当月、当年聚合；日卡严格取 D-1，前日对比严格取 D-2，不再让 D0/未来的 `MAX(stat_date)` 抢占日卡。后端为每个渠道/版本固定补齐 `day/month/year` 三个对象，某粒度没有真实事实时该对象为 0 值；前端不再在缺失年/日粒度时回退复用月度数据。

## 其他模块

- CRM 销售管道：`GET /api/crm-pipeline` 直接读取 `crm_object_record` 中当前仍存在的 `LeadsObj`、`NewOpportunityObj` 与客户名称关联所需的 `AccountObj`。默认 KPI 与图表只计 `life_status=normal`；进行中商机取 `sales_status=1`，已赢单取 `sales_status=2`。已知管道金额只汇总已填写 `amount` 的进行中商机并返回金额完整度，缺失值不按 0 元补齐。线索和商机缺少已验证的逐条转换关联，因此不计算推测性转化率。完整字段映射见 [`crm-sales-pipeline-dashboard.md`](crm-sales-pipeline-dashboard.md)。

- 渠道费用：`biz_channel_cost_monthly.operations_amount_yuan` 兼容存储 all-inclusive `费用`；`server/importAllInclusiveFees.js` 读取 `福客2026费用（5-6月）.xlsx` 中每月 `费用` 行，`线上自营` 映射线上，`南棠 + 云栖代理 + 犀牛代理 + 其他代理` 合并代理，`线下-华南` 映射华南线下，`线下-杭州` 映射华东线下。该工作簿的 `费用` 已包含运营和人工，因此导入时把同月同渠道 `labor_amount_yuan` 写为 `0`，避免费比分母重复叠加。
- 旧人力字段仍保留兼容：`biz_channel_cost_monthly.labor_amount_yuan` 非 `NULL` 时继续进入 `totalCost = operationsCost + laborCost`；未使用 all-inclusive 工作簿的月份仍可按旧维护逻辑由渠道人力或 `biz_labor_cost_monthly` 兜底（当月全部启用渠道都完成配置后按渠道求和，否则回退历史 `cost_type=sales`）。市场部 `marketing` 与交付部 `delivery` 人力始终独立读取并计入公司人力和总成本，不分摊到销售渠道 ROI。5-6 月费用导入后，前端费比展示统一显示“费用”，不再拆成“运营 + 人力”。
- 成本趋势返回 `{ yearMonth, label, adCost, laborCost, totalCost, channels }` 以兼容旧前端字段；费比统一使用 `totalCost`，即 all-inclusive 费用或旧结构的运营+人力（渠道运营 + 销售人力 + 市场人力 + 交付人力）总和。ROI 已全面下线，服务端不再计算，接口不再返回任何 `roi` 字段。
- 各渠道费比卡的状态阈值直接按费比判定：`costRatio > 53` 标红告警，`costRatio > 0 && costRatio <= 35.3` 标优，其余为中性；费比为 0（无回款或无成本）两种情况都不标优。该阈值等价于原先的 `roi < 2` 标红、`roi >= 3` 标优。卡片只展示费比主数字（固定一位小数）与费用、回款明细。
- 费比统一按不含税回款计算：`费比 = 费用 ÷ (净回款 ÷ 1.06) × 100%`（增值税率 6%），分母为 0 时记为 0。总投入费比、各渠道费比卡、KPI 费用卡副标题、成本维护 `periods[].costRatio` 以及 `/api/dashboard-data` 的 `kpiDerived.costRatio`、`channelExpenseRatio[].costRatio` 都走这一口径。`/api/dashboard-data` 不再返回 `channelRoi` 数组。
- 首页「月度成交率」卡：与交付页顶部同名卡及月度成交率图读取同一份 `/api/presale-trials.currentCustomer.monthlyConversionPool`。口径为当月成交账号数 ÷ 当月所有可能成交账号数，分子分母都按成交月归月；成交追踪未覆盖或分母不足 20 的月份不显示比率。首页固定使用北京时间 D-1 所在的当前报告月，不跟随由收入 Excel 决定的经营月份；近 6 个月 sparkline 使用同一账号/API 月度序列，不回退售前 Excel 试用池口径。点击卡片打开近六个月月度对比弹窗；折线、逐月成交率、成交数、所有可能成交数与追踪覆盖状态全部复用卡片已加载的同一序列，不再次查询或换用其他来源。
- 开户数：首页两张卡为“新增试用版”和“新增正式版”，都取 `/api/dashboard-data.openingAccountMetrics`
  的 `trialOpenings` / `officialOpenings`，值为北京时间 D-1 当天的新增账号数，`较前日` 对比 D-2。
  `delta` 是**户数增减**而不是百分比：日开户常常只有个位数，环比会把 +1 放大成 +100%、把 2→3 说成 +50%。
  卡内小字沿用共享的 `deltaArrow` 方向箭头，只是去掉百分号。
  免费版（level 5）和个人版（level 1）不计入任何一张卡，它们单独存在 `platform_opening_other` 里。
  版本判定与 `currentCustomersApi.ACCOUNT_LEVEL_NAMES` 一致：试用版为 level 2，正式版为 3/4/6/7/8/9/10/11。
- 开户口径为什么不用 `getCustomerBoardList.new_customer_num`：实测 23 个历史日，该字段恒等于
  「当日开通且**查询时仍未到期**」的账号数，是存量而非流量，同一天越晚查数字越小——
  2026-07-13 入库时为 12，半个月后再查只剩 4，而当日实际开通 14 户。原同步每晚只重写当月，
  每个月因此在月底被冻结在当时的衰减值：2026-06 入库 129，实际开通 258。试用版占开户约三分之二
  且 7~14 天到期，衰减几乎全部落在试用版这一档上，正是要单独统计的那一档。
  现口径改为 `dim_platform_account.opened_at` 逐日汇总，历史稳定、不随查询时间变化。
- 开户窗口不跟随经营月份回退：账号维表每晚随平台账号同步刷新，与 Excel 导入进度无关，
  因此 `chinaOpeningReportingWindow` 固定用真实北京时间 D-1（与积分一致）。业务数据停在 6 月时，
  「昨日新增」仍然是昨天，而不是 6 月 30 日；二级弹窗的年内明细同样查到真实今日为止。
- 开户二级趋势：`/api/dashboard-data.detailRows.openings` 来自 `fact_opening_account_daily`，
  每行带 `versionGroup`（`trial` / `official` / `other`），前端按卡片所属版本过滤后再聚合年/月/日。
  卡片本身是昨日口径，点开的二级弹窗默认落在月度维度。Excel 导入的开户行没有版本信息，归入 `other`，
  不会混进两张卡的趋势。
- 卡内 sparkline 取**最近 15 个自然日**（截至该指标最后一个有数据的日子）。
  事实表只存当天有开户的日子，缺行代表 0 户，因此前端必须按自然日补零后再取 15 天；
  直接取最后 15 行会把空白日整个跳过，“近 15 日”变成“最近有开户的 15 天”，趋势被压缩。
  实测 2026-07-14~28 窗口里正式版有 5 天为 0，补零与否画出来的曲线完全不同。
- 积分趋势、客户排行、资源健康：页面只读取 `npm run sync:compute` 落库的终态表——趋势来自 `fact_compute_usage_daily`；客户排行（含销售/客成负责人、视频/VOC 消耗）来自 `fact_compute_customer_snapshot` 中不晚于 D-1 的最新快照日，并 LEFT JOIN `dim_compute_level` 得到账号类型；版本消耗来自 `fact_compute_level_deduct_period` 的最新完整窗口；用量分布来自 `fact_compute_usage_range_period` 的最新完整窗口；资源健康由 D-1 及以前的 `fact_compute_usage_daily` 近 30 日分项消耗配合平台与客户周期汇总，通过 `buildResourceHealth` 推导。旧演示种子表 `fact_compute_customer_daily`、`fact_compute_version_consumption_daily`、`fact_compute_usage_distribution_daily`、`fact_compute_resource_health_daily`（连同 `dim_compute_usage_bucket`、`dim_compute_resource`）已由迁移 `20260721_drop_legacy_compute_tables` 删除，`/api/dashboard-data` 中对它们的回退查询也已移除。配置 `COMPUTE_API_BASE_URL` 和 `COMPUTE_API_TOKEN` 后，容器内调度器或手动 `npm run sync:compute -- --page-size=500` 从外部平台同步北京时间报告月首日至 D-1 的完整窗口；每月 1 日自动回落到上月完整月，重复执行依赖各表唯一键 upsert 去重。服务在每日 06:00 后启动时，以 `buildComputeSyncWindow` 的精确 `start_time`/`end_time` 查询 `fact_compute_platform_period` 完成标记：标记缺失即补跑，存在则等待次日；失败仍只保留一次 30 分钟重试。`/api/compute-data` 和 `/api/compute-customers` 只查询本地终态表，不在页面请求中实时调用外部平台。
- 积分年/月/日序列：前端只对已加载的 `computeUsageTrend` 日级真实行做聚合；外部接口或数据库缺少的日期不再由前端生成补点。
- 日度积分用量趋势 tooltip：标题展示当日总用量，正文固定列出主对话消耗、OCR 识别、VOC 分析、视频识别、回复拦截和对话测试。五项增值功能分别读取 `breakdown.ocr`、`breakdown.voc`、`breakdown.video`、`breakdown.replyIntercept`、`breakdown.dialogueTest` 原始点数；主对话消耗按 `max(0, usagePoints - 五项增值功能之和)` 派生。各项占比均以当日 `usagePoints` 为分母；不足 1 万点直接显示点数，达到 1 万点后显示两位小数万点，零值项目也保留。
- 积分 overview：总容量/新增/已耗来自 `fact_compute_platform_period` 中截止 D-1 的最新周期汇总；客户数、客户用量、客户余额、接口总客户数、新开客户数、店铺数、平均回复率来自 `fact_compute_customer_summary_period` 中截止 D-1 的最新周期汇总。平均回复率与客户排行回复率均按 0-1 小数自动换算为百分比，与同步映射函数 `percentValue` 一致。
- 积分页前端派生指标：积分利用率 = `consumedCapacity / totalCapacity`；供需关系图把趋势中的用量、按当前总容量缩放后的容量和二者利用率同屏展示；账号类型筛选展示接口返回的全部版本。客户明细的“经营判断”以健康模型为唯一来源：正式客户展示健康主因和数据解释，试用客户展示七档行为结论，过期客户展示续签档位与机会分，正式版未启用只展示一次对应结论；低回复、余额跑道等非主因信号合并在同一单元格。页面不再按固定高低用量或余额阈值生成第二套风险标签、建议动作或整行风险染色。版本效率洞察按版本消耗占比计算头部版本和前两版本集中度。在用账户数仍按排除免费版、个人版、试用版及噪音账号后的可判断账号数扣减近 30 天零用量客户计算。
- 积分页客户表数量与总客户数可能不一致：顶部总客户数来自外部 `getCustomerBoardList.customer_num`/接口汇总，客户表来自 `/api/compute-customers` 分页明细并按手机号增量合并去重。外部接口按实时积分用量排序做偏移分页时，同一客户可能跨页重复，也可能因为排序漂移漏出部分客户；表格因此展示“已同步去重 N 条 · 接口总客户 M”，以区分可查看明细数和接口汇总总数。
- 续费：`fact_renewal_daily` 按渠道×版本先聚合当月到期/已续/续费金额，再 LEFT JOIN 上一月同口径聚合得到 `prev_due_count`/`prev_renewed_count`；当上一月无数据时回退 0。
- 经营节奏：月时间进度与数据口径一致，只计算北京时间 D-1 及之前已完整结束的自然日（已过完整月=100%、未到月=0%、当月完整天数/30）；年度时间进度仍按 `latestMonth` 月序 / 12。
- 正式交付聚合：`fact_delivery_order` 聚合交付单数和金额，`biz_delivery_target_monthly` 提供实施工程师月目标；结果保留在 `deliveryRows`。售前与试用看板不展示正式交付客户均价、目标完成率或“目标未配置”。

## 售前与试用看板

- 最新经营月份由 `App` 统一驱动经营总览、AI 和售前与试用看板；侧边栏和售前页均不提供月份切换，避免与页面内环比、趋势重复。接口调用方显式加载其他月份时，售前页受控月份变化仍会重置渠道、人员弹窗和延期筛选等局部状态，但不影响积分页。
- 同一月份快照同时驱动核心指标、渠道环图、阶段风险、月度比较、渠道 / 团队转化与人员负载；月切换不得出现不同模块使用不同时间范围。
- 「当前试用用户分布」的渠道数量与「成交版本占比」由平台账号同步产出：`/api/presale-trials` 返回 `currentCustomer` 块，试用数量取最新 `fact_account_level_daily` 中 `level = 2` 且 `dim_platform_account.expires_at` 不早于统计日的未过期账号；成交读取 `dim_platform_account`，筛选正式等级 `3,4,6,7,8,9,10,11`，再按上游 `opened_at`（页面「开通时间」）归入所选月份。`fact_current_customer_deal` 仅作兼容保留，当前看板不再读取。数据由每天北京时间 06:00 的定时同步落库，口径与失败重试见 [`current-customer-dashboard.md`](current-customer-dashboard.md)。环图的「按金额」仍取售前手工导入的意向版本 × 标准价——当前客户接口没有意向版本，两半更新节奏不同是刻意保留的。尚未产生任何等级快照时 `available` 为 false，两张图继续沿用手工导入口径。渠道只接受人员表或 2026-07-28 花名册中的精确姓名；备注以「渠道未确认，暂归代理」开头的旧代称不参与解析，统一归入「待归属」，不摊进任何真实渠道。
- 核心试用转化率使用同一批进入试用并到达观察点的客户，2026-07 为 `12 / 26 = 46.2%`。渠道 / 团队表使用上期启动且已完成观察窗的成熟队列，2026-07 合计为 `15 / 36 = 41.7%`；表内当前试用数和环图总数不是该转化率分母。
- 风险分层展示：阶段“已超期”记录全部超期客户；核心卡记录临近到期加重点超期；未配置负责人、预计金额未填写属于可能重叠的数据治理提醒，不与核心卡简单相加。
- 月度比较由原始值计算。一般指标使用环比百分比，转化率使用两个率的绝对差并以 `%` 显示，平均试用周期使用天数差；风险数与周期下降均判定为改善。
- 配置人员建议容量默认为 14 单；负载比例低于 80% 为正常，80% 至 100% 为偏高，超过 100% 为超负荷。真实接口提供人员级容量后优先使用后端值。
- 真实数据接入仍缺少试用唯一 ID、客户与负责人、开始 / 计划结束 / 实际结束时间、阶段与超期标识、渠道 / 团队、cohort 与观察窗、成熟队列标识、成交状态 / 时间 / 订单、预计与成交金额、风险类型 / 级别 / 去重关联、人员本月累计 / 转化 / 超期 / 容量，以及所选月和自然上月的完整指标。阶段枚举、时区、成交去重、跨渠道归属、币种 / 含税和权限过滤规则也需由后端明确。
- 完整口径和字段清单见 [`../doc/presale-trial-delivery-dashboard.md`](../doc/presale-trial-delivery-dashboard.md)。

## Cost Maintenance Refund Amount

- `biz_channel_cost_monthly.refund_amount_yuan` stores an optional manual refund override: `NULL` falls back to imported revenue facts, while `0` is an explicit zero override.
- Cost maintenance displays the effective canonical refund in wan but preserves `NULL` when only operations or labor is edited.
- Dashboard recovered metrics subtract the canonical monthly refund from the matching month+channel gross amount; the expense ratio divides total cost by that net recovered amount ex-VAT. ROI is no longer computed or returned.
