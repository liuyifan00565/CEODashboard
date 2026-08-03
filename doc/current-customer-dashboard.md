<!-- Update time: 2026-08-03 CST | Update content: Removed 关联账号 and 手机号 from the customer overview table and column picker while preserving phone search and the underlying API contract. -->
<!-- Update time: 2026-07-30 CST | Update content: Added the 免费版本 switch (excludeLevels) that turns 试用版 / 免费版 off wholesale, sitting between 显示列 and 状态 in the filter bar. -->
<!-- Update time: 2026-07-30 CST | Update content: 成交版本占比 now uses the trial-to-paid conversion date from the detector unioned with presale deal_at, replacing the opened_at rule (47% of measured deals fell in the wrong month); the adjacent channel panel now shows conversion channel composition. -->
<!-- Update time: 2026-07-29 CST | Update content: Current-trial distribution now counts every opening month while requiring normal status and an unexpired service date; unresolved sales owners remain unassigned. -->
<!-- Update time: 2026-07-28 CST | Update content: Replaced the sort dropdown with click-to-sort headers (sortField/sortDir), made 累计用量 sortable, and added the three-way status filter. -->
<!-- Update time: 2026-07-28 CST | Update content: Refresh button now runs an incremental upstream sync for new accounts; header splits 数据截至 / 新客户已更新至 and the UTC timestamp offset was fixed. -->
<!-- Update time: 2026-07-28 CST | Update content: Page now reads dim_platform_account from the nightly sync instead of proxying the upstream API; shop-name filter retired. -->
<!-- Update time: 2026-07-28 CST | Update content: Added the daily snapshot pipeline, atomic snapshot/deal persistence, trial-to-paid deal rule, sales alias channel attribution, and how the presale dashboard consumes them. -->
<!-- Update time: 2026-07-28 CST | Update content: The current-trial chart excludes accounts expired on the latest level date; the active deal chart reads paid accounts from dim_platform_account by upstream opening time. -->
<!-- Update time: 2026-07-28 CST | Update content: Exact roster names determine channels, while unconfirmed temporary aliases remain unassigned. -->
<!-- Update time: 2026-07-27 CST | Update content: Added the live current-customer dashboard, server-side upstream proxy, and field contract. -->

# Current Customer Dashboard

## Purpose

The dashboard navigation includes a separate `当前客户` page. It is intentionally distinct from:

- `积分用量分析`, which reads the latest completed synchronized compute snapshot from PostgreSQL.

`当前客户` lists platform accounts — the customer-management system's own records — rather than the contract customer master.

## Data source (changed 2026-07-28)

The page reads `dim_platform_account` from the local PostgreSQL database, refreshed by the nightly 06:00 Beijing compute sync. It no longer calls the upstream customer-management API on page load, so freshness is D-1 and the page header states 数据截至 with the sync timestamp instead of 实时读取.

`GET /api/current-customers` is served by `server/platformAccountDb.js`. The query contract is unchanged, so the browser code is untouched; `fetchedAt` now carries `MAX(synced_at)`.

## Refresh button (changed 2026-07-28)

The header button is 刷新新客户 and posts to `POST /api/current-customers/refresh`. It previously read 刷新数据 but only re-ran the local query, so it could never return anything the nightly sync had not already stored.

It now runs an incremental upstream sync in **~1.5s**: it pulls the newest `get-list` page (开通时间降序), inserts accounts opened since `MAX(opened_at)`, and refreshes profile plus 积分余额 / 昨日用量 / 近 7 日用量 for that newest batch. It is deliberately **not** a full sync — a full run costs ~10.5 minutes, dominated by the lifetime-usage board pass.

It therefore does not refresh 近 30 日用量, 累计用量 or 平均回复率 for anyone, nor balances for accounts outside the newest page. Those still move only on the nightly 06:00 job. See `platform-account-table.md` for the column split and the watermark paging rule.

## Sorting and the expiry filter (changed 2026-07-28)

The 排序 dropdown was removed. Every displayed column header is now a sort control. The first click on a column sorts descending; clicking the same column again alternates ascending/descending. There is no third "unsorted" state. The active column shows ↓/↑ and carries `aria-sort`.

累计用量 (`usage_total_points`) is sortable, as are the other previously unreachable columns — 本月用量, 平均回复率, 较前日, 状态, 服务到期日期 and the text columns.

