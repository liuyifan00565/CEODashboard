<!-- Update time: 2026-07-23 15:55 CST | Update content: Initial Fxiaoke (纷享销客) CRM integration — auth convention, landing schema, synced objects, and known gaps. -->

# 纷享销客 CRM 集成

CRM 数据落库链路：纷享销客 OpenAPI → `crm_*` 表。CRM 于 2026 年 8 月全公司上线，本链路先行打通，避免上线后再补集成。

## 认证方式：必须使用旧版传参

纷享销客有两套公共参数写法，本项目**只能使用旧版**：

- 新版把 `authorization` / `x-fs-ea` / `x-fs-userid` 放在 header，其中 `x-fs-userid` 只接受**数字型员工ID**。
- 本企业所有员工的 `员工UserID`、`employeeNumber`、`PersonnelObj.user_id` 均为空或 `FSUID_` 形式，不存在数字型员工ID，新版调用必定返回 `10006 the parameter [X-fs-userId] is missing or illegal`。
- 旧版把公共参数放在 body，其中 `currentOpenUserId` 接受 `FSUID_` 形式，可正常调用。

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

## 落库结构

CRM 数据独立落库，**不直接写入 `fact_*` / `dim_*`**。现有事实表口径由 Excel 导入与人工订正维护，两条数据源在「订正与 CRM 上游谁为准」确定前不合并。

| 表 | 用途 |
| --- | --- |
| `crm_sync_run` | 每次同步的批次记录：状态、对象数、记录数、失败原因 |
| `crm_object_record` | 对象记录，主键 `(object_api_name, record_id)`，`payload` 以 JSONB 原样保留 |
| `crm_object_schema` | 对象字段结构快照（字段名、标签、类型、是否自定义、选项），用于上线前后做字段差异比对 |

`payload` 保留原始 JSON 的原因：CRM 在 8 月上线前仍在配置，字段会继续调整，原样保留可避免字段变更导致丢数，字段映射可后置。

字段命名约定：`__c` 自定义字段，`__r` 关联/枚举的显示值，`__l` 人员标签，`__relation_ids` 关联记录ID。

## 同步对象

`DEFAULT_CRM_OBJECTS`（见 `cockpit/server/fxiaokeSync.js`）：

客户 `AccountObj`、商机 `NewOpportunityObj`、销售合同 `SaleContractObj`、销售合同明细 `SaleContractLineObj`、销售订单 `SalesOrderObj`、订单产品 `SalesOrderProductObj`、回款 `PaymentObj`、回款明细 `OrderPaymentObj`、回款计划 `PaymentPlanObj`、退款 `RefundObj`、产品 `ProductObj`、联系人 `ContactObj`、部门 `DepartmentObj`、人员 `PersonnelObj`、交付项目 `ProjectObj`、交付阶段 `ProjectStageObj`。

对象选择说明：

- 销售合同用 `SaleContractObj`（88 字段、43 个自定义字段，已按业务配置），不是 `ContractObj`（31 字段、未使用）。
- `PartnerObj`（合作伙伴）在本企业不存在，调用返回 `50009 对象不存在`。
- `PersonnelObj` 只覆盖有 CRM 账号的员工（4 人），全员通讯录需走旧版 `cgi/user/list`，该接口无需接口授权。

## 运行

```
npm run sync:crm                                   # 同步默认对象
npm run sync:crm -- --objects=AccountObj,ProductObj # 只同步指定对象
```

单个对象失败不中断整体，失败原因写入 `crm_sync_run.error_message`，退出码为 1。

环境变量（`cockpit/.env.local`，禁止使用 `VITE_` 前缀，否则会被打进前端产物）：

```
FXIAOKE_APP_ID / FXIAOKE_APP_SECRET / FXIAOKE_PERMANENT_CODE / FXIAOKE_USER_ID / FXIAOKE_DOMAIN
```

## 待办

- 未授权 `data/query` 的对象：线索 `LeadsObj`、商机明细 `NewOpportunityLinesObj`、工单 `CasesObj`、交付任务 `ProjectTaskObj`、目标规则 `GoalRuleObj`、开票申请 `InvoiceApplicationObj`、供应商 `SupplierObj`。
- 交付（`ProjectObj` / `ProjectStageObj` / `ProjectTaskObj`）与工单（`CasesObj`）仍是纷享预设配置，未按本公司交付流程定制，且暂无数据。
- 合同的 `signing_subject__c` 有 6 个签约主体，现有库内无对应维度。
- `crm_object_record` 到 `fact_revenue_*` 的字段映射尚未建立，取决于「日常订正与 CRM 上游谁为准」的结论。
