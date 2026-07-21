# Date-Range Business Data Clearing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the destructive whole-database clear action with a previewed, permission-gated deletion of selected business groups inside one inclusive date range.

**Architecture:** Put the shared scope contract and calendar math in a dependency-free `src/lib` module, put the fixed table/date allowlist and count/delete engine in a focused server module, and keep authentication, password verification, locking, transactions, and auditing in `server/adminData.js`. Render the inline calendar and grouped selection UI as focused React components that call one preview endpoint and the existing clear endpoint with the same normalized scope.

**Tech Stack:** React 19, Vite 8, Node.js built-in test runner, MySQL 8.4 through `mysql2`, existing glass CSS variables, existing `AccessibleDialog` and `authAwareFetch` utilities.

## Global Constraints

- The selected date range is continuous and inclusive of both displayed dates.
- Monthly rows are deleted for every month touched by the date range; the confirmation dialog must list those months.
- The UI exposes exactly nine business groups and never accepts a database table name from the client.
- Presale trials are selected by `trial_start_date`; matching trials and all behavior, assignment, and extension rows are deleted together.
- Compute period rows are selected when their Unix-second period overlaps the chosen Beijing date range.
- Accounts, sessions, audit, migrations, system configuration, imports, organization, staff, channel, channel source, product version, compute dictionaries, and `fact_ai_interaction` are always preserved.
- Preview and delete must use one shared server-side allowlist and matching implementation.
- Clear execution remains super-admin-only and requires the current password, confirmation phrase `清除所选业务数据`, business write lock, one transaction, rollback, and audit metadata without plaintext password.
- Missing scope must return 400 and must never fall back to the old whole-database clear behavior.
- Reuse `var(--line-2)`, `var(--glass-blur)`, `var(--glass-shadow)`, and existing admin controls; add no solid panel background, purple gradient, or glow.
- One implementation feature commit is maintained while iterating: create it in Task 1, then use `git commit --amend --no-edit` in later tasks.

---

## File Map

- Create `cockpit/src/lib/adminDataClearSchema.js`: public group metadata, strict scope normalization, Beijing boundaries, month enumeration, and pure calendar/range helpers shared by client and server.
- Create `cockpit/src/lib/adminDataClearSchema.test.js`: pure contract and calendar tests.
- Create `cockpit/server/adminDataClearScope.js`: fixed table/date allowlist and shared preview/delete query engine.
- Create `cockpit/server/adminDataClearScope.test.js`: query predicates, parameters, order, aggregation, and preservation tests.
- Modify `cockpit/server/adminData.js`: secure preview wrapper, scoped clear orchestration, audit metadata, and HTTP handlers.
- Modify `cockpit/server/adminData.test.js`: scoped clear security, rollback, and no-full-clear regression tests.
- Modify `cockpit/server.js`: production preview route.
- Modify `cockpit/vite.config.js`: development preview route.
- Create `cockpit/src/components/AdminDataRangeCalendar.jsx`: accessible inline continuous-range calendar.
- Create `cockpit/src/components/AdminDataClearPanel.jsx`: business-group selection, preview lifecycle, confirmation, and clear submission.
- Modify `cockpit/src/components/AdminDataPage.jsx`: replace the old clear section/dialog with the new panel.
- Modify `cockpit/src/components/AdminSystem.css`: two-column clear workspace, calendar, group cards, states, and responsive layout.
- Modify `cockpit/src/App.layout.test.js`: source-level UI and route contract assertions following the repository’s existing test style.
- Modify `doc/account-system-data-governance.md`: date/group deletion, preserved data, confirmation phrase, and audit rules.
- Modify `cockpit/README.md`: replace “one-click clear” wording with scoped clear behavior.

---

### Task 1: Shared Scope Contract and Calendar Math

**Files:**
- Create: `cockpit/src/lib/adminDataClearSchema.js`
- Create: `cockpit/src/lib/adminDataClearSchema.test.js`

**Interfaces:**
- Produces: `ADMIN_DATA_CLEAR_CONFIRMATION`, `ADMIN_DATA_CLEAR_GROUPS`, `AdminDataClearScopeError`, `normalizeAdminDataClearScope(input)`, `buildAdminDataClearCalendarDays(monthKey)`, `applyAdminDataClearDate(range, date)`, and `shiftAdminDataClearMonth(monthKey, offset)`.
- Consumes: no project modules; this file must remain safe for both browser and Node imports.

- [ ] **Step 1: Write failing scope and calendar tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ADMIN_DATA_CLEAR_CONFIRMATION,
  ADMIN_DATA_CLEAR_GROUPS,
  applyAdminDataClearDate,
  buildAdminDataClearCalendarDays,
  normalizeAdminDataClearScope,
  shiftAdminDataClearMonth,
} from './adminDataClearSchema.js';

test('normalizes an inclusive Beijing range and touched months', () => {
  const scope = normalizeAdminDataClearScope({
    startDate: '2026-06-28',
    endDate: '2026-07-03',
    groupKeys: ['revenue', 'target'],
  });
  assert.deepEqual(scope.months, ['2026-06', '2026-07']);
  assert.equal(scope.endExclusive, '2026-07-04');
  assert.equal(scope.startEpoch, 1782576000);
  assert.equal(scope.endExclusiveEpoch, 1783094400);
  assert.deepEqual(scope.groupKeys, ['revenue', 'target']);
});

