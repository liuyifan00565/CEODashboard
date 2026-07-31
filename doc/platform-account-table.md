<!-- Update time: 2026-07-31 CST | Update content: Added exact daily compute-health snapshots and previous-month comparable-date rules. -->
<!-- Update time: 2026-07-31 CST | Update content: Documented the combined deployment rebuild control for platform accounts, daily snapshots, openings, and conversion detection. -->
<!-- Update time: 2026-07-30 CST | Update content: /api/current-customers accepts excludeLevels (whitelisted to 试用版 / 免费版) for the 免费版本 switch. -->
<!-- Update time: 2026-07-30 CST | Update content: Opening cards group by the account's level at opening (reconstructed from conversion events) instead of its level today, so a trial that later converts no longer rewrites its opening month. -->
<!-- Update time: 2026-07-29 CST | Update content: Openings fact table is now derived from opened_at in this dimension, replacing the decaying board new_customer_num. -->
<!-- Update time: 2026-07-29 CST | Update content: 上游口径由 token 改为积分（points = 旧值/5），列类型改 numeric，阈值同步缩小，术语统一为积分。 -->
<!-- Update time: 2026-07-28 CST | Update content: Reconciled the parallel current-customer snapshot model into fact_account_level_daily; deal table re-keyed to account_id. -->
<!-- Update time: 2026-07-28 CST | Update content: Request contract moved from sortType to sortField/sortDir/statuses for click-to-sort headers and the status filter. -->
<!-- Update time: 2026-07-28 CST | Update content: Added the incremental refresh endpoint (watermark paging, get-list-only columns) and the synced_at / refreshed_at split. -->
<!-- Update time: 2026-07-28 CST | Update content: MTD window standardization, compute page repointed onto dim_platform_account, daily fact stores non-zero rows only. -->
<!-- Update time: 2026-07-28 CST | Update content: Added fact_platform_account_daily, backfill, and customer_id resolution. -->
<!-- Update time: 2026-07-28 CST | Update content: Added lifetime usage (usage_total_points) and the 累计用量 column. -->
<!-- Update time: 2026-07-28 CST | Update content: Current-customer page now reads this table, sync joined the nightly scheduler, and the shop-name filter was retired. -->
<!-- Update time: 2026-07-28 CST | Update content: Added dim_platform_account, the merged platform account table, its join key, window semantics, and sync command. -->

# Platform Account Table (`dim_platform_account`)

## Purpose

One row per platform account, merging the two upstream sources that were previously read separately:

- `get-list` (当前客户 page) — account profile, balance, and short-window usage.
- `getCustomerBoardList` (积分用量分析) — window-scoped consumption and AI reply rate.

Pages that need platform accounts read this table with filters instead of paging the upstream API.

## Join key

Both upstream endpoints return the same primary key `id`, plus a matching `user_id`. The table keys on it as
`account_id`. A verification run on 2026-07-28 paged both sources in full and matched **5,738 / 5,738 accounts with
zero unmatched rows on either side**, and `user_id` agreed on every row.

Do **not** join these sources on phone + nickname. `getCustomerBoardList` masks the phone (`150****1491`) while
`get-list` returns it in full, and 33 masked-phone + nickname pairs collide across distinct accounts.

## Window semantics

`getCustomerBoardList` returns consumption for exactly the `start_time` / `end_time` range requested, so the same
field answers a different question per call. The table therefore stores the range alongside the number:

```text
usage_window_points  consumption inside the window
usage_window_start   Beijing date of the window start
usage_window_end     Beijing date of the window end
```

`remark` and `assigned_accounts` (a jsonb array of linked sub-account names) are also stored, because the 当前客户
table renders both.

### Lifetime usage (`usage_total_points`)

There is no cumulative-usage field upstream, but the window is open-ended enough to produce one: requesting
`start_time = 2020-01-01` returns consumption since the account opened. Verified that it saturates — start dates of
2015, 2018, 2020 and 2022 all return an identical platform aggregate of **967,145,565**, so nothing is truncated.
`start_time = 0` is rejected with HTTP 400, which is why the constant is a date rather than the epoch.

The sync therefore pages the customer board **twice**: once for the month-to-date window, once for the lifetime
window. That roughly doubles the board request count (~29 → ~58 pages).

The lifetime pass aggregates years of data per page and is materially slower than the 30-day pass — it exceeds the
shared 8s `getJson` default and would abort the sync. Board requests in this module use a 60s timeout for that
reason.

