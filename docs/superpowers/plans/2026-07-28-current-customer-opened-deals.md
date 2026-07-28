# Current Customer Opened-Time Deals Implementation Plan

> Integration note (2026-07-28): while this plan was being delivered, `main` replaced
> `fact_current_customer_snapshot` with `dim_platform_account` plus
> `fact_account_level_daily`. The implemented behavior is unchanged, but the final query reads
> paid accounts and `opened_at` from `dim_platform_account`, while current trial levels come from
> the latest `fact_account_level_daily` joined to the dimension for `expires_at`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the presale dashboard count paid current-customer accounts by `opened_at`, with roster-confirmed channel attribution and conservative `unassigned` handling.

**Architecture:** Keep the current-customer daily snapshot as the read model for both current trial distribution and monthly paid-account breakdown. Replace the monthly read from `fact_current_customer_deal` with a latest-snapshot query filtered by `opened_at` and paid levels; persist the 71-person roster as exact channel mappings and exclude explicitly unconfirmed aliases from the resolver. Preserve the existing frontend data shape so only copy and source labels change.

**Tech Stack:** Node.js ESM, PostgreSQL 17, React 19, Node test runner, SQL migrations.

## Global Constraints

- Do not use `fact_compute_customer_snapshot`.
- Deal date is the current-customer `created_at` value stored as `fact_current_customer_snapshot.opened_at`.
- Paid levels are exactly `3, 4, 6, 7, 8, 9, 10, 11`.
- Do not infer short names or nicknames from roster full names.
- Aliases whose note starts with `渠道未确认，暂归代理` resolve to `unassigned`.
- Keep `fact_current_customer_deal`; do not delete or backfill it.
- Do not modify `C:\Users\10185\Desktop\销售花名册.xlsx`.
- Update runtime migration inventory, the full seed, and feature docs together; keep the schema-only PostgreSQL baseline free of roster data.
- Follow the repository rule of one focused feature commit by amending the existing branch commit after each verified task.

---

### Task 1: Read monthly deals from the latest current-customer snapshot

**Files:**
- Modify: `cockpit/server/currentCustomerStats.test.js`
- Modify: `cockpit/server/currentCustomerStats.js`

**Interfaces:**
- Consumes: `readMonthlyCurrentCustomerDeals(connection, { monthStart, asOfDate, resolver })`
- Produces: the existing deal objects `{ accountKey, dealDate, channelKey, versionKey, versionName, customerName }`

- [ ] **Step 1: Write the failing server test**

Replace the event-table fixture with rows shaped like the snapshot query:

```js
{
  account_key: 'A1',
  opened_at: '2026-07-05 10:30:00',
  level: 9,
  sales_manager: '雪姐',
  nick_name: '张三',
  company_name: '甲公司',
}
```

Assert that:

```js
assert.match(observedSql, /FROM fact_current_customer_snapshot/);
assert.doesNotMatch(observedSql, /fact_current_customer_deal/);
assert.deepEqual(observedParams, ['2026-07-01', '2026-07-28']);
assert.equal(deals[0].dealDate, '2026-07-05');
assert.equal(deals[0].versionKey, 'level-9');
assert.equal(deals[0].channelKey, 'east');
```

Also assert the SQL contains `snapshot_date = (SELECT MAX(snapshot_date)` and the paid-level list.

- [ ] **Step 2: Run the test and verify RED**

Run:

```powershell
npm test -- --test-name-pattern="成交明细" server/currentCustomerStats.test.js
```

Expected: FAIL because the production query still reads `fact_current_customer_deal` and expects `deal_date/to_level/channel_key`.

- [ ] **Step 3: Implement the minimal snapshot query**

In `readMonthlyCurrentCustomerDeals`, query:

```sql
SELECT account_key, opened_at, level, sales_manager, nick_name, company_name
FROM fact_current_customer_snapshot
WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM fact_current_customer_snapshot)
  AND opened_at >= ?
  AND opened_at::date <= ?
  AND level IN (3, 4, 6, 7, 8, 9, 10, 11)
ORDER BY opened_at, account_key
```

