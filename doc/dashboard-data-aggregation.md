<!-- Update time: 2026-07-16 20:42 CST | Update content: 算力页高用量、低用量、零用量、低余额和低回复经营判断排除免费版、个人版和试用版，账号类型筛选仍展示全部版本。 -->
<!-- Update time: 2026-07-16 20:21 CST | Update content: 本地库回退路径改读同步脚本落库表：客户排行/负责人来自 fact_compute_customer_snapshot（销售/客成负责人不再写死空串），版本消耗来自 fact_compute_level_deduct_period，用量分布来自 fact_compute_usage_range_period，overview 客户汇总来自 fact_compute_customer_summary_period，容量三数来自 fact_compute_platform_period，资源健康由 fact_compute_usage_daily 分项消耗按实时路径同款 buildResourceHealth 推导；不再读取 fact_compute_customer_daily、fact_compute_version_consumption_daily、fact_compute_usage_distribution_daily、fact_compute_resource_health_daily 演示种子表；同步脚本停写无数据源的 target_points。 -->
<!-- Update time: 2026-07-16 18:50 CST | Update content: 算力页高用量、低用量、低余额用户均改为按全部版本统计。 -->
<!-- Update time: 2026-07-16 17:15 CST | Update content: 首页开户卡把今日开户数改为昨日开户数；外部算力覆盖字段为 yesterdayOpeningCustomers，窗口为昨日完整日。 -->
<!-- Update time: 2026-07-16 14:24 CST | Update content: 开户二级趋势由同步脚本逐日写入 fact_opening_account_daily，常规同步补昨日，一次性回填补当前月历史。 -->
<!-- Update time: 2026-07-16 13:04 CST | Update content: 经营总览日视图禁止使用公司月度汇总伪装日级数据，优先订单日粒度，没有真实日粒度时返回空。 -->
<!-- Update time: 2026-07-16 16:58 CST | Update content: 算力页低余额/低用量统计判断限定启航版、卓越版、定制版、创世版四类客户。 -->
<!-- Update time: 2026-07-16 16:55 CST | Update content: 算力页账号类型筛选恢复展示接口返回的全部版本，低余额/低用量统计口径仍限定四类客户。 -->
<!-- Update time: 2026-07-16 16:52 CST | Update content: 算力页经营判断区六个小卡改为三列两行排列。 -->
<!-- Update time: 2026-07-16 16:50 CST | Update content: 算力页经营判断区保留低用量与零用量小卡，并新增高用量和可点击低余额小卡。 -->
<!-- Update time: 2026-07-16 16:45 CST | Update content: 算力页顶部移除低余额客户卡片，经营判断区展示高用量和可点击低余额小卡。 -->
<!-- Update time: 2026-07-16 14:40 CST | Update content: 算力页顶部移除低用量客户卡片，保留低用量经营判断与低余额卡片筛选。 -->
<!-- Update time: 2026-07-16 14:25 CST | Update content: 算力页账号类型筛选与低余额/低用量卡片统一限定为定制、启航、至尊、卓越四类客户。 -->
<!-- Update time: 2026-07-16 13:05 CST | Update content: 算力页高风险卡调整为低用量客户（排除试用版），新增低余额卡片联动客户明细筛选，并补充客户表去重数与接口总客户数差异说明。 -->
<!-- Update time: 2026-07-16 12:06 CST | Update content: 首页本月/今日开户数统一使用本月自然月至当前时间与今日至当前时间 getCustomerBoardList.new_customer_num；同步脚本默认窗口同步调整。 -->
<!-- Update time: 2026-07-15 17:24 CST | Update content: Moved the authoritative aggregation reference into the single /doc tree and removed embedded change-log history. -->

# Dashboard Data Aggregation

## API

`/api/dashboard-data` 读取本地 MySQL 兼容库 `ceo_dashboard`，返回前端运行时快照。前端通过 `src/data/liveData.js` 拉取接口，再由 `src/data/mock.js` 的 `applyDashboardDataSnapshot` 覆盖页面数据。

