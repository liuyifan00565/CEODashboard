# CRM Manual Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox checkpoints so progress stays reviewable.

**Goal:** Add a super-admin-only “从 CRM 同步” action to 数据维护 → 数据更新监控. It starts the existing 23-object Fxiaoke import in the backend, maps CRM revenue after object sync, reports durable progress through polling, blocks duplicate runs, and refreshes monitor/dashboard data after completion.

**Architecture:** Keep credentials and CRM calls in the server. A new `crmSyncService` owns one in-process task, persists run/progress state in `crm_sync_run`, reuses `syncFxiaokeObjects()` and `mapCrmRevenueToOrders()`, and exposes start/status handlers. Production and Vite development servers mount identical guarded routes. The update-monitor page shows an accessible confirmation dialog, polls while a run is active, survives page refresh through the persisted status endpoint, and triggers existing data refresh callbacks at terminal state.

**Tech Stack:** Node.js ESM, native `node:test`, React 19, Vite 8, PostgreSQL-compatible SQL through the existing DB adapter, existing `AccessibleDialog`, existing `authAwareFetch`.

**Global Constraints:**

- Never send or render `FXIAOKE_APP_SECRET`, permanent code, access token, or other CRM credentials.
- Only `user.role === 'super_admin'` plus maintenance/write permissions may start or inspect this operation; the broader CEO/system-admin role set is insufficient.
- Synchronize all `DEFAULT_CRM_OBJECTS` (currently 23); do not let the browser choose arbitrary objects.
- Preserve `CRM_REVENUE_CUTOVER_DATE = '2026-08-01'`.
- One run at a time. A second start returns HTTP 409 with the current safe status payload.
- Object-level failures produce `partial`, continue remaining objects, and still run revenue mapping against successfully refreshed CRM records.
- Session/auth failures keep the existing 401/428 behavior. Missing CRM configuration returns a safe actionable error naming missing environment-variable keys only.
- Do not call the live CRM API in automated tests.
- Use existing UI tokens and dialog components; keep the update-monitor table and filter cards intact.

---

## Task 1: Extend durable CRM run state

**Files:**

- Create: `scripts/migrations/20260724_crm_manual_sync_progress.sql`
- Modify: `cockpit/server/migration-manifest.tsv`
- Modify: `cockpit/scripts/migrate_database.test.js`
- Modify: `docker/db-init-pg/ceo_dashboard_full.sql`

- [ ] **Step 1: Add a failing manifest/schema test**

Add assertions that:

```js
const migration = MIGRATIONS.find((item) => item.version === '20260724_crm_manual_sync_progress');
assert.equal(migration?.phase, 'customer');
assert.match(migration.sql, /actor_user_id BIGINT/);
assert.match(migration.sql, /current_object TEXT/);
assert.match(migration.sql, /completed_object_count INTEGER/);
assert.match(migration.sql, /failed_object_count INTEGER/);
assert.match(migration.sql, /result JSONB/);
```

Also assert that the migration appears immediately after `20260723_crm_fxiaoke_sync` and before the `daily` phase.
Assert that the PostgreSQL empty-volume initialization defines the same new
`crm_sync_run` columns, so a fresh deployment and an upgraded deployment expose
the same schema.

- [ ] **Step 2: Run the focused test and confirm RED**

Run:

```powershell
cd cockpit
npm.cmd test -- scripts/migrate_database.test.js
```

Expected: failure because the new migration is absent.

- [ ] **Step 3: Add the migration**

Use additive, restart-safe columns:

```sql
ALTER TABLE crm_sync_run
  ADD COLUMN IF NOT EXISTS actor_user_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS total_object_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_object_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_object_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS current_object TEXT NULL,
  ADD COLUMN IF NOT EXISTS result JSONB NULL;

CREATE INDEX IF NOT EXISTS idx_crm_sync_run_started_at
  ON crm_sync_run (started_at DESC);
```

