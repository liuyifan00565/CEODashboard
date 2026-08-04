<!-- Update time: 2026-08-03 CST | Update content: Split business-category maintenance from channel sources: categories remain editable, while source maintenance and import stay retired. -->
<!-- Update time: 2026-07-31 CST | Update content: Retire the trial-extension feature — drop the delivery-panel extend action, POST /api/presale-trial-extensions, workbook sheet 33_试用延期, fact_presale_trial_extension and fact_presale_trial.total_extension_days. Trial expiry now has a single source: the imported base expiry date. -->
<!-- Update time: 2026-07-31 CST | Update content: Retire manual opening data and stop platform synchronization from generating derived trial, official, or other opening facts. -->
<!-- Update time: 2026-07-30 CST | Update content: Retire the CEO role (the CEO is now a custom-role account); add the custom role whose permission bits are derived from its visible pages. -->
<!-- Update time: 2026-07-30 CST | Update content: Replace the account/staff link with a per-account visible-page list (dim_user.visible_pages, NULL = role preset); retire the daily-correction and customer-workbook pages. -->
<!-- Update time: 2026-07-24 CST | Update content: Forced first-login password change no longer re-prompts for the current password (session already proves the temporary password); the forced state is decided from the locked DB row. -->
<!-- Update time: 2026-07-24 CST | Update content: On hard delete, clear self-referential audit rows (actor==target, e.g. self password change) so lifecycle-only accounts can be deleted; only cross-account/business operation records still block with ACCOUNT_HAS_HISTORY. -->
<!-- Update time: 2026-07-22 CST | Update content: Replace the admin set-permanent-password capability with permanent account deletion (hard delete), keeping the one-time reset; note the foreign-key history guard. -->
<!-- Update time: 2026-07-22 CST | Update content: Retire the unused compute monthly target table while preserving external compute facts and the external_compute_new_customer opening slice. -->
<!-- Update time: 2026-07-21 CST | Update content: Add an explicit one-to-one account/staff link, stable customer identity and two-stage customer workbook impact confirmation; remove the retired staff monthly fact from clear semantics. -->
<!-- Update time: 2026-07-21 CST | Update content: Make organization/channel references read-only, confirm all replaced sheets, and exclude compute from every clear path. -->
<!-- Update time: 2026-07-21 | Update content: Note that the historical sys_account permission stack has been dropped by migration 20260721_drop_dead_tables. -->
<!-- Update time: 2026-07-20 16:20 CST | Update content: Document the super-admin date-range clear contract, nine business groups, preserved data, confirmation, transaction, and audit behavior. -->
<!-- Update time: 2026-07-20 15:50 CST | Update content: Add backup-based selective monthly rollback and narrow permanent clear so external compute and master data are always preserved. -->

# 账号系统与超级管理员数据治理

## 角色与权限

运行时账号使用 `dim_user`、`dim_role` 和 `user_session`；历史 `sys_account` 权限体系已于 2026-07-21 随迁移 `20260721_drop_dead_tables` 从数据库删除。固定角色如下：

| 能力 | 超级管理员 `super_admin` | 管理员 `admin` | 员工 `employee` | 自定义 `custom` |
| --- | --- | --- | --- | --- |
| 查看经营、积分、售前、当前客户看板 | 是 | 是 | 是 | 按勾选 |
| 修改业务数据、进入数据维护 | 是 | 是 | 否 | 勾了任一维护页即是 |
| 管理账号 | 是 | 否 | 否 | 勾了「账户管理」即是 |
| 完整工作簿导入、月度回退、按范围清除、永久清空 | 是 | 否 | 否 | 勾了「全量数据管理」即是 |

`ceo` 角色已于 2026-07-30 随迁移 `20260730_custom_role` 删除：CEO 是一个人，不是一类权限。
名为 `ceo` 的登录账号在同一迁移里转为自定义角色，并显式写入原 CEO 预设的页面，行为不变。

服务端返回显式权限位并采用默认拒绝；未知角色不会继承任何维护或管理权限。所有业务接口要求有效会话，临时密码账号完成首次改密前只能查询登录状态、退出和修改本人密码。

固定角色（超级管理员 / 管理员 / 员工）的权限位存在 `dim_role`，并各自对应一套固定的可见页面；
自定义角色不读 `dim_role` 的权限位，而是由勾选的页面反推：