`/api/dashboard-data.deliveryRows` 继续返回 `fact_delivery_order` 与 `biz_delivery_target_monthly` 的旧交付订单 / 人员目标聚合，以保持接口兼容。新的售前试用交付看板当前通过 `src/data/presaleTrialDelivery.js` 的异步加载器读取集中演示月快照，不读取、混合或回退到 `deliveryRows`；已交付订单不能替代当前试用客户。

`/api/dashboard-data` 不实时调用外部算力接口，避免首页等待 token 服务。dashboard 快照就绪后，`App` 会在后台调用 `/api/compute-data` 覆盖 `computeOverview`、`computeUsageTrend`、`computeVersionConsumption`、`computeUsageDistribution`、`computeCustomerRows` 和 `computeResourceHealth`；随后按 `/api/compute-customers?page=&pageSize=200` 分页拉取客户明细并按手机号增量合并。算力页只接收 token 同步状态和客户同步状态，用骨架屏/进度文案展示后台加载进度。

业务月份 `latestMonth` 默认取 `v_revenue_gross_canonical` 已选中来源的最新事实月份；`fact_sales_member_monthly` 不再参与实际回款来源选择。可通过 `DASHBOARD_MONTH_OVERRIDE=YYYY-MM` 显式覆盖。

前端 KPI 默认日期范围跟随浏览器运行时当前自然月的第一天到最后一天；完整自然月范围按 100% 口径计算，手动查看历史完整月份时不会因月份天数差异缩放 KPI。

## 经营目标与回款

- 自营收入真实明细：`scripts/create_self_operated_revenue_tables.sql` 创建 `fact_revenue_order`。`server/importSelfOperatedRevenue.js` 读取月表中的日期、销售、客户、企微群、福客系统负责人、版本、订单号、销售实际业绩、价格、退款、备注和其他说明，并以 `1-4月` 汇总表的同序行补齐线索来源。图片备注公式无法转成可搜索文本，保留来源工作表和行号供回查。
- 公司级月度业绩：`scripts/create_revenue_monthly_tables.sql` 创建 `fact_revenue_channel_monthly`。同一业务年份存在可分配的公司月度记录时，`total` 是公司毛回款权威值，`channel` 是结构权重；`v_revenue_company_monthly_allocated` 按渠道占比校准到 total，并补齐分级尾差，不与订单或日报再次相加。
- 本月回款、年度累计回款、月趋势实际值：统一先读取 `v_revenue_gross_canonical` 的毛回款，再减 `v_revenue_refund_canonical`。来源按自然年依次选择公司月度、真实订单、日报/维护覆盖；公司月度启用时只统计具备完整渠道拆分的月份，不用只有线上范围的订单补齐公司总额。
- `/api/dashboard-data` 同时返回 `kpi.monthRefund` 和 `kpi.yearRefund`，月度和年度主卡在回款大数字右侧分别显示本月退款金额、年度累计退款金额。
- `v_revenue_refund_canonical` 以成本维护的月渠道退款为优先值，没有维护行时才回退公司月度或订单来源退款。所有来源都只在统一聚合阶段扣减一次；退款允许超过毛回款，并按月渠道补齐分摊尾差，无毛回款渠道生成负向调整。
- `fact_sales_member_monthly.recovered_amount_yuan` 不再作为实际回款覆盖源。当订单级真实表启用时，即使同时存在公司月度事实，`salesMemberRows` 仍按订单 `staff_id` 汇总本月/年度目标和实际回款；没有订单时使用统一视图的部门明细。
- 本月目标、年度目标和月趋势目标使用 `biz_target_monthly.target_amount_yuan`，仅取 `staff_id IS NULL` 的部门级目标；本次公司业绩工作簿不导入目标。
- 目标维护完成金额写入 `fact_revenue_monthly_override`。只有能唯一映射到启用经营渠道的组织才能写入覆盖值；总部等无单一渠道的父级组织只能维护目标金额，实际回款保存或导入会被拒绝。同一月份存在父、子组织覆盖值时只采用最上层覆盖值；没有覆盖值的组织继续使用日报明细。统一视图输出毛回款，不包含运营成本或人力成本。
- 渠道目标：`biz_target_monthly.channel_id` 直接关联 `dim_channel` 按渠道汇总，仅取 `staff_id IS NULL` 的部门级目标。
- 渠道二级明细：公司月度结构来自 `v_revenue_company_monthly_allocated`；订单模式保留人员级跟踪；没有订单时，本月/年度目标与毛回款分别来自 `biz_target_monthly` 和 `v_revenue_gross_canonical`，按部门目标完成率降序排列。
- 回款二级弹窗：公司月度事实启用时返回四个渠道月汇总；人员下钻仍读取订单级销售明细，避免把月汇总伪装成个人订单。成交来源环图继续只读取订单级真实来源，不把公司渠道汇总伪装为来源。
- 经营总览趋势图日视图：只展示真实日粒度事实。订单模式按 `fact_revenue_order.stat_date` 聚合订单净回款；没有订单但存在真实日报时按日报日期展示；只有公司月度汇总时返回空日序列，禁止把月度汇总放到月初伪装成日数据。无日粒度目标，只展示实际回款。
- 经营总览趋势图年视图：按自然年汇总已选来源的毛回款并扣减各年统一退款；目标来自 `biz_target_monthly` 的部门级目标。