Do not add a foreign key for `actor_user_id`: historical run evidence must remain readable if an account is later removed.

- [ ] **Step 4: Register the migration**

Append this row at the end of the `customer` phase:

```text
20260724_crm_manual_sync_progress|scripts/migrations/20260724_crm_manual_sync_progress.sql|20260724_crm_manual_sync_progress.sql|customer|required
```

- [ ] **Step 5: Keep fresh-database initialization in sync**

Add the same columns and index to
`docker/db-init-pg/ceo_dashboard_full.sql`, and record
`20260724_crm_manual_sync_progress` in its `schema_migrations` seed list.

- [ ] **Step 6: Run migration tests and confirm GREEN**

Run:

```powershell
cd cockpit
npm.cmd test -- scripts/migrate_database.test.js scripts/prepare_migration_bundle.test.js
```

Expected: all selected tests pass.

- [ ] **Step 7: Commit**

```powershell
git add scripts/migrations/20260724_crm_manual_sync_progress.sql cockpit/server/migration-manifest.tsv cockpit/scripts/migrate_database.test.js docker/db-init-pg/ceo_dashboard_full.sql
git commit -m "db: track CRM sync progress"
```

---

## Task 2: Make the existing object sync report progress

**Files:**

- Modify: `cockpit/server/fxiaokeSync.js`
- Modify: `cockpit/server/fxiaokeApi.test.js`

- [ ] **Step 1: Write failing callback and run-ownership tests**

Add tests covering:

1. `syncFxiaokeObjects(connection, session, objects, options)` can use an already-created `runId` instead of inserting a second run.
2. `options.onProgress(snapshot)` is called after each object with:

```js
{
  runId: 7,
  totalObjectCount: 2,
  completedObjectCount: 1,
  failedObjectCount: 1,
  currentObject: 'AccountObj',
  recordCount: 0,
}
```

3. Final callback clears `currentObject` and reports terminal `success` or `partial`.
4. Legacy callers without options still create and finalize their own run.

- [ ] **Step 2: Run the focused test and confirm RED**

Run:

```powershell
cd cockpit
node --test server/fxiaokeApi.test.js
```

- [ ] **Step 3: Add an options contract without breaking the CLI**

Change the signature to:

```js
export async function syncFxiaokeObjects(
  connection,
  session,
  objects = DEFAULT_CRM_OBJECTS,
  { runId: suppliedRunId = null, onProgress = async () => {} } = {},
)
```

Rules:

- Create `crm_sync_run` only when `suppliedRunId == null`.
- Emit a safe snapshot after each object.
- Update the persisted counters after each object when a run ID exists.
- Continue after an object error.
- Finalize the run exactly once with `success` or `partial`.
- Return `{ runId, status, recordCount, results }`.

Do not include CRM payloads or credentials in progress/error structures.

- [ ] **Step 4: Run tests and confirm GREEN**

Run:

```powershell
cd cockpit
node --test server/fxiaokeApi.test.js
```

- [ ] **Step 5: Commit**

```powershell
git add cockpit/server/fxiaokeSync.js cockpit/server/fxiaokeApi.test.js
git commit -m "refactor: expose CRM object sync progress"
```

---

## Task 3: Add a testable background CRM sync service

**Files:**

- Create: `cockpit/server/crmSyncService.js`
- Create: `cockpit/server/crmSyncService.test.js`
- Modify: `cockpit/server/syncFxiaokeCrm.js`

- [ ] **Step 1: Write service tests first**

Inject `createConnection`, `createSession`, `syncObjects`, `mapRevenue`, and `now` so tests never use the network or live database.

Test:

- configured start returns an HTTP-independent status containing `status: 'running'`, `runId`, and initialized counters;
- the service writes `actor_user_id`, total count, and initial progress before background work;
- a second start while the promise is active throws a typed `CRM_SYNC_CONFLICT`;
- missing config throws `CRM_SYNC_NOT_CONFIGURED` and only lists missing environment key names;
- object sync is called with exactly `DEFAULT_CRM_OBJECTS`;
- revenue mapping runs after object sync, including when object status is `partial`;
- mapping failure finalizes the run as `failed`;
- successful/partial results persist a JSON-safe summary, not raw records;
- DB connections are always ended;
- `getStatus()` returns active memory state first, otherwise the latest persisted run;
- a recent persisted `running` row with no matching in-process task still blocks a new start during a documented safety timeout;
- after that timeout, the service atomically marks the orphaned row `interrupted` before allowing a new run, preventing both an endless running display and an immediate post-restart duplicate.

- [ ] **Step 2: Run the new test and confirm RED**

Run:

```powershell
cd cockpit
node --test server/crmSyncService.test.js
```

- [ ] **Step 3: Implement `createCrmSyncService()`**

Public API:

```js
export function createCrmSyncService(dependencies = {}) {
  return {
    start({ actorUserId }),
    getStatus(),
  };
}

export const crmSyncService = createCrmSyncService();
```

Normalized safe status shape:

```js
{
  runId,
  status, // idle | running | success | partial | failed | interrupted
  startedAt,
  finishedAt,
  actorUserId,
  totalObjectCount,
  completedObjectCount,
  failedObjectCount,
  currentObject,
  recordCount,
  errorMessage,
  revenue: {
    insertedCount,
    skippedCount,
    unmappedDepartmentCount,
  } | null,
}
```

`start()` must return as soon as the run row exists and the background promise is registered. Attach an internal `.catch()` so no unhandled rejection can terminate the process.

- [ ] **Step 4: Keep the CLI on the same orchestration path**

Refactor `syncFxiaokeCrm.js` to call the service/orchestration function synchronously for CLI output, while preserving:

- `--objects=AccountObj,SaleContractObj`
- `--skip-mapping`
- nonzero exit code for partial/failed runs

The web route must not accept those CLI overrides.

- [ ] **Step 5: Run service and existing CRM tests**

Run:

```powershell
cd cockpit
node --test server/crmSyncService.test.js server/fxiaokeApi.test.js server/fxiaokeRevenueMapping.test.js
```

- [ ] **Step 6: Commit**

```powershell
git add cockpit/server/crmSyncService.js cockpit/server/crmSyncService.test.js cockpit/server/syncFxiaokeCrm.js
git commit -m "feat: orchestrate background CRM sync"
```

---

## Task 4: Add strict super-admin API handlers

**Files:**

- Create: `cockpit/server/crmSyncApi.js`
- Create: `cockpit/server/crmSyncApi.test.js`
- Modify: `cockpit/server/auth.js`
- Modify: `cockpit/server/auth.test.js`

- [ ] **Step 1: Write failing authorization tests**

Add a dedicated guard:

```js
export function requireStrictSuperAdminMaintenanceWriteAccess(handler, dependencies)
```

Test that it:

- accepts only `role === 'super_admin'`;
- rejects `ceo`, `admin`, and `employee` with 403;
- also requires `canAccessMaintenance` and `canWriteBusinessData`;
- preserves the existing auth/session gates.

Do not change `SYSTEM_ADMIN_ROLES` or the behavior of existing routes.

- [ ] **Step 2: Write failing handler tests**

Handlers:

```js
export async function handleCrmSyncStartRequest(req, res, dependencies)
export async function handleCrmSyncStatusRequest(req, res, dependencies)
```

Test:

- POST start returns 202 and a safe status;
- GET status returns 200 for idle/running/terminal states;
- conflict maps to 409 and includes the current run;
- missing configuration maps to 503 with code `CRM_SYNC_NOT_CONFIGURED`;
- unexpected errors map to 500 without credential values or stack traces;
- actor ID comes from `req.user.id`, never from request JSON;
- request bodies cannot override objects, mapping, or credentials.

- [ ] **Step 3: Run focused tests and confirm RED**

