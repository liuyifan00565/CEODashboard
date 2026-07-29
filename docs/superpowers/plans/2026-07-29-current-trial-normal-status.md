# Current Trial Normal Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the current-trial channel distribution include every earlier unexpired trial account while counting only accounts whose upstream status is normal.

**Architecture:** Keep the existing latest-snapshot aggregation and sales-to-channel resolver. Add the normal-status predicate at the database query boundary, preserve the existing unexpired and unassigned-channel behavior, and leave the API response and frontend unchanged.

**Tech Stack:** Node.js ES modules, Express server helpers, PostgreSQL-compatible SQL through `queryRows`, Node built-in test runner, React/Vite verification.

## Global Constraints

- Current trial means latest `fact_account_level_daily` row with `level = 2`, `dim_platform_account.expires_at >= stat_date`, and `dim_platform_account.status = 1`.
- Do not add an `opened_at` lower bound or any 5–7 month restriction.
- Unresolved or empty sales managers must continue to map to `UNASSIGNED_CHANNEL_KEY`.
- Do not change the API response shape, frontend components, account sync, schema, historical data, or deal-version metric.
- Preserve unrelated files and changes in the primary `wyy` checkout.
- Keep this feature as one logical Git commit by amending the existing feature commit.

---

### Task 1: Enforce the normal, unexpired, all-history current-trial query

**Files:**
- Modify: `cockpit/server/currentCustomerStats.test.js`
- Modify: `cockpit/server/currentCustomerStats.js`

**Interfaces:**
- Consumes: `readCurrentTrialChannelCounts(connection, { snapshotDate, resolver })`, `TRIAL_LEVEL`, and the existing `dim_platform_account` join.
- Produces: the unchanged `Array<{channelKey: string, count: number}>` result, now sourced only from rows with `p.status = 1`.

- [ ] **Step 1: Install this worktree's existing dependencies**

Run from `cockpit`:

```powershell
npm.cmd install
```

Expected: exit code `0`; `package.json` and `package-lock.json` remain unchanged.

- [ ] **Step 2: Strengthen the SQL regression test before changing production code**

Rename the existing expiry test to describe the full rule and add assertions that require normal status while forbidding an opening-time/month restriction:

```js
test('当前试用分布统计全部历史中状态正常且快照日未到期的试用账号', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'FROM fact_account_level_daily': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [];
    },
  });

  await readCurrentTrialChannelCounts(connection, {
    snapshotDate: '2026-07-28',
    resolver: { staffByName: new Map(), aliasByName: new Map() },
  });

  assert.match(observedSql, /p\.expires_at >= \?/);
  assert.match(observedSql, /p\.status = 1/);
  assert.doesNotMatch(observedSql, /expires_at\s+IS\s+NULL/i);
  assert.doesNotMatch(observedSql, /opened_at/i);
  assert.deepEqual(observedParams, ['2026-07-28', 2, '2026-07-28']);
});
```

- [ ] **Step 3: Run the focused test and confirm the new assertion fails**

Run from `cockpit`:

```powershell
node --test server/currentCustomerStats.test.js
```

Expected: FAIL only because the generated SQL does not yet match `/p\.status = 1/`.

- [ ] **Step 4: Add the minimal production predicate**

Update `readCurrentTrialChannelCounts` without changing its parameters or return structure:

```js
    WHERE l.stat_date = ?
      AND l.level = ?
      AND p.expires_at >= ?
      AND p.status = 1
    GROUP BY COALESCE(p.sales_manager, '')
```

Update the function comment and the file update note to say the query covers all opening months but only normal, unexpired trial accounts.

- [ ] **Step 5: Run focused server tests**

Run from `cockpit`:

```powershell
node --test server/currentCustomerStats.test.js
```

Expected: all tests in `currentCustomerStats.test.js` PASS, including channel mapping to `UNASSIGNED_CHANNEL_KEY`.

- [ ] **Step 6: Review and amend the feature commit**

Run from the worktree root:

```powershell
git diff --check
git diff -- cockpit/server/currentCustomerStats.js cockpit/server/currentCustomerStats.test.js
git add -- cockpit/server/currentCustomerStats.js cockpit/server/currentCustomerStats.test.js
git commit --amend --no-edit
```

