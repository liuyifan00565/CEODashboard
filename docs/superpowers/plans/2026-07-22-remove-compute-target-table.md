# Remove Compute Monthly Target Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the unused `biz_compute_target_monthly` table from current and future CEODashboard2 databases without affecting synchronized compute facts.

**Architecture:** A required idempotent cleanup migration drops the table for existing databases, while the full initialization SQL stops creating it for new databases. Runtime monitoring and administrative copy are narrowed to external compute facts only, and source-contract tests prevent the retired table from returning.

**Tech Stack:** MySQL 8.4, Node.js test runner, React/Vite, Git worktrees.

## Global Constraints

- Start from the latest `ttoswar/main` in an isolated worktree.
- Preserve every `fact_compute_*` table and the `external_compute_new_customer` opening slice.
- Do not include unrelated `wyy` history or untracked database packages.
- Push only after full `npm.cmd run verify`, schema verification, and remote fast-forward checks pass.

---

### Task 1: Lock the retired-schema contract

**Files:**
- Modify: `cockpit/server/migrationManifest.test.js`

**Interfaces:**
- Consumes: `MIGRATION_MANIFEST`, `REQUIRED_SCHEMA_VERSIONS`, full initialization SQL, and runtime source files.
- Produces: a regression test requiring migration `20260722_drop_compute_target_table` and rejecting current-schema/runtime references to `biz_compute_target_monthly`.

- [ ] **Step 1: Write the failing test**

Add a test that requires the new cleanup migration, rejects `biz_compute_target_monthly` in the full init SQL, update monitor, and admin-data preserved-table list, and confirms the migration contains `DROP TABLE IF EXISTS biz_compute_target_monthly`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/migrationManifest.test.js`

Expected: FAIL because the migration does not exist and current files still reference the table.

### Task 2: Retire the schema and runtime references

**Files:**
- Create: `scripts/migrations/20260722_drop_compute_target_table.sql`
- Modify: `cockpit/server/migration-manifest.tsv`
- Modify: `docker/db-init/ceo_dashboard_full.sql`
- Modify: `cockpit/server/adminData.js`
- Modify: `cockpit/server/adminDataRollback.js`
- Modify: `cockpit/server/maintenanceUpdateMonitor.js`
- Modify: related server and UI tests under `cockpit/server/*.test.js` and `cockpit/src/**/*.test.js`
- Modify: `cockpit/src/components/AdminDataClearPanel.jsx`
- Modify: `cockpit/src/components/AdminDataPage.jsx`

**Interfaces:**
- Consumes: the existing cleanup migration manifest phase.
- Produces: required migration version `20260722_drop_compute_target_table`; runtime no longer queries or describes compute targets.

- [ ] **Step 1: Add the minimal migration**

```sql
DROP TABLE IF EXISTS biz_compute_target_monthly;
INSERT INTO schema_migrations (version, description)
VALUES ('20260722_drop_compute_target_table', 'Drop retired compute monthly target table')
ON DUPLICATE KEY UPDATE description = VALUES(description);
```

- [ ] **Step 2: Remove current-schema and runtime references**

Remove only the compute-target table block, monitor group, preserved-table entry, and copy that says compute targets are retained. Keep all external compute fact protections unchanged.

- [ ] **Step 3: Update exact contract tests**

Remove `computeTarget` from update-monitor expectations, reduce the queried-table count by one, and change administrative preservation expectations from “external compute facts and targets” to “external compute facts”.

- [ ] **Step 4: Run focused tests**

Run: `node --test server/migrationManifest.test.js server/maintenanceUpdateMonitor.test.js server/adminData.test.js server/adminDataClearScope.test.js server/adminDataRollback.test.js src/App.layout.test.js src/components/AdminDataClearPreview.test.js src/components/AdminDataRollbackSection.test.js`

Expected: all focused tests pass.

### Task 3: Synchronize current documentation

**Files:**
- Modify: `cockpit/README.md`
- Modify: `doc/account-system-data-governance.md`
- Modify: `doc/business-data-rollback.md`
- Modify: `doc/data-maintenance-responsibility-boundaries.md`
- Modify: `doc/daily-data-correction.md`
- Modify: `doc/maintenance-update-monitor-data-groups-design.md`

**Interfaces:**
- Consumes: the approved retirement decision.
- Produces: current docs that describe external compute facts as protected without claiming a compute-target table exists.

- [ ] **Step 1: Update current docs**

Add an update note and remove only current claims about retaining or monitoring compute targets. Do not rewrite archived design history.

- [ ] **Step 2: Scan for unintended current references**

Run: `rg -n "biz_compute_target_monthly|算力目标|computeTarget" cockpit docker doc scripts -g "!doc/archive/**" -g "!doc/superpowers/plans/**"`

Expected: only the new drop migration, migration regression test, and this historical implementation record reference the retired identifier.

### Task 4: Verify, migrate, and deliver

**Files:**
- No additional source files.

**Interfaces:**
- Consumes: verified source commit and the live `ceodashboard-db` container.
- Produces: live schema without the retired table and a fast-forward `ttoswar/main` push.

- [ ] **Step 1: Run complete verification**

Run: `npm.cmd run verify`

Expected: lint has no new errors, tests have zero failures, and Vite build exits 0.

- [ ] **Step 2: Verify live precondition and apply migration**

Confirm `biz_compute_target_monthly` contains only the known legacy initialization seed row (`compute_target_id=911000`, `year_month=2026-06`, `target_usage_points=126000000`, `target_capacity_points=292000000`, `target_reply_rate=90.50`) and stop if any other data is present. Apply the required migration, then verify the table is absent and the migration ledger row exists.

- [ ] **Step 3: Refresh and push**

Fetch `ttoswar/main`, require the feature branch to be exactly one clean fast-forward commit ahead, then run `git push ttoswar HEAD:main`.

- [ ] **Step 4: Confirm remote parity**

Compare local `HEAD` with `git ls-remote ttoswar refs/heads/main`; they must match exactly.
