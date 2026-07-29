# Compute API Integration

更新时间: 2026-07-29 CST
更新内容: 日度趋势图改为按消耗类型堆叠，落库层新增日度分类字段透出（`usagePoints` + `breakdown`）。
          记录一条排查前必看的事实：**日度分类只覆盖约 3% 的消耗**，其余无分类字段；
          回复拦截 07-10 之后每天为 0。详见「日度消耗分类只覆盖约 3%」。

更新时间: 2026-07-29 CST
更新内容: **同步主窗口由「本月至今」改为近 30 个完整日（至 D-1）**，与后台管理系统
          `/lmr/hmanager/#/computingDashboard` 的「近 30 日」及接口的 `last_30_day_details` 同口径；
          只读路径 `buildExternalComputeRequestWindow` 本来就是这个窗口，这次让落库路径跟上。
          连带：客户健康分的近 30 天列表复用主窗口结果（少发一次两万行大页请求）；
          周期表按报告日整天清理、不再锁 `start_time`（否则同一天会留下两套口径的两行）。
          **首页开户卡不受影响**——`buildOpeningBackfillRange` 仍是本月自然月至昨天，
          「本月开户数」按定义就该是自然月，不跟着滚动窗口走。

更新时间: 2026-07-29 CST
更新内容: **修正全链路单位错误**——接口每个金额字段都有 `xxx` 与 `xxx_points` 两份，后者才是业务
          口径的积分，同步脚本一直读的是前者，导致落库与页面上每个金额都是后台看板的 5 倍
          （后台「积分总容量 612,504,932.8」，我们显示 3,058,771,782）。同步层改为优先读
          `_points` 并校验汇率仍为 5，存量由迁移 `20260729_compute_points_unit` 一次性折算，
          健康分与页面里所有以金额定档的常量同步下调。详见下方「金额字段的单位」。

更新时间: 2026-07-27 CST
更新内容: 客户明细改单次大页拉取修复分页漂移（旧翻页方式漏采 26% 客户）；新增算力充值流水
          `/api/v1/recharge/history` 与未使用客户 `/api/v1/power/unused-customers` 两个接口的
          字段、分页上限与过滤口径；记录软件授权/过期状态目前无接口来源。

更新时间: 2026-07-20 10:45:00 CST
更新内容: `/api/compute-data` 新增本地终态快照完整性校验：平台汇总、客户汇总、日趋势必须齐全，
          有客户时必须存在客户快照，各来源最新窗口必须一致且不得落后北京时间两天以上；不满足时
          返回 503，前端展示同步异常并停止渲染内置示例指标。

更新时间: 2026-07-20 CST
更新内容: 系统管理 → 全量数据管理页新增“算力 token 用量同步”区块和“手动同步 token 用量”按钮
          （`canWriteBusinessData` 权限可见），点击调用新增的 `POST /api/compute-sync`
          （`server/computeSyncScheduler.js` 的 `handleComputeSyncRequest`，复用 `requireWriteBusinessData`
          鉴权），与每日定时任务共享同一个 `runScheduledComputeSync` 逻辑（同一份外部 API 拉取 + 落库代码，
          防并发用模块级 in-flight 标记，同时只允许一次同步在跑）。同步成功后回调
          `App.jsx` 的 `handleComputeSyncComplete` 重新拉取 `/api/compute-data` 并重置算力页客户分页同步状态，
          切回算力用量分析页即可看到刷新后的数据。

更新时间: 2026-07-17 11:45:00 CST
更新内容: 实时看板与定时落库统一截止到北京时间 D-1 完整日；首页日卡改为“昨日开户数”，月累计只统计到 D-1。

更新时间: 2026-07-17 10:32:43 CST
更新内容: 生产服务内置算力同步定时器（server/computeSyncScheduler.js，每天北京时间 00:10，失败 30 分钟重试
          一次），定时运行含报告月逐日开户数回填实现停机自愈；`npm run sync:compute` 保留用于手动初始化与
          跨月补数。已按 2026-06-01 至 2026-07-16 完成一次开户数历史回填（覆盖当月合计与上月环比所需范围）。