The browser contract changed accordingly: `sortType` (an opaque 1–10 enum pairing field and direction) is replaced by `sortField` + `sortDir`. **This is only the local browser→API contract.** `currentCustomersApi.js` still sends `sort_type` upstream — that parameter belongs to the upstream `get-list` endpoint and is untouched.

`sortField` is whitelisted against `SORT_COLUMNS` in `server/platformAccountDb.js` (key → SQL expression) and `sortDir` collapses to `ASC`/`DESC`; neither is ever interpolated. Two details in that map:

- **较前日** has no stored column. It sorts on the same ratio the page renders, `CASE WHEN usage_prev_day_points = 0 THEN NULL ELSE (usage_yesterday_points - usage_prev_day_points)::numeric / usage_prev_day_points END`, so rows with no previous day sink instead of counting as zero.
- **Text columns** are `NOT NULL DEFAULT ''`, so blanks are empty strings, not NULL, and `NULLS LAST` alone does not move them. They sort through `NULLIF(col, '')` so the rows the table draws as 「—」 sink in both directions rather than filling the first ascending page.

All sorts append `NULLS LAST` and keep the existing `account_id DESC` tie-breaker.

### Status filter

Three toggle buttons sit immediately left of the search box: 正常 (`status = 1`), 已停用 (`status = 0`) and 已过期 (`status = 3`). All three start selected, so the page's initial view is unchanged. Each button independently adds or removes its status from the `statuses` request parameter.

The buttons reuse `statusMeta` — the same function that renders the 状态 column's badges — so label and colour cannot drift between filter and table. Colours follow the reserved status semantics in `agent-docs/ui-rules.md`: 正常 green (`--good`), 已过期 rose (`--warn`), 已停用 neutral (`--muted`). Unselected buttons keep only an outline and muted text; selected ones take their tone plus a 12% wash of it.

Server-side behaviour in `buildPlatformAccountQuery`:

- **All three selected → no WHERE condition at all.** Not `status IN (1, 0, 3)`. If upstream ever introduces a status outside `{0, 1, 3}`, the default view still shows those rows; they can only be excluded by the user actively narrowing the filter.
- **A subset → `status IN (…)`** with values bound as parameters and filtered against the `FILTERABLE_STATUSES` whitelist, so nothing else reaches the query.
- **None selected → `WHERE false`**, an honest empty list. Falling back to "show everything" would make the filter look broken.

The filter uses the upstream `status` flag rather than `expires_at < CURRENT_DATE`. The two nearly agree — of 4,002 rows with `status = 3`, 3,996 also have a past `expires_at` — but the 6 that differ expire *today*. Upstream already flags those expired and the 状态 column renders that same field, so the accepted trade-off is that same-day expiries read as expired up to a day early, rather than having two competing definitions of "expired" on one page.

### Free-tier switch (added 2026-07-30)

免费版本 sits between 显示列 and 状态 and holds two toggle buttons, 试用版 (`level = 2`) and 免费版 (`level = 5`). Both start on, so the initial view is unchanged; turning one off removes that level from the list, from 符合条件客户 and from every 本页 aggregate, because the exclusion runs in the same SQL the page is paged from. Nothing is persisted — the switch resets to "both on" on reload, unlike 显示列, which is the page's only localStorage key.

The buttons share `.cc-status-filter`'s geometry, off/on treatment and the 12% tone wash, and take their tone from the table's version badges (`--brand-ice` for 试用版, `--muted` for 免费版) so filter and table agree.

Server-side, the page sends `excludeLevels` and `buildPlatformAccountQuery` adds `level NOT IN (…)` with the values bound and filtered against `EXCLUDABLE_LEVELS` (`[2, 5]`). No other level can be excluded through the parameter — a paid tier must not be removable from the list by a query string. Empty or absent means both stay on and no condition is added.

`excludeLevels` and the 版本 dropdown stack as two independent conditions rather than one overriding the other. Selecting 试用版 in the dropdown while 试用版 is off yields `level = 2 AND level NOT IN (2)` — an empty list, the same honest-empty behaviour as clearing every status.

### Layout

The page header bar was removed. The title was redundant with the sidebar (the region keeps its accessible name from `<section aria-label="当前客户看板">`), and its remaining contents moved into the filter card: the button becomes the last grid column at the right end (the sixth then, the seventh since 免费版本 was added), and the freshness line plus the refresh result sit in a full-width caption row (`.cc-filters__status`) directly beneath it. This drops one card and about 78px of vertical space while keeping the button next to its own status text.

