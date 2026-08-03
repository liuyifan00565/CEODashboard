<!-- Update time: 2026-08-03 CST | Update content: Fixed the Beijing-timezone date caliber for payment dates and mirrored timestamps, mapped 黄俊伟代理部 (1034) to the agent channel, and recorded the live CRM data reality behind the empty August figures. -->
<!-- Update time: 2026-08-03 CST | Update content: Added the page-scoped CRM sales-pipeline dashboard for current leads and opportunities, with explicit amount coverage and no inferred conversion rate. -->
<!-- Update time: 2026-08-03 CST | Update content: Treat CRM as real production data and make it the authoritative dashboard revenue and target source from 2026-08-01, with atomic publication, source-conflict checks, and source-absence tracking. -->
<!-- Update time: 2026-07-31 CST | Update content: Previous test-only policy, superseded by the 2026-08-03 production-source decision. -->
<!-- Update time: 2026-07-31 CST | Update content: Added the CRM rebuild control to System Management > All Data Management and documented its deployment-recovery role. -->
<!-- Update time: 2026-07-27 CST | Update content: Added the super-admin manual-sync operator flow, required/optional server configuration, status meanings, polling/concurrency behavior, and safe troubleshooting. -->
<!-- Update time: 2026-07-24 CST | Update content: Documented manual-sync lifecycle, 30-minute orphan protection, and CLI skip-mapping behavior. -->
<!-- Update time: 2026-07-23 CST | Update content: Recorded the measured field-coverage difference between data/query and data/get. -->
<!-- Update time: 2026-07-23 16:35 CST | Update content: Added the payment-based revenue recognition rule and the 2026-07-01 cutover; corrected the numeric employee ID claim. -->
<!-- Update time: 2026-07-23 15:55 CST | Update content: Initial Fxiaoke (纷享销客) CRM integration — auth convention, landing schema, synced objects, and known gaps. -->

# 纷享销客 CRM 集成

CRM 数据链路：纷享销客 OpenAPI → `crm_*` 原始镜像 → 经营回款与目标映射。CRM 数据是生产业务数据；从 **2026-08-01** 起，CRM 是经营看板回款与目标的唯一权威来源。此前月份保留既有 Excel/维护历史口径，不做追溯重写。

同一原始镜像还驱动“销售管道”页面：`LeadsObj` 与 `NewOpportunityObj` 用于线索/商机结构、阶段、来源、负责人和明细分析，`AccountObj` 用于解析商机客户名称。完整指标口径见 [`crm-sales-pipeline-dashboard.md`](crm-sales-pipeline-dashboard.md)。

## 认证方式：采用旧版传参

纷享销客有两套公共参数写法，两套都可用，本项目**采用旧版**：

- 新版把 `authorization` / `x-fs-ea` / `x-fs-userid` 放在 header，其中 `x-fs-userid` 只接受**数字型员工ID**。
- 数字型员工ID 确实存在（尤娜为 `1000`），但管理后台的「员工UserID」为空、通讯录接口与 `PersonnelObj.user_id` 都只返回 `FSUID_` 形式，只有在关联字段（如 `owner__r.id`）的返回值里才能看到。新版接口用 `x-fs-userid: 1000` 实测可用。
- 旧版把公共参数放在 body，其中 `currentOpenUserId` 接受 `FSUID_` 形式。`FSUID_` 可由通讯录接口直接查到，不依赖关联字段，取值路径更稳定，因此本项目采用旧版。

因此：

| 用途 | 接口 |
| --- | --- |
| 换取凭证 | `POST /cgi/corpAccessToken/get/V2`，body 传 `appId` / `appSecret` / `permanentCode`，返回 `corpAccessToken`（7200 秒）与 `corpId` |
| 对象结构 | `POST /cgi/crm/v2/object/describe`，body 传 `data.apiName` |
| 对象数据 | `POST /cgi/crm/v2/data/query`，body 传 `data.dataObjectApiName` 与 `data.search_query_info` |

所有请求需在 URL 带 `thirdTraceId`（RFC 4122 UUID v4）。公共参数（`corpAccessToken` / `corpId` / `currentOpenUserId`）随每个请求 body 下发。

`corpAccessToken` 在 0–6600 秒内重复申请返回同一 token，同步任务每次运行直接申请即可，无需自行缓存。

## 权限配置（管理后台）

企业自建应用需开启开发者模式，并在 **CRM接口授权 → 精准指定接口** 中逐条授权：