更新时间: 2026-07-16 22:04:08 CST
更新内容: `/api/compute-data` 与 `/api/compute-customers` 改由 `server/computeDb.js` 直读每日同步落库表，
          页面加载不再实时请求外部算力平台（原先 4 个外部请求 + 客户列表逐页外部拉取，单请求超时 8s，
          现在本地查询毫秒级返回）；外部接口请求逻辑保留在 `computeApi.js`，仅供 `npm run sync:compute` 使用。

更新时间: 2026-07-16 20:42:00 CST
更新内容: 算力页经营判断中的高用量、低用量、零用量和低余额客户改为排除免费版、个人版和试用版；
          账号类型筛选与客户明细仍展示全部版本。

更新时间: 2026-07-16 18:50:00 CST
更新内容: 算力页高用量、低用量、低余额用户均改为按全部版本统计。

更新时间: 2026-07-16 17:15:00 CST
更新内容: 首页开户卡把“今日开户数”改为“昨日开户数”；`/api/compute-data`
          输出 `yesterdayOpeningCustomers`，窗口为昨日 00:00:00-23:59:59，
          本月开户数窗口同步改为本月 1 日至昨日 23:59:59。

更新时间: 2026-07-16 14:24:00 CST
更新内容: `npm run sync:compute` 常规同步会写入昨日真实开户数到 `fact_opening_account_daily`；
          一次性回填可用 `--backfill-openings` 按日拉取当前月每天 `new_customer_num`。

更新时间: 2026-07-16 16:58:00 CST
更新内容: 算力页统计判断限定启航版、卓越版、定制版、创世版四类客户，账号类型筛选仍展示全部版本。

更新时间: 2026-07-16 16:52:00 CST
更新内容: 算力页顶部移除低余额客户卡片，经营判断区六个小卡三列两行展示，并保留低余额点击筛选。

更新时间: 2026-07-16 16:45:00 CST
更新内容: 算力页顶部移除低余额客户卡片，经营判断区展示高用量和可点击低余额小卡。

更新时间: 2026-07-16 14:40:00 CST
更新内容: 算力页顶部移除低用量客户卡片，低用量仍保留为经营判断口径；顶部只保留低余额客户卡片。

更新时间: 2026-07-16 14:25:00 CST
更新内容: 算力页账号类型筛选与低余额/低用量卡片统一限定为定制、启航、至尊、卓越四类客户。

更新时间: 2026-07-16 13:05:00 CST
更新内容: 算力页客户卡片口径调整为低用量（排除试用版）和低余额；低余额卡片联动客户明细筛选，
          并在文档中明确客户表去重数与接口总客户数可能不一致。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 新增 `npm run sync:compute` 外部算力 API 落库脚本说明；客户快照去重键升级为
          `snapshot_date + phone + nick_name + level`，缺失版本等级统一按 0 落库。

更新时间: 2026-07-16 12:06:00 CST
更新内容: `/api/compute-data` 首页开户卡口径统一为本月自然月至当前时间和今日至当前时间，
          同步脚本默认窗口同步调整为本月自然月至当前时间。

更新时间: 2026-07-16 10:28:55 CST
更新内容: `/api/compute-data` 调用 `getCustomerBoardList`，用本月自然月至当前时间和今日至当前时间
          `new_customer_num` 输出 `monthOpeningCustomers` / `todayOpeningCustomers`，首页开户卡不再由客户总数或零用量客户数推导。

更新时间: 2026-07-10 16:46:00 CST
更新内容: 本次合并保留当前分支的 dashboard 数据全屏加载态；算力外部数据在 dashboard 快照成功后由 App 后台同步，
          算力页在 token 同步未完成时展示骨架屏和进度，不改变经营总览的顶部/骨架布局。

更新时间: 2026-07-10 15:58:00 CST
更新内容: 客户分页同步从算力页组件挂载流程提升到 App 后台流程：`/api/compute-data` 成功后立即按
          `/api/compute-customers?page=&pageSize=200` 循环同步客户明细，用户未进入算力页时也会后台加载；
          算力页只接收并展示客户同步状态，避免进入页面才开始拉客户。