查询 and 刷新新客户 end up adjacent but do very different things — one filters local rows, the other calls upstream. 查询 keeps the brand-violet primary style (`--control-solid`); 刷新新客户 drops to the glass secondary (transparent + `--line-2`) so the hierarchy signals the difference.

The two freshness facts stay separate so a partial refresh cannot pass for a whole one:

```
每日同步客户管理系统 · 数据截至 07/28 15:03 · 新客户已更新至 07/28 16:15
```

`数据截至` is `MAX(synced_at)` (last full sync); `新客户已更新至` is `MAX(refreshed_at)` and only appears once a refresh has run. A full sync rebuilds the table and therefore clears `refreshed_at`, so 新客户已更新至 correctly disappears until the next incremental refresh.

### Timestamp timezone fix

`synced_at` / `refreshed_at` are stored as bare UTC timestamps (`TZ`/`PGTZ` are pinned to UTC in both `docker-compose.yml` and `docker-compose.aliyun.yml`). They were serialized without an offset, so the browser's `new Date()` read them as local time and 数据截至 under-reported freshness by 8 hours — a 15:03 Beijing sync displayed as 07:03. The API now emits an explicit `Z` suffix and the browser localizes it.

The table gained a `累计用量` column: consumption since the account opened, from `dim_platform_account.usage_total_points`. It is not the same as the 积分用量 on the 积分用量分析 page, which is calendar month-to-date.

The 店铺名称 (`search_shop_name`) search option was removed: upstream matches real shop names, but `get-list` returns only `shop_count` and never the shop names, so the filter cannot be served locally. See `platform-account-table.md`.

The sections below describe the upstream request that the **sync** still performs. The browser no longer triggers it.

## Configuration and security boundary

The Node service reads these runtime variables:

```text
COMPUTE_API_BASE_URL
COMPUTE_API_TOKEN
CURRENT_CUSTOMER_LIST_PATH
```

`CURRENT_CUSTOMER_LIST_PATH` is optional and defaults to:

```text
/api/v1/customer-management/get-list
```

The configured base URL may already include `/csrc`; the server joins the base and path without duplicating that segment. The token is sent upstream as the raw `x-token` request header. It remains server-only and must not use a `VITE_` prefix.

The browser calls the authenticated local endpoint:

```text
GET /api/current-customers
```

The local route accepts `page`, `pageSize`, `searchField`, `query`, `level`, and `sortType`, converts them to the upstream POST body, and caps `pageSize` at 100. It returns normalized customer rows and never returns the upstream token.

## Upstream request

The upstream customer list is queried with:

```text
POST /api/v1/customer-management/get-list
Content-Type: application/json
x-token: <server runtime token>
```

Request fields:

```json
{
  "page": 1,
  "page_size": 50,
  "search_nick_name": "",
  "search_phone": "",
  "search_user_name": "",
  "search_shop_name": "",
  "sales_manager": "",
  "customer_manager": "",
  "industry_category": "",
  "company_name": "",
  "level": 0,
  "sort_type": 1
}
```

Only the selected search field receives the user-entered query. Page size, version, and sorting values are normalized on the server.

## Displayed fields

The table mirrors the current customer-management list:

- 负责人、企业、行业类目、账号类型
- 销售负责人、客成负责人
- 积分余额、昨日积分用量、近 7 日积分用量、较前日变化
- 开通时间、状态、备注、服务到期日期

Remarks are reduced to plain text before being returned to the browser. Images are represented as `[图片]`.
关联账号 and 手机号 remain in the local API row contract, and 手机号 remains available as a search condition, but neither field is rendered as a table column or offered in 显示列.

## KPI scope

The first KPI, `符合条件客户`, is the upstream filtered total.

The remaining KPIs are explicitly page-scoped:

- 本页正常客户
- 本页待关注
- 本页积分余额
- 本页近 7 日用量

They must not be described as whole-population totals because the upstream result is paginated.

## Daily snapshot and deal detection

`GET /api/current-customers` proxies the upstream system live and stores nothing. It always answers
"what is this account right now", so it cannot answer "when did this account change version".
The 售前与试用 dashboard needs the second question, so a separate daily snapshot pipeline was added.

### What runs

At 06:00 Beijing time the server pulls the full customer list page by page (upstream page size cap
is 100) and writes one row per account into `fact_account_level_daily`, keyed by
`(stat_date, account_id)`. `account_id` is the upstream `id`, falling back to the phone number;
rows with neither are dropped because they cannot be aligned across days. The UI-only
`customer-{index}` fallback is never persisted as an account key.

