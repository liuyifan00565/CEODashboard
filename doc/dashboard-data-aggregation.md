<!-- Update time: 2026-07-27 CST | Update content: 回款联网分析新增登记政府官网原文直连核验，实时校验标题与发布日期后升级为“联网交叉核验”；Qwen web_search 增加覆盖响应正文的 30 秒超时并与官网核验并行，客户端关闭后停止后续外呼，避免自动分析长期挂起。 -->
<!-- Update time: 2026-07-27 CST | Update content: 补齐回款 AI 的意图/联网白名单、两类证据日期，以及精确金额、订单来源、canonical 客户身份、历史快照与渠道口径。 -->
<!-- Update time: 2026-07-27 CST | Update content: 内置算力定时同步触发时间由北京时间 00:10 改为 06:00，避开上游平台尚未完成 D-1 日聚合的窗口，消除 D-1 长期落成空值、次日才回填的滞后。 -->
<!-- Update time: 2026-07-24 CST | Update content: 固化本月回款 AI 的确定性结论/缺口/动作、最坏情景、滞后隐藏节奏、阶段 ROI、分析日期倒计时、单一官方证据来源及前端加载/证据卡契约。 -->
<!-- Update time: 2026-07-24 CST | Update content: 补充本月回款 AI 自动分析的 PostgreSQL 权威取数、净回款、有效目标、数据完整性、订单资格、联网来源及禁止旧快照回退口径。 -->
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
<!-- Update time: 2026-07-20 10:45 CST | Update content: 算力独立快照增加完整性、窗口一致性和 D-2 新鲜度底线；异常返回 503，算力页停止渲染示例指标。 -->
<!-- Update time: 2026-07-20 09:55 CST | Update content: 新增经营月份历史回看接口与侧边栏最新月/上月切换；业务事实严格截止所选月，迟到的算力响应也不得覆盖历史月开户数。 -->
<!-- Update time: 2026-07-17 18:30 CST | Update content: 数据库快照的回款、版本、续费、交付、开户详情和算力事实统一截到北京时间 D-1，业务月与覆盖参数不得越过报告月。 -->
<!-- Update time: 2026-07-17 16:40 CST | Update content: 人力成本仅在当月全部启用渠道配置完成后切换，退款 NULL/0 明确区分，ROI 统一为净回款/总成本。 -->
<!-- Update time: 2026-07-17 11:48 CST | Update content: 日级看板、前端默认日期范围与 mock 统一采用北京时间 D-1，月初和年初回落到 D-1 所属月。 -->
<!-- Update time: 2026-07-16 20:42 CST | Update content: 算力页高用量、低用量、零用量、低余额和低回复经营判断排除免费版、个人版和试用版，账号类型筛选仍展示全部版本。 -->
<!-- Update time: 2026-07-21 | Update content: 迁移 20260721_drop_legacy_compute_tables 删除旧版算力日表体系；/api/dashboard-data 算力段仅读周期/快照家族与共享表 fact_compute_usage_daily。 -->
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

<!-- Update time: 2026-07-17 23:40 CST | Update content: 渠道人员下钻改为只展示人员回款；人员级目标导入和人员目标 SQL 口径移除，目标继续只维护组织/渠道口径。 -->

`/api/dashboard-data` 读取本地 Postgres 兼容库 `ceo_dashboard`，返回前端运行时快照。前端通过 `src/data/liveData.js` 拉取接口，再由 `src/data/mock.js` 的 `applyBusinessDashboardSnapshot` 只覆盖经营数据。接口支持两种调用：

- `GET /api/dashboard-data`：自动选择 D-1 之前数据库中最新的真实业务月。
- `GET /api/dashboard-data?month=YYYY-MM`：严格查看指定经营月份；参数必须唯一且符合 `YYYY-MM`，空值、重复值、非法月份或晚于北京时间 D-1 所在月均返回 `400`。合法但没有业务事实的月份返回该月零值快照，不静默跳回其他月份。

响应 `meta` 除 `monthLabel`、`annualTarget` 外，还返回 `businessMonth`、`businessAsOfDate`、`latestAvailableMonth`、`previousAvailableMonth` 和 `isHistorical`。驾驶舱前端固定调用不带 `month` 的接口加载最新业务月，侧边栏只显示 `businessAsOfDate` 对应的数据截止日期，不再提供常驻的“最新月 / 上月”切换。`latestAvailableMonth`、`previousAvailableMonth` 和显式历史月份查询继续保留，供接口调用方和后续低频历史回看入口使用。

### 本月回款 AI 分析上下文