更新时间: 2026-07-09 21:15:00 CST
更新内容: 新增 `/api/compute-customers` 分页接口，算力页进入后在后台按 200/页循环拉取全量客户列表并增量合并到表格，
          不再受首屏 20 条采样限制；客户表按手机号去重合并，实测发现 `getCustomerBoardList` 按 `sort_type: 1`
          （算力用量）分页时，因用量字段实时变化会导致排名漂移——顺序翻页会出现同一客户跨页重复、另一部分客户
          从未出现的情况（实测 total=4970 时，遍历 25 页拿到 4970 行原始记录，去重后仅剩约 3869 个不同手机号）。
          这是外部接口本身在活跃排序字段上做偏移分页的已知限制，不是前端合并逻辑的 bug；README 里也建议全量客户
          数据改由数据库同步任务增量拉取，而不是页面里实时全量翻页。

更新时间: 2026-07-09 20:08:00 CST
更新内容: token 同步状态条仅在后台同步仍在加载时显示。

更新时间: 2026-07-09 19:52:00 CST
更新内容: 外部算力数据改为首页数据就绪后后台同步；算力页仅在同步未完成时显示状态条；客户明细实时只取 20 条。

更新时间: 2026-07-09 19:32:00 CST
更新内容: 外部算力数据改为进入算力页后按需读取；客户明细实时只取 50 条；补充原始 API 返回格式供建表参考。

更新时间: 2026-07-09 19:05:00 CST
更新内容: 客户明细恢复为首屏页加载以缩短打开时间；前端只在 dashboard-data 失败时回退 compute-data；趋势缺失日期使用本地历史占位补齐。

更新时间: 2026-07-09 18:18:00 CST
更新内容: 补齐全量客户分页、回复率百分比归一、组件级消耗映射，以及前端仅使用真实外部趋势派生月/年视图的说明。

更新时间: 2026-07-09 17:55:00 CST
更新内容: 外部算力接口按真实 Network 行为改为 GET query 请求；base/path 同时带 `/csrc` 时服务端会去重。

更新时间: 2026-07-09 17:45:00 CST
更新内容: 前端在全量 dashboard 成功后仍会读取 `/api/compute-data` 覆盖 token/算力模块；外部接口 path 支持环境变量配置。

更新时间: 2026-07-09 17:28:00 CST
更新内容: 明确外部算力接口失败不会阻塞 `/api/dashboard-data`，本地 MySQL 快照会继续返回。

更新时间: 2026-07-09 17:05:00 CST
更新内容: 增加 `/api/compute-data` 独立算力接口说明，支持全量 MySQL 快照失败时只回退加载 token/算力数据。

更新时间: 2026-07-09 16:18:00 CST
更新内容: 新增外部算力看板 API 接入说明，记录服务端环境变量、接口路径和字段映射方式。

## 接入方式

算力页默认仍可使用本地 MySQL 的算力事实表聚合结果。若服务端环境同时提供以下变量，则服务端会调用外部算力看板接口，并用外部返回覆盖快照中的算力模块：

```text
COMPUTE_API_BASE_URL
COMPUTE_API_TOKEN
COMPUTE_PLATFORM_BOARD_PATH
COMPUTE_CUSTOMER_BOARD_PATH
```

`COMPUTE_API_BASE_URL` 应指向外部服务的 API base，例如带 `/csrc` 的地址。`COMPUTE_API_TOKEN` 只在 Node 服务端读取，并作为 `x-token` 请求头发送；前端不会直接读取或传递该 token。
`COMPUTE_PLATFORM_BOARD_PATH` 和 `COMPUTE_CUSTOMER_BOARD_PATH` 可选；如果真实页面 Network 里看到的接口路径与默认值不同，就用这两个变量覆盖。

算力数据读取路径（2026-07-16 起全部改为直读本地库，外部接口仅由同步脚本调用）：