The scheduler lives in `cockpit/server/currentCustomerSyncScheduler.js` and mirrors the compute sync
behaviour: skip when today's snapshot already exists, retry once after 30 minutes on failure, then
wait for the next day. Manual runs are available through `npm run sync:current-customers` in
`cockpit/`, or `POST /api/current-customer-sync` for accounts with business write permission.

A sync that returns zero rows, or that exhausts the page limit before reaching `total`, aborts
without writing. A partial snapshot would be read as real version changes the next morning.
Snapshot persistence and deal detection run in one database transaction; any write or detection
failure rolls back the entire run so the scheduler cannot mistake a partial day for completion.
A same-day rerun deletes that day's old rows inside the transaction before inserting the newly
validated full result, so the snapshot is a replacement rather than a union of multiple runs.

### Active dashboard deal rule (rewritten 2026-07-30)

**The deal date is the day the account went from 试用版 to 正式版.** 成交版本占比 reads conversion
events through `conversionEvents.js` and places each converted customer into the month of its
`deal_date`, filtered to paid `to_level` values `3, 4, 6, 7, 8, 9, 10, 11`.

#### Why `opened_at` was dropped

The previous rule treated the upstream opening time as the deal time. That premise was tested against
the 51 presale records that carry an independently maintained `deal_at` **and** match a platform
account, and it does not hold:

| check | result |
|---|---|
| `opened_at` equals the trial start date | **51 / 51** |
| `opened_at` equals the actual deal date | 2 / 51 (same-day deals only) |
| deal falls in a **different month** than `opened_at` | **24 / 51 (47%)** |
| mean `deal_at − opened_at` | 30 days (max 276) |

`opened_at` is when the account was created and it never moves, because conversion is an in-place
level change on the same account — only 18 phone numbers in the whole table have a separate trial and
a paid account. So a customer who trialed from 2026-03-16 and bought on 2026-06-30 was charted in
**March**, and one trialing since 2025-09-22 who bought on 2026-06-25 was charted in September 2025.

#### Sources

Two sources produce the same event and are unioned, deduped per account with the detector winning:

1. **`fact_current_customer_deal`** — the nightly detector, which diffs adjacent days of
   `fact_account_level_daily`. Authoritative, but the level history only starts **2026-07-27**, so it
   cannot see anything earlier.
2. **`fact_presale_trial.deal_at`** — manually maintained presale deal dates, joined to accounts by
   `customer_id`, excluding `local_seed`. This is what gives 2026-05 and 2026-06 real numbers (1 and
   50 conversions). Its `to_level` is approximated by the account's current level, because
   `purchased_version_id` points at `dim_product_version`, a different enum from the platform account
   level; that approximation drifts only if such a customer later upgrades between paid tiers.

`FIRST_CONVERSION_PER_ACCOUNT_SQL` keeps the earliest event per account, so an account counts once.

#### Known gap

There is **no way to reconstruct conversions between 2026-06 and 2026-07-27**. The upstream API
(`get-list`, `getCustomerBoardList`, `getPlatformBoard`) returns current state only and exposes no
version-change history, and no local table holds per-account level before 2026-07-27. Months in that
window under-report. From 2026-08 onward the detector covers everything.

The same conversion events also decide the 开户 cards' trial/official split — see
`platform-account-table.md`.

### Channel composition of conversions (added 2026-07-30)

The panel beside the donut lists which channels the month's converted customers came from — converted
count and share of the month's total — and clicking a channel filters the donut. It previously showed
current trial counts and cohort conversion rates; those describe a different set of customers than
the month's deals, and putting them on one row invited reading one as a rate over the other.

Channels with no conversions in the month are omitted rather than listed as zero rows.

### Channel attribution

`sales_manager` is matched against `dim_staff.staff_name` first. Exact names from the
2026-07-28 sales roster are stored in `dim_sales_alias` by
`20260728_sales_roster_channels.sql` and provide the channel when no staff row exists. Nothing is
fuzzy-matched: unresolved names fall into the `unassigned` (待归属) bucket rather than being
guessed into a real channel.

Attribution is resolved at read time, not frozen at insert time, so adding an alias immediately
corrects historical deals without a data backfill.

