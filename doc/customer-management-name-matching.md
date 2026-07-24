<!-- Update time: 2026-07-23 CST | Update content: Compute customer snapshots now carry the same stable customer_id as the customer overview, resolved after compute sync and customer workbook import. -->
<!-- Update time: 2026-07-21 CST | Update content: Introduce stable customer identity and aliases, reject ambiguous normalized names, and require a database-impact preview before customer workbook replacement. -->
<!-- Update time: 2026-07-20 16:49 CST | Update content: Align customer-workbook fact clearing with the scoped super-admin preview and preserved-data contract. -->
<!-- Update time: 2026-07-20 20:25 CST | Update content: Customer workbook replacement owns only null-batch payment rows, so same-file/same-sheet June batch orders remain isolated. -->
<!-- Update time: 2026-07-20 16:35 CST | Update content: Clarify that the June commission workbook import uses a channel-aware dedicated script instead of the online-only full customer workbook importer. -->
<!-- Update time: 2026-07-20 15:50 CST | Update content: Keep customer facts in full import boundaries and clarify that only the separate permanent business clear removes them. -->

# 客户业务工作簿与稳定客户身份口径

## 结论与数据边界

`6月提成核算-回款明细_空白框架版.xlsx` 中只有以下三个 Sheet 作为全量用户数据源：

- `销售回款表明细`
- `试用转正式表`
- `退款明细`

`汇总表` 及其他 Sheet 只提示“已忽略”，不参与导入、匹配或页面指标。算力分析不从该工作簿读取，继续由独立算力接口和同步任务维护；`GET /api/customer-management` 也不查询算力事实表。

算力事实表与客户概览之间只共享稳定客户身份，不共享业务数据：`fact_compute_customer_snapshot.customer_id` 指向同一个 `dim_customer`，同一客户名下的多个算力账号/店铺共享该 ID。解析在算力同步和本工作簿导入之后自动执行，规则与本文档的客户匹配规则完全相同，未唯一命中保持为空。详见 `doc/compute-token-usage-schema.md`。

## 客户匹配规则

三张表分别使用以下客户名字段生成同一个匹配键：

| Sheet | 客户名字段 |
| --- | --- |
| `销售回款表明细` | `福客系统负责人` |
| `试用转正式表` | `客户名（与后台负责人字段一致）` |
| `退款明细` | `退款客户` |

匹配前只做确定性格式归一：Unicode NFKC、移除 BOM/零宽字符、移除全部空白、将 ASCII 大写字母转为小写。随后先用归一名称查找稳定客户身份或别名，只有唯一命中才算同一客户；不做模糊匹配、简称推断、编辑距离匹配或标点删除。数据库中的客户编码和归一名称列使用 `utf8mb4_bin` 二进制精确比较，避免数据库默认的不区分重音排序规则把 `Cafe` 与 `Café` 等不同键误判为同一客户。

例如 `深圳 A 客户` 与 `深圳A客户` 会匹配；`深圳A客户` 与 `深圳A客户有限公司` 不会自动合并。空客户名以及 `N/A`、`null`、`-` 等占位值会拒绝导入。相同稳定客户可以有多笔回款、试用或退款流水；归一前名称写法不一致时会生成告警，供导入人复核。如果同一归一名称对应多个客户身份，只有客户名而没有稳定编码的导入整包返回 `CUSTOMER_MASTER_AMBIGUOUS`，不得按最早记录、最新记录或自增 ID 猜测。

## 稳定客户主数据

迁移 `20260721_customer_master_identity` 新增以下主数据并把稳定身份写入客户事实：

- `dim_customer`：保存稳定 `customer_id`、客户编码、规范名称、归一名称和启停状态；归一名称不是主键，允许现实中确有同名客户。
- `dim_customer_alias`：把历史名称或别名映射到一个 `customer_id`；同一归一别名全局只能指向一个客户。
- `fact_revenue_order.customer_id`、`fact_presale_trial.customer_id`、`fact_customer_refund.customer_id`：可空外键，新增客户工作簿与售前导入写入稳定身份；迁移只对唯一、确定的旧名称回填，歧义旧数据保持空值等待治理。

名称是导入查找条件，`customer_id` 才是跨回款、试用和退款聚合的稳定键。旧事实尚未回填身份时，查询继续以确定性归一名称兼容聚合：只有该名称在主档和别名中唯一指向一个稳定身份时，空 `customer_id` 的旧事实才并入该客户；歧义名称继续独立保留，不得猜测或静默合并。

## 字段评估与落库

### 销售回款表明细

| 用途 | 字段 | 处理方式 |
| --- | --- | --- |
| 客户匹配 | `福客系统负责人` | 必需，写入客户名与系统负责人 |
| 回款事实 | `发放日期`、`需计算回款` | 写入订单日期和回款金额；两者必需且必须可识别 |
| 订单识别 | `订单号` | 有值时沿用；为空时按文件、行号和客户键生成稳定编号 |
| 产品与类型 | `版本`、`购买类型`、`试用转正式` | 版本进入产品维度；后两项共同判断新签、续费、增购/充值、试用或其他订单类型 |
| 责任与来源 | `销售`、`上级`、`线索来源` | 销售和来源参与维度映射；上级作为订单补充说明 |
| 页面明细 | `企微客户群群名`、`备注` | 随订单保存，备注可在客户回款明细中显示 |
| Excel 辅助计算 | `匹配试用转正式`、`新签回款`、`续费回款`、`增购回款`、`试用转正式扣款` | 只校验模板表头，不作为独立金额事实；统一以 `需计算回款` 为回款口径，避免重复累计 |