## 版本与续费

- 版本套数、版本回款、环比：使用 `fact_version_sales_daily` 按 `version_id` 和 `channel_id` 先聚合。
- 当前续费到期数、已续数：使用 `fact_renewal_daily` 按 `version_id` + `channel_id` 先聚合，再关联同粒度版本销售结果，避免跨渠道重复。
- 不允许直接把 `fact_version_sales_daily` 与 `fact_renewal_daily` 明细表一对多 JOIN 后再汇总，否则版本套数和回款会被续费行数放大。
- 版本二级趋势：`/api/dashboard-data.detailRows.versions` 来自 `fact_version_sales_daily` 日级明细聚合，前端只按年/月/日、渠道和版本重新分组，不再按月趋势比例或固定日权重拆分。
- 续费二级粒度：`fact_renewal_daily` 分别按当月、当年和最新有数据日聚合，并返回对应真实上期；后端为每个渠道/版本固定补齐 `day/month/year` 三个对象，某粒度没有真实事实时该对象为 0 值；前端不再在缺失年/日粒度时回退复用月度数据。

## 其他模块

- 渠道投入：`biz_channel_cost_monthly.investment_amount_yuan`。
- 人力成本：`biz_labor_cost_monthly.amount_yuan`。
- 成本趋势：`costTrend` 按当前业务年份从 `biz_channel_cost_monthly` 聚合各渠道投放成本，并从 `biz_labor_cost_monthly` 聚合人力成本，返回 `{ yearMonth, label, adCost, laborCost, totalCost, channels }`；其中 `channels` 是渠道投放成本拆分，`totalCost = adCost + laborCost`。
- 总投入费比二级下钻：全渠道视角展示 `totalCost`；选择单个或多个渠道时，主指标只展示所选渠道投放成本合计，底部同时标明全渠道总投入和广告/人力构成。人力成本不强行分摊到单渠道。副标题额外附加“广告ROI” = 当前筛选范围回款 / 广告投入（`adCost` 为 0 时记为 0）。
- 开户数：首页“本月开户数”和“昨日开户数”首屏先使用 `/api/dashboard-data.openingAccountMetrics`
  的 `fact_opening_account_daily.opening_count` 兜底；`/api/compute-data` 同步到外部算力数据后，
  服务端读取 `getCustomerBoardList.new_customer_num`：本月自然月至昨日 23:59:59 窗口作为
  `computeOverview.monthOpeningCustomers`，昨日完整日窗口作为 `computeOverview.yesterdayOpeningCustomers`，
  前端只在收到这两个明确字段时覆盖首页开户卡。
  不再用客户总数、客户记录数或“客户记录数 - 零用量客户数”推导开户数。旧开户表中的本月/昨日 `previous`
  仍仅用于算力数据未就绪时的兜底环比。