- `GET /api/analysis/context?kind=revenue&month=YYYY-MM` 与 `/api/ai/analyze` 的回款分析共用服务端增强上下文，不能直接信任前端快照中的回款、目标或时间进度。
- 显式请求 `kind=revenue` 时，权威上下文查询失败会返回 `503` 并停止生成，不得静默回退到旧页面快照。月度弹窗切换月份后会中断旧请求并按新月份自动重跑；年度累计回款不复用本月回款上下文。
- 公司及渠道完成额统一为 `v_revenue_gross_canonical - v_revenue_refund_canonical`；渠道成本、ROI 和费比与驾驶舱使用同一净回款口径。目标来自 `v_target_monthly_effective`。渠道事实按 `channel_id` 合并回款、退款、目标和成本；当前月/未来月额外纳入今日 `dim_channel.is_enabled=1` 的渠道，因此“启用但零回款、零成本、零目标”的渠道不会从目标覆盖检查中消失。历史月只取该月事实、成本、目标并集，不用今天的启用状态反推历史。渠道名只为缺失 ID 的兼容行兜底。任一应纳入渠道缺目标，或渠道目标合计与公司月目标按原始元值不一致时，`channelTargetIncomplete=true`，禁止做“全渠道最大缺口”排序；同时返回无法归入经营渠道的回款。
- `analysisDate` 是北京时间分析当天，`expectedDataDate` 是日级经营事实应更新到的 D-1，`asOfDate` 是数据库真实截止日。`calendarProgressPercent` 按 `analysisDate` 在报告月中的位置计算真实行动时间；兼容字段 `dataCoveragePercent` 只表示 `asOfDate` 在月内的截止位置，不代表完整记录日覆盖率，完整记录日数与缺日数分别看 `observedDateCount` / `missingDateCount`；`dataLagDays` 表示 `asOfDate` 相对 `expectedDataDate` 的滞后天数。
- 日级序列会把当月第一日至真实截止日之间的缺失日期显式补出。日节奏至少需要“此前 3 个完整日＋最近 3 个完整日”两个相邻且不重叠的窗口；不能拿最近窗口与自身比较。只要覆盖区间有未确认缺日、`dataLagDays > 0`、D-1 尾日疑似未完成、此前 3 日均值非正，或日序列累计与 canonical 月净回款的 `reconciliationDeltaWan` 绝对值超过 0.1 万元，`recentDaysAvgWan`、`momentum`、`requiredDailyToHitTargetWan` 和 `projectionRangeWan` 就全部返回不可用，也不能把旧截止日到月末的天数当成仍可行动时间。
- `v_revenue_refund_canonical` 只有 `year_month`，没有可核验的退款发生日或累计截止日。任一渠道存在非零 `refund_yuan_raw` 时，来源追加 `refund_monthly`；该判断使用未四舍五入的原始元值，因此小额退款不会因展示为 `0.0 万` 而漏过。月净回款仍为权威累计事实，但日节奏、动量、达标日均和月底外推整组关闭。
- `conservativeRequired` 从 `analysisDate` 的明日起计算到月末的完整自然日，以“目标 - 当前已知净回款”为分子，并在 `按零计入范围` 中逐项列出暂按 0 处理的滞后区间、缺失日、疑似未完整日与今日未结回款。它是零补录压力情景，不是月底预测或无条件上下限；只有月目标不变且没有新增退款或冲正时，补录正向回款才会降低该情景所需日均，任何补录后均需重新计算。
- 只有 `daily` / `order` 真实日粒度来源才能从 `stat_date` 推导数据覆盖和日节奏；`company_monthly` 的日期固定为月初，历史月份按已闭合整月处理但不做日节奏，当前月没有明确同步截止元数据时把覆盖、滞后、近期日均和动量标记为不可判断。
- `decisionStatus` 由服务端状态机确定性计算：①未来月/无权威事实/目标不可用；②累计额已达到目标（即使滞后也可确认已达标）；③完整历史月按实际额判已达标/未达标；④当前月仅在截止新鲜、无缺日、月度对账通过且具备两个相邻 3 日完整窗口时判断节奏；⑤其余明确暂不可判。达标、差额、完成率、渠道缺口、ROI 和费比均使用原始元值，不用万元一位小数展示值参与比较；例如 `99.96/100.00 万元` 必须判为尚差 `0.04 万元`。`确定性结论` 组合状态、零补录压力情景和首要渠道信号；构建层保留全部确定性缺口，展示层最多选择三条，并保证订单/客户身份门禁不会被前面的滞后或对账缺口静默截掉。
- `recommendedActions` 同样由服务端确定性生成并替换模型动作，最多两条：先处理数据补录、缺日确认和未归类对账等“分析解锁”，再处理渠道目标缺口/效率双信号；每条必须带对象、验收条件和时限，不得生成权威上下文不存在的阈值。
- `channelEfficiency.provisional` 在未完成月、数据滞后、存在未归类回款或任一渠道成本字段不完整时为 `true`，`provisionalReasons` 列出原因。ROI 和费比只在 `cost_wan > 0 && recovered_wan > 0` 时计算；净回款为负的渠道设置 `net_reversal_risk=true`，明确为退款/冲正倒挂并排除出效率排序，净回款为 0 或成本非正同样不排名。其余可算渠道中的最低 ROI 也只能在门禁未解除时称为阶段性信号，前端表头显示“阶段ROI”，补录、归属与成本口径补齐后复核，不能据此直接调整预算。
- 订单结构在 canonical 直接采用 `fact_revenue_order` 时可分析；毛回款来源和 `v_revenue_refund_canonical.source_kind` 必须分别证明为订单口径，通用 `refund_monthly` 只负责关闭日节奏，不能把真实订单退款误判成非订单来源。CRM `PaymentObj` 模式还要求该月每条公司 `total` 汇总的 `source_workbook/source_sheet` 均为同一 CRM 批次，并且订单毛回款、退款、净回款分别与 canonical 口径按原始元值对账；成本维护等不能归属到 CRM 客户的退款来源会关闭结构分析，不能只凭净额偶合开放。客户集中度要求每笔合格订单都关联 canonical `customer_id`，客户名和企微群只作为该 ID 的展示标签；未关联订单不按名称猜测合并、不进入 TOP 客户，覆盖不足时只保留订单总量事实并明确关闭客户集中度。`fact_revenue_daily` 或普通公司月汇总形成的渠道/日期回退行不是客户、销售或订单明细；订单资格不可用时，页面不展示或传给 AI。
- 月度趋势比较只认精确键：`previousMonth` 是报告月的严格前一自然月，`priorYearMonth` 是上一年同月，不使用“最近一个有数据月”替代。严格前月缺失时环比不可用；前月净回款非正时只给 `momAbsoluteChangeWan`，不算 `momPercent`；上一年同月存在时趋势意图单独输出 `yoyPercent`，基期非正只给 `yoyAbsoluteChangeWan`，缺失时 `hasYearOverYear=false` 并明确禁止杜撰同比。
- 活动节点与政策生效倒计时使用 `analysisDate`，不能使用可能更早的客户品类 `snapshotDate`、数据库 `asOfDate` 或模型自身时间认知；政策本身的发布日期仍必须来自官方页面。
- 历史回款报告的前瞻上下文使用报告月末作为 `evidenceDate`，客户品类只查询 `snapshot_date <= evidenceDate` 的最新 `fact_compute_customer_snapshot`，政策登记也只保留 `发布日期 <= evidenceDate` 的文件；不能让未来客户快照或后发政策穿越回历史报告。政策关联按“家电6类”“数码智能4类”分别读取名称命中客户数和代表客户，只有对应组命中才形成我方机会线索；名称识别未经人工核对，不能推算全公司客户占比或回款金额。
- 回款 `analysisTarget.intent` 只接受 `summary`、`gap`、`trend`、`benchmark`、`orders`、`question`。前端“分析这张卡/趋势与环比/行业对标”分别传 `summary/trend/benchmark` 并可显式开启联网；“目标差距/订单结构/自由提问”传 `gap/orders/question` 且固定 `webSearch=false`。服务端还以 `summary|trend|benchmark` 作为前瞻证据意图白名单，即使调用方给其他意图伪造 `webSearch=true` 也不会检索。自由问题可按关键词路由到订单、对标、趋势或差距，但默认不联网。
- 联网边界并行执行两条只读路径：一条只把公开主题和年月交给 Qwen Responses API `web_search`，请求头与响应正文共享 30 秒超时，超时即中止并降级；另一条只访问代码登记簿中固定的政府官网 URL，单页请求头与正文共享 8 秒超时，页面标题必须匹配登记文件名且正文必须出现登记发布日期，任何重定向都直接拒绝，响应最终地址也必须仍在政府官网白名单。客户端在数据库上下文构建或联网期间关闭时，服务端立即取消后续外呼与写回。两路证据合并时，只有官网原文直连核验标记可以覆盖同一 URL 的搜索摘要；普通检索中同一 URL 的冲突摘要全部保留并使证据闭合失败。搜索结果必须是“日期线索、发布机构、标题、URL、摘要”，URL 与标题必须绑定到工具返回的同一来源，日期线索必须通过真实日历校验并由官网 URL 路径中的日期交叉核对，查询参数中的追踪数字不能充当日期；政府来源采用中央/地方官网域名与精确机构名白名单，平台来源还必须同时匹配精确主办方名称、官方活动域名和公告路径，评论、社区、商家和泛平台子域名不作为官方证据。客户名称、负责人、订单号、内部经营数值与页面原文不会进入可产生搜索词的请求。成功的公开搜索结果按“基础地址＋模型＋主题＋月份”缓存 30 分钟（最多 16 项），失败不缓存；官网原文、数据库事实、状态机和动作每次实时重算。
- 最终 `【前瞻提示】` 只保留一个“日期字段｜发布机构｜文件或事件｜判断”四元组，UI 将日期标签与日期值作为独立可见字段展示。政策登记簿经原文核验的日期标为“发布日期”；实时结果只证明日期编码在官网 URL 路径时标为“官网路径日期”，不得宣称已经读取到页面发布日期。近 180 日实时官方事件的主题相关性只能由 `web_search` 与 URL 绑定的来源标题独立证明，URL 路径与模型摘要都不能补足无关标题；标题必须满足“促消费/以旧换新/国补＋消费品/家电/数码”等成组主题，或电商活动与相关品类成组主题。结束、到期或截止状态会结合标题中的生效日期与报告截止日判断：未来结束日不算已经结束，明确的未来启动承诺可作为前瞻，拟议/草案/征求意见仍拒绝。只有“辟谣、虚假、不实”等否定语义而没有随后明确的当前或已承诺启动状态时也拒绝。明确单日活动、有效期/执行期限届满或日期区间已经过去，或属于已结束的节日/大促窗口时拒绝；“取消限制”“延长活动”等正向状态不因单个词误杀，但后续明确终止状态优先，平台活动另限近 60 日。发布机构由官方 host 和工具来源标题中最先出现的主发布机构确定，联合发文机构即使只用空格分隔也规范为统一名称；标题点名机构与候选机构不一致时拒绝，不展示模型自报机构。合格实时证据与政策登记簿按来源层级、主题匹配和日期稳定决胜：国家级公告可覆盖登记项，高度匹配的平台活动可并列决胜，缺少客户属地证据的地方政策不能仅凭更新日期压过全国政策；同一 URL 出现冲突日期、机构、标题或摘要，或工具元数据给出冲突标题时整组拒绝，历史月只采纳报告月末前已发布的登记证据。同一登记页原始路径日期只证明政策发布日期，不能证明页面后来出现的废止状态也发生在历史报告月；历史失效必须由标题中的明确生效/截止日或独立终止公告证明。仅有 URL 命中不算实时核验，登记 URL 还必须与登记日期、机构和标题一致；官网标题明确失效，或另一个通过日期、机构、标题和 URL 校验的官方公告明确废止同名登记政策时，对应登记机会也停止输出。完整元组全部通过后，实时来源标为“官方来源（联网交叉核验）”，登记来源标为“官方来源（登记核验）”。来源附录仅保留所选证据对应的一条官方 URL，实时摘要中的金额影响不会直接进入判断，地方或平台事件必须注明适用范围仍待核验。文号年份、实施日期、检索日期、不成立的自然日和查询参数中的日期数字都不能充当证据日期；没有合格元组时明确返回“未查到带可核验日期的可靠外部信息”。
- 回款报告按意图确定性分流：`summary`、`gap`、`trend`、`benchmark`、`orders`、`question` 分别生成完整报告、目标差距、趋势、外部对标、订单结构或直接答复，不把所有按钮都降级成同一份完整报告。当前上下文没有经服务端核验的 `causeEvidence` 时，不调用无增量的聊天生成；即使没有 `DASHSCOPE_API_KEY`，仍返回该意图的数据库确定性报告，联网自动关闭并使用截至报告日可用的登记政策。未来存在 `causeEvidence` 且需要模型生成“可能原因”时仍要求密钥。聊天接口失败或空流时同样降级为同意图确定性报告，不让核心报告变空。
- 前端 `/api/analysis/context` 关键事实先行显示。AI 正文收齐和校验前，面板以高对比度加载块显示本次请求的真实状态：自动分析需要联网时显示“关键事实已就绪，正在联网核验并生成分析…”，内部快捷分析显示“关键事实已就绪，正在生成分析…”，并设置 `aria-busy` / `aria-live`。合格四元组渲染为判断优先的证据卡，日期标签/日期值、机构和文件标题分层显示，唯一官方 URL 渲染为带官网域名的可点击链接；来源标题用“官方来源（联网交叉核验）”或“官方来源（登记核验）”区分证据路径。