Sanity checks on the stored result: `usage_total_points >= usage_window_points` holds for all 5,741 rows, the
column sums to the same 967,145,565 the API reports, and 4,188 accounts have lifetime usage versus 1,311 with
30-day usage — the difference being accounts that consumed in the past but are dormant now.

The sync requests **month-to-date** (本月 1 日 00:00:00 → D-1 23:59:59 Beijing) via `buildComputeSyncWindow`, the
same window `fact_compute_customer_snapshot` uses. This was changed from a trailing-30-day window on 2026-07-28 so
that 当前客户 and 积分用量分析 share one definition of "usage" and the compute page could be repointed onto this
table without any metric shifting.

The short windows (`usage_yesterday_points`, `usage_prev_day_points`, `usage_7d_points`) come from `get-list` and are
fixed by upstream, not by the requested range.

## Pagination

Measured ordering: **`sort_type=1` sorts by window usage (`deduct`) descending; `sort_type=2` sorts by balance
(`pool`) descending.** Neither is a documented upstream contract — both were determined by observation.

Full paging uses **`sort_type=2`**. Under `sort_type=1` roughly 4,400 accounts tie at `deduct=0`, and the internal
order of that tie block is re-shuffled between requests, so offset paging skips rows: a full sweep returned 5,737
rows containing only 3,997 distinct accounts, and the endpoint self-reported `total=5088`. Balance has almost no
tied values, so `sort_type=2` pages cleanly — measured at 5,741 rows / 5,741 distinct ids.

Balance does itself change as usage is deducted, so this stability is an empirical result, not a guarantee. The
sync's `matched` / `unmatchedAccounts` / `unmatchedBoardRows` counters are the guard: if paging ever starts
dropping rows, they stop reading zero.

### What the old sort was actually losing

`computeTokenUsageSync.js` was switched to `sort_type=2` for the same reason, but the impact is narrower than the
row counts suggest. Comparing a full `sort_type=1` sweep against a full `sort_type=2` sweep:

- Every account returned by both had **identical** `deduct` values — 3,997 of 3,997.
- All **1,707** accounts that `sort_type=1` never returned had **zero** window usage.

So historical usage totals in `fact_compute_customer_snapshot` were never wrong. What was wrong is the customer
*population*: dormant and zero-usage accounts were systematically missing, which understates customer counts and
the zero-usage cohort. Usage-weighted metrics are unaffected.

The 20-row ranking sample in `computeApi.js` still uses `sort_type=1` deliberately: that call *wants* a usage
ranking and never pages.

## Balance source

`balance_points` comes only from `get-list.balance_power`. The two endpoints are requested minutes apart and usage
keeps moving, so storing both `pool` and `balance_power` puts two contradictory balances in one row. On a
2026-07-28 comparison, 466 of 5,737 accounts differed between the sources by small live-drift deltas.

## Displayed columns

The 当前客户 table renders all 19 stored fields, including `本月用量` (`usage_window_points`, MTD — same definition
as the 积分用量分析 page), `累计用量` (`usage_total_points`, since the account opened) and `平均回复率`
(`avg_ai_reply_rate`).

Which columns are shown is a per-browser user choice, made from the 显示列 control in the filter bar and persisted in
`localStorage` under `ceo-cockpit.currentCustomers.columns.v1`. The record stores explicit per-column booleans
rather than a list of visible columns, so a column added in a later release falls back to its own default instead
of being permanently hidden by an older saved record. Storage failures (private mode, quota) degrade to
session-only preferences rather than breaking the page.

`负责人` is `locked`: it identifies the row, so it is always rendered and is not offered in the picker at all.
Locking is enforced in `isColumnVisible` / `toggleColumnPreference`, not only by omitting it from the list, so a
stale saved record containing `{"owner": false}` still shows the column.

The picker lives in the filter bar rather than the toolbar for a stacking reason: every panel on this page sets
`backdrop-filter` and therefore creates its own stacking context, so a later sibling always paints over an earlier
one regardless of the z-index used inside it. From the toolbar the dropdown was covered by the KPI cards below it.
`.cc-filters` carries `position: relative; z-index: 5` so the whole filter bar sits above the table panel that
follows it.

`平均回复率` renders `—` rather than `0.0%` when the rate is zero: accounts with no window usage always report 0,
which is indistinguishable from a genuine 0% reply rate.

## Metrics that are NOT per account

These exist only at platform level in `getPlatformBoard` and cannot be filtered by customer:

```text
ocr_deduct              1,871,234 points over the 30-day window
reply_intercept_deduct  platform-only at 30-day range
dialogue_test_deduct    platform-only at 30-day range
```