This matters for the conversion charts right now: **28 of 2026-06's 50 conversions sit in 待归属**,
spread over 15 sales-owner names that exist in neither `dim_staff` nor `dim_sales_alias` (陈敏 9,
华南直营 3, 雪姐 3, 黎苑娴 2, and 11 more with one each, including several 犀牛/代理 spellings).
Registering those aliases moves the conversions into their real channels retroactively.

Legacy alias rows whose note starts with `渠道未确认，暂归代理` are deliberately excluded from the
resolver. They remain in the table for auditability but no longer inflate the agent channel.

### Dashboard wiring

`GET /api/presale-trials` returns a `currentCustomer` block (`available`, `snapshotDate`,
`trialChannelCounts`, `deals`). When it is available:

- 当前试用用户分布 takes its per-channel counts from level-2 accounts in the latest
  `fact_account_level_daily` date whose `dim_platform_account.expires_at` is on or after that date
  and whose `dim_platform_account.status = 1`. It does not restrict `opened_at`, so every earlier
  opening month remains eligible; unresolved sales owners stay in 待归属.
- 成交版本占比 is built from conversion events whose `deal_date` falls in the selected month.
- 成交客户渠道构成 groups those same events by channel and drives the donut's channel filter.
- A valid snapshot with zero trial accounts sets every existing channel count to zero; only
  `available: false` falls back to the manually imported counts.

The 预计金额 half of the distribution chart still comes from the manually imported presale data
(意向版本 × 标准价), because the customer-management list carries no intended version or amount.
The two halves therefore update on different cadences by design.

Before the first level snapshot exists, `available` is false and both charts keep the original
manually imported behaviour.

## 刷新按钮的职责边界（2026-07-29）

刷新按钮只做一件事：**把新开户的账号补进来**。已存在的行一列都不改写
（`ON CONFLICT (account_id) DO NOTHING`），档案、状态与积分列全部由每日全量同步写入。
这样表里任意一行的所有字段都属于同一个时点，不会出现「余额是刚才、用量是昨天」这种混合口径。

原因有两层：

1. **用量拿不到更新的**。上游删除了 `total_usage_today`，且今日单日窗口返回 `deduct_points = 0`，
   能给到的最新用量口径只到 D-1，与昨夜全量同步完全相同。
2. **余额虽然是实时的，但单独刷新它会制造时点混乱**。实测在一次全量同步后约一小时，
   1,704 个账号中有 788 个余额已下降（合计 70,794 积分），说明上游是实时扣减钱包、
   日用量聚合滞后。若刷新只更新余额，同一行里余额是「刚才」、用量是「昨天」，
   两个时点混在一起更难解释。

也不要用余额变化反推今日用量：`Δ余额 = 充值 − 消耗`，
一旦当天有充值就会低估这些客户的消耗，而「积分充值」本身就是在售商品。

实测校验：刷新后 5,745 个账号的四个积分列变化数均为 0，同时一个真实的版本升级被正常带入。

## 分页（2026-07-29）

5,745 个账号按每页 50 条分成 115 页，原本只有上一页/下一页，翻到末页要点一百多次。
底部改为：首页 / 上一页 / 页码 / 下一页 / 末页 + 跳页输入框。

页码用 `paginationItems(page, pageCount)` 折叠，**条目数恒为 7**：首页和末页固定占两端，
中间 5 个位置随当前页滑动，靠边时滑窗顶到边而不是缩短。7 页以内全部铺开。

```text
第   1 页  1 2 3 4 5 … 115
第  57 页  1 … 56 57 58 … 115
第 115 页  1 … 111 112 113 114 115
```

固定条目数是**按钮不跳动的前提**：条目数一旦随页码变化，整行宽度就会变，
上一页/下一页会左右位移。宽度侧再用固定 `width` + `tabular-nums` 锁住，
让 1 位数和 3 位数占同样宽度，并禁用换行。

翻页键用符号 `«` `‹` `›` `»`，语义由 `aria-label` / `title` 提供。

### 加载提示

翻页时的「正在读取当前客户…」有两个问题：本地分页查询实测只要 8–15 毫秒，
提示一闪而过；而且它原本在文档流里，出现和消失会把整张表推上推下。

现在改为：加载超过 `LOADING_HINT_DELAY_MS`（400 毫秒）才显示，正常翻页完全看不到；
显示时用绝对定位浮在表格上方，不再挤动内容。状态变化时清除计时器，
避免请求早已返回还把提示点亮。