### 试用转正式表

客户主视图直接使用当前/前配置员、销售、开户/接手/到期/升级/付款/转售中日期、停止服务、转化概率、购买版本、付款金额和对接备注。至少需要填写 `开户日期`、`接手日期`、`付款日期`、`升级日期` 中的一项，并且必须填写 `试用到期日期`。

其他业务观察字段，包括核心关注点、驻场、初始化配置、商品同步、话术、会议、登录使用、Agent、需求、未转化及剔除原因，作为客户试用档案原始字段保存在 `customer_workbook_profile` 行为载荷中，供详情和后续扩展使用。凭证字段不参与金额计算；只有单元格中可读取的文本会随档案保留，工作簿内嵌图片不作为页面数据源。

### 退款明细

| 字段 | 处理方式 |
| --- | --- |
| `退款客户` | 必需，按同一客户名规则匹配 |
| `退款时间` | 必需，作为退款流水时间 |
| `回款时间` | 记录原回款时间，辅助核对，不要求原订单号 |
| `退款金额` | 必需，必须为大于 0 的数字；作为页面累计退款的唯一金额口径 |
| `销售`、`+1管理` | 保存责任人原始名称，销售可映射人员维度 |
| `扣除销售提成`、`扣除管理提成` | 独立审计字段，不并入退款金额，也不再次减少客户净回款 |

退款以独立事件写入 `fact_customer_refund`，不依赖原订单号。如果同一客户同时存在订单表内嵌退款额和独立退款明细，该客户以独立退款明细为权威来源，不再累计订单内嵌退款，避免重复扣减。客户净回款口径固定为：

`累计净回款 = 累计回款 - 累计退款`

## 导入与替换语义

导入入口位于数据维护的“客户业务工作簿（回款/试用转正/退款）”，只接受 XLSX，最大 25 MiB。前端先完成表头、必填金额、合法日历日期和客户匹配预检，随后调用 `POST /api/admin/customer-workbook/import?preview=1` 做只读数据库影响预检。预检返回将新增的客户、人员、产品版本、渠道来源/渠道影响、歧义客户，以及本文件将替换的回款、试用和退款行数；歧义存在时 `canImport=false`。

预检同时返回状态绑定的影响确认令牌。令牌绑定当前操作者、原始 XLSX 哈希、文件名和所有会影响本次替换结果的数据库行状态。正式写入仍调用 `POST /api/admin/customer-workbook/import`，并同时携带 `X-Confirm-Data-Impact: true` 与 `X-Customer-Import-Preview-Token`；缺少令牌返回 HTTP 428 `CUSTOMER_IMPORT_CONFIRMATION_REQUIRED`。服务端取得业务写锁并开始事务后会重新计算影响状态；工作簿、账号、文件名或数据库影响范围任一变化，旧令牌返回 HTTP 409 `CUSTOMER_IMPORT_PREVIEW_STALE`，前端清除确认状态并要求重新预检。空工作簿在连接数据库前直接拒绝，事务开始后再次检查账号状态和业务写权限。管理员或超级管理员可导入，员工不可导入。

导入在统一业务写锁和单个数据库事务中执行。相同文件名再次导入时，会先替换该文件写入的回款与退款流水；其中回款订单必须同时满足 `source_sheet = 销售回款表明细` 且 `import_batch_id IS NULL` 才归客户工作簿入口管理。即使文件名和 Sheet 相同，June 等专用订单导入产生的非空批次行也不会被此入口删除或计入客户回款覆盖判断。当 `试用转正式表` 至少有一行有效数据时，它被视为当前完整快照，会替换此前所有 `customer_workbook` 来源的试用档案。如果该表没有有效行，本次导入保留已有试用快照，确认框会明确提示。不同文件名可用于保留不同月份的回款和退款流水，因此重复文件不要随意改名后再次上传。

6 月提成核算工作簿包含线上、线下、渠道和南棠混合来源。该文件用于 6 月经营订单时通过 `server/importJuneBusinessDetails.js` 导入：订单渠道按 `线索来源`、销售和上级映射，`渠道/南棠` 由 `Book3.xlsx` 的代理明细覆盖，退款仍写入 `fact_customer_refund`。不要用全量用户管理的 `customer_workbook` 导入入口替代该流程，否则所有回款会按线上渠道写入，人员和渠道下钻会失真。

完整业务工作簿导入只替换自身管理的数据，保留客户工作簿来源的回款、试用主档及其行为/归属/延期、独立退款，避免只剩退款而回款或试用被清除。超级管理员可在选择连续日期范围和固定业务类别、预览预计删除行数后定向清除相应事实；高级区“永久清空全部业务数据”则会删除全部客户工作簿业务事实。两种操作使用独立接口和确认短语，基础资料、账号体系和管理审计等始终保留。

## 页面反馈范围

客户概览页面读取 `GET /api/customer-management`，有 `customer_id` 时按稳定客户身份合并试用、回款和退款，旧事实才回退归一名称。列表展示客户状态、销售、配置负责人、开户/到期时间、购买版本、累计回款、累计退款和净回款；详情展示全部试用、回款与退款流水。试用详情分别读取销售、当前/前配置员、接手、升级、付款和转接售中日期，付款日期不使用升级日期代替。

只有退款或只有回款、尚未出现在试用转正式表中的客户也会单独显示，不会丢弃；导入预检会提示“未在试用转正式表精确匹配”。页面固定每页 20 条并支持客户名、销售、配置人员和版本搜索。