Per account, only `video_window_points` and `voc_window_points` break consumption down by component — together
2.79M of 174M points, about 1.6%. The remaining ~98% is an undifferentiated `usage_window_points` total. Any
component-level breakdown on the 积分 page must stay platform-scoped.

`reply_intercept_*` and `dialogue_test_*` are available per account from `get-list`, but only for today / yesterday /
day-before / 7-day windows. They are not stored today; add columns if a page needs them.

## Reply rate

`avg_ai_reply_rate` is stored as 0–100 (upstream returns a 0–1 decimal; `percentValue` normalizes it). 28 accounts
have window usage but a zero rate. Averaging this column across rows is not equivalent to the platform's own
`avg_ai_reply_rate` — use the platform figure for a headline number.

## Companion daily fact table (`fact_platform_account_daily`)

`dim_platform_account` holds current state only — it is rebuilt every night. Per-account history lives in
`fact_platform_account_daily`, one row per `(stat_date, account_id)`.

It stores only **additive daily consumption**: `deduct_points`, `video_deduct_points`, `voc_deduct_points` and that
day's `avg_ai_reply_rate`. Daily grain can be re-aggregated into any window; a rolling window value cannot be taken
apart. Verified: three days of per-account rows sum to **16,713,912**, exactly the figure the upstream returns for
the equivalent 3-day window.

**Only accounts with consumption that day are stored.** 84.4% of upstream rows are all-zero; keeping them would
cost ~160 MB for 209 days instead of ~25 MB. A missing `(stat_date, account_id)` therefore means *zero
consumption*, not *missing data* — readers must `LEFT JOIN` and `COALESCE`, never `INNER JOIN`. A synced day always
has ~1,000+ active accounts, so a date with no rows at all is the signal for "never synced." A row is kept when any
of deduct / video / voc is above zero, so component-only usage is not lost.

`avg_ai_reply_rate` here is that single day's rate. **It cannot be averaged into a period rate**: a period average
must be weighted by dialogue volume and upstream never returns the denominator. Period reply rates must come from
an upstream window request — which is what `dim_platform_account.avg_ai_reply_rate` holds.

Deliberately **not** stored:

- **Balance.** Upstream `pool` always returns the *current* balance regardless of the window requested — a
  2026-01-15 query and a 2026-07-27 query both returned 126,346,696 for the same account. Any backfilled balance
  column would be silently wrong on every historical row.
- **A foreign key to `dim_platform_account`.** The dimension is dropped and rebuilt each night, so a cascade would
  destroy history whenever an account disappears upstream.

Backfill is possible because arbitrary historical single-day windows work (verified back to 2026-01-15):

```bash
npm run sync:platform-accounts -- --backfill-from=2026-07-01 --backfill-to=2026-07-27
```

Each day costs one full pagination pass (~29 requests, ~1–2 min), so a month is roughly 40 minutes. Re-running a
date replaces it rather than doubling it. The nightly job writes D-1 automatically; `--skip-daily` omits it and
`--daily-date=YYYY-MM-DD` overrides which day is written.

## Daily health-score snapshot (`fact_compute_health_daily`)

The customer health headline is calculated from current account state plus rolling 7/30/180-day usage windows.
`fact_platform_account_daily` can reconstruct the usage windows, but it deliberately does not retain historical
balances. A customer's balance can also change through recharge or renewal, so today's balance must never be used
to fabricate an old weighted score.

After the normal platform-account sync has committed both `dim_platform_account` and the D-1 daily usage rows, the
same scoring engine used by the page writes one aggregate row to `fact_compute_health_daily`:

- `stat_date`: the health-window anchor date, not the server clock;
- `power_weighted_score`: the displayed weighted score;
- `scored_count` and `weighted_balance_points`: audit totals for the score denominator;
- `score_version`: incremented whenever the scoring formula, thresholds, or denominator semantics change;
- `computed_at`: last successful calculation time.

The write is idempotent for a date. It is skipped when the rolling 30-day window is incomplete, when no customer is
scoreable, or when the score has no positive balance weight. Historical daily-usage backfills do **not** create
health rows because they would still be using today's account balance.

The UI's `较上月同期` baseline uses the same calendar day in the previous month. When that day does not exist, it
uses the previous month's last day (`2026-07-31 → 2026-06-30`, leap years included). The comparison is returned only
when that exact date exists with the current `score_version`; otherwise the comparison row is completely hidden.

## Customer identity (`customer_id`)

