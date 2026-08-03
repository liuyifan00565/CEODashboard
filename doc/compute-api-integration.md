# Compute API Integration

更新时间: 2026-08-03 CST
更新内容: 积分客户明细移除手机号展示列；手机号仍保留在接口数据、去重合并和旧快照身份回退逻辑中。

更新时间: 2026-08-03 CST
更新内容: 积分客户明细将主因、风险标签和建议动作合并为单一经营判断；删除页面固定阈值风险画像与行染色，
          正式健康、试用七档、过期续签和正式版未启用统一读取健康模型结论。

更新时间: 2026-08-03 CST
更新内容: 积分首包改为身份确认后与经营总览并行预加载；客户健康数据每页上限提高到 10,000，当前全量客户
          只执行一次 180 天聚合，前端在全量完成后只计算一次健康分；积分组件后台常驻预渲染，菜单切换
          只改变可见性，不再重新挂载健康面板和图表。

更新时间: 2026-07-31 CST
更新内容: 平台同步不再写入任何试用版、正式版或其它版本的开户日报。夜间任务只有在积分窗口和 D-1
          账号等级快照同时存在时才算完成；账号快照阶段失败会在 30 分钟后重试，以保证相邻日转化识别。

更新时间: 2026-07-31 CST
更新内容: “系统管理 → 全量数据管理”的手动入口按真实任务范围更名为“积分、客户与转化同步”。
          `POST /api/compute-sync` 除积分事实外，还同步平台账号、账号日级与等级快照，并执行
          试用转正式识别；页面会刷新积分与经营数据，并把账号阶段失败显示为部分成功。

更新时间: 2026-07-27 CST
更新内容: 内置定时同步触发时间由北京时间 00:10 改为 06:00。00:10 距 D-1 收盘仅 10 分钟，上游平台尚未
          完成 D-1 日聚合，`last_30_day_details` 的 D-1 行缺失/为 0，导致每次把 D-1 落成空值并写入
          `fact_compute_platform_period` 完成标记，当日不再补跑，形成永远滞后一天的空尾；06:00 已在上游
          收盘之后可拿到 D-1 真实数据。

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17，积分事实表与同步脚本落库改为读写本地 Postgres；
          外部积分接口调用方式不变。

更新时间: 2026-07-20 10:45:00 CST
更新内容: `/api/compute-data` 新增本地终态快照完整性校验：平台汇总、客户汇总、日趋势必须齐全，
          有客户时必须存在客户快照，各来源最新窗口必须一致且不得落后北京时间两天以上；不满足时
          返回 503，前端展示同步异常并停止渲染内置示例指标。

更新时间: 2026-07-20 CST
更新内容: 系统管理 → 全量数据管理页新增“积分 token 用量同步”区块和“手动同步 token 用量”按钮
          （`canWriteBusinessData` 权限可见），点击调用新增的 `POST /api/compute-sync`
          （`server/computeSyncScheduler.js` 的 `handleComputeSyncRequest`，复用 `requireWriteBusinessData`
          鉴权），与每日定时任务共享同一个 `runScheduledComputeSync` 逻辑（同一份外部 API 拉取 + 落库代码，
          防并发用模块级 in-flight 标记，同时只允许一次同步在跑）。同步成功后回调
          `App.jsx` 的 `handleComputeSyncComplete` 重新拉取 `/api/compute-data` 并重置积分页客户分页同步状态，
          切回积分用量分析页即可看到刷新后的数据。

更新时间: 2026-07-17 11:45:00 CST
更新内容: 实时看板与定时落库统一截止到北京时间 D-1 完整日；首页日卡改为“昨日开户数”，月累计只统计到 D-1。

更新时间: 2026-07-17 10:32:43 CST
更新内容: 生产服务内置积分同步定时器（server/computeSyncScheduler.js，每天北京时间 00:10，失败 30 分钟重试
          一次），定时运行含报告月逐日开户数回填实现停机自愈；`npm run sync:compute` 保留用于手动初始化与
          跨月补数。已按 2026-06-01 至 2026-07-16 完成一次开户数历史回填（覆盖当月合计与上月环比所需范围）。