`/api/dashboard-data.deliveryRows` 返回 `fact_delivery_order` 与 `biz_delivery_target_monthly` 的正式交付订单 / 工程师目标聚合。独立的“售前与试用”看板通过 `/api/presale-trials` 读取售前生命周期，不读取、混合或回退到 `deliveryRows`；已交付订单不能替代当前试用客户，两类事实也分别在数据维护中维护。

`/api/dashboard-data` 不实时调用外部算力接口，避免首页等待 token 服务。dashboard 经营快照就绪后，`App` 会在后台调用 `/api/compute-data`，并通过独立的 `applyComputeDashboardSnapshot` 覆盖 `computeOverview`、`computeUsageTrend`、`computeVersionConsumption`、`computeUsageDistribution`、`computeCustomerRows` 和 `computeResourceHealth`；随后按 `/api/compute-customers?page=&pageSize=200` 分页拉取客户明细并按手机号增量合并。`/api/compute-data` 只接受平台汇总、客户汇总、日趋势（有客户时还包括客户快照）齐全、最新窗口一致且不早于北京时间 D-2 的终态快照；否则返回 503，算力页显示同步错误并停止渲染内置示例指标。前端经营驾驶舱始终加载最新业务月，不重置算力同步状态、不重复拉取算力接口，也不会用 dashboard 中的兼容算力字段覆盖已经同步的外部算力数据。接口层的历史快照仍与算力最新同步口径隔离；算力响应中的开户数只允许覆盖最新经营月。