test('rejects missing, impossible, reversed, duplicate, and unknown scope values', () => {
  for (const input of [
    { startDate: '', endDate: '2026-07-01', groupKeys: ['revenue'] },
    { startDate: '2026-02-30', endDate: '2026-03-01', groupKeys: ['revenue'] },
    { startDate: '2026-07-02', endDate: '2026-07-01', groupKeys: ['revenue'] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: [] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: ['revenue', 'revenue'] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: ['unknown'] },
  ]) assert.throws(() => normalizeAdminDataClearScope(input));
});

test('publishes the confirmed nine groups and confirmation phrase', () => {
  assert.equal(ADMIN_DATA_CLEAR_CONFIRMATION, '清除所选业务数据');
  assert.deepEqual(ADMIN_DATA_CLEAR_GROUPS.map((group) => group.key), [
    'revenue', 'target', 'cost', 'opening', 'versionSales',
    'renewal', 'compute', 'delivery', 'presaleTrial',
  ]);
});

test('calendar helpers create a 42-day grid and select a continuous range', () => {
  const days = buildAdminDataClearCalendarDays('2026-07');
  assert.equal(days.length, 42);
  assert.equal(days.filter((day) => day.inMonth).length, 31);
  assert.deepEqual(applyAdminDataClearDate({ startDate: '', endDate: '' }, '2026-07-10'), {
    startDate: '2026-07-10', endDate: '',
  });
  assert.deepEqual(applyAdminDataClearDate({ startDate: '2026-07-10', endDate: '' }, '2026-07-15'), {
    startDate: '2026-07-10', endDate: '2026-07-15',
  });
  assert.deepEqual(applyAdminDataClearDate({ startDate: '2026-07-10', endDate: '' }, '2026-07-05'), {
    startDate: '2026-07-05', endDate: '',
  });
  assert.equal(shiftAdminDataClearMonth('2026-01', -1), '2025-12');
});
```

- [ ] **Step 2: Run the new test and verify it fails because the module does not exist**

Run from `cockpit/`: `node --test src/lib/adminDataClearSchema.test.js`

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `adminDataClearSchema.js`.

- [ ] **Step 3: Implement the shared contract and helpers**

```js
export const ADMIN_DATA_CLEAR_CONFIRMATION = '清除所选业务数据';

export const ADMIN_DATA_CLEAR_GROUPS = Object.freeze([
  { key: 'revenue', label: '经营回款', grainLabel: '日级 + 月度', monthly: true },
  { key: 'target', label: '目标', grainLabel: '月度', monthly: true },
  { key: 'cost', label: '渠道/人力成本', grainLabel: '月度', monthly: true },
  { key: 'opening', label: '开户', grainLabel: '日级', monthly: false },
  { key: 'versionSales', label: '版本销售', grainLabel: '日级', monthly: false },
  { key: 'renewal', label: '续费', grainLabel: '日级', monthly: false },
  { key: 'compute', label: '算力', grainLabel: '日级 + 周期', monthly: false },
  { key: 'delivery', label: '交付', grainLabel: '日级', monthly: false },
  { key: 'presaleTrial', label: '售前试用', grainLabel: '按试用开始日', monthly: false },
]);

const GROUP_KEYS = new Set(ADMIN_DATA_CLEAR_GROUPS.map((group) => group.key));

export class AdminDataClearScopeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AdminDataClearScopeError';
    this.code = code;
    this.statusCode = 400;
  }
}