- `/api/dashboard-data`：只生成本地 MySQL 经营快照，不再实时调用外部算力接口；这是前端首屏的优先读取入口。
- `/api/compute-data`（`server/computeDb.js`）：直读每日 `npm run sync:compute` 同步落库的算力表（`fact_compute_platform_period`、`fact_compute_customer_summary_period`、`fact_compute_usage_daily`、`fact_compute_level_deduct_period`、`fact_compute_usage_range_period`、`fact_compute_customer_snapshot`、`fact_opening_account_daily`），返回 `computeOverview`、`computeUsageTrend`、`computeVersionConsumption`、`computeUsageDistribution`、`computeCustomerRows`（排行 20 条采样）、`computeResourceHealth`，SQL 与 `/api/dashboard-data` 的算力段互为镜像，口径一致。首页开户卡使用的 `computeOverview.monthOpeningCustomers`（北京时间 D-1 所在报告月内 `SUM(opening_count)`）与 `yesterdayOpeningCustomers`（严格取 D-1）来自 `fact_opening_account_daily`。前端在 `/api/dashboard-data` 成功后后台调用该接口。接口返回 200 前会校验平台汇总、客户汇总和日趋势均存在；客户总数大于 0 时还要求客户快照存在；四类来源的最新日期必须一致，且最新日不得早于北京时间 D-2。缺失、错窗或过期时返回 503 和 `syncStatus`，提示运行同步脚本，不向前端发送半残指标。
- `/api/compute-customers?page=&pageSize=`（`server/computeDb.js`）：直读 `fact_compute_customer_snapshot` 中不晚于 D-1 的最新快照日并分页，返回 `{ rows, total, page, pageSize }`（含 `salesOwner`/`successOwner` 真实负责人）。`App` 在 `/api/compute-data` 就绪后，于后台按 `pageSize=200` 从 `page=1` 开始循环调用该接口，每页到达后立即按手机号合并进客户表（不整体替换、不阻塞其它区块渲染），直到某页返回的行数少于 `pageSize` 或已合并数量达到 `total` 为止。该流程不依赖算力页是否已经打开；算力页只展示同步状态和已合并结果。
- `POST /api/compute-sync`（`server/computeSyncScheduler.js` 的 `handleComputeSyncRequest`，需要 `canWriteBusinessData` 权限）：手动触发一次与每日定时任务相同的外部算力 API 拉取 + 落库（`runScheduledComputeSync`）。未配置外部算力接口时返回 503；已有同步在进行中时返回 409（模块级变量防止并发重复拉取/写入）；成功后返回落库结果 JSON。系统管理 → 全量数据管理页的“手动同步 token 用量”按钮（`AdminDataPage.jsx`）调用该接口，成功后通过 `onComputeSyncComplete` 回调 `App.jsx` 重新加载 `/api/compute-data` 并重置算力页客户分页同步状态。

## 客户明细的分页陷阱（2026-07-27）

`getCustomerBoardList` 按用量降序返回，而零消耗客户全部并列且没有稳定 tiebreaker。翻页时行会在页与页之间漂移：实测近 7 天窗口 5082 条按 500/页翻 11 页，去重后只剩 3744 个唯一客户，**漏采 26%**，且漏掉的几乎全是零消耗客户——正是健康分最关心的那一批。

同步脚本因此改为**单次大页请求**（`page_size` 取配置值与 20000 的较大者），不分页就没有漂移；实测一次返回 5082 条不到 1 秒。若返回行数少于接口给出的 `total`，直接抛错终止，不静默落一份残缺快照。

## 健康分相关接口（2026-07-27 接入）

这两个接口来自服务管理系统「客户管理」菜单，不在原交接文档 `token_usage_api_readme.md` 中：

```text
GET /api/v1/recharge/history?page=&page_size=
GET /api/v1/power/unused-customers?page=&page_size=&account_level=&start_date=&end_date=&nick_name=&phone=&shop_name=&sales_manager=&customer_manager=
```

- `recharge/history`：算力充值流水，`user_id` 可与客户明细直接关联（实测匹配率 97.4%）。**单页上限 10 万**。返回 `user_id / recharge_amount / before_recharge_amount / after_recharge_amount / recharge_type / created_at / recharge_account`（未脱敏手机号）`/ recharge_account_name / account_level / recharge_user`。**只有 `recharge_type = 充值点数` 是算力充值**，其余约 93% 是「充值千牛商品同步余额」；流水中还有负数扣减与 0 值记录，聚合时必须同时过滤类型与金额符号。接口按时间倒序返回，同步脚本翻到超出 365 天即停，不遍历全部 60 万条历史。
- `power/unused-customers`：窗口内未消耗算力的客户，**日期参数是 `YYYY-MM-DD` 字符串而不是 unix 时间戳**，**单页上限 100**（超过返回空列表且 `total` 变为 undefined）。取它只为拿 `last_used_date`——算力看板本身不提供最后使用日期。另返回 `remark` / `web_remark` 运营备注与 `customer_management_id`。翻页有轻微漂移，按 `user_id` 去重。