业务月份 `latestMonth` 默认取 `v_revenue_gross_canonical` 中 `stat_date < 北京今日` 的最新事实月份，并只接受不晚于 D-1 所在报告月的月度退款事实；无有效事实时回退到 D-1 所在月，因此每月 1 日自然回退到上月。废弃的 `fact_sales_member_monthly` 已从数据库、运行时查询和清除链路删除。显式历史回看只接受 HTTP `month` 参数，不再依赖运行时月份覆盖变量，也不会把非法未来月份静默钳制成当前月。

数据库快照中的业务实际事实统一采用半开区间：所选月上界为 `min(所选月自然期末, 北京今日)`，年度累计上界与所选月上界一致。选择历史月份时，回款及订单人员、版本销售、续费、开户、详情和兼容交付全部收口到该月月末；历史月“昨日”类指标表示该月截止日，前日比较表示截止日前一日。目标和计划仍保留所选自然年的全年值，年度实际只累计到所选月。只有 `year_month`、没有业务日字段的公司月度事实和退款事实只能限制到所选月，导入侧必须保证月度汇总只含已闭合数据。算力不属于经营回退范围，始终保留外部接口最新同步 / 真实 D-1 窗口。

前端 KPI 默认日期范围为北京时间 D-1 所属月的第一天至 D-1；每月 1 日回落到上月完整月，每年 1 月 1 日回落到上一年 12 月完整月。mock 的报告月份和算力默认范围使用同一函数，避免空窗或提前包含 D0。前端任意日期范围仅描述报告范围，不会二次缩放数据库快照中的事实、目标、成本或续费；手动查看历史完整月份时仍按 100% 口径计算，不会因月份天数差异缩放 KPI。