function strictDate(value, fieldName) {
  const text = String(value || '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new AdminDataClearScopeError(`${fieldName}格式必须为 YYYY-MM-DD`, 'INVALID_CLEAR_DATE');
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (new Date(utc).toISOString().slice(0, 10) !== text) {
    throw new AdminDataClearScopeError(`${fieldName}不是有效日期`, 'INVALID_CLEAR_DATE');
  }
  return text;
}

function addUtcDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthsBetween(startDate, endDate) {
  const months = [];
  let cursor = `${startDate.slice(0, 7)}-01`;
  const last = `${endDate.slice(0, 7)}-01`;
  while (cursor <= last) {
    months.push(cursor.slice(0, 7));
    const date = new Date(`${cursor}T00:00:00.000Z`);
    date.setUTCMonth(date.getUTCMonth() + 1);
    cursor = date.toISOString().slice(0, 10);
  }
  return months;
}

export function normalizeAdminDataClearScope(input = {}) {
  const startDate = strictDate(input.startDate, '开始日期');
  const endDate = strictDate(input.endDate, '结束日期');
  if (endDate < startDate) throw new AdminDataClearScopeError('结束日期不能早于开始日期', 'REVERSED_CLEAR_RANGE');
  if (!Array.isArray(input.groupKeys) || input.groupKeys.length === 0) {
    throw new AdminDataClearScopeError('请至少选择一类业务数据', 'EMPTY_CLEAR_GROUPS');
  }
  const groupKeys = input.groupKeys.map(String);
  if (new Set(groupKeys).size !== groupKeys.length || groupKeys.some((key) => !GROUP_KEYS.has(key))) {
    throw new AdminDataClearScopeError('业务数据类别无效', 'INVALID_CLEAR_GROUPS');
  }
  const endExclusive = addUtcDays(endDate, 1);
  return {
    startDate,
    endDate,
    endExclusive,
    months: monthsBetween(startDate, endDate),
    startEpoch: Math.floor(Date.parse(`${startDate}T00:00:00+08:00`) / 1000),
    endExclusiveEpoch: Math.floor(Date.parse(`${endExclusive}T00:00:00+08:00`) / 1000),
    groupKeys,
  };
}
```

Add these three calendar exports beneath the scope code:

```js
export function shiftAdminDataClearMonth(monthKey, offset) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey))) {
    throw new AdminDataClearScopeError('日历月份无效', 'INVALID_CLEAR_MONTH');
  }
  const date = new Date(`${monthKey}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + Number(offset || 0));
  return date.toISOString().slice(0, 7);
}

export function buildAdminDataClearCalendarDays(monthKey) {
  const normalizedMonth = shiftAdminDataClearMonth(monthKey, 0);
  const first = new Date(`${normalizedMonth}-01T00:00:00.000Z`);
  const mondayOffset = (first.getUTCDay() + 6) % 7;
  first.setUTCDate(first.getUTCDate() - mondayOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + index);
    const dateText = date.toISOString().slice(0, 10);
    return { date: dateText, day: date.getUTCDate(), inMonth: dateText.startsWith(normalizedMonth) };
  });
}

export function applyAdminDataClearDate(range = {}, dateValue) {
  const date = strictDate(dateValue, '选择日期');
  if (!range.startDate || range.endDate || date < range.startDate) {
    return { startDate: date, endDate: '' };
  }
  return { startDate: range.startDate, endDate: date };
}
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run from `cockpit/`: `node --test src/lib/adminDataClearSchema.test.js`

Expected: 4 tests, 4 passed, 0 failed.

- [ ] **Step 5: Create the single implementation commit**

```bash
git add cockpit/src/lib/adminDataClearSchema.js cockpit/src/lib/adminDataClearSchema.test.js
git commit -m "feat: add date-range business data clearing"
```

---

### Task 2: Shared Server Preview/Delete Engine

**Files:**
- Create: `cockpit/server/adminDataClearScope.js`
- Create: `cockpit/server/adminDataClearScope.test.js`

**Interfaces:**
- Consumes: `normalizeAdminDataClearScope()` output from Task 1.
- Produces: `previewAdminDataClearScope(connection, scope)` and `deleteAdminDataClearScope(connection, scope)` returning `{ scope, months, groups, cleared, totalRows }`-compatible summaries.

- [ ] **Step 1: Write failing query-engine tests**

Create the test helpers and then cover the assertions:

```js
function mockScopeConnection() {
  return {
    calls: [],
    async execute(sql, params = []) {
      this.calls.push({ sql, params });
      if (sql.startsWith('SELECT COUNT(*)')) return [[{ row_count: 1 }]];
      return [{ affectedRows: 1 }];
    },
  };
}

function tableFromSql(sql) {
  return /(?:FROM|DELETE FROM) `([^`]+)`/.exec(sql)?.[1] || '';
}

function deleteTables(connection) {
  return connection.calls.filter((call) => call.sql.startsWith('DELETE FROM')).map((call) => tableFromSql(call.sql));
}

function assertCall(connection, table, predicate, params) {
  const call = connection.calls.find((entry) => tableFromSql(entry.sql) === table);
  assert.ok(call, `missing query for ${table}`);
  assert.match(call.sql, new RegExp(predicate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.deepEqual(call.params, params);
}

test('preview uses inclusive daily, whole-month, and compute-overlap predicates', async () => {
  const connection = mockScopeConnection();
  await previewAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-06-28', endDate: '2026-07-03',
    groupKeys: ['revenue', 'compute'],
  }));
  assertCall(connection, 'fact_revenue_daily', '`stat_date` >= ? AND `stat_date` < ?', ['2026-06-28', '2026-07-04']);
  assertCall(connection, 'fact_revenue_channel_monthly', '`year_month` >= ? AND `year_month` <= ?', ['2026-06', '2026-07']);
  assertCall(connection, 'fact_compute_platform_period', '`start_time` < ? AND `end_time` >= ?', [1783094400, 1782576000]);
});

test('presale preview and delete include children before the selected trial roots', async () => {
  const connection = mockScopeConnection();
  const scope = normalizeAdminDataClearScope({
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['presaleTrial'],
  });
  await deleteAdminDataClearScope(connection, scope);
  const tables = deleteTables(connection);
  assert.deepEqual(tables, [
    'fact_presale_trial_extension', 'fact_presale_trial_assignment',
    'fact_presale_trial_behavior', 'fact_presale_trial',
  ]);
  assert.match(connection.calls[0].sql, /trial_start_date/);
});

test('only selected fixed groups are queried and preserved tables never appear', async () => {
  const connection = mockScopeConnection();
  await deleteAdminDataClearScope(connection, normalizeAdminDataClearScope({
    startDate: '2026-07-01', endDate: '2026-07-31', groupKeys: ['cost'],
  }));
  assert.deepEqual(deleteTables(connection), ['biz_channel_cost_monthly', 'biz_labor_cost_monthly']);
  assert.equal(JSON.stringify(connection.calls).includes('dim_user'), false);
  assert.equal(JSON.stringify(connection.calls).includes('dim_staff'), false);
  assert.equal(JSON.stringify(connection.calls).includes('fact_ai_interaction'), false);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run from `cockpit/`: `node --test server/adminDataClearScope.test.js`

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `adminDataClearScope.js`.

- [ ] **Step 3: Implement the fixed query specification**

Use a server-owned frozen map. The complete table membership is:

```js
const GROUP_SPECS = Object.freeze({
  revenue: [
    daily('fact_customer_refund', 'refund_at'),
    daily('fact_revenue_order', 'stat_date'),
    daily('fact_revenue_daily', 'stat_date'),
    monthly('fact_revenue_channel_monthly'),
    monthly('fact_revenue_monthly_override'),
    monthly('fact_sales_member_monthly'),
  ],
  target: [
    monthly('biz_delivery_target_monthly'),
    monthly('biz_target_monthly'),
    monthly('biz_compute_target_monthly'),
  ],
  cost: [monthly('biz_channel_cost_monthly'), monthly('biz_labor_cost_monthly')],
  opening: [daily('fact_opening_account_daily', 'stat_date')],
  versionSales: [daily('fact_version_sales_daily', 'stat_date')],
  renewal: [daily('fact_renewal_daily', 'stat_date')],
  compute: [
    daily('fact_compute_customer_snapshot', 'snapshot_date'),
    period('fact_compute_customer_summary_period'),
    period('fact_compute_level_deduct_period'),
    period('fact_compute_platform_period'),
    period('fact_compute_usage_range_period'),
    daily('fact_compute_customer_daily', 'stat_date'),
    daily('fact_compute_resource_health_daily', 'stat_date'),
    daily('fact_compute_usage_daily', 'stat_date'),
    daily('fact_compute_usage_distribution_daily', 'stat_date'),
    daily('fact_compute_version_consumption_daily', 'stat_date'),
  ],
  delivery: [daily('fact_delivery_order', 'delivery_date')],
  presaleTrial: [
    presaleChild('fact_presale_trial_extension'),
    presaleChild('fact_presale_trial_assignment'),
    presaleChild('fact_presale_trial_behavior'),
    daily('fact_presale_trial', 'trial_start_date'),
  ],
});
```

Implement the query helpers and one sequential runner:

```js
function daily(table, column) {
  return Object.freeze({
    table,
    where: `\`${column}\` >= ? AND \`${column}\` < ?`,
    params: (scope) => [scope.startDate, scope.endExclusive],
  });
}