两者任一失败都不阻断主流程落库，对应字段留空即可，健康分会自动退到次级基准。指标定义见 `compute-customer-health-score.md`。

**开通时间与服务到期日来自客户管理列表**（2026-07-28 接入）：

```text
POST /api/v1/customer-management/get-list
body: { page, page_size, sort_type }   ← sort_type 必填，缺了返回 status_code 400
```

注意这条是 **POST + JSON body**，与看板的 GET query 不是一套控制器（路径也是 kebab-case）。
单页无上限，一次取全 5,742 条避免分页漂移。按 `user_id` 关联，实测匹配率 **100%**（1509/1509）。

只取两个字段：`created_at`（开通时间，带时分秒，落库只留日期）与
`service_expiration_time`（服务到期日，与当日比较即可判过期，不需要单独的状态字段）。
返回里还有 `status`（3≈已过期 / 1≈有效）、`balance_power`、`assigned_accounts` 等，当前未采用。

页面数据新鲜度等于最近一次 `npm run sync:compute` 的落库时间（当前按每日执行设计）。允许 D-2 作为定时任务短暂延迟的容忍线；早于 D-2 即视为过期。算力加载状态为错误时，页面只展示接口错误，不读取或渲染 `src/data/mock.js` 中的内置示例指标。外部接口的实时请求逻辑仍保留在 `server/computeApi.js`，仅供同步脚本和排查外部接口配置使用，不再参与页面加载。

## 外部接口

服务端用 GET query 调用两个接口，请求头携带 `x-token`：

```text
GET /api/v1/customer-management/getPlatformBoard
GET /api/v1/customer-management/getCustomerBoardList
```

这两个路径是默认值。若当前真实页面使用其它 path，在 `.env.local` 中设置 `COMPUTE_PLATFORM_BOARD_PATH` / `COMPUTE_CUSTOMER_BOARD_PATH` 即可替换，不需要改代码。`COMPUTE_API_BASE_URL` 和 path 如果同时包含 `/csrc`，服务端会按单个 `/csrc` 拼接，避免出现 `/csrc/csrc/...`。

`getPlatformBoard` 使用 `{ start_time, end_time }`，提供算力总容量、新增算力、消耗算力、近 30 日用量趋势和容量趋势。

`getCustomerBoardList` 使用客户筛选、分页和排序参数，当前看板默认按算力用量排序，实时只读取 20 条客户明细用于表格排行，并保留接口返回的 `total` 作为接口侧客户总数。该接口提供客户数、客户算力用量/余额、新开客户/店铺、平均回复率、版本消耗、用量区间分布和客户明细排行。`/api/compute-data` 会对该接口发起三类请求：截至北京时间 D-1 的近 30 个完整日窗口用于算力页概览和客户排行；本月首日至 D-1 窗口只取 `new_customer_num` 作为本月开户卡；D-1 单个完整日窗口只取 `new_customer_num` 作为昨日开户卡。后续完整客户历史应由数据库同步任务增量写入，再由看板查询本地库。客户表展示的是分页明细按手机号合并后的去重结果，和接口汇总的 `customer_num`/`total` 不是同一个口径；若接口按实时用量排序时发生分页漂移，去重后明细数会小于接口总客户数。

## 定时落库脚本

生产环境（`node server.js`，含阿里云容器）已内置定时器（`server/computeSyncScheduler.js`）：
服务启动后每天北京时间 00:10 自动执行同步，等价于 `npm run sync:compute --backfill-openings` 的本月范围——
除常规落库外，还按本月 1 日至昨日逐日回填开户数，停机漏跑的日子会在下一次运行时自动补齐
（跨月缺口仍需手动 `--opening-start/--opening-end` 补数）。失败后 30 分钟重试一次；
未配置 `COMPUTE_API_BASE_URL`/`COMPUTE_API_TOKEN` 时自动跳过。开发环境（vite）不启动定时器。