`dim_platform_account.customer_id` links an account to the contract customer master, resolved by
`resolveComputeCustomerIds(connection, 'dim_platform_account')` — the same name-matching used for
`fact_compute_customer_snapshot`, now parameterized over a two-table whitelist. Because the dimension is rebuilt
each night the column is re-resolved inside the same transaction as the rebuild.

It currently links **148 of 5,741 accounts**, matching the snapshot table's count. This moves the link to the right
place; it does not improve match rate, which is still capped around 46% of contract customers by name matching
alone.

## Openings (`fact_opening_account_daily`)

The dashboard's 开户 cards are derived from this table, not from the compute board.
`rebuildOpeningDailyFromAccounts` runs inside the same transaction as the dimension rebuild and
regroups every account by `opened_at::date` and its **level at opening** into three
`opening_metric_type` values:

```text
platform_opening_trial      level 2
platform_opening_official   levels 3, 4, 6, 7, 8, 9, 10, 11
platform_opening_other      个人版 (1), 免费版 (5), unknown
```

### Level at opening, not level today (changed 2026-07-30)

Grouping by the account's *current* level made the rebuild rewrite its own history. An account opened
as a trial in March that converted in June was, from the next nightly run onward, counted in March's
新增正式版 — and March's 新增试用版 dropped by one. A month's opening numbers changed every night as
its trials converted, so a figure read yesterday was not the figure there today.

The opening level is now reconstructed from the conversion events in `conversionEvents.js`: an
account with a conversion dated **after** its `opened_at` was on a trial when it opened, so it counts
as 新增试用版 on its opening day and stays there. A conversion dated on the opening day itself does
not count — opening and paying the same day is a 正式版 opening. Accounts with no conversion event
keep their current level.

Measured on the live database (old grouping → new):

```text
2026-03   trial 150 → 152   official 95 → 93
2026-04   trial 157 → 162   official 102 → 97
2026-05   trial 177 → 192   official 98 → 83
2026-06   trial 134 → 159   official 118 → 93
```

**Residual, deliberately not corrected:** conversions from before the level history began
(`fact_account_level_daily` starts 2026-07-27) that the presale table does not record are invisible,
so those accounts stay classified by their current level. They are wrong but now *stable*, which was
the point; there is no upstream source to reconstruct them from (see `current-customer-dashboard.md`).

Two other things can still move a historical opening count, both out of scope here: an account
deleted upstream leaves the dimension and stops being counted, and an `opened_at` corrected upstream
moves its row to another day.

The whole external slice is deleted and re-inserted each run, so history self-heals and there is no
window the sync cannot cover. Rows stop at Beijing **D-1**: the fact tables hold completed days only,
and `computeDb` reads `MAX(stat_date)` as "yesterday", so writing today would hand it a half day that
is still growing. Verified after the 2026-07-29 backfill: the table sums to **5,743**, exactly the
number of accounts whose `opened_at` is on or before D-1, and history now reaches back to
**2024-08-13** instead of 2025-02-01.

### Why the board's `new_customer_num` was abandoned

`getCustomerBoardList.new_customer_num` was probed against 23 historical days and equals, on every
one of them, **the accounts opened that day whose `expires_at` is still in the future at query
time** — a stock metric, not a flow metric. Competing explanations fail: `status = 1` mismatches on 3
of those days, and "consumed something that day" is not close on any of them.

So the same day returns a smaller number the later it is asked:

| day | value when stored | API on 2026-07-29 | accounts actually opened |
| --- | --- | --- | --- |
| 2026-07-13 | 12 | **4** | 14 |
| 2026-07-27 | 13 | 12 | 13 |
| 2026-06-22 | 16 | 12 | 21 |

Trials last 7–14 days and are ~2/3 of all openings, so a day's count collapses about two weeks
later. The old sync rewrote only the current month, freezing each month at its month-end decay —
2026-06 was stored as 129 against 258 accounts genuinely opened. The decay landed hardest on exactly
the tier the cards now report separately.

`dim_platform_account` holds only accounts that still exist upstream, so a deleted account
disappears from opening history. That is accepted: no local table ever recorded deleted accounts.

### Legacy rows

`external_compute_new_customer` is no longer written. The `15_算力开户回补` Excel sheet still
produces rows of that type — it existed to patch the window the old sync could not reach, which no
longer exists — and the nightly rebuild replaces them. The type stays in
`EXTERNAL_OPENING_METRIC_TYPES` so clear / rollback / import keep classifying it as external rather
than as business Excel data.

## Consumers