- 每个业务对象授 `data/query` 与 `data/get`（只读，不授任何 `create` / `update` / `delete` / `invalid` / `recover`）。
- `object/describe` 与 `object/list` 属于**一级分类「CRM对象通用接口」→「对象描述接口」**，不在各对象自己的接口列表里。只授对象下的描述行不生效，必须在通用接口分类下单独授权。

调用来源 IP 需加入应用白名单（本地调试机与阿里云生产机的出口 IP 不同，两者都要加）。

接口频次限制：单接口 100 次 / 20 秒，标准资源包每日 10 万次。同步脚本在翻页之间固定间隔 300ms。

### query 与 get 的取舍

同一条记录，`data/query` 返回的字段**比 `data/get` 更多**（实测 `AccountObj` 75 / 65、`SaleContractObj` 118 / 104、`PaymentObj` 75 / 68）：

- 多出来的几乎都是 `__r` 解析值字段（`contract_status__c__r`、`account_source__r`、`signing_subject__c__r` 等）。`get` 只返回原始编码（`"1"`、`"2"`），要还原成中文得自己拿 describe 的选项集去映射。本项目的收入归因依赖 `product_version__c__r`、`customer_name__c__r`、`owner__r.name`，**这些字段在 `get` 的返回里不存在**，所以同步一律走 `query`。
- `get` 独有的字段很少但有用：`PaymentObj.details`（回款明细的嵌套子行）、`AccountObj.relevant_team`。若将来需要回款行级明细，只能按记录逐条 `get`，注意单接口 100 次 / 20 秒的频次限制。

## 落库结构

CRM 原始数据先落到独立的 `crm_*` 镜像表并保留 JSON；23 类对象全部成功后，再在同一业务事务中刷新 2026-08 起的 `fact_revenue_order`、`fact_revenue_channel_monthly` 与 `biz_target_monthly`。任一对象同步为 `partial` 时不发布新的经营快照。

| 表 | 用途 |
| --- | --- |
| `crm_sync_run` | 每次同步的批次记录：状态、对象数、记录数、失败原因 |
| `crm_object_record` | 对象记录，主键 `(object_api_name, record_id)`，`payload` 以 JSONB 原样保留；`source_absent_at` 标记全量查询中已消失的上游记录 |
| `crm_object_schema` | 对象字段结构快照（字段名、标签、类型、是否自定义、选项），用于上线前后做字段差异比对 |

`payload` 保留原始 JSON，便于字段变更追溯和重新映射。同步是全量查询：本次仍返回的记录会清空 `source_absent_at`，已不再返回的记录保留在镜像中并标记时间；经营映射只读取 `source_absent_at IS NULL` 的当前记录。

字段命名约定：`__c` 自定义字段，`__r` 关联/枚举的显示值，`__l` 人员标签，`__relation_ids` 关联记录ID。

## 同步对象

`DEFAULT_CRM_OBJECTS`（见 `cockpit/server/fxiaokeSync.js`）：

客户 `AccountObj`、线索 `LeadsObj`、商机 `NewOpportunityObj`、商机明细 `NewOpportunityLinesObj`、销售合同 `SaleContractObj`、销售合同明细 `SaleContractLineObj`、销售订单 `SalesOrderObj`、订单产品 `SalesOrderProductObj`、回款 `PaymentObj`、回款明细 `OrderPaymentObj`、回款计划 `PaymentPlanObj`、退款 `RefundObj`、开票申请 `InvoiceApplicationObj`、开票申请明细 `InvoiceApplicationLinesObj`、目标值 `GoalValueObj`、产品 `ProductObj`、联系人 `ContactObj`、部门 `DepartmentObj`、人员 `PersonnelObj`、交付项目 `ProjectObj`、交付阶段 `ProjectStageObj`、交付任务 `ProjectTaskObj`、工单 `CasesObj`，共 23 个。

对象选择说明：

- 销售合同用 `SaleContractObj`（88 字段、43 个自定义字段，已按业务配置），不是 `ContractObj`（31 字段、未使用）。
- `PartnerObj`（合作伙伴）在本企业不存在，调用返回 `50009 对象不存在`。
- `PersonnelObj` 只覆盖有 CRM 账号的员工（4 人），全员通讯录需走旧版 `cgi/user/list`，该接口无需接口授权。

## 运行

### 网页手动同步

主要入口位于 **系统管理 → 全量数据管理 → 部署后从外部 API 重建**。数据更新看板在“CRM 经营数据”行提供同步按钮。两个入口复用同一个任务和状态，不会启动两套同步。按钮只对角色严格等于 `super_admin` 的账号显示，接口也执行同样的严格角色校验；`ceo`、`admin`、`employee` 等其他角色均不能调用。确认文案明确说明同步 23 类授权对象，并刷新 2026 年 8 月起的回款与目标。