手动/初始化同步仍可随时执行：

```bash
npm run sync:compute -- --page-size=500
```

脚本默认读取北京时间报告月首日至 D-1 23:59:59 的完整窗口；每月 1 日会把上月作为报告月，避免产生起点晚于终点的空窗口。它分页拉取 `getCustomerBoardList` 客户明细并写入本地 MySQL，还会单独请求 D-1 00:00:00-23:59:59 的 `new_customer_num`，写入 `fact_opening_account_daily`，供开户数二级弹窗按真实日粒度展示。写入使用 upsert/替换同日同来源，重复执行不会重复造数；同一报告日再次执行时，周期汇总表会先清理旧 `end_time` 快照，只保留最终版本。客户快照的 dedup key 为 `snapshot_date + phone + nick_name + level`；接口未返回 `level` 时统一写入 0，避免 MySQL 唯一键因为 NULL 失效。该 key 保留同一客户名在试用版和正式版之间的合法差异，不把不同版本强行合并。

一次性回填当前月逐日开户数：

```bash
npm run sync:compute -- --page-size=500 --backfill-openings
```

也可指定回填日期范围：

```bash
npm run sync:compute -- --page-size=500 --backfill-openings --opening-start=2026-07-01 --opening-end=2026-07-15
```

回复率字段如果以 0-1 小数返回，会在服务端统一换算为 0-100 百分比，避免前端风险判断和展示把 0.69 当作 0.69%。

## 金额字段的单位：积分 vs 底层计费单位

**接口每个金额字段都返回两份**，`xxx` 和 `xxx_points`：

```json
{ "deduct": 5610000, "deduct_points": 1122000,
  "pool": 3062524664, "pool_points": 612504932.8 }
```

实测 `xxx / xxx_points` **恒等于 5.000000**——平台看板、客户看板、逐日明细、版本消耗、
单客户行，五个来源无一例外。也就是 **1 积分 = 5 个底层计费单位**，
后台管理系统（`/lmr/hmanager/#/computingDashboard`）展示的是 `_points`。

**带 `_points` 后缀的那个才是业务口径**，同步层一律读它。少数字段没有 `_points` 兄弟
（`total`、`incr`、`balance_power`、充值流水的 `before_recharge_amount` /
`after_recharge_amount`），按同一汇率折算——依据是 `balance_power` 与 `pool` 在 4,552 个
客户上逐一相等、与 `pool_points` 零个匹配，说明它跟的是底层单位那一套。

`computeTokenUsageSync.js` 的 `pointsOf()` 封装了这个规则，并在两者都存在时校验汇率仍是 5，
不是就抛错——接口哪天改了口径，宁可同步失败也不要静默出一份 5 倍的数。

历史遗留：2026-07-29 之前落库的数据是底层单位，由迁移 `20260729_compute_points_unit`
一次性除以 5（幂等，只动金额列，人数/回复率/日期不动）。

## 快照字段

外部返回会映射到现有前端字段：

```text
computeOverview
computeUsageTrend
computeVersionConsumption
computeUsageDistribution
computeCustomerRows
computeResourceHealth
```

`computeOverview` 在外部接口模式下还会包含 `yesterdayOpeningCustomers` 和 `monthOpeningCustomers`，用于覆盖经营总览首页的“昨日开户数”和“本月开户数”。`todayOpeningCustomers` 只作为滚动升级兼容字段暂时保留，值与昨日字段相同。

因此前端 `ComputeUsagePage` 不需要直接知道外部接口；它读取 `App` 后台同步后写入的运行时快照，并接收同步状态用于展示进度。
当前合并版本中，本地 MySQL dashboard 快照失败时应用仍显示 dashboard 数据错误态；`/api/compute-data` 可单独用于排查外部算力接口配置。