更新时间: 2026-07-16 22:04:08 CST
更新内容: `/api/compute-data` 与 `/api/compute-customers` 改由 `server/computeDb.js` 直读每日同步落库表，
          页面加载不再实时请求外部积分平台（原先 4 个外部请求 + 客户列表逐页外部拉取，单请求超时 8s，
          现在本地查询毫秒级返回）；外部接口请求逻辑保留在 `computeApi.js`，仅供 `npm run sync:compute` 使用。

更新时间: 2026-07-16 20:42:00 CST
更新内容: 积分页经营判断中的高用量、低用量、零用量和低余额客户改为排除免费版、个人版和试用版；
          账号类型筛选与客户明细仍展示全部版本。

更新时间: 2026-07-16 18:50:00 CST
更新内容: 积分页高用量、低用量、低余额用户均改为按全部版本统计。

更新时间: 2026-07-16 17:15:00 CST
更新内容: 首页开户卡把“今日开户数”改为“昨日开户数”；`/api/compute-data`
          输出 `yesterdayOpeningCustomers`，窗口为昨日 00:00:00-23:59:59，
          本月开户数窗口同步改为本月 1 日至昨日 23:59:59。

更新时间: 2026-07-29 CST
更新内容: 开户数不再走本接口。实测 `new_customer_num` 是「当日开通且查询时仍未到期」的衰减存量，
          口径改由 `dim_platform_account.opened_at` 推导（见 platform-account-table.md），
          `--backfill-openings` / `--opening-start` / `--opening-end` 参数一并移除。

更新时间: 2026-07-16 14:24:00 CST
更新内容: `npm run sync:compute` 常规同步会写入昨日真实开户数到 `fact_opening_account_daily`；
          一次性回填可用 `--backfill-openings` 按日拉取当前月每天 `new_customer_num`。

更新时间: 2026-07-16 16:58:00 CST
更新内容: 积分页统计判断限定启航版、卓越版、定制版、创世版四类客户，账号类型筛选仍展示全部版本。

更新时间: 2026-07-16 16:52:00 CST
更新内容: 积分页顶部移除低余额客户卡片，经营判断区六个小卡三列两行展示，并保留低余额点击筛选。

更新时间: 2026-07-16 16:45:00 CST
更新内容: 积分页顶部移除低余额客户卡片，经营判断区展示高用量和可点击低余额小卡。

更新时间: 2026-07-16 14:40:00 CST
更新内容: 积分页顶部移除低用量客户卡片，低用量仍保留为经营判断口径；顶部只保留低余额客户卡片。

更新时间: 2026-07-16 14:25:00 CST
更新内容: 积分页账号类型筛选与低余额/低用量卡片统一限定为定制、启航、至尊、卓越四类客户。

更新时间: 2026-07-16 13:05:00 CST
更新内容: 积分页客户卡片口径调整为低用量（排除试用版）和低余额；低余额卡片联动客户明细筛选，
          并在文档中明确客户表去重数与接口总客户数可能不一致。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 新增 `npm run sync:compute` 外部积分 API 落库脚本说明；客户快照去重键升级为
          `snapshot_date + phone + nick_name + level`，缺失版本等级统一按 0 落库。

更新时间: 2026-07-16 12:06:00 CST
更新内容: `/api/compute-data` 首页开户卡口径统一为本月自然月至当前时间和今日至当前时间，
          同步脚本默认窗口同步调整为本月自然月至当前时间。

更新时间: 2026-07-16 10:28:55 CST
更新内容: `/api/compute-data` 调用 `getCustomerBoardList`，用本月自然月至当前时间和今日至当前时间
          `new_customer_num` 输出 `monthOpeningCustomers` / `todayOpeningCustomers`，首页开户卡不再由客户总数或零用量客户数推导。
          （2026-07-29 起首页开户卡改读账号维表口径，此处仅保留算力页自身的字段说明。）