任务由服务端后台执行，离开页面不会取消。页面每 2 秒查询一次状态，刷新或重新进入“数据更新监控”后会恢复当前批次及最近结果。运行中再次发起时接口返回 `409` 和当前批次，页面接管该批次继续展示进度，不会启动第二个任务。`success` 与 `partial` 结束后，页面会同时刷新更新监控和经营看板数据。

状态含义：

| 状态 | 含义与操作 |
| --- | --- |
| `running` | 后台仍在同步测试对象；等待页面轮询更新，不要重复发起。 |
| `success` | 23 类对象同步完成，经营回款与目标原子刷新。 |
| `partial` | 至少一个对象失败；已成功的原始镜像记录保留，但本批次不发布经营回款与目标。 |
| `failed` | 批次已经预留，但对象同步未能完成；排查后重新发起。 |
| `interrupted` | 服务进程中断后留下的运行批次已被超时保护标记为中断；确认没有旧任务仍在执行后重新发起。 |

网页入口不接受凭据、对象列表或收入映射参数。CRM 凭据只由服务端环境读取，永不进入浏览器请求、前端状态或前端构建产物。

服务端必须配置以下四个环境键（本地使用 `cockpit/.env.local`，部署环境使用服务器私有环境文件）：

```text
FXIAOKE_APP_ID
FXIAOKE_APP_SECRET
FXIAOKE_PERMANENT_CODE
FXIAOKE_USER_ID
```

`FXIAOKE_TARGET_GOAL_RULE_ID` 可选：当 CRM 只有一个有效部门目标规则时可自动识别；存在多个规则时必须配置经营回款目标规则 ID，否则同步明确失败，不猜测目标口径。

`FXIAOKE_DOMAIN` 可选，未配置时默认使用 `open.fxiaoke.com`。所有 CRM 环境键都禁止使用 `VITE_` 前缀，也禁止提交到 Git。若配置缺失，启动请求会在预留批次前返回安全的 `503` 错误，数据库不会因此新增一个 `failed` 批次；先在服务端补齐上述四项并重启 Node 服务，不要把值粘贴到浏览器。若结果为 `partial`，根据脱敏后的对象失败摘要检查纷享销客自建应用的对象级 `data/query` 授权以及“CRM对象通用接口 → 对象描述接口”授权；只补缺失授权后重新同步，不要扩大到写入类权限。

### CLI

CLI 仍可用于运维和定向诊断：

```
npm run sync:crm                                   # 同步默认对象
npm run sync:crm -- --objects=AccountObj,ProductObj # 只同步指定对象
```

单个对象失败不中断整体，失败原因写入 `crm_sync_run.error_message`，退出码为 1。

网页手动同步固定使用 `DEFAULT_CRM_OBJECTS`；CLI 可用 `--objects` 缩小诊断范围。正式入口固定发布 CRM 经营映射；回款与目标在业务写锁和数据库事务内共同提交，任一映射失败则共同回滚。对象同步结束后写入 `success` / `partial` / `failed` 和 `finished_at`。

并发与重启保护：进程内已有任务时始终拒绝重复启动；服务重启后，数据库中未结束且启动未满 30 分钟的 `running` 批次继续阻止新任务。达到 30 分钟后，服务会在同一数据库事务内把所有遗留 `running` 批次标记为 `interrupted`，再创建新批次，既避免立即重复拉取，也避免状态永久卡在运行中。

## 收入口径（2026-08-01 起生效）

2026-08-01 之前保留现有历史口径；该日及之后由 CRM 同步重建。发布前检查同月非 CRM 月度事实和订单号冲突，发现冲突则整批失败，不覆盖其它来源。每次成功发布会先移除旧 CRM 派生行再按当前有效状态重建，避免回款作废后旧收入残留。