`GET /api/current-customers` (`server/platformAccountDb.js`) reads this table — the 当前客户 page no longer proxies
the upstream API on page load. The request contract is `page`, `pageSize`, `searchField`, `query`, `level`,
`sortField`, `sortDir`, `statuses`, `excludeLevels` → `{ rows, total, page, pageSize, fetchedAt, refreshedAt }`, so
`fetchedAt` reports `MAX(synced_at)` rather than request time and the page header reads 数据截至 instead of 实时读取.
Search fields and sort fields are whitelisted server-side (`SEARCH_COLUMNS` / `SORT_COLUMNS`); an unknown value
falls back to nickname search and 开通时间降序 rather than being interpolated into SQL. `excludeLevels` drops whole
levels via `level NOT IN (…)` but only accepts `EXCLUDABLE_LEVELS` (`[2, 5]` — 试用版 and 免费版), so no paid tier
can be hidden through the query string; see `current-customer-dashboard.md` for the 免费版本 switch that sends it.

`sortField` / `sortDir` replaced the older `sortType` 1–10 enum when the page moved to click-to-sort headers — see
`current-customer-dashboard.md` for the header behaviour, the 较前日 sort expression and the blank-text handling.
Note that `currentCustomersApi.js` still has its own `sortType`: that one is the **upstream** `get-list` parameter
used by the sync and is unrelated.

The response also carries `usage30Days` and `averageReplyRate` per row, both now sortable from their headers.

### Retired filter

The upstream 店铺名称 (`search_shop_name`) filter cannot be reproduced locally and has been removed from the page's
search dropdown. `get-list` returns only `shop_count`, never the shop names; `assigned_accounts` holds linked
sub-account names (e.g. `福客成都李文利`), not shop names. Verified upstream: `search_shop_name=旗舰店` matches 2,912
accounts while the same string matches zero `assigned_accounts` entries. Restoring it requires syncing a
shop-level table from an endpoint that lists shops.

## Sync

```bash
npm run sync:platform-accounts
```

The table is a mirror of the upstream account list with no local edits, so each run rebuilds it inside one
transaction under the business write lock; accounts deleted upstream disappear. A full run pages three passes —
the account list (~58 requests), the 30-day board (~29), and the lifetime board (~29) — and takes several minutes,
with the lifetime pass dominating.

`runScheduledComputeSync` (daily 06:00 Beijing) runs this immediately after the compute fact tables, so the
当前客户 page and the 积分 page refresh from the same nightly job. A platform-account failure is caught and returned
as `platformAccountError` instead of rolling back the compute load that already succeeded.

The same combined job is available after deployment at **系统管理 → 全量数据管理 → 积分、客户与转化同步**.
It refreshes this dimension, `fact_platform_account_daily`, `fact_account_level_daily`, the opening slices derived
from the account mirror, and conversion detection after the level snapshot is committed. There is intentionally no
separate conversion button: conversion detection consumes these stored adjacent-day level snapshots rather than a
third upstream API, and a newly deployed system cannot infer historical conversion dates that were never packaged.

### Incremental refresh

`POST /api/current-customers/refresh` (`refreshPlatformAccounts`) is the 刷新新客户 button's backend. Measured
2026-07-28 against the live upstream: a full sync costs **~633s** (58 list pages at ~1.08s, 29 board pages at
~3.5s, 29 lifetime pages at **~16.2s** — the lifetime pass alone is 469s), which cannot sit behind a click. The
incremental path costs **~1.5s**.

It works because `get-list` `sort_type=1` is 开通时间降序: page 1 is the 100 most recently opened accounts.
`newestOpenedAt` reads `MAX(opened_at)` as a watermark, then `loadPlatformAccountListPages` walks pages until a
page's last row is no longer newer than that watermark — normally one request, since roughly 17 accounts open per
day. `INCREMENTAL_MAX_PAGES = 5` bounds a click at 500 accounts; an empty watermark (never-synced table) takes
page 1 only, because an empty table needs a full sync rather than a button walking 58 pages.

**What it does not refresh.** Only `get-list`-sourced columns are written (`platformAccountListFields`): profile,
level, expiry, remark, owners, `balance_points`, `usage_yesterday_points`, `usage_prev_day_points`,
`usage_7d_points`. The board-sourced columns — `usage_window_points`, `video_window_points`, `voc_window_points`,
`avg_ai_reply_rate`, `usage_total_points` — are deliberately excluded from both the INSERT column list and the
`ON CONFLICT` SET clause; writing them without a board pass would zero them. Newly inserted accounts therefore
carry 0 for 近 30 日用量, 累计用量 and 平均回复率 until the next nightly full sync.