function monthly(table) {
  return Object.freeze({
    table,
    where: '`year_month` >= ? AND `year_month` <= ?',
    params: (scope) => [scope.months[0], scope.months[scope.months.length - 1]],
  });
}

function period(table) {
  return Object.freeze({
    table,
    where: '`start_time` < ? AND `end_time` >= ?',
    params: (scope) => [scope.endExclusiveEpoch, scope.startEpoch],
  });
}

function presaleChild(table) {
  return Object.freeze({
    table,
    where: '`trial_id` IN (SELECT `trial_id` FROM `fact_presale_trial` WHERE `trial_start_date` >= ? AND `trial_start_date` < ?)',
    params: (scope) => [scope.startDate, scope.endExclusive],
  });
}
```

```js
async function runScope(connection, scope, mode) {
  const groups = [];
  const cleared = [];
  for (const groupKey of scope.groupKeys) {
    let rows = 0;
    for (const spec of GROUP_SPECS[groupKey]) {
      const params = spec.params(scope);
      const sql = mode === 'preview'
        ? `SELECT COUNT(*) AS row_count FROM \`${spec.table}\` WHERE ${spec.where}`
        : `DELETE FROM \`${spec.table}\` WHERE ${spec.where}`;
      const [result] = await connection.execute(sql, params);
      const count = mode === 'preview'
        ? Number(result?.[0]?.row_count || 0)
        : Number(result?.affectedRows || 0);
      rows += count;
      cleared.push({ groupKey, table: spec.table, rows: count });
    }
    groups.push({ key: groupKey, rows });
  }
  return {
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: scope.months,
    groups,
    cleared,
    totalRows: groups.reduce((sum, group) => sum + group.rows, 0),
  };
}
```

Export the wrappers without adding another query path:

```js
export function previewAdminDataClearScope(connection, scope) {
  return runScope(connection, scope, 'preview');
}

export function deleteAdminDataClearScope(connection, scope) {
  return runScope(connection, scope, 'delete');
}
```

- [ ] **Step 4: Run focused query tests and verify they pass**

Run from `cockpit/`: `node --test server/adminDataClearScope.test.js`

Expected: all new query-engine tests pass, 0 failed.

- [ ] **Step 5: Amend the implementation commit**

```bash
git add cockpit/server/adminDataClearScope.js cockpit/server/adminDataClearScope.test.js
git commit --amend --no-edit
```

---

### Task 3: Secure Preview and Scoped Clear HTTP Integration

**Files:**
- Modify: `cockpit/server/adminData.js:21,743-873`
- Modify: `cockpit/server/adminData.test.js:450-560`
- Modify: `cockpit/server.js:32-36,345-354`
- Modify: `cockpit/vite.config.js:31-35,278-290`

**Interfaces:**
- Consumes: `normalizeAdminDataClearScope`, `previewAdminDataClearScope`, `deleteAdminDataClearScope`.
- Produces: `previewAdminDataClear(options)`, scoped `clearAdminData(options)`, `handleAdminDataClearPreviewRequest(req, res)`, and the existing `handleAdminDataClearRequest(req, res)` with the new request contract.

- [ ] **Step 1: Replace old full-clear tests with failing scoped-security tests**

Add tests that inject `scopePreviewer` and `scopeDeleter` dependencies so security orchestration is isolated from SQL tests:

```js
test('scoped clear validates scope, verifies password, holds one lock and audits actual rows', async () => {
  const connection = mockConnection({ existingTables: [] });
  let receivedScope = null;
  const result = await clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    scopeDeleter: async (_connection, scope) => {
      receivedScope = scope;
      return { months: ['2026-07'], groups: [{ key: 'revenue', rows: 12 }], cleared: [], totalRows: 12 };
    },
  });
  assert.equal(receivedScope.endExclusive, '2026-07-16');
  assert.equal(result.totalRows, 12);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  assert.equal(JSON.stringify(connection.calls).includes('Secret-123'), false);
});

test('missing scope never falls back to whole-table delete', async () => {
  let opened = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    connectionFactory: async () => { opened = true; return mockConnection(); },
  }), (error) => error.statusCode === 400);
  assert.equal(opened, false);
});