- **以回款确认收入**：收入行来自 `PaymentObj`，不使用合同签约额。已签约但未回款的合同不计入收入。
- **金额取含税** `PaymentObj.amount`。注意 `payment_amount` 恒为 `0.00`，不可使用；销售合同侧则相反，金额在自定义字段 `amount__c`，标准字段 `amount` 多为空。
- **仅计 `life_status = normal`**：作废（`invalid`）与审批中（`under_review`）的回款不计入。
- **归因取自关联销售合同**：通过 `PaymentObj.contract_number__c` 关联 `SaleContractObj`，带出产品版本 `product_version__c__r`、渠道来源 `customer_source__c__r`、客户 `customer_name__c__r`、负责人 `owner__r.name`、合同类型 `contract_type__c__r`。合同缺失时仍按回款金额入账，归因留空。
- **日期按北京时区归月**：`payment_time` 等纯日期字段在 CRM 里存的是北京时间零点（即 UTC 前一天 16:00）。直接按 UTC 取日期会让所有回款早一天，**每月 1 号的回款还会被算进上个月**。`toStatDate` 先加 8 小时偏移再取日期，与 `computeUsageSync`、`platformAccountSync` 等其它同步的北京时区口径一致。`crm_object_record.crm_created_at` / `crm_modified_at` 同样按北京时区落库，销售管道页展示的日期才不会跨天错位。
- **维度未命中不丢数**：产品版本可命中 `dim_product_version`；`dim_channel_source` 当前为空、`dim_staff` 存的是渠道商而非员工，命中不了的一律写入 `*_name_raw` 原始名称列。
- 幂等键为 `fact_revenue_order.order_no`（取回款单号），`source_row_hash` 记为 `crm:PaymentObj:<记录ID>`。

2026-07 历史对账快照：当时 7 条、合计 ¥414,000，其中 ¥264,400 属华东、¥149,600 的归属部门填写错误。该快照不进入 2026-08 起的生产切换范围。

同步会为切换月到当前月写入 CRM 权威月度合计；当月没有 `normal` 回款时也显式写 0，防止其它来源静默回退。合同金额不是收入，只有 `PaymentObj` 的有效回款进入看板。

## 目标口径（2026-08-01 起生效）

- 目标来自 `GoalValueObj`，只读取 `life_status=normal`、`goal_type=1`（部门）且仍在全量源中的记录。
- 读取 `fiscal_year` 与 12 个 `*_value` 月字段；2026-08 之前的历史目标不改写。
- CRM 部门沿部门树归入线上、华南、华东、代理四个经营组织；同一年度父子部门都有目标时只采用最高层已配置目标，避免重复。
- 同步发布时先清除 2026-08 起的原目标，再写 CRM 目标；CRM 返回 0 条目标时，看板明确得到空目标，不回退到人工或 Excel。
- 对象同步成功但没有 2026-08 起可映射目标时，本次回款仍发布，任务状态显示“部分同步完成”并明确提示目标尚未就绪，避免把空目标误报为绿色成功。
- 页面保存与 Excel 目标导入从 2026-08 起被拒绝，要求回 CRM 维护后重新同步。
- 多个目标规则同时存在时必须配置 `FXIAOKE_TARGET_GOAL_RULE_ID`；不允许按顺序猜测。

### 必须同时写月度合计行

看板取数视图 `v_revenue_gross_canonical` 对**同一年份**优先使用月度来源：订单分支的过滤条件是 `monthly_year.source_year IS NULL`，只要该年在 `v_revenue_company_monthly_allocated` 里出现过，整年的 `fact_revenue_order` 行都会被屏蔽。

因此映射除写订单级明细外，还会向 `fact_revenue_channel_monthly` 写一行 `record_level='total'`（`source_workbook='CRM:纷享销客'`），否则 CRM 收入在看板上完全不可见。退款同样只计 `life_status=normal`。

### 渠道归属：走部门树，不用客户来源

渠道取自合同所属部门，沿 `parent_id` 上溯到四个渠道根部门之一：

| CRM 部门 | `dim_channel` |
| --- | --- |
| 线上营销中心 (1000) | `online` 线上 |
| 华南销售组 (1006) | `south` 华南线下 |
| 华东销售组 (1007) | `east` 华东线下 |
| 渠道部 (1008) | `agent` 代理 |
| 黄俊伟代理部 (1034) | `agent` 代理 |

黄俊伟代理部挂在线下营销中心 (1001) 下，与渠道部**平级**而不在其子树里，沿 `parent_id` 上溯落不到 1008。它是业务上明确的代理团队（当前持有 CRM 里唯一一份已签约合同），因此在 `DEPARTMENT_CHANNEL_ROOTS` 里显式补一条代理归并，属于明确的口径决定而非按名称猜测。若后续在 CRM 里把它改挂到渠道部下，这一条可以删掉。

未落到上述任一子树的部门（如业务运营部、售前解决方案部、全国新业务营销部）保持未映射，并在同步结果的 `unmappedDepartments` 中列出，不做猜测归并。

**渠道行只在归属完整时写入**：`v_revenue_company_monthly_allocated` 会把合计行金额按渠道行比例重新分摊，若只有部分收入能归到渠道，剩余部分会被并进已有渠道，导致该渠道被虚增（实测：华东实际 ¥264,400，写入后看板显示 ¥414,000）。因此当月渠道行之和不等于合计时，只写合计行。

