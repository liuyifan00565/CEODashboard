<!-- Update time: 2026-07-30 CST | Update content: Archived — the daily-correction page and its API were removed on 2026-07-30. Kept as the historical spec of that page. -->

> **已归档（2026-07-30）**：「系统管理 → 日数据修正」页面、`/api/maintenance/daily-data*` 接口和过期修正清理定时器已删除，本文描述的工作台口径不再是现行实现。
>
> 仍然生效的部分：日级变更台账（`business_daily_change_set` / `_item` / `_request`、`business_daily_record_head`、`business_daily_dataset_state`）由各专项导入继续维护，导入会登记行级 head、推进数据集版本并把被覆盖的历史修正标记为 superseded；全量数据管理的清空预览仍统计并失效这些历史记录。现行边界见 [`../data-maintenance-responsibility-boundaries.md`](../data-maintenance-responsibility-boundaries.md)。

<!-- Update time: 2026-07-22 CST | Update content: Retire the unused compute monthly target table while preserving external compute facts and the external_compute_new_customer opening slice. -->
<!-- Update time: 2026-07-20 CST | Update content: Restrict daily correction to super administrators and clarify its authority relationship with future targets, full Excel snapshots, and permanent clear. -->
<!-- Update time: 2026-07-20 CST | Update content: Move daily correction into System Management and hide internal row provenance from the operational worksheet while retaining server-side audit evidence. -->
<!-- Update time: 2026-07-20 18:40 CST | Update content: Harden the June business-detail import with module-based ownership, global order-number conflict checks, scoped correction supersede, and empty-input protection. -->
<!-- Update time: 2026-07-20 CST | Update content: Define daily correction, row-level undo, Excel authority, empty-import protection, protected compute slices, and globally unique revenue order numbers. -->
<!-- Update time: 2026-07-21 CST | Update content: Add two date-scoped compute-usage backfill sheets (14/15) to the full-import template. Unlike every other replace/managed sheet -- which keeps clearing its category when blank, disclosed via the existing replace-impact confirmation dialog -- these two are skip-if-blank, since they only ever touch the specific stat_dates they list. -->

# 日数据精确修正

## 结论

数据库按天持续写入，经营指标又由原始事实数据实时计算，因此日常纠错不采用“回退整个月”，也不按日期整批删除。超级管理员在“系统管理 → 日数据修正”选择业务日期，只改动错误的原始记录；六类数据可以组成一个批次，经服务端差异预览后原子保存。普通业务管理员即使具备数据维护访问和业务写权限，也不能进入页面或调用接口。

系统不为此建立全库快照。每个批次仅保存被改动行的前值、后值、业务键和哈希，30 天内可在没有后续冲突时执行反向事务。30 天后清除客户和订单明细，只永久保留操作者、时间、日期、数据类型、行数、哈希和结果摘要。

## 工作台口径

- 默认日期是北京时间 D-1；允许选择 `2000-01-01` 至北京时间今天，未来日期禁用。
- 今天的数据允许修正，但界面提示“今天的数据明日才进入正式看板口径”。
- 日历按六类数据展示每天的记录数，并分别表达“无记录”和“已明确填 0”；尚未同步回 Excel 的已保存修正使用独立标记，不与当前未保存草稿混淆。
- 日期是页面主锚点；六个标签共享一个草稿，允许跨标签一次保存，不做六张互不关联的卡片。
- 工作表不展示 `baseline`、`manual` 等内部技术来源，只展示新增、修改、删除、只读和待同步 Excel 等可操作状态；服务端仍保留来源、操作者、行级前后值和哈希，供冲突校验与审计使用。业务字段“渠道来源”不受影响。
- 表格支持新增、直接编辑、标记删除和恢复删除。切换日期或离开页面时，只要存在草稿就必须拦截。
- 修改原因必填，长度 5–500 字。保存前展示字段级差异、增改删数量和金额影响。
- 批次包含删除时，必须再次验证当前密码并输入 `删除YYYY-MM-DD日数据`。
- 保存成功后刷新该日期、数据更新看板和经营看板。

## 首版数据边界