## 经营目标与回款

- 自营收入真实明细：`scripts/create_self_operated_revenue_tables.sql` 创建 `fact_revenue_order`。`server/importSelfOperatedRevenue.js` 读取月表中的日期、销售、客户、企微群、福客系统负责人、版本、订单号、销售实际业绩、价格、退款、备注和其他说明，并以 `1-4月` 汇总表的同序行补齐线索来源。图片备注公式无法转成可搜索文本，保留来源工作表和行号供回查。
- 5 月 Book1/Book2 订单明细：`server/importMayOrderDetails.js` 只导入 `2026-05` 非 `试用/试用版` 行，保留来源工作簿、工作表和行号；Book1 归入 `代理`，Book2 默认归入 `线上`/`华南线下`，但行内明确标记 `代理` 的记录归入 `代理`。该脚本固定为“增量”模式，不按月份或文件删除、替换现有订单；同订单号只允许更新此前由 `may-order-details` 批次写入的 Book1/Book2 行，客户工作簿、网页修正、自营月表和无法确认来源的行均拒绝覆盖。空工作簿、重复或缺失订单号会在写入前整批拒绝。成功写入与 `revenue_order` 对应记录、旧手工删除记录及受影响年度 `revenue_daily` 的预览失效/撤销失效在同一事务完成。该明细用于人员下钻和人员排行，不填补公司月度权威总额与明细之间的缺口。
- 6 月订单明细：`server/importJuneBusinessDetails.js` 导入 `Book3.xlsx` 中去重后的代理订单，并用 `6月提成核算-回款明细（最终定版）.xlsx` 的 `销售回款表明细` 导入线上、华南线下和华东线下订单；其中 `渠道/南棠` 行已在 Book3 中覆盖，不重复导入。`购买类型=试用` 或零金额 `试用版` 行不写入收入；`试用转正式` 且有 `需计算回款` 的行属于正式回款，继续写入订单。两个正式订单来源必须分别非空，提成工作簿的回款、试用转正式、退款 Sheet 也必须通过必需表头校验；空试用/退款结果不会隐式清旧数据。旧库若未具备非空订单号、稳定 UID、导入批次列和全局订单号唯一索引，也会在锁和事务之前拒绝。缺号使用来源行稳定键，空号重复行先按原始业务键去重；批内重复、其他来源占号和并发唯一键冲突均整批回滚。旧数据只按 `june-business-details` 批次和固定来源白名单替换，网页修正同号行显式接管，客户工作簿和未知来源不得覆盖；完成后同事务使涉及订单及修改前后年份的日数据撤销失效，所有 BIGINT 关系键以十进制字符串传递。该明细仍只服务人员/订单下钻，不补齐公司月度权威总额与明细之间的缺口，也不写任何算力表。
- 公司级月度业绩：`scripts/create_revenue_monthly_tables.sql` 创建 `fact_revenue_channel_monthly`。同一业务年份存在可分配的公司月度记录时，`total` 是公司毛回款权威值，`channel` 是结构权重；`v_revenue_company_monthly_allocated` 按渠道占比校准到 total，并补齐分级尾差，不与订单或日报再次相加。
- 本月回款、年度累计回款、月趋势实际值：统一先读取 `v_revenue_gross_canonical` 的毛回款，再减 `v_revenue_refund_canonical`。来源按自然年依次选择公司月度、真实订单、日报/维护覆盖；公司月度启用时只统计具备完整渠道拆分的月份，不用只有线上范围的订单补齐公司总额。
- `/api/dashboard-data` 同时返回 `kpi.monthRefund` 和 `kpi.yearRefund`，月度和年度主卡在回款大数字右侧分别显示本月退款金额、年度累计退款金额。
- `v_revenue_refund_canonical` 以成本维护的非 `NULL` 月渠道退款为优先值；`0` 表示人工明确覆盖为零，`NULL` 表示未维护并回退公司月度或订单来源退款。收入导入只写事实表退款，不再改写人工退款。所有来源都只在统一聚合阶段扣减一次；退款允许超过毛回款，并按月渠道补齐分摊尾差，无毛回款渠道生成负向调整。
- 人员业绩不再读取废弃的人员月汇总表。当订单级真实表启用时，即使同时存在公司月度事实，`salesMemberRows` 仍按订单 `staff_id` 汇总本月/年度实际回款；人员目标不再导入、查询或展示。没有人员订单时人员下钻显示空状态。
- 历史订单的组织归属优先使用事实行保存的渠道，事实渠道缺失时才回退人员当前渠道/部门。因此人员调岗只改变后续事实默认归属，不会把历史业绩移动到新部门。
- 本月目标、年度目标和月趋势目标使用 `biz_target_monthly.target_amount_yuan`，仅取 `staff_id IS NULL` 的部门级目标；本次公司业绩工作簿不导入目标。
- 未来回款、开户和订单目标属于业务管理员明确维护的经营计划。客户工作簿和售前存量/专项导入只写不晚于北京时间今天且已经发生的事实，明天及未来事实在任何数据库写入前整批拒绝；未来到期计划可以保留，但不得提前派生终态。它们不得根据历史趋势、客户存量或导入月份自动新增或修改 `biz_target_monthly`。系统级完整工作簿是唯一可以恢复明确计划快照的入口：数据库已有组织目标、渠道成本或人力成本时，必须先确认现有与工作簿传入行数及未来月份影响；不完整 Sheet 会删除遗漏计划，空 Sheet 会清空对应计划。
- 系统级完整工作簿也执行北京时间 D-1 截止校验：组织实际、公司月回款和日级/订单事实不能以“恢复”名义写入 D0 或未来实际；未来目标、成本和具有计划语义的售前到期字段不受该事实截止限制。
- 目标维护同时读取并汇总金额、开户数和订单数：目标写入 `biz_target_monthly.target_amount_yuan / target_opening_count / target_order_count`，手工实际写入 `fact_revenue_monthly_override.recovered_amount_yuan / actual_opening_count / order_count`，各字段独立更新，不因只编辑一项而清零其余项。首次建立某组织月度实际覆盖且只提交部分字段时，服务端会在同一事务内锁定该业务键，并从 `v_revenue_gross_canonical` 按组织树聚合当前日报口径补齐未提交字段；没有任何权威来源行时拒绝写入，不能把数据库默认 0 当作业务事实。完成金额还不得低于同月同渠道 `fact_revenue_daily` 中所有 `dim_staff.is_sales = 1` 人员的回款合计；渠道优先取日报归属，缺失时回退人员渠道，页内保存和 Excel 导入共用同一服务端校验。只有能唯一映射到启用经营渠道的组织才能写入实际覆盖值；总部等无单一渠道的父级组织只能维护目标。若该自然年已由公司月度事实或真实订单选为权威回款源，维护页把实际完成显示为只读，保存与 Excel 导入都会拒绝写入注定不被 `v_revenue_gross_canonical` 采用的覆盖值，并提示应修改的权威来源。保存接口与 Excel 导入还会拒绝晚于 D-1 报告月的实际完成，但目标计划仍允许维护未来月份。同一月份存在父、子组织覆盖值时只采用最上层覆盖值；没有权威来源时继续使用日报/手工覆盖。统一视图输出毛回款，不包含运营成本或人力成本。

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