| 勾选的页面 | 换来的权限位 |
| --- | --- |
| 任一数据维护页 | `canAccessMaintenance` + `canWriteBusinessData` |
| 全量数据管理 | `canBulkImport` + `canClearData` |
| 账户管理 | `canManageAccounts` |
| 只有经营看板页 | 无写权限，只能看勾上的看板 |

这样「勾了账户管理却没有管账号权限」这种点了没反应的组合不会出现。反过来说，给自定义账号勾上
「全量数据管理」就等于把清空全部业务数据的能力交出去了，勾选即授权。

两步验证配置和 CRM 同步仍严格限定 `super_admin` 本人，自定义角色拿不到。

## 可见页面

驾驶舱的页面清单是应用侧常量，登记在 `cockpit/src/lib/pageAccess.js`：经营看板 4 页（经营总览、积分用量分析、售前与试用、当前客户）、数据维护 6 页（数据更新看板、组织与人员、业务大类维护、目标与预期、成本维护、试用数据导入）、系统管理 2 页（全量数据管理、账户管理）。隐藏入口的页面（当前为「正式交付维护」）不进清单：用户导航不到，也就不需要单独授权；放开入口时同步在这里补一行。2026-08-03 起，原渠道维护拆分为“业务大类维护”：继续使用兼容旧权限的技术页面键 `channel-maintenance`，但页面只读取和保存 `dim_channel` 中的大类名称、上级关系和启用状态，并支持新增大类；稳定键保持只读。渠道来源、来源归属和 Excel 导入能力不恢复。

`dim_user.visible_pages` 存逗号分隔的页面键：

- `NULL`：未单独配置，按角色预设展开。这是新建账号和历史账号的默认状态。
- 空串：显式不可见任何页面。
- 非空：显式清单；未知页面键在读写两侧都会被丢弃。

固定角色的页面预设如下：

| 页面 | 超级管理员 | 管理员 | 员工 |
| --- | --- | --- | --- |
| 经营看板 4 页 | 全部 | 全部 | 全部 |
| 数据维护 6 页 | 全部 | 全部 | 无 |
| 全量数据管理 / 账户管理 | 是 | 否 | 否 |

角色和页面绑定成一组，不存在「角色是管理员但页面另一套」的中间态：

- 选中一个固定角色 → 该账号的 `visible_pages` 存 `NULL`，页面等于该角色预设，跟随后续预设调整。
- 在勾选弹窗里改动任意一页 → 角色自动变为「自定义」，`visible_pages` 落成显式清单。
- 从自定义改回固定角色 → `visible_pages` 清回 `NULL`，页面恢复成该角色预设。

服务端同样校验这条约束：只传 `visiblePages` 而不带 `role` 去改一个固定角色账号会返回
`ROLE_PAGES_FIXED`（400）。

页面门禁在服务端同样生效，不只是隐藏菜单：账户管理接口要求 `admin-accounts` 在清单里，全量数据管理接口要求 `admin-data`，数据维护的读、写和导入接口按请求里的 `pageKey` 逐页校验。经营看板的只读接口（总览、积分、售前、当前客户）不做页面门禁，取消勾选只是从侧栏移除入口。

系统管理页（全量数据管理 / 账户管理）另有一道角色门槛：只有 `super_admin` 和 `custom` 能持有。
`admin`、`employee` 即使 `dim_role` 的权限位被人手改坏，也进不去系统管理。

修改可见页面会注销该账号的现有会话，避免被收回的页面在对方刷新前仍留在侧栏。管理员不能修改自己的可见页面——一步摘掉账户管理页就会把自己关在门外。

生产环境不提供默认账号自动登录。非生产环境只有显式设置 `AUTH_DEV_AUTO_LOGIN=true` 才启用开发自动登录账号。

## 账户生命周期