**Timestamps.** `synced_at` is now nullable and means "the last full sync wrote this row". Incremental inserts
write `synced_at = NULL`; incremental updates leave it untouched, so `MAX(synced_at)` keeps reporting the last full
sync. `refreshed_at` is written by the incremental path only. The page header renders both:
数据截至 `MAX(synced_at)` · 新客户已更新至 `MAX(refreshed_at)`. This is what stops a 100-row refresh from claiming
the whole table is current.

Concurrency: one in-flight refresh per process (`refreshInFlight`, 409 on overlap), and the write runs in one
transaction under `withBusinessWriteLock`. `resolveComputeCustomerIds` re-runs inside that transaction so new
accounts' nicknames get linked to stable customer identities.

## Known upstream inconsistency

`getPlatformBoard` reports a 30-day `deduct` of 174,155,095 while its own 30 daily rows sum to 164,422,610 — a 9.7M
gap that is unexplained upstream. Per-account rows sum to 174,009,279, which equals the customer-board aggregate
exactly, and differs from the platform `deduct` by precisely the platform-only `reply_intercept_deduct` of 145,816.

## Relationship to `dim_customer`

`dim_platform_account` is keyed on platform accounts (5,738). `dim_customer` is the contract customer master (472),
built from Excel and CRM imports. There is no shared identifier between them: the platform's `company_name` is
populated on 8 of 5,738 rows, and `dim_customer` holds no phone number. Name matching links at most ~46% of contract
customers, and the loose portion of that is unsafe. The two tables are deliberately kept separate; binding them
requires either manual alias mapping or a CRM sync that supplies contact phone numbers.

## 积分用量分析 page migration (2026-07-28)

`computeDb.js` now reads `dim_platform_account` for customer rows, 版本消耗, 用量区间分布, and the customer
KPIs (客户数 / 用量 / 余额 / 客户总数). `fact_compute_level_deduct_period` and `fact_compute_usage_range_period` are
no longer read — those are live `GROUP BY` / `CASE` queries. Platform-level capacity, the daily trend, and
`computeResourceHealth` still come from `fact_compute_platform_period` and `fact_compute_usage_daily`, because
`ocr_deduct` / `reply_intercept_deduct` / `dialogue_test_deduct` have no per-account source.

Old vs new, measured on 2026-07-27 data:

| metric | old (`fact_compute_customer_snapshot`) | new (`dim_platform_account`) |
| --- | --- | --- |
| MTD usage | 158,588,587 | **158,588,587** |
| 高用量 (≥400k) | 97 | **97** |
| accounts | 3,881 | 5,742 |
| 零用量 | 2,588 | 4,449 |
| 低用量 (≤10k) | 3,055 | 4,916 |
| customer balance | 2,840,709,167 | 3,055,532,548 |

Usage and the 高用量 cohort are unchanged — that is the point of standardizing on MTD. The account count rises by
**1,861**, and the raw 零用量 and 低用量 row counts rise by exactly the same 1,861: every restored account had zero
usage. These are the dormant accounts `sort_type=1` paging was dropping, so the increase is the defect being
corrected, not a regression. Customer balance rises by ~215M for the same reason.

**The 零用量客户 card barely moves, though.** The 经营判断 cards score only the judgement population — 个人版
(level 1), 试用版 (2) and 免费版 (5) are excluded by design. Measured on 2026-07-27 data:

| | count |
| --- | --- |
| accounts, all levels | 5,742 |
| zero usage, all levels | 4,449 |
| judgement population (levels ≠ 1/2/5) | 1,603 |
| **zero usage within it — the card's value** | **528** |
| zero usage in excluded levels | 3,921 |

试用版 alone accounts for 2,819 of those zero-usage rows and 免费版 for 1,049, so the accounts the `sort_type` fix
restored are almost entirely in the excluded tiers. Deploy impact on the visible card is therefore small; the raw
table counts above are not what the page renders.

`版本消耗` sums to 158,588,587 (level 1 個人版 excluded, as before) and the distribution buckets sum to 5,742.

## Table consolidation (2026-07-28)

Three tables were dropped by `20260728_drop_superseded_compute_tables` after both readers were repointed:

| dropped | replaced by |
| --- | --- |
| `fact_compute_customer_snapshot` | `dim_platform_account` (current) + `fact_platform_account_daily` (history) |
| `fact_compute_level_deduct_period` | live `GROUP BY level` over `dim_platform_account` |
| `fact_compute_usage_range_period` | live `CASE` bucketing over `dim_platform_account` |