- 渠道费用：`biz_channel_cost_monthly.operations_amount_yuan` 兼容存储 all-inclusive `费用`；`server/importAllInclusiveFees.js` 读取 `福客2026费用（5-6月）.xlsx` 中每月 `费用` 行，`线上自营` 映射线上，`南棠 + 云栖代理 + 犀牛代理 + 其他代理` 合并代理，`线下-华南` 映射华南线下，`线下-杭州` 映射华东线下。该工作簿的 `费用` 已包含运营和人工，因此导入时把同月同渠道 `labor_amount_yuan` 写为 `0`，避免费比分母重复叠加。
- 旧人力字段仍保留兼容：`biz_channel_cost_monthly.labor_amount_yuan` 非 `NULL` 时继续进入 `totalCost = operationsCost + laborCost`；未使用 all-inclusive 工作簿的月份仍可按旧维护逻辑由渠道人力或 `biz_labor_cost_monthly` 兜底（当月全部启用渠道都完成配置后按渠道求和，否则回退历史 `cost_type=sales`）。市场部 `marketing` 与交付部 `delivery` 人力始终独立读取并计入公司人力和总成本，不分摊到销售渠道 ROI。5-6 月费用导入后，前端费比展示统一显示“费用”，不再拆成“运营 + 人力”。
- 成本趋势返回 `{ yearMonth, label, adCost, laborCost, totalCost, channels }` 以兼容旧前端字段；费比和 ROI 统一使用 `totalCost`，即 all-inclusive 费用或旧结构的运营+人力（渠道运营 + 销售人力 + 市场人力 + 交付人力）总和。所有标为 ROI 的指标统一使用“净回款 / 总成本”，总成本为 0 时记为 0。
- 渠道 ROI 卡与各渠道费比卡的状态阈值：`roi > 0 && roi < 2` 标红告警（月费比高于 50%），`roi >= 3` 标优（月费比不高于 33%），2 至 3 之间为中性；口径为当月净回款/当月渠道总成本。
- 开户数：首页“本月开户数”和“昨日开户数”首屏先使用 `/api/dashboard-data.openingAccountMetrics`
  的 `fact_opening_account_daily.opening_count` 兜底；`/api/compute-data` 同步到外部算力数据后，
  服务端读取 `getCustomerBoardList.new_customer_num`：北京时间 D-1 所在月首日至 D-1 23:59:59 窗口作为
  `computeOverview.monthOpeningCustomers`，D-1 00:00:00 至 23:59:59 作为 `computeOverview.yesterdayOpeningCustomers`，
  前端只在收到这两个明确字段时覆盖首页开户卡。
  不再用客户总数、客户记录数或“客户记录数 - 零用量客户数”推导开户数。本地月卡同样使用 D-1 所在报告月，月初不会展示新月空窗；日卡严格查询 D-1，
  `previous` 严格查询 D-2，不再用表中最新日期冒充“昨日”；旧字段 `todayOpeningCustomers` 仅保留一个滚动升级兼容周期。
