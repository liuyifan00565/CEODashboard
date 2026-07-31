<!-- Update time: 2026-07-31 CST | Update content: Mark CRM as test-only, disable all revenue mapping entrypoints, keep Excel as the sole revenue source, and remove the large sync block from Data Update. -->
<!-- Update time: 2026-07-31 CST | Update content: Added the CRM rebuild control to System Management > All Data Management and documented its deployment-recovery role. -->
<!-- Update time: 2026-07-27 CST | Update content: Added the super-admin manual-sync operator flow, required/optional server configuration, status meanings, polling/concurrency behavior, and safe troubleshooting. -->
<!-- Update time: 2026-07-24 CST | Update content: Documented manual-sync lifecycle, 30-minute orphan protection, and CLI skip-mapping behavior. -->
<!-- Update time: 2026-07-23 CST | Update content: Recorded the measured field-coverage difference between data/query and data/get. -->
<!-- Update time: 2026-07-23 16:35 CST | Update content: Added the payment-based revenue recognition rule and the 2026-07-01 cutover; corrected the numeric employee ID claim. -->
<!-- Update time: 2026-07-23 15:55 CST | Update content: Initial Fxiaoke (纷享销客) CRM integration — auth convention, landing schema, synced objects, and known gaps. -->

# 纷享销客 CRM 集成

CRM 数据落库链路：纷享销客 OpenAPI → `crm_*` 测试表。CRM 当前仍在测试，库内 CRM 数据视为假数据，不参与经营看板；收入数据唯一权威来源是 Excel 导入。未来正式切换必须经过单独代码与数据验收，不能只改日期或环境变量就启用。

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

CRM 数据只落到独立的 `crm_*` 测试表并保留原始 JSON。网页和 CLI 入口均固定跳过收入映射，不写 `fact_revenue_order`、`fact_revenue_channel_monthly` 或其它经营收入表。

| 表 | 用途 |
| --- | --- |
| `crm_sync_run` | 每次同步的批次记录：状态、对象数、记录数、失败原因 |
| `crm_object_record` | 对象记录，主键 `(object_api_name, record_id)`，`payload` 以 JSONB 原样保留 |
| `crm_object_schema` | 对象字段结构快照（字段名、标签、类型、是否自定义、选项），用于上线前后做字段差异比对 |

`payload` 保留原始 JSON 的原因：CRM 在 8 月上线前仍在配置，字段会继续调整，原样保留可避免字段变更导致丢数，字段映射可后置。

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

主要入口位于 **系统管理 → 全量数据管理 → 部署后从外部 API 重建**。数据更新看板不再展示独立的大块 CRM 面板，只在“CRM 测试数据”行提供紧凑测试同步按钮。两个入口复用同一个任务和状态，不会启动两套同步。按钮只对角色严格等于 `super_admin` 的账号显示，接口也执行同样的严格角色校验；`ceo`、`admin`、`employee` 等其他角色均不能查看或调用。确认文案明确说明固定同步 23 类测试对象、只写 `crm_*` 表且不影响收入。

任务由服务端后台执行，离开页面不会取消。页面每 2 秒查询一次状态，刷新或重新进入“数据更新监控”后会恢复当前批次及最近结果。运行中再次发起时接口返回 `409` 和当前批次，页面接管该批次继续展示进度，不会启动第二个任务。`success` 与 `partial` 结束后，页面会同时刷新更新监控和经营看板数据。

状态含义：

| 状态 | 含义与操作 |
| --- | --- |
| `running` | 后台仍在同步测试对象；等待页面轮询更新，不要重复发起。 |
| `success` | 23 类测试对象同步完成；页面刷新测试数据状态。 |
| `partial` | 批次完成，但至少一个对象因授权或接口问题失败；已成功的测试对象和记录仍保留。 |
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

`FXIAOKE_DOMAIN` 可选，未配置时默认使用 `open.fxiaoke.com`。所有 CRM 环境键都禁止使用 `VITE_` 前缀，也禁止提交到 Git。若配置缺失，启动请求会在预留批次前返回安全的 `503` 错误，数据库不会因此新增一个 `failed` 批次；先在服务端补齐上述四项并重启 Node 服务，不要把值粘贴到浏览器。若结果为 `partial`，根据脱敏后的对象失败摘要检查纷享销客自建应用的对象级 `data/query` 授权以及“CRM对象通用接口 → 对象描述接口”授权；只补缺失授权后重新同步，不要扩大到写入类权限。

### CLI

CLI 仍可用于运维和定向诊断：

```
npm run sync:crm                                   # 同步默认对象
npm run sync:crm -- --objects=AccountObj,ProductObj # 只同步指定对象
```

单个对象失败不中断整体，失败原因写入 `crm_sync_run.error_message`，退出码为 1。

网页手动同步固定使用 `DEFAULT_CRM_OBJECTS`；CLI 可用 `--objects` 缩小测试范围。两个入口都在代码中固定 `skipMapping: true`，不存在可由浏览器、命令参数或部署环境开启的收入映射开关。对象同步结束后写入 `success` / `partial` / `failed` 和 `finished_at`。