更新时间: 2026-07-10 16:46:00 CST
更新内容: 本次合并保留当前分支的 dashboard 数据全屏加载态；积分外部数据在 dashboard 快照成功后由 App 后台同步，
          积分页在 token 同步未完成时展示骨架屏和进度，不改变经营总览的顶部/骨架布局。

更新时间: 2026-07-10 15:58:00 CST
更新内容: 客户分页同步从积分页组件挂载流程提升到 App 后台流程：`/api/compute-data` 成功后立即按
          `/api/compute-customers?page=&pageSize=200` 循环同步客户明细，用户未进入积分页时也会后台加载；
          积分页只接收并展示客户同步状态，避免进入页面才开始拉客户。

更新时间: 2026-07-09 21:15:00 CST
更新内容: 新增 `/api/compute-customers` 分页接口，积分页进入后在后台按 200/页循环拉取全量客户列表并增量合并到表格，
          不再受首屏 20 条采样限制；客户表按手机号去重合并，实测发现 `getCustomerBoardList` 按 `sort_type: 1`
          （积分用量）分页时，因用量字段实时变化会导致排名漂移——顺序翻页会出现同一客户跨页重复、另一部分客户
          从未出现的情况（实测 total=4970 时，遍历 25 页拿到 4970 行原始记录，去重后仅剩约 3869 个不同手机号）。
          这是外部接口本身在活跃排序字段上做偏移分页的已知限制，不是前端合并逻辑的 bug；README 里也建议全量客户
          数据改由数据库同步任务增量拉取，而不是页面里实时全量翻页。

更新时间: 2026-07-09 20:08:00 CST
更新内容: token 同步状态条仅在后台同步仍在加载时显示。

更新时间: 2026-07-09 19:52:00 CST
更新内容: 外部积分数据改为首页数据就绪后后台同步；积分页仅在同步未完成时显示状态条；客户明细实时只取 20 条。

更新时间: 2026-07-09 19:32:00 CST
更新内容: 外部积分数据改为进入积分页后按需读取；客户明细实时只取 50 条；补充原始 API 返回格式供建表参考。

更新时间: 2026-07-09 19:05:00 CST
更新内容: 客户明细恢复为首屏页加载以缩短打开时间；前端只在 dashboard-data 失败时回退 compute-data；趋势缺失日期使用本地历史占位补齐。

更新时间: 2026-07-09 18:18:00 CST
更新内容: 补齐全量客户分页、回复率百分比归一、组件级消耗映射，以及前端仅使用真实外部趋势派生月/年视图的说明。

更新时间: 2026-07-09 17:55:00 CST
更新内容: 外部积分接口按真实 Network 行为改为 GET query 请求；base/path 同时带 `/csrc` 时服务端会去重。

更新时间: 2026-07-09 17:45:00 CST
更新内容: 前端在全量 dashboard 成功后仍会读取 `/api/compute-data` 覆盖 token/积分模块；外部接口 path 支持环境变量配置。

更新时间: 2026-07-09 17:28:00 CST
更新内容: 明确外部积分接口失败不会阻塞 `/api/dashboard-data`，本地 MySQL 快照会继续返回。

更新时间: 2026-07-09 17:05:00 CST
更新内容: 增加 `/api/compute-data` 独立积分接口说明，支持全量 MySQL 快照失败时只回退加载 token/积分数据。

更新时间: 2026-07-09 16:18:00 CST
更新内容: 新增外部积分看板 API 接入说明，记录服务端环境变量、接口路径和字段映射方式。

## 接入方式

积分页默认仍可使用本地 Postgres 的积分事实表聚合结果。若服务端环境同时提供以下变量，则服务端会调用外部积分看板接口，并用外部返回覆盖快照中的积分模块：

```text
COMPUTE_API_BASE_URL
COMPUTE_API_TOKEN
COMPUTE_PLATFORM_BOARD_PATH
COMPUTE_CUSTOMER_BOARD_PATH
```