Expected: the amended commit contains only the approved design plus the server query and regression test.

### Task 2: Synchronize metric documentation and verify the complete behavior

**Files:**
- Modify: `doc/current-customer-snapshot-implementation.md`
- Modify: `doc/current-customer-dashboard.md`
- Modify: `docs/superpowers/plans/2026-07-29-current-trial-normal-status.md`

**Interfaces:**
- Consumes: the Task 1 query rule and the existing `/api/presale-trials` `currentCustomer.trialChannelCounts` response.
- Produces: documentation that states the same four query predicates and verification evidence for the unchanged API/frontend contract.

- [ ] **Step 1: Update the authoritative metric documentation**

In both documents, update the top update-time/content note and replace the current-trial wording with this exact business rule:

```markdown
当前试用用户分布读取最新 `fact_account_level_daily` 快照，统计 `level = 2`、
`dim_platform_account.expires_at >= stat_date` 且 `dim_platform_account.status = 1`
的账号。统计不限制 `opened_at` 月份；更早开通但仍有效的正常试用账号也计入。
销售负责人无法解析时归入“待归属”。
```

Do not change the `opened_at`-based deal-version wording.

- [ ] **Step 2: Run the complete repository verification**

Run from `cockpit`:

```powershell
npm.cmd run verify
```

Expected: lint, all Node tests, and Vite build exit with code `0`. If a pre-existing warning remains, record it separately and do not change unrelated files.

- [ ] **Step 3: Verify the database result directly**

Run against the local PostgreSQL container:

```powershell
docker compose exec -T db psql -U postgres -d ceo_dashboard -c "WITH latest AS (SELECT MAX(stat_date) AS stat_date FROM fact_account_level_daily) SELECT COUNT(*) AS current_trial_total FROM fact_account_level_daily l JOIN latest x ON x.stat_date = l.stat_date JOIN dim_platform_account p ON p.account_id = l.account_id WHERE l.level = 2 AND p.expires_at >= x.stat_date AND p.status = 1;"
```

Expected for the 2026-07-28 data snapshot: `current_trial_total = 553`. If the latest snapshot has advanced, record the returned total instead of forcing the old number.

- [ ] **Step 4: Start and verify the isolated preview**

Copy the primary checkout's existing local environment file into this worktree without committing it:

```powershell
Copy-Item -LiteralPath C:\Users\10185\Desktop\CEODashboard2\cockpit\.env.local -Destination .env.local
```

Then run from `cockpit`:

```powershell
npm.cmd run dev -- --port 5176 --strictPort
```

Expected: Vite reports `http://localhost:5176/`; the server remains running for browser verification.

- [ ] **Step 5: Verify the page and API**

Open `http://localhost:5176/`, authenticate with the existing local session if required, and inspect the presale dashboard:

- “当前试用用户分布” loads successfully;
- the displayed channel counts sum to the database result from Step 3;
- unresolved accounts remain visible under “待归属”;
- the deal-version chart and page layout remain unchanged;
- the `/api/presale-trials` response keeps the existing `currentCustomer` structure.

- [ ] **Step 6: Self-review all changes and amend the single feature commit**

Run from the worktree root:

```powershell
git diff --check
git status --short
git diff HEAD -- cockpit/server/currentCustomerStats.js cockpit/server/currentCustomerStats.test.js doc/current-customer-snapshot-implementation.md doc/current-customer-dashboard.md docs/superpowers
git add -- doc/current-customer-snapshot-implementation.md doc/current-customer-dashboard.md docs/superpowers/plans/2026-07-29-current-trial-normal-status.md
git commit --amend --no-edit
```

Expected: one focused commit contains the design, implementation plan, SQL predicate, regression test, and synchronized metric documentation; no local environment file, dependency directory, build output, or unrelated primary-checkout file is staged.

- [ ] **Step 7: Re-run final verification after the amend**

Run from `cockpit`:

```powershell
node --test server/currentCustomerStats.test.js
npm.cmd run verify
```

Expected: both commands exit with code `0`. Stop the isolated preview only after the user has finished reviewing it.