`dim_channel_source` 由 `AccountObj.account_source` 的 16 个选项种入（`source_code` 形如 `crm-account-source-1`），与渠道是不同维度：客户来源回答线索从哪来（京麦/抖音/小红书…），部门回答由哪个团队成交。

## 切换后的数据现状（2026-08-03 实测）

直连 CRM API 全量核对了 23 类对象。**切换已按计划生效，但当前经营数字确实是空的，这是如实反映而不是故障**：

- `PaymentObj` 共 12 条，11 条 `invalid`，唯一 `normal` 的一条是 ¥16,800、回款日 2026-07-20，早于切换日。**2026-08 的 CRM 回款为 0**，同步会按口径显式写 0，看板当月收入为空。
- `GoalValueObj` 返回 0 条，**目标为空**，与下方待办中的权限缺口一致。
- `SaleContractObj` 共 17 条：12 条 `invalid`、1 条 `ineffective`、3 条 `under_review`、仅 1 条 `normal`（2026-07-3001，¥16,800，归属黄俊伟代理部）。8 月两份合同仍在审批中。11 条由「系统管理员」创建且客户填成本公司，是 7 月的试运行数据。
- `RefundObj` 7 条全部 `invalid`。

因此 2026 年 8 月看板显示 0 收入、空目标是当前 CRM 的真实状态：销售尚未在 CRM 里录入有效回款，财务也未配置目标。这一现状按「如实显示 0」处理，不回退到 Excel 或人工口径。

对比之下，销售管道侧数据是真实可用的：客户 704、联系人 209、线索 131、商机 55，来源与阶段分布完整。注意两点边界——线索 131 条中 122 条属线上销售部（线下团队基本不录线索），商机 55 条中仅 15 条填了金额且 `close_date` / `expected_close_date` 全为空，因此不做加权预测与预计成交时间分析。文档 `crm-sales-pipeline-dashboard.md` 的口径与此一致。

上文 2026-07 的历史对账快照（7 条 / ¥414,000）在 CRM 里已被全部作废，仅作为当时的记录保留，不再能从 API 复现。

## 字段参考文档

`npm run docs:crm-schema` 由 `crm_object_schema` 生成 `doc/crm-schema/`（每个对象一份 + 索引），只含字段名、名称、类型、是否自定义与选项集，**不含任何业务数据**，可直接给外部协作者阅读。

收款账号、银行、税号、支付宝、签约主体等字段的选项集内含真实账号与法人主体名称，生成时按字段名/名称匹配脱敏，只保留选项数量；`商机阶段`、`合同状态` 这类描述性枚举保留原值。CRM 字段调整后重跑同步再重跑本命令即可刷新。

## 待办

- 费用明细 `FeeDetailObj` 已授权但返回 `-2 system error`，是对象本身未启用，补授权无用。
- 老商机 `OpportunityObj`、合同 `ContractObj` 未授权，且本项目不需要（分别由 `NewOpportunityObj`、`SaleContractObj` 取代），无需处理。
- 供应商 `SupplierObj` 授权已撤销，同步列表中已移除；现有库内本就没有对应用途。
- 当前 `GoalValueObj` 返回 0 条记录；`GoalRuleObj` 返回 `50009 没有目标规则配置对象[查看列表]操作的功能权限`。因此切换后的目标当前会显示为空。需给调用身份补“目标值/目标规则查看列表”功能权限并在 CRM 配置真实目标；这是上游业务准备项，不允许用旧目标静默兜底。
- 交付（`ProjectObj` / `ProjectStageObj` / `ProjectTaskObj`）与工单（`CasesObj`）仍是纷享预设配置，未按本公司交付流程定制，且暂无数据。
- 合同的 `signing_subject__c` 有 6 个签约主体，现有库内无对应维度。
- 日常订正与月度覆盖（`business_daily_change_*`、`fact_revenue_monthly_override`）暂时保留。切换日之后的订正会与下次同步的 CRM 结果冲突，后续计划移除该能力。
- 业务运营部 (1022) 是**零编制**的后台部门（下属销售支持组仅 1 人且已停用），却被填成 4 份合同的归属部门。这是数据录入问题，不应映射成渠道；正确做法是在 CRM 里把这些合同的归属部门改成华东销售组。
- 售前解决方案部 (1017，1 人解决方案岗)、全国新业务营销部 (1033，1 人 bpo 经理) 均非销售渠道，保持未映射。
- CRM 侧数据质量问题：多条回款/合同的客户字段填成本公司（成都福客），且存在回款日期晚于当天的记录，映射结果会如实反映这些问题。