`COMPUTE_API_BASE_URL` 应指向外部服务的 API base，例如带 `/csrc` 的地址。`COMPUTE_API_TOKEN` 只在 Node 服务端读取，并作为 `x-token` 请求头发送；前端不会直接读取或传递该 token。
`COMPUTE_PLATFORM_BOARD_PATH` 和 `COMPUTE_CUSTOMER_BOARD_PATH` 可选；如果真实页面 Network 里看到的接口路径与默认值不同，就用这两个变量覆盖。

积分数据读取路径（2026-07-16 起全部改为直读本地库，外部接口仅由同步脚本调用）：

- `/api/dashboard-data`：只生成本地 Postgres 经营快照，不再实时调用外部积分接口；这是前端首屏的优先读取入口。
- `/api/compute-data`（`server/computeDb.js`）：直读每日 `npm run sync:compute` 同步落库的积分表，并单独读取数据库中已有的 `fact_opening_account_daily` 记录用于兼容开户展示；平台同步不新增或重建这些开户记录。接口返回 `computeOverview`、`computeUsageTrend`、`computeVersionConsumption`、`computeUsageDistribution`、`computeCustomerRows`（排行 20 条采样）和 `computeResourceHealth`。前端在身份确认后立即后台调用，与 `/api/dashboard-data` 并行，不再等待经营总览先完成。接口返回 200 前会校验平台汇总、客户汇总和日趋势均存在；客户总数大于 0 时还要求客户快照存在；各同步来源的最新日期必须一致，且最新日不得早于北京时间 D-2。缺失、错窗或过期时返回 503 和 `syncStatus`，提示运行同步脚本，不向前端发送半残指标。
- `/api/compute-customers?page=&pageSize=`（`server/computeDb.js`）：直读本地账号维表与近 180 天账号日表并分页，返回 `{ rows, total, page, pageSize }`（含健康分输入及 `salesOwner`/`successOwner` 真实负责人）。`App` 在 `/api/compute-data` 就绪后按 `pageSize=10000` 从 `page=1` 开始调用；当前约 5,770 条客户一次返回、一次聚合，超过 10,000 条时才继续下一页。客户行仍按身份键合并，健康分只在全量完成后计算一次；该流程不依赖积分页是否已经打开。
- `POST /api/compute-sync`（`server/computeSyncScheduler.js` 的 `handleComputeSyncRequest`，需要 `canWriteBusinessData` 权限）：手动触发一次与每日定时任务相同的外部积分 API 拉取 + 落库（`runScheduledComputeSync`）。未配置外部积分接口时返回 503；已有同步在进行中时返回 409（模块级变量防止并发重复拉取/写入）；成功后返回落库结果 JSON。系统管理 → 全量数据管理页的“手动同步 token 用量”按钮（`AdminDataPage.jsx`）调用该接口，成功后通过 `onComputeSyncComplete` 回调 `App.jsx` 重新加载 `/api/compute-data` 并重置积分页客户分页同步状态。

页面数据新鲜度等于最近一次 `npm run sync:compute` 的落库时间（当前按每日执行设计）。允许 D-2 作为定时任务短暂延迟的容忍线；早于 D-2 即视为过期。积分加载状态为错误时，页面只展示接口错误，不读取或渲染 `src/data/mock.js` 中的内置示例指标。外部接口的实时请求逻辑仍保留在 `server/computeApi.js`，仅供同步脚本和排查外部接口配置使用，不再参与页面加载。

## 外部接口

服务端用 GET query 调用两个接口，请求头携带 `x-token`：

```text
GET /api/v1/customer-management/getPlatformBoard
GET /api/v1/customer-management/getCustomerBoardList
```

这两个路径是默认值。若当前真实页面使用其它 path，在 `.env.local` 中设置 `COMPUTE_PLATFORM_BOARD_PATH` / `COMPUTE_CUSTOMER_BOARD_PATH` 即可替换，不需要改代码。`COMPUTE_API_BASE_URL` 和 path 如果同时包含 `/csrc`，服务端会按单个 `/csrc` 拼接，避免出现 `/csrc/csrc/...`。

`getPlatformBoard` 使用 `{ start_time, end_time }`，提供积分总容量、新增积分、消耗积分、近 30 日用量趋势和容量趋势。