Map `opened_at` to `dealDate`, `level` to version fields, and use only the current resolver result or `UNASSIGNED_CHANNEL_KEY`. Do not fall back to `fact_current_customer_deal.channel_key`.

- [ ] **Step 4: Run the targeted server tests and verify GREEN**

Run:

```powershell
npm test -- server/currentCustomerStats.test.js
```

Expected: all `currentCustomerStats` tests pass.

- [ ] **Step 5: Amend the focused feature commit**

```powershell
git add cockpit/server/currentCustomerStats.js cockpit/server/currentCustomerStats.test.js
git commit --amend --no-edit
```

### Task 2: Make the sales roster authoritative and demote unconfirmed aliases

**Files:**
- Create: `scripts/migrations/20260728_sales_roster_channels.sql`
- Modify: `cockpit/server/migration-manifest.tsv`
- Modify: `docker/db-init-pg/ceo_dashboard_full.sql`
- Modify: `cockpit/server/currentCustomerSync.test.js`
- Modify: `cockpit/server/currentCustomerSync.js`
- Modify: `cockpit/server/schemaVersion.test.js`

**Interfaces:**
- Consumes: `loadSalesChannelResolver(connection)` and `resolveSalesChannel(name, resolver)`
- Produces: exact roster names mapped to `online`, `agent`, `south`, or `east`; explicitly unconfirmed aliases absent from `aliasByName`

- [ ] **Step 1: Write the failing resolver test**

Stub `dim_staff` and `dim_sales_alias` query results, then assert:

```js
assert.equal(resolveSalesChannel('刘炳钦', resolver), 'online');
assert.equal(resolveSalesChannel('南棠', resolver), 'agent');
assert.equal(resolveSalesChannel('俊伟', resolver), null);
```

Capture the alias SQL and assert it contains:

```js
assert.match(aliasSql, /COALESCE\\(alias\\.note, ''\\) NOT LIKE '渠道未确认，暂归代理%'/);
```

- [ ] **Step 2: Run the resolver test and verify RED**

Run:

```powershell
npm test -- --test-name-pattern="渠道解析" server/currentCustomerSync.test.js
```

Expected: FAIL because the resolver currently loads all enabled aliases, including temporary guesses.

- [ ] **Step 3: Exclude temporary aliases in production**

Add the exact SQL predicate to the `dim_sales_alias` resolver query:

```sql
AND COALESCE(alias.note, '') NOT LIKE '渠道未确认，暂归代理%'
```

- [ ] **Step 4: Add the idempotent roster migration**

Create `20260728_sales_roster_channels.sql`. Use the following exact groups from the workbook:

```text
online:
黄李莉, 吴郁纯, 闫文文, 黄俊伟, 陈妙敏, 许辉珊, 刘炳钦, 林宝庆, 陈浩锐,
张栩鸿, 郑晓敏, 林慧敏, 林叶雯, 马伟秋, 官丹虹

agent:
吴渝, 南棠, 覃苗苗, 钱亚明, 崔良宇

south:
ken志华, 宋岗洲, 陈金旭, 孙天一, 万鹏, 王子豪, 杨佳丽, 梁杰伟, 何智斌,
李耀民, 张洁昆, 黄水武, 周颢, 潘贤鹏, 李晓帅, 李方宏, 温记蘅, 温剑斌,
卢伟洋, 吴伟杰, 张玲婷, 刘坤, 郭佳兴, 覃智华

east:
杨磊, 陈景龙, 叶彪, 万浩男, 王梦洁, 张杭瑜, 舒信宇, 刘黄进, 陈康宁,
琚琰, 何佳锦, 刘晓阳, 张南, 何立军, 王乾峰, 陈海峰, 方东宁, 徐玉军,
李昱霖, 岑天龙, 苟向红, 田力, 余含青, 李宏博, 张昆, 徐佳棋, 杨涛
```

Use one `VALUES (alias_name, channel_key)` set for both operations:

```sql
UPDATE dim_staff AS staff
SET channel_key = roster.channel_key
FROM (VALUES ...) AS roster(alias_name, channel_key)
WHERE staff.staff_name = roster.alias_name;

INSERT INTO dim_sales_alias (alias_name, staff_id, channel_key, note, is_enabled)
SELECT alias_name, NULL, channel_key, '销售花名册 2026-07-28', 1
FROM (VALUES ...) AS roster(alias_name, channel_key)
ON CONFLICT (alias_name) DO UPDATE SET
  staff_id = NULL,
  channel_key = EXCLUDED.channel_key,
  note = EXCLUDED.note,
  is_enabled = 1;
```

Record `20260728_sales_roster_channels` in `schema_migrations`.

- [ ] **Step 5: Register and mirror the migration**

Add the required `customer` manifest entry after `20260728_current_customer_snapshot`.

Add the migration version to the schema-version test. Mirror the roster update/upsert and migration ledger row in `docker/db-init-pg/ceo_dashboard_full.sql`. Do not add roster data to the schema-only `scripts/postgres/baseline.sql`.

- [ ] **Step 6: Run migration and resolver tests**

Run:

```powershell
npm test -- server/currentCustomerSync.test.js server/schemaVersion.test.js scripts/migrationManifest.test.js
```

Expected: all targeted tests pass.

- [ ] **Step 7: Apply the migration locally and verify data**

Run:

```powershell
npm run db:migrate
```

Verify with a read-only query:

```sql
SELECT alias_name, channel_key, note
FROM dim_sales_alias
WHERE alias_name IN ('刘炳钦', '南棠', '俊伟')
ORDER BY alias_name;
```

Expected: `刘炳钦=online`, `南棠=agent`, while `俊伟` retains its temporary note and is ignored by the resolver.

- [ ] **Step 8: Amend the focused feature commit**

```powershell
git add scripts/migrations/20260728_sales_roster_channels.sql cockpit/server/migration-manifest.tsv docker/db-init-pg/ceo_dashboard_full.sql cockpit/server/currentCustomerSync.js cockpit/server/currentCustomerSync.test.js cockpit/server/schemaVersion.test.js
git commit --amend --no-edit
```

### Task 3: Update dashboard copy for the opened-time source

**Files:**
- Modify: `cockpit/src/components/DeliveryPanel.jsx`
- Create: `cockpit/src/DeliveryPanel.copy.test.js`

**Interfaces:**
- Consumes: unchanged `snapshot.usesCurrentCustomerSnapshot` and `snapshot.currentCustomerDealCount`
- Produces: user-visible labels that describe opened-time statistics

- [ ] **Step 1: Write the failing copy assertion**

Add a source-level test asserting:

```js
assert.match(source, /按当前客户开通时间统计本月成交/);
assert.match(source, /当前客户开通成交版本/);
assert.doesNotMatch(source, /当前客户快照另识别本月成交/);
assert.doesNotMatch(source, /当前客户快照成交版本/);
```

- [ ] **Step 2: Run the copy test and verify RED**

Run:

```powershell
npm test -- src/DeliveryPanel.copy.test.js
```

Expected: FAIL because the component still says “快照另识别” and “快照成交版本”.

- [ ] **Step 3: Replace only the affected copy**

Use:

```text
按当前客户开通时间统计本月成交 N个
当前客户开通成交版本
```

Update the section `aria-label` consistently. Do not alter layout or CSS.

- [ ] **Step 4: Run the copy test and verify GREEN**

Run the exact test file and expect PASS.

- [ ] **Step 5: Amend the focused feature commit**

```powershell
git add cockpit/src/components/DeliveryPanel.jsx cockpit/src/DeliveryPanel.copy.test.js
git commit --amend --no-edit
```

### Task 4: Synchronize authoritative feature documentation

**Files:**
- Modify: `doc/current-customer-dashboard.md`
- Modify: `doc/current-customer-snapshot-implementation.md`
- Modify: `doc/dashboard-data-aggregation.md`

**Interfaces:**
- Consumes: the implemented SQL and channel rules
- Produces: documentation that no longer claims the dashboard reads version-transition deals

- [ ] **Step 1: Update data-lineage statements**

Document:

- monthly paid accounts come from latest `fact_current_customer_snapshot`;
- `opened_at` is the deal date;
- paid levels are `3,4,6,7,8,9,10,11`;
- roster exact names override prior channel guesses;
- temporary “暂归代理” aliases resolve to “待归属”;
- `fact_current_customer_deal` is retained but not read by the dashboard.