| 数据类型 | 稳定业务键 | 可修改内容 | 永久保护 |
| --- | --- | --- | --- |
| 回款日报 | 日期＋渠道＋人员＋组织＋版本＋订单类型 | 回款金额、实际开户数、订单数及对应维度 | `manual_department`；非年度权威来源 |
| 回款订单 | 订单号 | 客户、人员、渠道/来源、版本、金额、退款、类型、备注 | 客户工作簿来源行；非年度权威来源 |
| 开户日报 | 日期＋渠道＋人员＋指标类型 | 开户数、指标类型 | `external_compute_new_customer` 积分切片 |
| 版本销售 | 日期＋版本＋渠道 | 套数、回款金额、环比 | 业务日期和自然键不可在原行上改写 |
| 续费日报 | 日期＋渠道＋版本 | 到期数、已续数、续费金额 | `已续数` 不得大于 `到期数` |
| 交付订单 | 交付订单编码 | 工程师、客户、订单价值、知识库配置状态 | 编码不可改写；历史数据使用 `legacy-<原ID>` |

月度目标、成本、公司月回款、售前生命周期、退款、客户工作簿订单、基础资料、账号审计以及全部积分数据不进入首版。

日数据修正只面向已经发生的事实，未来日期禁用，也不会生成或修改未来目标。未来回款、开户和订单预期必须在“数据维护 → 目标与预期”明确维护；客户或订单等存量工作簿导入同样不得自动补齐未来计划。

回款事实继续按年度互斥：

1. 当年存在公司月回款时，回款日报和回款订单都只读，界面引导到公司月回款入口。
2. 当年权威来源是回款订单时，只允许改回款订单。
3. 当年权威来源是回款日报时，只允许改回款日报；新增订单不得把全年统计来源意外切换掉。

公司月回款即使只覆盖某个组织，也会使该组织对应的日报或订单行只读，避免页面保存成功但经营看板仍优先采用月度口径。删除、改日期或撤销最后一条权威订单时，服务端会先模拟保存后的全年来源，禁止由此静默切换统计口径。

查询、预览、执行和撤销都会在服务端重复检查这些边界。前端隐藏或只读不是安全边界。

## 保存与并发

保存流程固定为：

1. 获取现有业务写锁。
2. 开启事务，再次锁定并检查账号角色必须为 `super_admin`，同时检查账号启用状态、首次改密状态、维护访问权限和业务写权限。
3. 锁定目标行，核对页面 ETag、数据集版本和 30 分钟有效的服务端预览。
4. 重新校验字段、维度、自然键、年度回款来源和受保护数据。
5. 执行全部增改删，写修改批次、行级明细和管理审计。
6. 全部成功才提交；任意一行失败则整批回滚。

BIGINT 主键只以十进制字符串经过 API；金额始终使用十进制字符串，禁止先转成 JavaScript `Number`；日期始终使用 `YYYY-MM-DD` 并按 `Asia/Shanghai` 判断边界。

执行请求使用调用方生成的唯一 `requestKey`。网络结果不确定时通过请求键查询原结果；同一个请求不得重复插入、重复删除或重复撤销。

## 撤销规则

“变更记录”列出近 30 天批次。撤销不是覆盖当前状态，而是创建一个新的反向事务：原新增变删除、原修改恢复旧值、原删除补回旧行。

只有原超级管理员操作者或其他超级管理员可以撤销，并且必须验证当前密码。以下任一情况都必须返回冲突，不允许强制覆盖或部分撤销：

- 当前行不再等于原批次保存后的值；
- 数据被后续页面批次修改；
- 数据被 Excel、专项导入、按范围清除、永久清空或灾备恢复覆盖；
- 详细前后值已超过 30 天清理期限；
- 原批次已经撤销。

覆盖状态按“数据类型＋业务日期＋行级业务键”判定，而不是粗粒度地作废整个批次。一个跨类型批次被 Excel 只覆盖其中一部分时，未覆盖行仍会显示在待同步清单中；但为保证撤销仍是原子事务，只要批次任一行已被覆盖，整批撤销都会被禁用。

## Excel 权威规则

完整模板版本升级并增加 `26_交付订单`，包含交付订单编码、日期、工程师编码、客户、订单价值和知识库配置状态。旧版本模板直接拒绝，并提示下载最新版。

模板另外新增两个积分回补 Sheet：`14_算力用量日报`（对应 `fact_compute_usage_daily`，按统计日期回补用量/新增/容量池等积分）和 `15_算力开户回补`（对应 `fact_opening_account_daily` 中 `external_compute_new_customer` 开户切片，按统计日期回补开户数）。这两个 Sheet 只在存在数据行时按其列出的统计日期做删除后插入，不会清空该日期之外的既有数据——外部积分同步每天写入的近期用量、当月开户数据不受影响；留空则完全不触碰对应表，用于填补同步接口本身覆盖不到的历史窗口（用量日表只保留外部接口最近 30 天、开户回补只覆盖当月起始）。