- 开户二级趋势：`/api/dashboard-data.detailRows.openings` 来自 `fact_opening_account_daily`，前端只按真实日级行聚合年/月/日，不再使用固定前端开户趋势数组或写死开户目标。`npm run sync:compute` 常规同步会把 D-1 的 `getCustomerBoardList.new_customer_num` 写入该表；容器内调度器每天回填报告月逐日开户数，跨月历史仍可用 `--backfill-openings --opening-start/--opening-end` 补齐。
- 算力趋势、客户排行、资源健康：页面只读取 `npm run sync:compute` 落库的终态表——趋势来自 `fact_compute_usage_daily`；客户排行（含销售/客成负责人、视频/VOC 消耗）来自 `fact_compute_customer_snapshot` 中不晚于 D-1 的最新快照日，并 LEFT JOIN `dim_compute_level` 得到账号类型；版本消耗来自 `fact_compute_level_deduct_period` 的最新完整窗口；用量分布来自 `fact_compute_usage_range_period` 的最新完整窗口；资源健康由 D-1 及以前的 `fact_compute_usage_daily` 近 30 日分项消耗配合平台与客户周期汇总，通过 `buildResourceHealth` 推导。旧演示种子表 `fact_compute_customer_daily`、`fact_compute_version_consumption_daily`、`fact_compute_usage_distribution_daily`、`fact_compute_resource_health_daily`（连同 `dim_compute_usage_bucket`、`dim_compute_resource`）已由迁移 `20260721_drop_legacy_compute_tables` 删除，`/api/dashboard-data` 中对它们的回退查询也已移除。配置 `COMPUTE_API_BASE_URL` 和 `COMPUTE_API_TOKEN` 后，容器内调度器或手动 `npm run sync:compute -- --page-size=500` 从外部平台同步北京时间报告月首日至 D-1 的完整窗口；每月 1 日自动回落到上月完整月，重复执行依赖各表唯一键 upsert 去重。服务在每日 06:00 后启动时，以 `buildComputeSyncWindow` 的精确 `start_time`/`end_time` 查询 `fact_compute_platform_period` 完成标记：标记缺失即补跑，存在则等待次日；失败仍只保留一次 30 分钟重试。`/api/compute-data` 和 `/api/compute-customers` 只查询本地终态表，不在页面请求中实时调用外部平台。
- 算力年/月/日序列：前端只对已加载的 `computeUsageTrend` 日级真实行做聚合；外部接口或数据库缺少的日期不再由前端生成补点。
- 算力 overview：总容量/新增/已耗来自 `fact_compute_platform_period` 中截止 D-1 的最新周期汇总；客户数、客户用量、客户余额、接口总客户数、新开客户数、店铺数、平均回复率来自 `fact_compute_customer_summary_period` 中截止 D-1 的最新周期汇总。平均回复率与客户排行回复率均按 0-1 小数自动换算为百分比，与同步映射函数 `percentValue` 一致。
- 算力页前端派生指标：算力利用率 = `consumedCapacity / totalCapacity`；供需关系图把趋势中的用量、按当前总容量缩放后的容量和二者利用率同屏展示；账号类型筛选展示接口返回的全部版本。高用量、低用量、零用量、低余额和低回复经营判断排除免费版、个人版和试用版：高用量客户按可纳入账号中“算力用量不低于 40 万点”派生；低用量客户按可纳入账号中“算力用量不高于 1 万点”派生，仅用于经营判断和表格标签，不再展示为顶部 KPI 卡片；低余额客户按可纳入账号中“有实际用量，且余额不高于 100 万点或余额/用量不高于 3”派生。顶部 KPI 不再展示低余额客户；经营判断区保留供需差、日峰值、低用量客户、零用量分布，并新增高用量客户与低余额客户小卡，点击低余额小卡会滚动到客户明细表并只保留低余额客户。经营判断的健康/偏紧状态使用低用量客户数量和占比判断，不再用高风险客户数量。表格内仍保留低余额、高消耗、低回复、零用量等标签用于行动建议；建议动作由标签映射为销售提醒充值、客成激活、客成排查配置、余额预警或高价值场景复盘；版本效率洞察按版本消耗占比计算头部版本和前两版本集中度。在用账户数按可纳入账号数扣减零用量客户计算。
- 算力页客户表数量与总客户数可能不一致：顶部总客户数来自外部 `getCustomerBoardList.customer_num`/接口汇总，客户表来自 `/api/compute-customers` 分页明细并按手机号增量合并去重。外部接口按实时算力用量排序做偏移分页时，同一客户可能跨页重复，也可能因为排序漂移漏出部分客户；表格因此展示“已同步去重 N 条 · 接口总客户 M”，以区分可查看明细数和接口汇总总数。
- 续费：`fact_renewal_daily` 按渠道×版本先聚合当月到期/已续/续费金额，再 LEFT JOIN 上一月同口径聚合得到 `prev_due_count`/`prev_renewed_count`；当上一月无数据时回退 0。
- 经营节奏：月时间进度与数据口径一致，只计算北京时间 D-1 及之前已完整结束的自然日（已过完整月=100%、未到月=0%、当月完整天数/30）；年度时间进度仍按 `latestMonth` 月序 / 12。
- 正式交付聚合：`fact_delivery_order` 聚合交付单数和金额，`biz_delivery_target_monthly` 提供实施工程师月目标；结果保留在 `deliveryRows`。售前与试用看板不展示正式交付客户均价、目标完成率或“目标未配置”。