Run:

```powershell
cd cockpit
node --test server/auth.test.js server/crmSyncApi.test.js
```

- [ ] **Step 4: Implement guard and handlers**

Use the existing JSON response style. Response contract:

```json
{
  "ok": true,
  "sync": {
    "runId": 123,
    "status": "running",
    "totalObjectCount": 23,
    "completedObjectCount": 0
  }
}
```

No endpoint returns configuration values.

- [ ] **Step 5: Run focused tests and confirm GREEN**

Run:

```powershell
cd cockpit
node --test server/auth.test.js server/crmSyncApi.test.js
```

- [ ] **Step 6: Commit**

```powershell
git add cockpit/server/auth.js cockpit/server/auth.test.js cockpit/server/crmSyncApi.js cockpit/server/crmSyncApi.test.js
git commit -m "feat: expose guarded CRM sync API"
```

---

## Task 5: Mount identical production and development routes

**Files:**

- Modify: `cockpit/server.js`
- Modify: `cockpit/vite.config.js`
- Create: `cockpit/server/crmSyncWiring.test.js`

- [ ] **Step 1: Write a failing route-parity test**

Statically verify both entry points:

- import both CRM handlers;
- import `requireStrictSuperAdminMaintenanceWriteAccess`;
- expose `POST /api/crm-sync`;
- expose `GET /api/crm-sync/status`;
- return 405 for other methods in Vite middleware;
- wrap both routes with the strict guard.

- [ ] **Step 2: Run the wiring test and confirm RED**

Run:

```powershell
cd cockpit
node --test server/crmSyncWiring.test.js
```

- [ ] **Step 3: Wire production and Vite**

Production routing must compare `url.pathname` and `req.method` for these exact pairs:

- `/api/crm-sync` with `POST`;
- `/api/crm-sync/status` with `GET`.

Vite middleware must perform explicit method checks before calling the same guarded handlers.

- [ ] **Step 4: Run route and auth tests**

Run:

```powershell
cd cockpit
node --test server/crmSyncWiring.test.js server/crmSyncApi.test.js server/auth.test.js
```

- [ ] **Step 5: Commit**

```powershell
git add cockpit/server.js cockpit/vite.config.js cockpit/server/crmSyncWiring.test.js
git commit -m "feat: mount CRM sync routes"
```

---

## Task 6: Add the frontend CRM sync client and polling hook

**Files:**

- Create: `cockpit/src/data/crmSyncApi.js`
- Create: `cockpit/src/data/crmSyncApi.test.js`
- Create: `cockpit/src/hooks/useCrmSync.js`
- Create: `cockpit/src/hooks/useCrmSync.test.js`

- [ ] **Step 1: Write failing API contract tests**

Test:

- `fetchCrmSyncStatus()` calls `GET /api/crm-sync/status` with `cache: 'no-store'`;
- `startCrmSync()` calls `POST /api/crm-sync`;
- both use `authAwareFetch`;
- non-2xx responses throw an error carrying `status`, `code`, and safe response details.

- [ ] **Step 2: Write failing polling-state tests**

The hook should:

- load status on mount when enabled;
- poll every 2 seconds only while `status === 'running'`;
- stop polling at `success`, `partial`, `failed`, or `interrupted`;
- deduplicate the completion callback by `runId`;
- expose `openConfirmation`, `closeConfirmation`, `confirmStart`, `starting`, `error`, and `sync`;
- keep the dialog open and show the error when start fails;
- adopt a 409 response’s current run and begin polling;
- cancel timers and ignore late responses after unmount.

If hook rendering infrastructure is unavailable, extract a pure polling reducer/controller and test that with `node:test`; do not add a new test framework solely for this feature.

- [ ] **Step 3: Run tests and confirm RED**

Run:

```powershell
cd cockpit
node --test src/data/crmSyncApi.test.js src/hooks/useCrmSync.test.js
```