`getCustomerBoardList` 使用客户筛选、分页和排序参数，当前看板默认按积分用量排序，实时只读取 20 条客户明细用于表格排行，并保留接口返回的 `total` 作为接口侧客户总数。该接口提供客户数、客户积分用量/余额、新开客户/店铺、平均回复率、版本消耗、用量区间分布和客户明细排行。`/api/compute-data` 会对该接口发起三类请求：截至北京时间 D-1 的近 30 个完整日窗口用于积分页概览和客户排行；开户卡已改用账号维表口径，不再请求 `new_customer_num`。后续完整客户历史应由数据库同步任务增量写入，再由看板查询本地库。客户表展示的是分页明细按手机号合并后的去重结果，和接口汇总的 `customer_num`/`total` 不是同一个口径；若接口按实时用量排序时发生分页漂移，去重后明细数会小于接口总客户数。

## 定时落库脚本

生产环境（`node server.js`，含阿里云容器）已内置定时器（`server/computeSyncScheduler.js`）：
服务启动后每天北京时间 06:00 自动执行同步。任务写入 D-1 全量账号等级快照并与前一快照比较识别转化，
不生成 `platform_opening_trial`、`platform_opening_official` 或 `platform_opening_other` 开户日报。
完成标记同时要求积分窗口和 D-1 等级快照；账号阶段失败也会在 30 分钟后重试一次；
未配置 `COMPUTE_API_BASE_URL`/`COMPUTE_API_TOKEN` 时自动跳过。开发环境（vite）不启动定时器。

手动/初始化同步仍可随时执行：

```bash
npm run sync:compute -- --page-size=500
```

脚本默认读取北京时间报告月首日至 D-1 23:59:59 的完整窗口；每月 1 日会把上月作为报告月，避免产生起点晚于终点的空窗口。它分页拉取 `getCustomerBoardList` 客户明细并写入本地 Postgres。开户日报不属于该任务或平台账号任务的写入范围。写入使用 upsert/替换同日同来源，重复执行不会重复造数；同一报告日再次执行时，周期汇总表会先清理旧 `end_time` 快照，只保留最终版本。客户快照的 dedup key 为 `snapshot_date + phone + nick_name + level`；接口未返回 `level` 时统一写入 0，避免 Postgres 唯一键因为 NULL 失效。该 key 保留同一客户名在试用版和正式版之间的合法差异，不把不同版本强行合并。

回复率字段如果以 0-1 小数返回，会在服务端统一换算为 0-100 百分比，避免前端风险判断和展示把 0.69 当作 0.69%。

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
当前合并版本中，本地 Postgres dashboard 快照失败时应用仍显示 dashboard 数据错误态；`/api/compute-data` 可单独用于排查外部积分接口配置。

积分页前端客户明细口径：账号类型筛选展示接口返回的全部版本，表格不展示手机号；手机号仍用于分页明细去重合并，并作为旧快照缺少稳定账号主键时的身份回退字段。表格只保留一个“经营判断”字段：正式客户展示健康模型主因和明细，试用客户展示七档行为结论，过期客户展示续签机会档位与分数，正式版未启用展示对应健康结论；低回复、余额跑道等独立信号随判断展示，不再生成固定阈值的高消耗、低用量、低余额、零用量风险标签或建议动作。顶部“在用账户数”仍排除免费版、个人版、试用版和噪音账号，并从可判断账号中扣减近 30 天零用量客户；此口径不改变接口字段或数据库同步逻辑。

`computeResourceHealth` 使用外部接口中的 `ocr_deduct`、`voc_deduct`、`video_deduct`、`reply_intercept_deduct`、`dialogue_test_deduct` 派生组件级 token 消耗构成。前端日维度优先使用外部接口返回日期的数据；接口未覆盖的日期继续使用本地历史占位补齐，避免月/年趋势因为外部接口只有短窗口而断档。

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
      { "range": "积分用量=0", "num": 75 },
      { "range": "积分用量>10000", "num": 10 }
    ]
  }
}
```