## 售前与试用看板

- 最新经营月份由 `App` 统一驱动经营总览、AI 和售前与试用看板；侧边栏和售前页均不提供月份切换，避免与页面内环比、趋势重复。接口调用方显式加载其他月份时，售前页受控月份变化仍会重置渠道、人员弹窗和延期筛选等局部状态，但不影响算力页。
- 同一月份快照同时驱动核心指标、渠道环图、阶段风险、月度比较、渠道 / 团队转化与人员负载；月切换不得出现不同模块使用不同时间范围。
- 核心试用转化率使用同一批进入试用并到达观察点的客户，2026-07 为 `12 / 26 = 46.2%`。渠道 / 团队表使用上期启动且已完成观察窗的成熟队列，2026-07 合计为 `15 / 36 = 41.7%`；表内当前试用数和环图总数不是该转化率分母。
- 风险分层展示：阶段“已超期”记录全部超期客户；核心卡记录临近到期加重点超期；未配置负责人、预计金额未填写属于可能重叠的数据治理提醒，不与核心卡简单相加。
- 月度比较由原始值计算。一般指标使用环比百分比，转化率使用百分点 `pp`，平均试用周期使用天数差；风险数与周期下降均判定为改善。
- 配置人员建议容量默认为 14 单；负载比例低于 80% 为正常，80% 至 100% 为偏高，超过 100% 为超负荷。真实接口提供人员级容量后优先使用后端值。
- 真实数据接入仍缺少试用唯一 ID、客户与负责人、开始 / 计划结束 / 实际结束时间、阶段与超期标识、渠道 / 团队、cohort 与观察窗、成熟队列标识、成交状态 / 时间 / 订单、预计与成交金额、风险类型 / 级别 / 去重关联、人员本月累计 / 转化 / 超期 / 容量，以及所选月和自然上月的完整指标。阶段枚举、时区、成交去重、跨渠道归属、币种 / 含税和权限过滤规则也需由后端明确。
- 完整口径和字段清单见 [`../doc/presale-trial-delivery-dashboard.md`](../doc/presale-trial-delivery-dashboard.md)。

## Cost Maintenance Refund Amount

- `biz_channel_cost_monthly.refund_amount_yuan` stores an optional manual refund override: `NULL` falls back to imported revenue facts, while `0` is an explicit zero override.
- Cost maintenance displays the effective canonical refund in wan but preserves `NULL` when only operations or labor is edited.
- Dashboard recovered metrics subtract the canonical monthly refund from the matching month+channel gross amount; ROI uses that net recovered amount divided by total cost.