- [ ] **Step 4: Implement the client and hook**

Use 2-second polling while active. The hook must not store credentials or accept object lists.

- [ ] **Step 5: Run tests and confirm GREEN**

Run:

```powershell
cd cockpit
node --test src/data/crmSyncApi.test.js src/hooks/useCrmSync.test.js
```

- [ ] **Step 6: Commit**

```powershell
git add cockpit/src/data/crmSyncApi.js cockpit/src/data/crmSyncApi.test.js cockpit/src/hooks/useCrmSync.js cockpit/src/hooks/useCrmSync.test.js
git commit -m "feat: add CRM sync polling client"
```

---

## Task 7: Build the super-admin update-monitor control

**Files:**

- Create: `cockpit/src/components/CrmSyncControl.jsx`
- Create: `cockpit/src/components/CrmSyncControl.test.js`
- Modify: `cockpit/src/components/MaintenancePage.jsx`
- Modify: `cockpit/src/components/MaintenancePage.css`
- Modify: `cockpit/src/App.jsx`
- Modify: `cockpit/src/App.layout.test.js`

- [ ] **Step 1: Write failing component and wiring tests**

Assert:

- `CrmSyncControl` is rendered only for `user?.role === 'super_admin'`;
- the button text is `从 CRM 同步`;
- clicking opens `AccessibleDialog`;
- the dialog states that all 23 authorized CRM objects are synchronized and revenue is remapped;
- cancel closes the dialog without a POST;
- confirm calls `confirmStart`;
- running state disables duplicate starts and exposes `aria-live="polite"`;
- progress shows `completedObjectCount / totalObjectCount`, current object, records, and failed-object count;
- terminal states distinguish success, partial success, failure, and interrupted;
- partial state includes a concise failure summary;
- `MaintenancePage` receives `user` and passes completion to both local monitor refresh and `onDataChanged`;
- `App.jsx` passes `authState.user` into `MaintenancePage`.

- [ ] **Step 2: Run focused UI tests and confirm RED**

Run:

```powershell
cd cockpit
node --test src/components/CrmSyncControl.test.js src/App.layout.test.js
```

- [ ] **Step 3: Implement the control**

Place the control above the existing update-summary cards, inside the update-monitor panel.

Suggested composition:

```jsx
<CrmSyncControl
  user={user}
  onCompleted={() => {
    onRefreshMonitor();
    onDataChanged?.();
  }}
/>
```

Confirmation dialog:

- title: `确认从 CRM 同步数据`
- summary: `将同步 23 类已授权对象，并按 2026-08-01 起的 CRM 回款规则更新收入数据。`
- actions: `取消` and `确认同步`
- lock only while the start request is being accepted, not for the whole background run.

Status UI:

- running: progress bar plus `已完成 X / 23`;
- success: last completed time and record count;
- partial: warning tone, failed object count, safe error summary;
- failed/interrupted: error tone and retry affordance;
- idle: explanatory copy that data comes from the server-side configured CRM connection.

- [ ] **Step 4: Wire refresh and identity**

Change:

```jsx
export default function MaintenancePage({
  activePage = 'target-maintenance',
  user,
  onDataChanged,
})
```

For update monitor, pass:

```js
{
  monitor: d,
  lastLoadedAt,
  user,
  onRefreshMonitor: () => setDataVersion((v) => v + 1),
  onDataChanged,
}
```

In `App.jsx`, pass `user={authState.user}`. On terminal success/partial, `onDataChanged` increments `dashboardDataVersion`, while `onRefreshMonitor` reloads the maintenance monitor.

- [ ] **Step 5: Style with existing tokens**

Add focused `.mnt-crm-sync-*` rules using `--panel-2`, `--line`, `--txt`, `--muted`, `--good`, `--semantic-warning`, `--semantic-risk`, and `--focus-outline`. Include responsive wrapping and `prefers-reduced-motion`. Do not introduce a new color system.