- 有账户管理权限的账号可以新增账号、修改显示名称、角色与可见页面、启用或停用账号、重置一次性临时密码、永久删除账号。后台不再提供直接设置任意密码的入口，改密统一走一次性重置。
- 用户名创建后不可修改。新增和重置均由服务端生成临时密码，明文只在当前响应显示一次。
- 删除为物理删除（`DELETE /api/admin/accounts/:id`），同时清除该账号的会话并写入 `account_deleted` 审计。审计 `target_user_id` 外键为 `ON DELETE SET NULL`，账号“对自己”的生命周期留痕（`actor==target`，如自助改密）在删除事务内一并清除，因此仅有自身生命周期记录的账号可以直接删除。若账号还对其他账号或业务数据留有跨账号操作记录（`admin_audit_log.actor` 或日常数据改动的 `actor` 外键为 `RESTRICT`），外键约束仍会阻止删除，接口返回 `ACCOUNT_HAS_HISTORY`（409），提示改用停用。
- 所有用户可以使用当前密码修改本人密码。强制首次改密（`must_change_password=1`，凭临时密码登录后）不再要求重复输入当前密码，因为会话已凭该临时密码建立；服务端以锁定后的数据库行判定是否强制，不信任客户端。角色、状态或重置密码后，目标账号的已有会话立即失效。
- 当前超级管理员不能修改自己的角色、停用自己或删除自己；系统禁止停用、降级或删除最后一个启用的超级管理员。
- 密码仍使用随机盐的 `scrypt` 哈希，审计和日志不得记录明文密码。
- 账号与 `dim_staff` 人员的一对一关联字段（`dim_user.staff_id`）已于 2026-07-30 随迁移 `20260730_account_page_access` 删除：除账户管理页的下拉框外没有任何统计、同步或导入逻辑读取它，账号列表改为逐页配置可见页面。

## 完整业务工作簿

完整导入使用版本化 XLSX 文件。以下 19 个 Sheet 必须全部存在；没有数据时保留表头，缺少、重名或出现未知 Sheet 都会拒绝整包：

- `00_说明`
- `01_组织`、`02_人员`、`03_渠道`、`04_渠道来源`、`05_产品版本`
- `10_组织目标`、`11_组织实际`、`12_渠道成本`、`13_人力成本`
- `20_公司月回款`、`21_自营订单`、`22_回款日报`、`24_版本销售`、`25_续费日报`、`26_交付订单`
- `30_售前试用`、`31_试用行为`、`32_试用归属`

工作簿使用稳定业务编码关联组织、人员、渠道和产品版本，不允许用上传 SQL 或数据库自增 ID 作为跨表契约。服务端在写库前重新校验模板版本、表头、类型、唯一键、日期、枚举和跨 Sheet 引用。

实际事实必须截至北京时间 D-1：组织实际和公司月回款不得晚于报告月，订单及 `22`—`26` 日级事实不得晚于报告日。未来组织目标和成本继续允许；售前到期日等计划字段可以在未来，但登录、成交、行为、归属和批准等事实事件不得晚于报告日。

`01_组织`、`03_渠道`、`04_渠道来源` 是只读引用 Sheet：只用编码映射数据库现有基础资料，未知编码整包拒绝；名称、层级、启停和排除字段不写库，Excel 缺行也不会停用组织、渠道或明细来源。`02_人员` 与 `05_产品版本` 仍按稳定编码维护，缺失项会软停用，因此其现有、传入、新增、匹配更新和将停用行数必须在执行前单列确认。解析和校验完成后获取统一业务写锁，再使用一个数据库连接和一个 InnoDB 事务写入。请求链路禁止 `TRUNCATE`、DDL 和分 Sheet 独立提交，任一步失败会完整回滚。

完整工作簿是系统级覆盖快照，不是业务管理员日常使用的存量数据导入。`10_组织目标` 只恢复 2026-08 CRM 切换前已经明确填写的历史目标；工作簿包含切换后的目标、公司月回款、订单或回款日报时整包拒绝，服务端也不会根据客户、订单、回款等既有事实推导未来预期。13 张可替换 Sheet 中任一对应表、人员或产品版本存在数据时，执行前必须展示现有行、工作簿行和将停用影响并取得状态绑定确认；三类计划额外显示双方未来月份行数。令牌绑定当前超管、工作簿哈希、北京时间报告月和数据库状态，重试时状态或报告月变化会要求重新确认。非空但不完整的 Sheet 会删除或停用遗漏数据，空 Sheet 会清空对应可替换数据或停用对应人员/版本；仅 `02_人员` 或 `05_产品版本` 有数据的工作簿仍是合法恢复包。

上传期间若操作者被降权、停用或重新进入强制改密状态，服务端会在事务内重新锁定账号和角色权限并拒绝继续写入。

积分事实由外部同步任务维护，不进入人工工作簿；`26_交付订单` 进入完整模板，兼容交付目标 `biz_delivery_target_monthly` 不进入模板。

## 客户业务工作簿（已下线）

按客户名称导入回款、试用转正和退款的「客户数据导入」页及其接口 `POST /api/admin/customer-workbook/import` 已于 2026-07-30 随页面一并删除。这三类事实改由超级管理员的完整业务工作簿覆盖导入维护（`21_自营订单`、`30_售前试用` 等 Sheet）。