- 开户二级趋势：`/api/dashboard-data.detailRows.openings` 来自 `fact_opening_account_daily`，前端只按真实日级行聚合年/月/日，不再使用固定前端开户趋势数组或写死开户目标。`npm run sync:compute` 常规同步会把昨日 `getCustomerBoardList.new_customer_num` 写入该表；一次性历史补数可用 `--backfill-openings` 按日拉取。
- 算力趋势、客户排行、资源健康：本地库回退路径全部读取 `npm run sync:compute` 落库的表——趋势来自 `fact_compute_usage_daily`；客户排行（含销售/客成负责人、视频/VOC 消耗）来自 `fact_compute_customer_snapshot` 最新快照日 LEFT JOIN `dim_compute_level` 得到账号类型；版本消耗来自 `fact_compute_level_deduct_period` 最新窗口（排除个人版，与实时路径一致）；用量分布来自 `fact_compute_usage_range_period` 最新窗口；资源健康不再读表内成品文案，而是用 `fact_compute_usage_daily` 近 30 日分项消耗（OCR/VOC/视频/回复拦截/对话测试）配合平台与客户周期汇总，复用实时路径同一个 `buildResourceHealth` 推导。旧演示种子表 `fact_compute_customer_daily`、`fact_compute_version_consumption_daily`、`fact_compute_usage_distribution_daily`、`fact_compute_resource_health_daily` 不再被读取。外部 token/算力接口对应的建表脚本为 `scripts/create_compute_token_usage_tables.sql`。配置 `COMPUTE_API_BASE_URL` 和 `COMPUTE_API_TOKEN` 后，`/api/compute-data` 会通过服务端读取外部算力看板并覆盖运行时算力模块；客户全量明细由 `/api/compute-customers` 分页返回。定时落库使用 `npm run sync:compute -- --page-size=500`，默认写入本月自然月至当前时间窗口的 `fact_compute_platform_period`、`fact_compute_usage_daily`、`fact_compute_customer_summary_period`、`fact_compute_customer_snapshot`、`fact_compute_level_deduct_period` 和 `fact_compute_usage_range_period`；重复执行依赖各表唯一键 upsert 去重。
- 算力年/月/日序列：前端只对已加载的 `computeUsageTrend` 日级真实行做聚合；外部接口或数据库缺少的日期不再由前端生成补点。
- 算力 overview：总容量/新增/已耗来自 `fact_compute_platform_period` 最新一条周期汇总（与实时路径的 `getPlatformBoard.total/incr/deduct` 同口径）；客户数、客户用量、客户余额、接口总客户数、新开客户数、店铺数、平均回复率来自 `fact_compute_customer_summary_period` 最新一条周期汇总（与实时路径的 `getCustomerBoardList` 汇总字段同口径）；平均回复率与客户排行回复率均按 0-1 小数自动换算为百分比，与实时路径 `percentValue` 一致。
- 算力页前端派生指标：算力利用率 = `consumedCapacity / totalCapacity`；供需关系图把趋势中的用量、按当前总容量缩放后的容量和二者利用率同屏展示；账号类型筛选展示接口返回的全部版本。高用量、低用量、零用量、低余额和低回复经营判断排除免费版、个人版和试用版：高用量客户按可纳入账号中“算力用量不低于 40 万点”派生；低用量客户按可纳入账号中“算力用量不高于 1 万点”派生，仅用于经营判断和表格标签，不再展示为顶部 KPI 卡片；低余额客户按可纳入账号中“有实际用量，且余额不高于 100 万点或余额/用量不高于 3”派生。顶部 KPI 不再展示低余额客户；经营判断区保留供需差、日峰值、低用量客户、零用量分布，并新增高用量客户与低余额客户小卡，点击低余额小卡会滚动到客户明细表并只保留低余额客户。经营判断的健康/偏紧状态使用低用量客户数量和占比判断，不再用高风险客户数量。表格内仍保留低余额、高消耗、低回复、零用量等标签用于行动建议；建议动作由标签映射为销售提醒充值、客成激活、客成排查配置、余额预警或高价值场景复盘；版本效率洞察按版本消耗占比计算头部版本和前两版本集中度。在用账户数按可纳入账号数扣减零用量客户计算。
- 算力页客户表数量与总客户数可能不一致：顶部总客户数来自外部 `getCustomerBoardList.customer_num`/接口汇总，客户表来自 `/api/compute-customers` 分页明细并按手机号增量合并去重。外部接口按实时算力用量排序做偏移分页时，同一客户可能跨页重复，也可能因为排序漂移漏出部分客户；表格因此展示“已同步去重 N 条 · 接口总客户 M”，以区分可查看明细数和接口汇总总数。
- 续费：`fact_renewal_daily` 按渠道×版本先聚合当月到期/已续/续费金额，再 LEFT JOIN 上一月同口径聚合得到 `prev_due_count`/`prev_renewed_count`；当上一月无数据时回退 0。
- 经营节奏：月时间进度按真实日历推导（已过完整月=100%、未到月=0%、当月=已过天数/30），不再使用固定 30 的占位分支；年度时间进度仍按 `latestMonth` 月序 / 12。
- 旧交付聚合：`fact_delivery_order` 聚合交付单数和金额，`biz_delivery_target_monthly` 提供实施工程师月目标；结果继续保留在 `deliveryRows` 供兼容消费者使用，但售前试用交付看板不再展示客户均价、目标完成率或“目标未配置”。