Add the required update-time/content note at the top of each changed document.

- [ ] **Step 2: Scan for contradictory active documentation**

Run:

```powershell
rg -n "成交版本占比.*fact_current_customer_deal|试用版转正式版自动识别|快照成交版本|deal_date.*快照日" doc cockpit/src/components/DeliveryPanel.jsx
```

Expected: no active statement claims the dashboard uses transition events; historical explanation may remain only when explicitly labeled legacy.

- [ ] **Step 3: Amend the focused feature commit**

```powershell
git add doc/current-customer-dashboard.md doc/current-customer-snapshot-implementation.md doc/dashboard-data-aggregation.md
git commit --amend --no-edit
```

### Task 5: Full verification and browser-visible QA

**Files:**
- Verify only; no planned production-file changes

**Interfaces:**
- Consumes: all prior tasks
- Produces: test, build, database, and browser evidence

- [ ] **Step 1: Run the complete verification suite**

Run:

```powershell
npm run verify
```

Expected: lint, all Node tests, and Vite build pass.

- [ ] **Step 2: Verify May–July channel totals against the approved result**

Run a read-only database query using the latest snapshot and production resolver rules.

Expected:

```text
2026-05: agent 53, online 33, south 7, east 2, unassigned 2
2026-06: agent 43, online 32, south 4, east 3, unassigned 35
2026-07: agent 13, online 20, south 5, east 4, unassigned 18
```

- [ ] **Step 3: Start the isolated preview**

Copy only the local environment configuration needed by the branch, install dependencies if absent, then run:

```powershell
npm run dev -- --port 5175 --strictPort
```

- [ ] **Step 4: Inspect the presale dashboard in the browser**

Verify:

- the page loads without console errors;
- the成交版本区域 says “按当前客户开通时间统计”;
- the version total is nonzero for July;
- channel selection still filters the version breakdown;
- “待归属” remains separate from real channels.

- [ ] **Step 5: Review final diff and amend once**

Run:

```powershell
git diff HEAD^ --check
git status --short
```

Stage only task-owned files and amend the focused feature commit. Do not include unrelated files.

### Task 6: Restore the truthful deal-version ring

**Files:**
- Modify: `cockpit/src/components/DeliveryPanel.jsx`
- Modify: `cockpit/src/components/DeliveryPanel.css`
- Modify: `cockpit/src/App.layout.test.js`
- Modify: `cockpit/src/DeliveryPanel.copy.test.js`
- Modify: `doc/presale-trial-delivery-dashboard.md`

**Interfaces:**
- Consumes: `snapshot.conversionVersionBreakdown` and `snapshot.conversionVersionBreakdownByChannel`
- Produces: one channel-aware ECharts ring whose total and legend use the same current-customer deals

- [x] **Step 1: Write the failing UI contract tests**

Require the card to render `buildConversionVersionOption`, `dlv-version-share-body`, the center total, version legend, and the opened-time empty state. Reject the old `versionFunnelRows` and `dlv-version-funnel` rendering.

- [x] **Step 2: Run the focused tests and verify RED**

Run:

```powershell
node --test src/App.layout.test.js src/DeliveryPanel.copy.test.js
```

Expected: FAIL because the component still renders the hybrid trial funnel and snapshot deal list.

- [x] **Step 3: Implement the ring**

Restore the existing ECharts ring option builder and its responsive legend styles. Feed it only the current-customer `conversionVersionBreakdown` rows, preserving `conversionChannel` filtering. Remove only the obsolete funnel rendering and its now-unused component variables and styles.

- [x] **Step 4: Update the active metric documentation**

Document that the card is a deal-version share ring sourced from current-customer opened-time deals; current trial counts have no intended-version split and remain in the channel distribution card.

- [x] **Step 5: Verify GREEN and inspect the preview**

Run the focused tests, `npm run verify`, and inspect the 5175 preview for the 117-deal June ring and channel filtering.

- [x] **Step 6: Amend the focused feature commit**

Review only task-owned changes, stage them explicitly, and amend the existing feature commit.