历史上由该入口写入的数据仍在库中：`fact_customer_refund` 独立退款表、以及 `source_sheet = '销售回款表明细'` 且 `import_batch_id IS NULL` 的订单行继续受保护来源规则约束，完整导入和范围清除的既有语义不变。客户名归一、别名与身份匹配规则见 [`customer-management-name-matching.md`](./customer-management-name-matching.md)。

退款以独立正金额事件写入 `fact_customer_refund`，不要求原订单号；销售和管理提成扣除仅供审计，不参与客户退款额或净回款的二次扣减。同一客户存在独立退款明细时，页面不再叠加订单内嵌退款。完整业务工作簿导入保留该独立表；按范围清除「经营回款」类别时，退款按 `refund_at` 是否落在所选日期范围内处理；永久清空全部业务数据会删除该表。

## 按范围清除、永久清空与审计

“回退本月业务改动”只允许超级管理员执行。它从独立、只读的上月月末备份恢复源生成新增、修改、删除三类差异，预览后再次验证当前密码、确认短语、恢复源摘要和当前业务摘要，只在一个事务中写入差异行。它不是按业务日期删除，也不会整表重写；详细边界见 [`business-data-rollback.md`](./business-data-rollback.md)。

“按范围清除业务数据”只允许超级管理员执行。管理员先选择连续且包含首尾的日期范围和一个或多个业务类别，系统通过 `POST /api/admin/data/clear/preview` 返回各类别、逐表计数、总计和状态令牌；只有有效预览的总行数大于零时才能进入确认，最终由 `POST /api/admin/data/clear` 执行。提交时在事务内重新统计，不一致返回 `CLEAR_PREVIEW_STALE`，不得继续删除。

“永久清空全部业务数据”是单独的高级危险操作，使用 `GET /api/admin/data/clear-all/preview` 和 `POST /api/admin/data/clear-all`，不得和范围清除复用接口或确认短语。它必须展示白名单各表、未来业务目标与成本、待失效的历史日级修正记录和明确保留项；提交时服务端在同一写事务中重新计算影响，并用绑定操作者与预览状态的令牌阻止过期或跨账号确认。固定短语为“清空全部业务数据”，审计动作与范围清除分开记录。

八类业务类别及其范围语义如下：

- **经营回款**：日级回款、订单和退款按各自业务日期处理；月度回款和部门月度覆盖值按所选范围涉及的月份整月处理。废弃的销售人员月表已由迁移删除，不再属于运行时或清除范围。
- **业务目标（不含积分）**：交付和经营月目标按所选范围涉及的月份整月处理。
- **渠道/人力成本**：渠道成本和人力成本按所选范围涉及的月份整月处理。
- **开户**：按开户日级业务日期处理。
- **版本销售**：按版本销售日级业务日期处理。
- **续费**：按续费日级业务日期处理。
- **交付**：按交付日级业务日期处理。
- **售前试用**：按试用开始日选择试用主记录，并连同其行为和归属子记录整条处理。

月度数据按范围涉及月份整月处理，例如选择跨月范围会列出并处理所有触及月份；售前试用按试用开始日整条处理。执行时必须验证当前密码、固定短语“清除所选业务数据”和状态绑定预览令牌，并在一个共享业务写锁和一个数据库事务内完成；任何删除、审计或令牌复核失败都会回滚，写锁冲突返回 HTTP 409。

范围清除始终保留账号、角色、会话、迁移台账、系统配置与字典、导入历史、管理审计、组织、人员、渠道、渠道来源、产品版本和 AI 交互历史。审计记录操作者、结果、日期范围、业务类别、受影响月份及实际删除行数；失败审计保留请求范围与错误摘要，但不记录当前密码或其他密码明文。完整导入、范围清除、永久清空、维护保存和同步任务共享同一业务写锁。

月度回退、范围清除、永久清空和完整工作簿始终保留外部积分事实及外部积分开户切片；后端范围类别白名单不包含积分，旧客户端传入 `compute` 会被拒绝。永久清空只删除经营、售前、交付事实、业务目标及渠道/人力成本。完整初始化 SQL 同步包含外部积分落库终态表；`npm run db:check` 同时检查积分、售前和账号系统的必需迁移版本与运行时列，保证清除后的看板可以直接渲染合法空态并等待后续同步恢复数据。

数据维护、完整导入与永久清空的使用选择与覆盖关系见 [`data-maintenance-responsibility-boundaries.md`](./data-maintenance-responsibility-boundaries.md)。