`computeTokenUsageSync.js` no longer writes them, and `computeDb.js` / `dashboardData.js` both read
`dim_platform_account` — the two mirror queries now agree by construction rather than by discipline. Verified after
the drop: both produce 版本消耗 summing to 158,588,587 and distribution buckets summing to 5,742.

No history was lost: the snapshot table held 5 dates, whereas `fact_platform_account_daily` holds 208 days at finer
grain.

### Why `fact_compute_platform_period` and `fact_compute_usage_daily` were kept

The original plan was to merge these two into a single platform-daily table. **Measurement showed that is not
possible**:

- `fact_compute_usage_daily.incr_points` is **zero on all 37 rows**. Added capacity (新增积分, 425,680,487 for the
  current window) exists only at period grain, so a merge would silently zero it.
Deriving the period table from the daily table would therefore lose 新增积分 entirely. Both tables stay.
`ocr_deduct` / `reply_intercept_deduct` / `dialogue_test_deduct` remain platform-only regardless.

### The period/daily "gap" is not an inconsistency (corrected 2026-07-28)

An earlier version of this document called the 4,466,978 difference between the period row (158,662,773) and the
sum of `last_30_day_details` (154,195,795) an unexplained upstream inconsistency. **That was wrong.** Measured day
by day across all 27 days of 2026-07, the identity is:

```text
window deduct  =  last_30_day_details.deduct
                + ocr_deduct + voc_deduct + video_deduct
                + reply_intercept_deduct + dialogue_test_deduct
```

It holds **exactly on every single day** — on days where `reply_intercept_deduct` is zero the difference equals
`ocr + voc + video` to the point. `last_30_day_details[].deduct` is a **base** figure that itemizes component
charges separately; the window `deduct` is the **all-in** total.

Independently: 27 separate single-day `getPlatformBoard` calls sum to **158,662,773** — exactly the window figure.
The windowed API is perfectly additive and the period numbers are accurate.

**Fixed for `computeUsageTrend` (2026-07-28).** It is built from `fact_compute_usage_daily.usage_points`, which
previously stored the base figure, so the trend line ran ~2.8% below the all-in headline KPI. `upsertUsageDaily`
now writes `usage_points = deduct + ocr + voc + video + reply_intercept + dialogue_test`, while `deduct_points`
keeps the raw upstream base for auditing. Migration `20260728_usage_daily_include_components` recomputes existing
rows from the stored component columns; it derives from `deduct_points` rather than incrementing `usage_points`,
so it is safe to re-run. After the fix the trend sums to **158,662,773** for 2026-07-01→27, exactly matching the
platform period figure, and the identity holds on all 37 stored rows.

Component charges are **inside** account-level `deduct`, not additional to it: across 17,576 account-days with VOC
or video charges, `deduct >= voc + video` holds on every row without exception.

`fact_platform_account_daily` is unaffected: it matches the authoritative single-day platform figure on 25 of 27
days, and the two differing days (2026-07-01, 2026-07-02) are short by exactly 74,186 in total — precisely the
window's `reply_intercept_deduct`, which is platform-level and attributable to no customer.

## Reconciling the parallel snapshot model (2026-07-28)

`origin/main` independently added `fact_current_customer_snapshot` + `fact_current_customer_deal` for trial→paid
conversion tracking. It keyed on `account_key` (`VARCHAR(120)`) derived from the same upstream `id`, falling back to
phone — i.e. the same identity this table already used as `account_id` (`bigint`). The two models were merged rather
than kept side by side.

### What changed

| before | after |
| --- | --- |
| `fact_current_customer_snapshot` — daily profile + level for every account | **dropped**; profile lives once in `dim_platform_account` |
| — | **`fact_account_level_daily`** — `(stat_date, account_id, level)`, every account, every day |
| `fact_current_customer_deal.account_key` VARCHAR | `account_id` BIGINT, matching every other fact table |
| a second full `get-list` sweep in `runCurrentCustomerSync` | level rows written by the existing platform sync; deal detection reads them |

The snapshot table duplicated seven columns already held in `dim_platform_account` and pulled the whole account
list a second time. The only non-duplicated column was `level`, which is all deal detection compares.

### Why level history is a separate table from `fact_platform_account_daily`

`fact_platform_account_daily` stores **only accounts with non-zero usage** — a missing row means zero consumption.
Deal detection needs **every** account present daily, and dormant trial accounts are exactly the rows that filter
discards. Reusing it would read the entire zero-usage trial population as having disappeared. `fact_account_level_daily`
therefore keeps all accounts but only three narrow columns.