test('preview is read-only and returns the shared scope summary', async () => {
  const connection = mockConnection();
  const result = await previewAdminDataClear({
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer: async (_connection, scope) => ({ months: scope.months, groups: [{ key: 'cost', rows: 3 }], cleared: [], totalRows: 3 }),
  });
  assert.equal(result.totalRows, 3);
  assert.equal(connection.state.began, 0);
});
```

Add source assertions that both production and Vite register `POST /api/admin/data/clear/preview` behind `requireClearDataAccess`.

- [ ] **Step 2: Run the focused admin tests and verify they fail**

Run from `cockpit/`: `node --test server/adminData.test.js`

Expected: FAIL because preview exports and scoped dependencies do not exist and old clear still deletes whole tables.

- [ ] **Step 3: Implement secure orchestration and handlers**

At module scope import the Task 1 and Task 2 functions and set:

```js
export const CLEAR_CONFIRMATION_TEXT = ADMIN_DATA_CLEAR_CONFIRMATION;
```

Normalize the scope before opening a database connection. `previewAdminDataClear()` opens one connection, runs only `scopePreviewer`, and always closes it. `clearAdminData()` must follow this order:

```js
const scope = normalizeAdminDataClearScope({ startDate, endDate, groupKeys });
if (confirmation !== CLEAR_CONFIRMATION_TEXT) {
  throw new AdminDataOperationError(`确认短语必须完整输入“${CLEAR_CONFIRMATION_TEXT}”`, 'CLEAR_CONFIRMATION_MISMATCH');
}
const connection = await connectionFactory();
locked = await acquireBusinessWriteLock(connection, 0);
await connection.beginTransaction();
const actor = await lockAndRequireActorPermission(connection, actorUserId, 'can_clear_data');
if (!await passwordVerifier(String(password || ''), actor.password_hash)) {
  throw new AdminDataOperationError('当前密码不正确', 'INVALID_CURRENT_PASSWORD');
}
const result = await scopeDeleter(connection, scope);
await recordAdminAudit(connection, {
  actorUserId,
  actionType: 'clear_business_data',
  status: 'success',
  metadata: { confirmationMatched: true, ...result },
});
await connection.commit();
return { ok: true, ...result };
```

The catch path must rollback, audit `failed` with normalized scope metadata when available, and rethrow. The `finally` path must release the business lock and close the connection.

Add `handleAdminDataClearPreviewRequest` and extend the clear handler body mapping:

```js
const scopeInput = {
  startDate: body?.startDate,
  endDate: body?.endDate,
  groupKeys: body?.groupKeys,
};
```

Register the preview path in both server entrypoints immediately before the clear path and use the same `requireClearDataAccess` guard.

- [ ] **Step 4: Run admin and route tests and verify they pass**

Run from `cockpit/`: `node --test server/adminData.test.js server/presaleTrialApi.test.js`

Expected: all selected tests pass, 0 failed.

- [ ] **Step 5: Amend the implementation commit**

```bash
git add cockpit/server/adminData.js cockpit/server/adminData.test.js cockpit/server.js cockpit/vite.config.js
git commit --amend --no-edit
```

---

### Task 4: Accessible Inline Date-Range Calendar

**Files:**
- Create: `cockpit/src/components/AdminDataRangeCalendar.jsx`
- Modify: `cockpit/src/components/AdminSystem.css`
- Modify: `cockpit/src/App.layout.test.js`

**Interfaces:**
- Consumes: Task 1 calendar helpers.
- Produces: `<AdminDataRangeCalendar value={{ startDate, endDate }} onChange={fn} disabled={boolean} />`.

- [ ] **Step 1: Add failing source and helper assertions**

In `App.layout.test.js`, assert that the new component uses a calendar grid, month navigation buttons, 42 date buttons, `aria-pressed`, and the existing helper names. Keep the pure transition behavior in `adminDataClearSchema.test.js` as the behavioral test.

```js
test('admin clear calendar exposes an accessible continuous range picker', () => {
  const source = fs.readFileSync(new URL('./components/AdminDataRangeCalendar.jsx', import.meta.url), 'utf8');
  assert.match(source, /role="grid"/);
  assert.match(source, /aria-pressed=/);
  assert.match(source, /buildAdminDataClearCalendarDays/);
  assert.match(source, /applyAdminDataClearDate/);
  assert.match(source, /上一个月/);
  assert.match(source, /下一个月/);
});
```

- [ ] **Step 2: Run the targeted UI test and verify it fails**

Run from `cockpit/`: `node --test src/App.layout.test.js`

Expected: FAIL because `AdminDataRangeCalendar.jsx` does not exist.

- [ ] **Step 3: Implement the calendar component**

The component must keep only `visibleMonth` locally. Use `value` as the selection source of truth, derive `days`, and call `onChange(applyAdminDataClearDate(value, day.date))` on date click. Start the file with:

```jsx
import { useMemo, useState } from 'react';
import {
  applyAdminDataClearDate,
  buildAdminDataClearCalendarDays,
  shiftAdminDataClearMonth,
} from '../lib/adminDataClearSchema';

function currentBeijingMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  }).format(new Date()).slice(0, 7);
}

function calendarDayClass(day, value) {
  const classes = ['adm-clear-calendar__day'];
  if (!day.inMonth) classes.push('is-outside');
  if (value.startDate && value.endDate && day.date > value.startDate && day.date < value.endDate) classes.push('is-in-range');
  if (day.date === value.startDate) classes.push('is-start');
  if (day.date === value.endDate) classes.push('is-end');
  return classes.join(' ');
}