下载后尚未填入任何业务 Sheet 的空模板不得执行完整导入；`00_说明` 中的版本和使用说明行不计为业务数据。前端在本地校验阶段禁用导入，服务端仍会独立返回 `EMPTY_FULL_IMPORT_WORKBOOK`，且在获取业务写锁或替换数据前终止。明确日期或类别时优先使用按范围清除；只有整批重新初始化才使用“高级危险操作”中的“永久清空全部业务数据”。

完整导入只替换模板实际定义的数据表，不再因为模板没有相应 Sheet 而删除交付目标或外部积分事实。其余 15 类可替换业务事实/计划以及 `02_人员`、`05_产品版本`，无论本次 Sheet 是否有数据行，都会先展示“现有 → 工作簿”影响（含将停用的人员/产品版本行数）并要求独立确认；确认后即使 Sheet 为空也会清空/停用对应类别——空 Sheet 会清空对应数据是既定行为，只是改由确认弹窗显式提示，不是静默发生。`14_算力用量日报`/`15_算力开户回补` 是这条规则的例外：留空即完全不触碰对应表，不进入这套确认流程；前端预览表和导入结果会把这两个 Sheet 单独标注为“未变更”，避免和校验通过/失败状态混淆。

导入开始前查询尚未同步回 Excel 的页面修正：如果存在，返回涉及日期、数据类型、批次和行数，以及同时绑定工作簿哈希、操作者和当前数据集版本的确认令牌；用户第二次确认时必须提交同一令牌。确认后若又出现页面修正，旧令牌立即失效，导入不得越过新的影响确认。

完整工作簿同时包含目标、成本和事实，因此是所覆盖范围的系统级快照。它只恢复 `10_组织目标` 中明确存在的未来目标，不从日数据或订单事实推导预期。数据库已有组织目标、渠道成本或人力成本时，无论对应 Sheet 非空还是为空，都必须先展示“现有 → 工作簿”及未来月份影响并独立确认；非空但不完整会删除遗漏计划，空 Sheet 会清空对应计划。不应把完整导入当作日常的存量业务导入。

导入成功后，在同一个事务中递增受影响数据集版本，并将相关页面修正标记为“已被 Excel 覆盖”。对应的旧撤销立即失效。工作台的“导出待同步修正清单”用于把页面修正合并进下一版权威工作簿。

专项导入、正式交付维护、按范围清除、永久清空和灾备恢复只要影响六类数据，也必须在自身事务中递增对应数据集版本并使旧撤销失效；范围清除只覆盖所选日期范围，永久清空覆盖全部六类。正式交付维护按受影响 `record_uid` 更新 `delivery_order` 记录头，把此前日级修正标记为被维护页覆盖，并以新事实哈希作为下一次日级修正基线，避免旧记录头造成持续 412 冲突。订单号是所有来源共享的全局稳定业务键；启用功能前若存在空订单号或重复订单号，迁移直接停止，不自动合并。客户工作簿重导会在事务内先删除同一工作簿旧行，再预检本次重复和其他来源占用；冲突时整笔回滚，普通 `INSERT` 不得借由 `ON DUPLICATE KEY UPDATE` 改写其他来源订单。客户工作簿与售前维护导入还会在连接数据库、获取业务锁和删除旧行前，拒绝晚于北京时间今天的已发生字段；未来到期计划允许保留，但不得提前派生已完成、已取消或已流失终态。自营收入 `--append` 也会在任何写入前预检并锁定冲突订单：仅既有自营导入行和网页修正行可由权威自营 Excel 按订单号覆盖，客户工作簿行与未知来源一律明确失败，禁止通用唯一键 upsert。客户工作簿导入只会使正在进行的回款预览失效，不会错误覆盖普通页面修正；它自身写入的受保护订单仍不可在工作台编辑或撤销。外部积分同步只写受保护的开户切片，不属于业务数据修正，也不得使业务修正误触该切片。

