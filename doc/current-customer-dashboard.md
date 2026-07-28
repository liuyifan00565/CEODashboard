<!-- Update time: 2026-07-28 CST | Update content: Added the daily snapshot pipeline, atomic snapshot/deal persistence, trial-to-paid deal rule, sales alias channel attribution, and how the presale dashboard consumes them. -->
<!-- Update time: 2026-07-27 CST | Update content: Added the live current-customer dashboard, server-side upstream proxy, and field contract. -->

# Current Customer Dashboard

## Purpose

The dashboard navigation includes a separate `当前客户` page. It is intentionally distinct from:

- `客户概览`, which merges customer, trial, payment, and refund facts from the local PostgreSQL database.
- `算力用量分析`, which reads the latest completed synchronized compute snapshot from PostgreSQL.

`当前客户` reads the customer-management system live so operators can see its current customer records without waiting for the daily compute sync.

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
- 销售负责人、客成负责人、关联账号
- 算力余额、昨日算力用量、近 7 日算力用量、较前日变化
- 开通时间、手机号、状态、备注、服务到期日期

Remarks are reduced to plain text before being returned to the browser. Images are represented as `[图片]`.

## KPI scope

The first KPI, `符合条件客户`, is the upstream filtered total.

The remaining KPIs are explicitly page-scoped:

- 本页正常客户
- 本页待关注
- 本页算力余额
- 本页近 7 日用量

They must not be described as whole-population totals because the upstream result is paginated.

## Daily snapshot and deal detection

`GET /api/current-customers` proxies the upstream system live and stores nothing. It always answers
"what is this account right now", so it cannot answer "when did this account change version".
The 售前与试用 dashboard needs the second question, so a separate daily snapshot pipeline was added.

### What runs

At 06:00 Beijing time the server pulls the full customer list page by page (upstream page size cap
is 100) and writes one row per account into `fact_current_customer_snapshot`, keyed by
`(snapshot_date, account_key)`. `account_key` is the upstream `id`, falling back to the phone number;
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

### Deal rule

After the snapshot lands, the new day is compared against the previous snapshot date. An account
counts as a deal when it was 试用版 (`level = 2`) on the previous snapshot day and is a paid version
today. Paid versions are 企业版、旗舰版、卓越版、创世版、至尊版ultra、启航版、定制尊享版、双年版.

- Upgrades between paid versions (启航版 → 卓越版) are **not** deals.
- 个人版 and 免费版 are not paid versions.
- `fact_current_customer_deal` is unique on `account_key`, so only the first conversion is recorded.
- `deal_date` is the snapshot date on which the change was observed, not the upstream 开通时间,
  which stays at the original trial opening date when an account is upgraded in place.

Deals before this feature shipped cannot be reconstructed — there is no history to compare against.

### Channel attribution

`sales_manager` is matched against `dim_staff.staff_name` first. Names that do not match are looked
up in `dim_sales_alias`, where an alias may point at a staff member (channel comes from that
person) or directly at a channel for aliases that represent an agency rather than an individual.
Nothing is fuzzy-matched: unresolved names fall into the `unassigned` (待归属) bucket rather than
being guessed into a real channel.

Attribution is resolved at read time, not frozen at insert time, so adding an alias immediately
corrects historical deals without a data backfill.

`scripts/seed_sales_alias.sql` holds the initial mapping, re-runnable and keyed on `alias_name`.
It only contains entries backed by evidence: shortened names that uniquely match a roster entry
(栩鸿 ⊂ 张栩鸿, 雪姐 ⊂ 唐晋西（雪姐）), spellings that explicitly say 代理, and regional team names.
Nicknames with no roster or agency evidence are deliberately absent — a wrong alias silently
misattributes every customer under that name, which is worse than leaving them 待归属.

Apply it with:

```text
docker exec -i ceodashboard-db psql -U postgres -d ceo_dashboard < scripts/seed_sales_alias.sql
```

### Dashboard wiring

`GET /api/presale-trials` returns a `currentCustomer` block (`available`, `snapshotDate`,
`trialChannelCounts`, `deals`). When it is available:

- 当前试用用户分布 takes its per-channel counts from the latest snapshot.
- 成交版本占比 is built from this month's deal rows.
- A valid snapshot with zero trial accounts sets every existing channel count to zero; only
  `available: false` falls back to the manually imported counts.

The 预计金额 half of the distribution chart still comes from the manually imported presale data
(意向版本 × 标准价), because the customer-management list carries no intended version or amount.
The two halves therefore update on different cadences by design.

Before the first snapshot exists, `available` is false and both charts keep the original
manually imported behaviour.