算力页前端客户卡片口径：账号类型筛选展示接口返回的全部版本。高用量、低用量、零用量、低余额和低回复经营判断均排除免费版、个人版和试用版。高用量客户 = 可纳入经营判断账号中积分用量不低于 8 万点；低用量客户 = 可纳入经营判断账号中积分用量不高于 2,000 点，仅用于经营判断和表格标签，不再展示为顶部 KPI 卡片；低余额客户 = 可纳入经营判断账号中有实际用量，且积分余额不高于 20 万点，或余额/当前用量不高于 3。（三个阈值 2026-07-29 随单位折算同步除以 5——口径变了门槛没变，等于把标准悄悄收严 5 倍。）顶部 KPI 不再展示低余额客户；经营判断区保留供需差、日峰值、低用量客户、零用量分布，并新增高用量客户与低余额客户小卡，六个小卡按三列两行展示；低余额小卡支持点击后跳到客户明细并自动筛选低余额客户；经营判断的健康/不健康改用低用量客户数量和占比判断。

`computeResourceHealth` 使用外部接口中的 `ocr_deduct`、`voc_deduct`、`video_deduct`、`reply_intercept_deduct`、`dialogue_test_deduct` 派生组件级 token 消耗构成。前端日维度优先使用外部接口返回日期的数据；接口未覆盖的日期继续使用本地历史占位补齐，避免月/年趋势因为外部接口只有短窗口而断档。

### 日度消耗分类只覆盖约 3%

`last_30_day_details` 每行都带上述五个增值功能的日度金额，但**其余消耗没有任何分类字段**。实测 2026-07-28：当日消耗 1,122,376 积分，OCR 15,427 + VOC 16,518 + 视频 445 + 回复拦截 0 + 对话测试 0 = 32,390，只占 **2.89%**。

因此「日度积分用量趋势」按类型堆叠时，差额单列为 **主对话消耗**——它是残差，不是某个产品功能，不能安产品名。

`reply_intercept_deduct`（自动回复/回复拦截）确有日度数据但极小且已归零：2026-06-30 为 2,019 点、07-01 为 9,249 点，**07-10 之后每天都是 0**。图上几乎不可见是事实而非漏采，排查前先看这一条。周期级 `reply_intercept_deduct` 30 天合计 21,070 点，同样是 0.06% 量级。

## 原始外部 API 返回格式

外部接口通常会包一层状态字段，真实数据在 `data` 中：

```json
{
  "status_code": 200,
  "message": "success",
  "data": {}
}
```

`getPlatformBoard` 的 `data` 结构：

```json
{
  "total": 2650773741,
  "incr": 449249887,
  "deduct": 139751667,
  "reply_intercept_deduct": 195636,
  "dialogue_test_deduct": 0,
  "last_30_day_details": [
    {
      "date": 20260630,
      "deduct": 5360000,
      "incr": 0,
      "ocr_deduct": 120294,
      "voc_deduct": 112388,
      "video_deduct": 5,
      "reply_intercept_deduct": 1,
      "dialogue_test_deduct": 0
    }
  ],
  "last_30_day_pool": [
    {
      "date": 20260630,
      "pool": 26000000
    }
  ]
}
```

`getCustomerBoardList` 的 `data` 结构：

```json
{
  "customer_num": 5558,
  "deduct": 34186157,
  "pool": 2650773741,
  "avg_ai_reply_rate": 0.704,
  "new_customer_num": 52,
  "new_shop_num": 1174,
  "video_deduct": 5245,
  "voc_deduct": 2248780,
  "customer_list": {
    "total": 4905,
    "list": [
      {
        "phone": "150****1491",
        "nick_name": "一本官方旗舰店",
        "level": 8,
        "sales_manager": "雪姐",
        "customer_manager": "龙涛",
        "deduct": 2010190,
        "pool": 7783896,
        "avg_ai_reply_rate": 0.81,
        "video_deduct": 88,
        "voc_deduct": 1200
      }
    ]
  },
  "level_deduct_details": {
    "total": 110,
    "details": [
      { "level": 6, "deduct": 37 }
    ]
  },
  "range_customer_details": {
    "total": 105,
    "details": [
      { "range": "算力用量=0", "num": 75 },
      { "range": "算力用量>10000", "num": 10 }
    ]
  }
}
```