export default function AdminDataRangeCalendar({ value, onChange, disabled = false }) {
  const [visibleMonth, setVisibleMonth] = useState(() => value.startDate?.slice(0, 7) || currentBeijingMonth());
  const days = useMemo(() => buildAdminDataClearCalendarDays(visibleMonth), [visibleMonth]);
```

Render this exact structure and close the component after it:

```jsx
<article className="adm-clear-card adm-clear-calendar" aria-labelledby="admin-clear-calendar-title">
  <header className="adm-clear-card__head">
    <div>
      <h4 id="admin-clear-calendar-title">选择删除日期</h4>
      <p>选择连续的开始日期和结束日期</p>
    </div>
    <div className="adm-clear-calendar__nav">
      <button type="button" aria-label="上一个月" onClick={() => setVisibleMonth((month) => shiftAdminDataClearMonth(month, -1))}>‹</button>
      <strong>{visibleMonth.replace('-', ' 年 ')} 月</strong>
      <button type="button" aria-label="下一个月" onClick={() => setVisibleMonth((month) => shiftAdminDataClearMonth(month, 1))}>›</button>
    </div>
  </header>
  <div className="adm-clear-calendar__weekdays" aria-hidden="true">
    {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}
  </div>
  <div className="adm-clear-calendar__grid" role="grid">
    {days.map((day) => (
      <button
        key={day.date}
        type="button"
        className={calendarDayClass(day, value)}
        aria-label={day.date}
        aria-pressed={day.date === value.startDate || day.date === value.endDate}
        disabled={disabled}
        onClick={() => onChange(applyAdminDataClearDate(value, day.date))}
      >{day.day}</button>
    ))}
  </div>
  <p className="adm-clear-calendar__range">
    {value.startDate && value.endDate
      ? `${value.startDate} 至 ${value.endDate}`
      : value.startDate ? `${value.startDate} 至 请选择结束日期` : '请选择开始日期和结束日期'}
  </p>
</article>
);
}
```

Add CSS for the exact classes in the JSX. The card background remains transparent:

```css
.adm-clear-calendar__weekdays,
.adm-clear-calendar__grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 5px;
}

.adm-clear-calendar__day {
  min-height: 34px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--txt);
  font: inherit;
  cursor: pointer;
}

.adm-clear-calendar__day.is-outside { opacity: .38; }
.adm-clear-calendar__day.is-in-range { background: var(--glass-cell-hover); }
.adm-clear-calendar__day.is-start,
.adm-clear-calendar__day.is-end {
  border-color: color-mix(in srgb, var(--warn) 55%, var(--line-2));
  background: color-mix(in srgb, var(--warn) 16%, transparent);
}
.adm-clear-calendar__day:focus-visible {
  outline: 2px solid var(--focus-outline);
  outline-offset: 2px;
}
```

- [ ] **Step 4: Run calendar and layout tests and verify they pass**

Run from `cockpit/`: `node --test src/lib/adminDataClearSchema.test.js src/App.layout.test.js`

Expected: all selected tests pass, 0 failed.

- [ ] **Step 5: Amend the implementation commit**

```bash
git add cockpit/src/components/AdminDataRangeCalendar.jsx cockpit/src/components/AdminSystem.css cockpit/src/App.layout.test.js
git commit --amend --no-edit
```

---

### Task 5: Group Selection, Preview, Confirmation, and Page Integration

**Files:**
- Create: `cockpit/src/components/AdminDataClearPanel.jsx`
- Modify: `cockpit/src/components/AdminDataPage.jsx:1-15,43-56,154-186,255-305`
- Modify: `cockpit/src/components/AdminSystem.css`
- Modify: `cockpit/src/App.layout.test.js`

**Interfaces:**
- Consumes: `<AdminDataRangeCalendar>`, `ADMIN_DATA_CLEAR_GROUPS`, `ADMIN_DATA_CLEAR_CONFIRMATION`, `authAwareFetch`, and `AccessibleDialog`.
- Produces: `<AdminDataClearPanel onDataChanged={fn} />`.

- [ ] **Step 1: Add failing UI contract assertions**

Assert that the new panel:

```js
test('admin data clear panel previews and submits an explicit scope', () => {
  const panel = fs.readFileSync(new URL('./components/AdminDataClearPanel.jsx', import.meta.url), 'utf8');
  const page = fs.readFileSync(new URL('./components/AdminDataPage.jsx', import.meta.url), 'utf8');
  assert.match(panel, /\/api\/admin\/data\/clear\/preview/);
  assert.match(panel, /\/api\/admin\/data\/clear/);
  assert.match(panel, /ADMIN_DATA_CLEAR_GROUPS/);
  assert.match(panel, /ADMIN_DATA_CLEAR_CONFIRMATION/);
  assert.match(panel, /月度数据将按整月删除/);
  assert.match(panel, /预计删除/);
  assert.match(panel, /当前密码/);
  assert.match(page, /<AdminDataClearPanel onDataChanged=\{onDataChanged\}/);
  assert.doesNotMatch(page, /一键清空/);
  assert.doesNotMatch(page, /清空全部业务数据/);
});
```

- [ ] **Step 2: Run the targeted layout test and verify it fails**

Run from `cockpit/`: `node --test src/App.layout.test.js`

Expected: FAIL because the panel does not exist and `AdminDataPage` still contains the old whole-clear controls.

- [ ] **Step 3: Implement preview lifecycle and selection state**

In `AdminDataClearPanel`, define the response helper and keep these states: `range`, `selectedKeys`, `previewStatus`, `preview`, `previewMessage`, `dialogOpen`, `password`, `phrase`, `submitStatus`, and `submitMessage`.

```jsx
async function responseJson(response) {
  try { return await response.json(); } catch { return null; }
}