6 月业务明细专项导入也遵循全局订单号规则：`Book3.xlsx` 与 6 月提成工作簿任一正式订单来源为空，或回款、试用转正式、退款三个必需 Sheet 的表头结构不完整，都在获取业务锁前终止；空的试用/退款结果只保留旧数据，不执行隐式清空。开始事务前还会确认订单号和稳定 UID 已为非空列、导入批次列存在且全局订单号唯一索引精确生效；旧库未迁移时直接拒绝。缺失订单号按“工作簿＋工作表＋来源行”生成稳定键，相同空号业务行按原始业务字段去重后再生成键，避免因来源行号不同而重复计入回款。既有行只有同时属于 `june-business-details` 导入批次和固定来源白名单才视为本专项所有，即使用户上传的客户工作簿恰好也叫 `Book3.xlsx`，也不会被误删。匹配的网页修正行可由权威专项 Excel 显式更新，客户工作簿和未知来源冲突必须整批失败；写入使用普通 `INSERT`，预检后的唯一键并发冲突同样整批回滚。成功后在同一事务中按旧行、新行、已删除页面行的稳定 UID 覆盖回款订单修正，并按这些行修改前后的全部业务年份覆盖回款日报修正；所有渠道、人员、版本、试用和导入批次 BIGINT 主键都以经过校验的十进制字符串传递，只递增 `revenue_order`/`revenue_daily`，不接触任何积分表。

执行成功后，幂等请求表不再保留完整草稿正文。到达 30 天期限时，清理任务会删除行级前后值并清除修改原因中的业务描述，只留下审计摘要、哈希和结果状态。

## API

| 接口 | 用途 |
| --- | --- |
| `GET /api/maintenance/daily-data/meta` | 字段、维度、北京时间边界和年度回款来源 |
| `GET /api/maintenance/daily-data/calendar?month=YYYY-MM` | 每天六类数据计数及修改状态 |
| `GET /api/maintenance/daily-data/:dataset?date=YYYY-MM-DD&cursor=...` | 分页读取当天记录、字符串主键、ETag、来源和可编辑状态 |
| `POST /api/maintenance/daily-data/preview` | 生成跨类型字段差异和风险预览 |
| `POST /api/maintenance/daily-data/execute` | 使用 `previewId`、`requestKey`、原因和必要的删除验证执行 |
| `GET /api/maintenance/daily-data/changes` | 近 30 天修改批次和可撤销状态 |
| `POST /api/maintenance/daily-data/changes/:id/undo/preview` | 预览完整反向事务 |
| `POST /api/maintenance/daily-data/changes/:id/undo/execute` | 验证密码并执行反向事务 |
| `GET /api/maintenance/daily-data/changes/by-request/:requestKey` | 查询网络结果不确定的原请求 |

所有接口都只允许 `super_admin` 调用，并且仍要求同时具备数据维护访问和业务数据写入权限。前端隐藏入口、路由鉴权和事务内角色复核三层都必须默认拒绝普通 `admin`、`employee`、未知角色、停用账号和未完成首次改密的账号。

## 灾备边界

“恢复到上月月末”只用于整批经营数据严重损坏，折叠在“全量数据管理 → 高级危险操作”中。它依赖已校验的隔离只读备份源、超级管理员密码、全库差异预览和带月份确认短语，不建立新快照，也不进入日数据的 30 天撤销。

它会丢失上月月末之后的全部业务变更，包括正确录入的数据。日常错误必须使用日数据修正；永久清空全部业务数据继续作为另一个独立危险操作显示。

永久清空会删除六类日事实，并使相应日数据修正的待同步状态和 30 天撤销失效；它还会删除业务目标和成本，但保留外部积分事实、`external_compute_new_customer` 开户受保护切片、基础资料、账号和审计。完整关系与操作选择见 [`data-maintenance-responsibility-boundaries.md`](./data-maintenance-responsibility-boundaries.md)。

## 验收重点

- 六类数据的新增、修改、删除、跨类型事务和精确撤销。
- 30 天边界、重复执行、后续冲突、Excel 覆盖失效和并发 ETag 冲突。
- 北京时间月初/年初、今天、未来日期、明确零与缺失、DECIMAL 精度和超过 `2^53` 的 BIGINT。
- 同日业务开户与积分开户共存时，查询、修改、删除、撤销、Excel 导入和灾备恢复前后，积分切片逐列哈希完全相同。
- 年度回款非权威来源不能保存，不出现“保存成功但经营看板不变”。
- 浅色/深色和桌面、平板、手机尺寸没有页面横向溢出，键盘焦点、分页草稿和离开拦截可用。