## 售前试用交付看板

- 同一月份快照同时驱动核心指标、渠道环图、阶段风险、月度比较、渠道 / 团队转化与人员负载；月切换不得出现不同模块使用不同时间范围。
- 核心试用转化率使用同一批进入试用并到达观察点的客户，2026-07 为 `12 / 26 = 46.2%`。渠道 / 团队表使用上期启动且已完成观察窗的成熟队列，2026-07 合计为 `15 / 36 = 41.7%`；表内当前试用数和环图总数不是该转化率分母。
- 风险分层展示：阶段“已超期”记录全部超期客户；核心卡记录临近到期加重点超期；未配置负责人、预计金额未填写属于可能重叠的数据治理提醒，不与核心卡简单相加。
- 月度比较由原始值计算。一般指标使用环比百分比，转化率使用百分点 `pp`，平均试用周期使用天数差；风险数与周期下降均判定为改善。
- 配置人员建议容量默认为 14 单；负载比例低于 80% 为正常，80% 至 100% 为偏高，超过 100% 为超负荷。真实接口提供人员级容量后优先使用后端值。
- 真实数据接入仍缺少试用唯一 ID、客户与负责人、开始 / 计划结束 / 实际结束时间、阶段与超期标识、渠道 / 团队、cohort 与观察窗、成熟队列标识、成交状态 / 时间 / 订单、预计与成交金额、风险类型 / 级别 / 去重关联、人员本月累计 / 转化 / 超期 / 容量，以及所选月和自然上月的完整指标。阶段枚举、时区、成交去重、跨渠道归属、币种 / 含税和权限过滤规则也需由后端明确。
- 完整口径和字段清单见 [`../doc/presale-trial-delivery-dashboard.md`](../doc/presale-trial-delivery-dashboard.md)。

## Cost Maintenance Refund Amount

- `biz_channel_cost_monthly.refund_amount_yuan` stores the monthly refund amount for each channel.
- Cost maintenance displays and saves this field in wan, then converts it to yuan before writing to MySQL.
- Dashboard channel investment and ROI aggregation continue to use `investment_amount_yuan` unless a later metric requirement explicitly changes the formula.
- Dashboard recovered metrics subtract monthly refunds from the matching month+channel recovered amount; visible labels remain "回款".