function orderedGroupKeys(keys) {
  const selected = new Set(keys);
  return ADMIN_DATA_CLEAR_GROUPS.filter((group) => selected.has(group.key)).map((group) => group.key);
}

function toggleGroup(setSelectedKeys, key) {
  setSelectedKeys((current) => orderedGroupKeys(
    current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
  ));
}
```

Use an effect that clears stale preview state, skips incomplete scope, aborts obsolete requests, and POSTs only the explicit scope:

```jsx
useEffect(() => {
  setPreview(null);
  setPreviewMessage('');
  if (!range.startDate || !range.endDate || selectedKeys.length === 0) {
    setPreviewStatus('idle');
    return undefined;
  }
  const controller = new AbortController();
  setPreviewStatus('loading');
  authAwareFetch('/api/admin/data/clear/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...range, groupKeys: selectedKeys }),
    signal: controller.signal,
  }).then(async (response) => {
    const body = await responseJson(response);
    if (!response.ok) throw new Error(body?.error || `删除预览失败（${response.status}）`);
    setPreview(body);
    setPreviewStatus('ready');
  }).catch((error) => {
    if (error.name === 'AbortError') return;
    setPreviewStatus('error');
    setPreviewMessage(error.message || '删除预览失败');
  });
  return () => controller.abort();
}, [range.startDate, range.endDate, selectedKeys]);
```

To keep the dependency stable, update `selectedKeys` only through a functional setter and sort keys in `ADMIN_DATA_CLEAR_GROUPS` order before storing them.

- [ ] **Step 4: Implement the two-column panel and confirmation dialog**

Render `<AdminDataRangeCalendar>` on the left. On the right render nine native-checkbox cards, followed by the preview summary and danger button:

```jsx
<section className="adm-surface adm-danger-zone" aria-labelledby="admin-clear-title">
  <div className="adm-section-head">
    <div>
      <h3 id="admin-clear-title">清空业务数据</h3>
      <p>按日期范围清除所选业务数据；账号、基础资料与审计记录保留。</p>
    </div>
  </div>
  <div className="adm-clear-workspace">
    <AdminDataRangeCalendar value={range} onChange={setRange} disabled={submitStatus === 'submitting'} />
    <article className="adm-clear-card adm-clear-groups" aria-labelledby="admin-clear-groups-title">
      <header className="adm-clear-card__head">
        <div><h4 id="admin-clear-groups-title">选择业务数据</h4><p>可同时选择多个业务类别</p></div>
      </header>
      <div className="adm-clear-groups__grid">
        {ADMIN_DATA_CLEAR_GROUPS.map((group) => {
          const checked = selectedKeys.includes(group.key);
          const rows = Number(preview?.groups?.find((item) => item.key === group.key)?.rows || 0);
          return (
            <label className={`adm-clear-group${checked ? ' is-selected' : ''}`} key={group.key}>
              <input type="checkbox" checked={checked} onChange={() => toggleGroup(setSelectedKeys, group.key)} />
              <span><strong>{group.label}</strong><small>{group.grainLabel}</small></span>
              <b>{previewStatus === 'loading' && checked ? '统计中…' : `${rows.toLocaleString('zh-CN')} 行`}</b>
            </label>
          );
        })}
      </div>
    </article>
  </div>
  <footer className="adm-clear-summary">
    <div>
      <strong>{range.startDate && range.endDate ? `${range.startDate} 至 ${range.endDate}` : '请选择完整日期范围'}</strong>
      <span>{selectedKeys.length} 类数据 · 预计删除 {Number(preview?.totalRows || 0).toLocaleString('zh-CN')} 行</span>
      {selectedKeys.some((key) => ADMIN_DATA_CLEAR_GROUPS.find((group) => group.key === key)?.monthly) && preview?.months?.length > 0 && (
        <em>月度数据将按整月删除：{preview.months.join('、')}</em>
      )}
      {previewMessage && <p className="adm-message adm-message--error" role="alert">{previewMessage}</p>}
    </div>
    <button
      className="adm-btn adm-btn--danger"
      type="button"
      disabled={previewStatus !== 'ready' || Number(preview?.totalRows || 0) === 0}
      onClick={() => { setPassword(''); setPhrase(''); setSubmitStatus('idle'); setSubmitMessage(''); setDialogOpen(true); }}
    >清除所选数据</button>
  </footer>