- [ ] **Step 6: Run focused UI tests and build**

Run:

```powershell
cd cockpit
node --test src/components/CrmSyncControl.test.js src/App.layout.test.js
npm.cmd run build
```

- [ ] **Step 7: Commit**

```powershell
git add cockpit/src/components/CrmSyncControl.jsx cockpit/src/components/CrmSyncControl.test.js cockpit/src/components/MaintenancePage.jsx cockpit/src/components/MaintenancePage.css cockpit/src/App.jsx cockpit/src/App.layout.test.js
git commit -m "feat: add CRM sync control to update monitor"
```

---

## Task 8: Document, verify, and browser-check the complete flow

**Files:**

- Modify: `doc/crm-fxiaoke-integration.md`
- Modify: `cockpit/README.md`

- [ ] **Step 1: Update operator documentation**

Document:

- button location and strict `super_admin` requirement;
- required server environment keys;
- 23-object scope;
- background execution and 2-second UI polling;
- 409 behavior;
- `success`, `partial`, `failed`, and `interrupted` meanings;
- revenue mapping and unchanged `2026-08-01` cutover;
- credentials never enter the browser;
- CLI remains available;
- safe troubleshooting for missing config and partial object authorization.

- [ ] **Step 2: Run the complete verification suite**

Run:

```powershell
cd cockpit
npm.cmd run verify
```

Expected: lint, all tests, and production build pass.

- [ ] **Step 3: Run migration validation without modifying a live database**

Run:

```powershell
cd cockpit
node --test scripts/migrate_database.test.js scripts/prepare_migration_bundle.test.js
```

Do not execute `npm run sync:crm` and do not call the live CRM during validation.

- [ ] **Step 4: Start the isolated worktree and perform browser QA**

Start the project using the worktree’s normal local startup path. Verify:

1. super-admin sees the button on 数据更新监控;
2. non-super-admin/CEO does not see the button;
3. confirmation copy and keyboard focus are correct;
4. with CRM configuration intentionally unavailable, the UI shows the safe configuration error and no secret;
5. with a stubbed service/test fixture, running progress persists across refresh and duplicate start yields the current run;
6. terminal success/partial refreshes both monitor data and dashboard data;
7. narrow viewport remains usable.

Capture screenshots for desktop confirmation, running, and terminal states.

- [ ] **Step 5: Review the diff for scope and secrets**

Run:

```powershell
git diff --check
git status --short
git diff --stat
rg -n "FXIAOKE_(APP_SECRET|PERMANENT_CODE)|corpAccessToken" cockpit/src
```

Expected: no credential values or frontend credential references.

- [ ] **Step 6: Commit docs**

```powershell
git add doc/crm-fxiaoke-integration.md cockpit/README.md
git commit -m "docs: explain manual CRM synchronization"
```

- [ ] **Step 7: Final branch review**

Run:

```powershell
git log --oneline --decorate ttoswar/main..HEAD
git diff --check ttoswar/main...HEAD
git status --short
```

Expected: only planned CRM manual-sync commits, clean worktree, no whitespace errors.

Do not merge or push until the user explicitly approves the verified implementation.

---

## Spec Coverage Checklist

- [ ] Button is on 数据维护 → 数据更新监控.
- [ ] Only strict `super_admin` can see or call it.
- [ ] Confirmation is required.
- [ ] All 23 authorized objects are synchronized.
- [ ] Revenue mapping runs after object synchronization.
- [ ] Cutover remains 2026-08-01.
- [ ] Work runs in the backend and survives page navigation.
- [ ] UI polls and recovers status after refresh.
- [ ] Duplicate starts are blocked with 409.
- [ ] Progress, partial failures, last result, and actor are persisted safely.
- [ ] Completion refreshes monitor and dashboard data.
- [ ] Credentials stay server-only.
- [ ] CLI remains supported.
- [ ] Unit, wiring, migration, full verification, and browser QA are included.