并发与重启保护：进程内已有任务时始终拒绝重复启动；服务重启后，数据库中未结束且启动未满 30 分钟的 `running` 批次继续阻止新任务。达到 30 分钟后，服务会在同一数据库事务内把所有遗留 `running` 批次标记为 `interrupted`，再创建新批次，既避免立即重复拉取，也避免状态永久卡在运行中。

## 收入口径设计（当前禁用）

以下映射逻辑仅保留为未来设计参考，当前所有生产入口均禁用。CRM 测试数据曾试映射后已回滚；收入始终由 Excel 导入维护。正式启用前必须验证真实 CRM 数据完整性、归属、金额和退款口径，再通过显式代码变更开放，不采用自动日期切换。

- **以回款确认收入**：收入行来自 `PaymentObj`，不使用合同签约额。已签约但未回款的合同不计入收入。
- **金额取含税** `PaymentObj.amount`。注意 `payment_amount` 恒为 `0.00`，不可使用；销售合同侧则相反，金额在自定义字段 `amount__c`，标准字段 `amount` 多为空。
- **仅计 `life_status = normal`**：作废（`invalid`）与审批中（`under_review`）的回款不计入。
- **归因取自关联销售合同**：通过 `PaymentObj.contract_number__c` 关联 `SaleContractObj`，带出产品版本 `product_version__c__r`、渠道来源 `customer_source__c__r`、客户 `customer_name__c__r`、负责人 `owner__r.name`、合同类型 `contract_type__c__r`。合同缺失时仍按回款金额入账，归因留空。
- **维度未命中不丢数**：产品版本可命中 `dim_product_version`；`dim_channel_source` 当前为空、`dim_staff` 存的是渠道商而非员工，命中不了的一律写入 `*_name_raw` 原始名称列。
- 幂等键为 `fact_revenue_order.order_no`（取回款单号），`source_row_hash` 记为 `crm:PaymentObj:<记录ID>`。

2026-07 试映射结果（已回滚）：7 条、合计 ¥414,000，其中 ¥264,400 属华东、¥149,600 归属部门填错。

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

未落到上述任一子树的部门（如业务运营部、售前解决方案部、全国新业务营销部）保持未映射，并在同步结果的 `unmappedDepartments` 中列出，不做猜测归并。

**渠道行只在归属完整时写入**：`v_revenue_company_monthly_allocated` 会把合计行金额按渠道行比例重新分摊，若只有部分收入能归到渠道，剩余部分会被并进已有渠道，导致该渠道被虚增（实测：华东实际 ¥264,400，写入后看板显示 ¥414,000）。因此当月渠道行之和不等于合计时，只写合计行。

`dim_channel_source` 由 `AccountObj.account_source` 的 16 个选项种入（`source_code` 形如 `crm-account-source-1`），与渠道是不同维度：客户来源回答线索从哪来（京麦/抖音/小红书…），部门回答由哪个团队成交。

## 字段参考文档

`npm run docs:crm-schema` 由 `crm_object_schema` 生成 `doc/crm-schema/`（每个对象一份 + 索引），只含字段名、名称、类型、是否自定义与选项集，**不含任何业务数据**，可直接给外部协作者阅读。

收款账号、银行、税号、支付宝、签约主体等字段的选项集内含真实账号与法人主体名称，生成时按字段名/名称匹配脱敏，只保留选项数量；`商机阶段`、`合同状态` 这类描述性枚举保留原值。CRM 字段调整后重跑同步再重跑本命令即可刷新。

## 待办

- 费用明细 `FeeDetailObj` 已授权但返回 `-2 system error`，是对象本身未启用，补授权无用。
- 老商机 `OpportunityObj`、合同 `ContractObj` 未授权，且本项目不需要（分别由 `NewOpportunityObj`、`SaleContractObj` 取代），无需处理。
- 供应商 `SupplierObj` 授权已撤销，同步列表中已移除；现有库内本就没有对应用途。
- 目标规则 `GoalRuleObj` 返回 `50009 没有目标规则配置对象[查看列表]操作的功能权限`——这是**调用身份（尤娜）在 CRM 里的功能权限不足**，不是接口授权问题，需在角色权限里调整，与「精准指定接口」无关。
- 交付（`ProjectObj` / `ProjectStageObj` / `ProjectTaskObj`）与工单（`CasesObj`）仍是纷享预设配置，未按本公司交付流程定制，且暂无数据。
- 合同的 `signing_subject__c` 有 6 个签约主体，现有库内无对应维度。
- 日常订正与月度覆盖（`business_daily_change_*`、`fact_revenue_monthly_override`）暂时保留。切换日之后的订正会与下次同步的 CRM 结果冲突，后续计划移除该能力。
- 业务运营部 (1022) 是**零编制**的后台部门（下属销售支持组仅 1 人且已停用），却被填成 4 份合同的归属部门。这是数据录入问题，不应映射成渠道；正确做法是在 CRM 里把这些合同的归属部门改成华东销售组。
- 售前解决方案部 (1017，1 人解决方案岗)、全国新业务营销部 (1033，1 人 bpo 经理) 均非销售渠道，保持未映射。
- CRM 侧数据质量问题：多条回款/合同的客户字段填成本公司（成都福客），且存在回款日期晚于当天的记录，映射结果会如实反映这些问题。