### Guards adopted from the main-branch implementation

Their sync refused to persist when the upstream returned 0 rows or when pagination exceeded a page cap, because a
partial snapshot reads the next day as a mass downgrade. `dim_platform_account` is rebuilt by DELETE + INSERT, so
the same failure would have emptied the dimension and blanked both pages. Both guards now sit in this sync:
`persistPlatformAccounts` rejects an empty row set, and `loadAllAccounts` caps at 500 pages.

Their `snapshotAccountKey` fix was also kept: `normalizeCurrentCustomerRow.id` falls back to a `customer-{index}`
display placeholder, which must never reach storage. `snapshotAccountKey` omits that fallback.

## 上游口径由 token 改为积分（2026-07-29）

上游把算力口径换成积分，并在两个接口上新增 `*_points` 字段与旧字段并存。实测换算关系恒定：

```text
积分 = 旧值 / 5
```

2026-07 逐日 28 天与 1,200 条客户行逐一核对，比值全部为 5，无一例外；积分最多一位小数
（整数 ÷ 5 = 2n/10）。因此列类型由 `bigint` 改为 `numeric(20,1)`，可精确表示且乘回 5 能无损还原，
194,331 行全部验证通过。

### 取数优先级

一律优先取上游 `*_points`；只有该字段缺失时才按 `旧值 / 5` 兜底，避免同一列混进两种量纲。
`getPlatformBoard` 顶层至今没有 `deduct_points` / `total_points` / `incr_points`，这三项只能换算。

有两条独立的取数路径都必须走积分字段：账号维表（`mergePlatformAccountRows`）与逐日事实表
（`loadPlatformAccountDaily`）。只改其中一条会让当天的逐日行比其它天大 5 倍，且与 MTD 对不上——
这个错误实际发生过，已由 `daily rows read upstream point fields` 用例锁住。

### 阈值同步缩小 5 倍

高用量 400,000 → 80,000，低用量 10,000 → 2,000，低余额 1,000,000 → 200,000，
用量区间 100/1,000/5,000/10,000 → 20/200/1,000/2,000。
不改阈值会让同一批客户在换算后悄悄变严 5 倍，落进完全不同的档位。

### 上游同时删改了字段

| 变化 | 影响 |
| --- | --- |
| 删除 `total_usage_before_yesterday` | 「较前日」无法再本地计算 |
| 新增 `day_change` | 实测即环比百分比（10 个账号逐一核对），直接替代本地计算 |
| 删除 `shop_count` | 全系统只写不读，随之下线 |

`shop_count` 虽然从 `get-list` 响应里消失，但上游仍支持按店铺量排序（`sort_type=3/4` 返回顺序不同，
且与本地存量值一致），说明服务端仍有该数据，只是不再返回。若上游恢复该字段可再接回。

### 术语

界面与文档统一使用「积分」，不再出现「算力」或「token」。
例外：Excel 工作表名 `14_算力用量日报`、`15_算力开户回补` 必须与用户工作簿一致，不能改；
种子库里的商品名（如「算力充值」「启航版+算力包」）是业务数据，同样保持原样。

## 分页大小（2026-07-29）

上游两个接口的耗时几乎只取决于**请求次数**和**窗口宽度**，与每页行数无关。实测单页耗时：

| 请求 | 耗时 |
| --- | --- |
| `get-list` 100 行 | 1,232 ms |
| `get-list` 2000 行 | 1,441 ms |
| board 单日窗口 200 行 | 565 ms |
| board 单日窗口 2000 行 | 401 ms |
| board 当月窗口 200 行 | 3,177 ms |
| board 累计窗口 200 行 | **14,794 ms** |

累计窗口单页比单日窗口慢约 25 倍——上游每次请求都要把整个窗口重新聚合一遍，因此这一轮
（累计用量）曾占整次同步约 7 分钟、七成时间。

分页由 100/200 提高到 2000 后，5,745 个账号从 29 页降到 3 页：

- 全量同步：约 10 分钟 → **1 分 00 秒**
- 逐日回填：约 13 秒/天 → **1.57 秒/天**（208 天从 45 分钟降到约 5.5 分钟）

提高分页不会加剧翻页漂移：页数变少意味着偏移边界更少。改后重跑全量同步仍为
5,745 / 5,745 全命中、unmatched 0，逐日合计与维表 MTD 同为 32,872,483.4。