</section>
```

Render the existing `AccessibleDialog` after the section. Its description states that the action cannot be undone; its body repeats `range`, selected group labels, `preview.months`, per-group counts and `preview.totalRows`, followed by the password and confirmation inputs. Bind the form to `handleClear`; disable submit unless `password` is non-empty and `phrase === ADMIN_DATA_CLEAR_CONFIRMATION`.

The submit body must be exactly:

```js
JSON.stringify({
  startDate: range.startDate,
  endDate: range.endDate,
  groupKeys: selectedKeys,
  password,
  confirmation: ADMIN_DATA_CLEAR_CONFIRMATION,
})
```

The dialog must render selected dates, categories, touched months, per-group rows, total rows, current-password input, confirmation input, and cancel/submit controls. Submit through this handler:

```jsx
async function handleClear(event) {
  event.preventDefault();
  setSubmitStatus('submitting');
  setSubmitMessage('');
  try {
    const response = await authAwareFetch('/api/admin/data/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startDate: range.startDate,
        endDate: range.endDate,
        groupKeys: selectedKeys,
        password,
        confirmation: ADMIN_DATA_CLEAR_CONFIRMATION,
      }),
    });
    const body = await responseJson(response);
    if (!response.ok) {
      if (body?.code === 'INVALID_CURRENT_PASSWORD') setPassword('');
      throw new Error(body?.error || `清除失败（${response.status}）`);
    }
    setSubmitStatus('success');
    setSubmitMessage(`已清除 ${Number(body?.totalRows || 0).toLocaleString('zh-CN')} 行业务数据。`);
    onDataChanged?.();
  } catch (error) {
    setSubmitStatus('error');
    setSubmitMessage(error.message || '清除失败');
  }
}
```

On success keep only a close button. On other failures retain the selected scope and confirmation phrase.

Replace all old clear state, handlers, section, and dialog in `AdminDataPage.jsx` with:

```jsx
{canClear && <AdminDataClearPanel onDataChanged={onDataChanged} />}
```

Add wide two-column and `max-width: 900px` single-column styles. Group cards must visibly distinguish selected, loading, error, and disabled states without changing dimensions.

- [ ] **Step 5: Run frontend contract tests and verify they pass**

Run from `cockpit/`: `node --test src/lib/adminDataClearSchema.test.js src/App.layout.test.js`

Expected: all selected tests pass, 0 failed.

- [ ] **Step 6: Run lint on the implemented frontend and server files**

Run from `cockpit/`: `npm.cmd run lint`

Expected: exit 0, no lint errors.

- [ ] **Step 7: Amend the implementation commit**

```bash
git add cockpit/src/components/AdminDataClearPanel.jsx cockpit/src/components/AdminDataPage.jsx cockpit/src/components/AdminSystem.css cockpit/src/App.layout.test.js
git commit --amend --no-edit
```

---

### Task 6: Documentation, Full Verification, and Browser Acceptance

**Files:**
- Modify: `doc/account-system-data-governance.md:14,50-58`
- Modify: `cockpit/README.md:5,256-258`

**Interfaces:**
- Consumes: final route paths, confirmation phrase, group list, and preserved-data behavior from Tasks 1-5.
- Produces: repository documentation aligned with shipped behavior.

- [ ] **Step 1: Update governance documentation**

Replace whole-clear wording with the following explicit contract:

```markdown
“按范围清除业务数据”只允许超级管理员执行。管理员先选择连续日期范围和一个或多个业务类别，系统预览预计删除行数；月度数据按范围涉及月份整月处理，售前试用按试用开始日整条处理，算力周期按范围相交处理。执行时必须验证当前密码和固定短语“清除所选业务数据”，并在一个业务写锁和数据库事务内完成。

范围清除始终保留账号、角色、会话、迁移台账、系统配置与字典、导入历史、管理审计、组织、人员、渠道、渠道来源、产品版本和 AI 交互历史。审计记录日期范围、业务类别、受影响月份及实际删除行数，不记录密码明文。
```

Update README summary and permissions text to link to the governance document and remove “一键清空”.

- [ ] **Step 2: Run focused tests**

Run from `cockpit/`: `node --test server/adminDataClearScope.test.js server/adminData.test.js src/lib/adminDataClearSchema.test.js src/App.layout.test.js`

Expected: all selected tests pass, 0 failed.

- [ ] **Step 3: Run the complete test suite**

Run from `cockpit/`: `npm.cmd test`

Expected baseline: 610 existing tests plus the new tests; 0 failed and the same 2 workbook-dependent skips unless their fixtures are present.

- [ ] **Step 4: Run lint and production build**

Run from `cockpit/`: `npm.cmd run lint`

Expected: exit 0, no lint errors.

Run from `cockpit/`: `npm.cmd run build`

Expected: exit 0 and Vite emits `dist/` assets.

- [ ] **Step 5: Verify the final diff is focused**

Run: `git status --short`, `git diff --check`, and `git diff 88453be --stat`.

Expected: only the files in this plan are changed; no generated `dist`, local `.env`, database export, or unrelated user file is tracked.

- [ ] **Step 6: Amend documentation and all final implementation changes into the feature commit**

```bash
git add doc/account-system-data-governance.md cockpit/README.md
git commit --amend --no-edit
```

- [ ] **Step 7: Rebuild the local project from the feature worktree**

Run from the repository worktree root:

```bash
docker compose -p ceodashboard2 config --quiet
docker compose -p ceodashboard2 up -d --build
docker compose -p ceodashboard2 ps
curl.exe -sS --fail --max-time 20 http://127.0.0.1:5174/api/health
```

Expected: database is healthy, cockpit is up on port 5174, and `/api/health` returns `{"status":"ok", ...}`.

- [ ] **Step 8: Browser acceptance without executing deletion**

Open `http://127.0.0.1:5174/`, enter the system-management data page, and verify:

1. The old “一键清空” control is absent.
2. The left inline calendar selects same-month and cross-month ranges.
3. The right panel shows exactly nine business groups and starts with none selected.
4. Selecting dates and categories loads per-group and total preview counts.
5. Selecting a monthly group lists all touched months in the warning.
6. The clear button remains disabled for incomplete scope, preview error, and zero rows.
7. The confirmation dialog repeats the exact scope and asks for current password plus “清除所选业务数据”.
8. Narrow viewport stacks calendar above the group panel.

Do not submit the final confirmation form against real business data.

- [ ] **Step 9: Record final evidence**

Run: `git status --short --branch`, `git log -2 --oneline --decorate`, and `git show --check --stat HEAD`.

Expected: worktree clean, the feature commit follows the design/plan commits, and `git show --check` reports no whitespace errors.
