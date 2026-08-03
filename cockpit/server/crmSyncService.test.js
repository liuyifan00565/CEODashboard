import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CRM_SYNC_ORPHAN_TIMEOUT_MS,
  createCrmSyncService,
  executeCrmSync,
} from './crmSyncService.js';
import { DEFAULT_CRM_OBJECTS } from './fxiaokeSync.js';

const CONFIG = {
  domain: 'open.example.com',
  appId: 'FSAID_test',
  appSecret: 'secret',
  permanentCode: 'code',
  currentOpenUserId: 'FSUID_test',
};

const NOW = new Date('2026-07-24T03:00:00.000Z');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createDbState(rows = [], nextRunId = 101) {
  return { rows: structuredClone(rows), nextRunId };
}

function createFakeDb({ rows = [], nextRunId = 101, state = createDbState(rows, nextRunId) } = {}) {
  const calls = [];
  let closed = false;

  const connection = {
    async beginTransaction() {
      calls.push({ type: 'begin' });
    },
    async commit() {
      calls.push({ type: 'commit' });
    },
    async rollback() {
      calls.push({ type: 'rollback' });
    },
    async execute(sql, params = []) {
      const normalizedSql = sql.replace(/\s+/g, ' ').trim();
      calls.push({ type: 'execute', sql: normalizedSql, params });

      if (/^SELECT .* FROM crm_sync_run/i.test(normalizedSql)) {
        const runningOnly = /WHERE status = 'running'/i.test(normalizedSql);
        const candidates = runningOnly ? state.rows.filter((row) => row.status === 'running') : state.rows;
        const sorted = [...candidates].sort((a, b) => Number(b.run_id) - Number(a.run_id));
        return [runningOnly ? sorted : sorted.slice(0, 1)];
      }

      if (/^INSERT INTO crm_sync_run/i.test(normalizedSql)) {
        const row = {
          run_id: state.nextRunId,
          status: 'running',
          started_at: '2026-07-24 11:00:00',
          finished_at: null,
          actor_user_id: params[0],
          total_object_count: params[1],
          completed_object_count: 0,
          failed_object_count: 0,
          current_object: null,
          record_count: 0,
          error_message: null,
          result: null,
          is_recent: true,
        };
        state.nextRunId += 1;
        state.rows.push(row);
        return [[row]];
      }

      if (/^UPDATE crm_sync_run/i.test(normalizedSql) && /status = 'interrupted'/i.test(normalizedSql)) {
        const running = state.rows.filter((candidate) => candidate.status === 'running');
        running.forEach((row) => {
          row.status = 'interrupted';
          row.finished_at = '2026-07-24 11:00:00';
        });
        return [{ affectedRows: running.length }];
      }

      if (/^UPDATE crm_sync_run/i.test(normalizedSql)) {
        const runId = params.at(-1);
        const row = state.rows.find((candidate) => candidate.run_id === runId);
        if (row && /SET status = \?, finished_at = \?/i.test(normalizedSql)) {
          row.status = params[0];
          row.finished_at = params[1];
          row.error_message = params[2];
          row.result = params[3];
        }
        if (row && /finished_at = CURRENT_TIMESTAMP, status = \?/i.test(normalizedSql)) {
          row.status = params[0];
          row.finished_at = '2026-07-24 11:05:00';
          row.error_message = params[3];
        }
        return [{ affectedRows: 1 }];
      }

      return [[]];
    },
    async end() {
      closed = true;
      calls.push({ type: 'end' });
    },
  };

  return {
    connection,
    calls,
    state,
    get closed() {
      return closed;
    },
  };
}

function dependencies(overrides = {}) {
  const dbs = [];
  return {
    dbs,
    getConfig: () => CONFIG,
    createConnection: async () => {
      const db = createFakeDb();
      dbs.push(db);
      return db.connection;
    },
    createSession: async () => ({ token: 'not-retained' }),
    syncObjects: async (connection, session, objects, { runId, onProgress }) => {
      await onProgress({
        runId,
        totalObjectCount: objects.length,
        completedObjectCount: objects.length,
        failedObjectCount: 0,
        currentObject: null,
        recordCount: 4,
        status: 'success',
      });
      return {
        runId,
        status: 'success',
        recordCount: 4,
        results: objects.map((apiName) => ({ apiName, fields: 1, records: 1, error: null })),
      };
    },
    mapRevenue: async () => ({
      mapped: 3,
      skipped: [{ reason: 'outside cutover' }],
      unmappedDepartments: [{ id: 'D1', name: 'Other' }],
    }),
    now: () => new Date(NOW),
    ...overrides,
  };
}

test('configured start returns a running HTTP-independent status after initializing the run row', async () => {
  const gate = deferred();
  const deps = dependencies({
    syncObjects: async () => gate.promise,
  });
  const service = createCrmSyncService(deps);

  const status = await service.start({ actorUserId: 42 });

  assert.deepEqual(status, {
    runId: 101,
    status: 'running',
    startedAt: '2026-07-24 11:00:00',
    finishedAt: null,
    actorUserId: 42,
    totalObjectCount: DEFAULT_CRM_OBJECTS.length,
    completedObjectCount: 0,
    failedObjectCount: 0,
    currentObject: null,
    recordCount: 0,
    errorMessage: null,
    revenue: null,
    targets: null,
  });
  const insert = deps.dbs[0].calls.find((call) => call.type === 'execute' && /^INSERT INTO crm_sync_run/.test(call.sql));
  assert.deepEqual(insert.params.slice(0, 4), [42, DEFAULT_CRM_OBJECTS.length, 0, 0]);

  gate.resolve({ runId: 101, status: 'success', recordCount: 0, results: [] });
});

test('a second start conflicts while the in-process task is active', async () => {
  const gate = deferred();
  const deps = dependencies({ syncObjects: async () => gate.promise });
  const service = createCrmSyncService(deps);
  await service.start({ actorUserId: 1 });

  await assert.rejects(
    service.start({ actorUserId: 2 }),
    (error) => error.code === 'CRM_SYNC_CONFLICT' && error.statusCode === 409,
  );

  gate.resolve({ runId: 101, status: 'success', recordCount: 0, results: [] });
});

test('missing CRM config reports only missing environment key names', async () => {
  const service = createCrmSyncService(dependencies({
    getConfig: () => ({
      domain: 'open.example.com',
      appId: '',
      appSecret: 'must-not-leak',
      permanentCode: '',
      currentOpenUserId: '',
    }),
  }));

  await assert.rejects(service.start({ actorUserId: 1 }), (error) => {
    assert.equal(error.code, 'CRM_SYNC_NOT_CONFIGURED');
    assert.equal(error.statusCode, 503);
    assert.deepEqual(error.missingKeys, [
      'FXIAOKE_APP_ID',
      'FXIAOKE_PERMANENT_CODE',
      'FXIAOKE_USER_ID',
    ]);
    assert.equal(error.message.includes('must-not-leak'), false);
    return true;
  });
});

test('web service syncs exactly DEFAULT_CRM_OBJECTS and does not publish a partial source snapshot', async () => {
  const events = [];
  const done = deferred();
  const deps = dependencies({
    syncObjects: async (connection, session, objects, options) => {
      events.push(['sync', objects, options.runId]);
      done.resolve();
      return {
        runId: options.runId,
        status: 'partial',
        recordCount: 8,
        results: [{ apiName: 'AccountObj', fields: 2, records: 8, error: 'denied' }],
      };
    },
    mapRevenue: async () => {
      events.push(['map']);
      return { mapped: 2, skipped: [], unmappedDepartments: [] };
    },
  });
  const service = createCrmSyncService(deps);

  await service.start({ actorUserId: 7 });
  await done.promise;
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(events[0][1], DEFAULT_CRM_OBJECTS);
  assert.equal(events[0][1], DEFAULT_CRM_OBJECTS);
  assert.deepEqual(events.map(([name]) => name), ['sync']);
});

test('mapping failure finalizes the persisted run as failed', async () => {
  const deps = dependencies({
    mapRevenue: async () => {
      throw new Error('mapping exploded');
    },
  });

  const result = await executeCrmSync({ actorUserId: 9 }, deps);

  assert.equal(result.status, 'failed');
  assert.equal(result.errorMessage, 'mapping exploded');
  const finalUpdate = deps.dbs[0].calls.findLast(
    (call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql) && /result =/.test(call.sql),
  );
  assert.match(finalUpdate.sql, /status = \?/);
  assert.equal(finalUpdate.params[0], 'failed');
  assert.equal(finalUpdate.params[2], 'mapping exploded');
});

test('failure status redacts configured secrets, session tokens, and raw CRM payload markers', async () => {
  const sessionToken = 'corp-token-sensitive';
  const deps = dependencies({
    createSession: async () => ({ base: { corpAccessToken: sessionToken } }),
    syncObjects: async () => {
      throw new Error(
        `sync failed secret=${CONFIG.appSecret} code=${CONFIG.permanentCode} `
        + `token=${sessionToken} payload={"_id":"raw-record-marker"}`,
      );
    },
  });

  const result = await executeCrmSync({ actorUserId: 9 }, deps);

  assert.equal(result.status, 'failed');
  assert.ok(result.errorMessage.length <= 300);
  for (const unsafe of [CONFIG.appSecret, CONFIG.permanentCode, sessionToken, 'raw-record-marker']) {
    assert.equal(result.errorMessage.includes(unsafe), false);
  }
  const finalUpdate = deps.dbs[0].calls.findLast(
    (call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql) && /result =/.test(call.sql),
  );
  assert.equal(finalUpdate.params[2], result.errorMessage);
  assert.equal(JSON.stringify(finalUpdate.params).includes('raw-record-marker'), false);
});

test('success persists a JSON-safe summary without raw CRM records or credentials', async () => {
  const rawRecord = { _id: 'secret-record', payload: { customer: 'private' } };
  const deps = dependencies({
    createSession: async () => ({ corpAccessToken: 'token-that-must-not-be-persisted' }),
    syncObjects: async (connection, session, objects, { runId }) => ({
      runId,
      status: 'success',
      recordCount: 1,
      results: [{
        apiName: objects[0],
        fields: 3,
        records: 1,
        error: null,
        rawRecords: [rawRecord],
      }],
    }),
  });

  const result = await executeCrmSync({ actorUserId: 5 }, deps);

  assert.equal(result.status, 'success');
  assert.deepEqual(result.revenue, {
    insertedCount: 3,
    skippedCount: 1,
    unmappedDepartmentCount: 1,
  });
  const finalUpdate = deps.dbs[0].calls.findLast(
    (call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql) && /result =/.test(call.sql),
  );
  const persisted = JSON.parse(finalUpdate.params[3]);
  assert.deepEqual(persisted, {
    objects: [{ apiName: DEFAULT_CRM_OBJECTS[0], fields: 3, records: 1, sourceAbsent: 0, error: null }],
    revenue: result.revenue,
    targets: null,
  });
  assert.equal(JSON.stringify(persisted).includes('secret-record'), false);
  assert.equal(JSON.stringify(persisted).includes('token-that-must-not-be-persisted'), false);
});

test('partial results persist the same JSON-safe summary shape', async () => {
  const deps = dependencies({
    syncObjects: async (connection, session, objects, { runId }) => ({
      runId,
      status: 'partial',
      recordCount: 0,
      results: [{ apiName: objects[0], fields: 0, records: 0, error: 'not authorized', raw: { code: 30002 } }],
    }),
  });

  const result = await executeCrmSync({ actorUserId: 5 }, deps);

  assert.equal(result.status, 'partial');
  const finalUpdate = deps.dbs[0].calls.findLast(
    (call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql) && /result =/.test(call.sql),
  );
  assert.deepEqual(JSON.parse(finalUpdate.params[3]).objects, [
    { apiName: DEFAULT_CRM_OBJECTS[0], fields: 0, records: 0, sourceAbsent: 0, error: 'not authorized' },
  ]);
});

test('a successful object sync reports partial readiness when CRM has no mappable targets', async () => {
  const deps = dependencies({
    mapDashboardSources: async () => ({
      revenue: { mapped: 0, skipped: [], unmappedDepartments: [] },
      targets: { mapped: 0, skipped: [], sourceRecordCount: 0, goalRuleId: null },
    }),
  });

  const result = await executeCrmSync({ actorUserId: 5 }, deps);

  assert.equal(result.status, 'partial');
  assert.equal(result.failedObjectCount, 0);
  assert.equal(result.targets.insertedCount, 0);
  assert.match(result.errorMessage, /CRM 未返回 2026 年 8 月起可映射的部门目标/);
});

test('raw-record markers in object errors are replaced before persistence and browser status', async () => {
  const deps = dependencies({
    syncObjects: async (connection, session, objects, { runId }) => ({
      runId,
      status: 'partial',
      recordCount: 0,
      results: [{
        apiName: objects[0],
        fields: 0,
        records: 0,
        error: 'request failed payload={"_id":"raw-record-marker"}',
      }],
    }),
  });

  const result = await executeCrmSync({ actorUserId: 5 }, deps);

  assert.equal(result.status, 'partial');
  assert.equal(result.errorMessage.includes('raw-record-marker'), false);
  const finalUpdate = deps.dbs[0].calls.findLast(
    (call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql) && /result =/.test(call.sql),
  );
  assert.equal(finalUpdate.params[3].includes('raw-record-marker'), false);
});

test('execution always ends its DB connection after success and failure', async () => {
  const successDeps = dependencies();
  await executeCrmSync({}, successDeps);
  assert.equal(successDeps.dbs[0].closed, true);

  const failureDeps = dependencies({
    createSession: async () => {
      throw new Error('session failure');
    },
  });
  await executeCrmSync({}, failureDeps);
  assert.equal(failureDeps.dbs[0].closed, true);
});

test('getStatus returns active memory state before consulting persisted state', async () => {
  const gate = deferred();
  const deps = dependencies({ syncObjects: async () => gate.promise });
  const service = createCrmSyncService(deps);
  const started = await service.start({ actorUserId: 4 });

  const status = await service.getStatus();

  assert.deepEqual(status, started);
  assert.equal(deps.dbs.length, 2);
  gate.resolve({ runId: started.runId, status: 'success', recordCount: 0, results: [] });
});

test('getStatus returns the latest persisted run when no task is active', async () => {
  const db = createFakeDb({
    rows: [{
      run_id: 88,
      status: 'partial',
      started_at: '2026-07-24T01:00:00.000Z',
      finished_at: '2026-07-24T01:05:00.000Z',
      actor_user_id: 12,
      total_object_count: 23,
      completed_object_count: 23,
      failed_object_count: 2,
      current_object: null,
      record_count: 700,
      error_message: 'two objects failed',
      result: {
        revenue: { insertedCount: 6, skippedCount: 2, unmappedDepartmentCount: 1 },
      },
    }],
  });
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
  }));

  const status = await service.getStatus();

  assert.deepEqual(status, {
    runId: 88,
    status: 'partial',
    startedAt: '2026-07-24T01:00:00.000Z',
    finishedAt: '2026-07-24T01:05:00.000Z',
    actorUserId: 12,
    totalObjectCount: 23,
    completedObjectCount: 23,
    failedObjectCount: 2,
    currentObject: null,
    recordCount: 700,
    errorMessage: 'two objects failed',
    revenue: { insertedCount: 6, skippedCount: 2, unmappedDepartmentCount: 1 },
    targets: null,
  });
  assert.equal(db.closed, true);
});

test('getStatus atomically interrupts an expired persisted running run', async () => {
  const db = createFakeDb({
    rows: [{
      run_id: 90,
      status: 'running',
      started_at: '2026-07-24 09:00:00',
      finished_at: null,
      actor_user_id: 12,
      total_object_count: 23,
      completed_object_count: 3,
      failed_object_count: 0,
      current_object: 'AccountObj',
      record_count: 80,
      error_message: null,
      result: null,
      is_recent: false,
    }],
  });
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
  }));

  const status = await service.getStatus();

  assert.equal(status.status, 'interrupted');
  assert.equal(status.finishedAt, '2026-07-24 11:00:00');
  const events = db.calls.map((call) => (
    call.type === 'execute'
      ? call.sql.match(/^(LOCK|SELECT|UPDATE)/)?.[1]
      : call.type.toUpperCase()
  )).filter(Boolean);
  assert.deepEqual(events, ['BEGIN', 'LOCK', 'SELECT', 'UPDATE', 'SELECT', 'COMMIT', 'END']);
  const runningSelect = db.calls.find(
    (call) => call.type === 'execute' && /WHERE status = 'running'/.test(call.sql),
  );
  assert.match(runningSelect.sql, /CURRENT_TIMESTAMP/);
  assert.deepEqual(runningSelect.params, [CRM_SYNC_ORPHAN_TIMEOUT_MS]);
  assert.equal(db.closed, true);
});

test('invalid persisted status and unsafe legacy error text are normalized before returning status', async () => {
  const db = createFakeDb({
    rows: [{
      run_id: 89,
      status: 'vendor_pending',
      started_at: '2026-07-24 09:00:00',
      finished_at: null,
      actor_user_id: 12,
      error_message: `token=${CONFIG.appSecret} payload={"_id":"raw-record-marker"}`,
    }],
  });
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
  }));

  const status = await service.getStatus();

  assert.equal(status.status, 'failed');
  assert.equal(status.errorMessage.includes(CONFIG.appSecret), false);
  assert.equal(status.errorMessage.includes('raw-record-marker'), false);
  assert.ok(status.errorMessage.length <= 300);
});

test('database-time age comparison blocks a timezone-free recent running row', async () => {
  const db = createFakeDb({
    rows: [{
      run_id: 90,
      status: 'running',
      started_at: '2026-07-24 10:45:00',
      is_recent: true,
    }],
  });
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
  }));

  await assert.rejects(
    service.start({ actorUserId: 3 }),
    (error) => error.code === 'CRM_SYNC_CONFLICT',
  );
  assert.equal(db.calls.some((call) => call.type === 'execute' && /^INSERT INTO crm_sync_run/.test(call.sql)), false);
  const runningSelect = db.calls.find(
    (call) => call.type === 'execute' && /^SELECT .* FROM crm_sync_run/.test(call.sql),
  );
  assert.match(runningSelect.sql, /CURRENT_TIMESTAMP/);
  assert.match(runningSelect.sql, /INTERVAL '1 millisecond'/);
  assert.deepEqual(runningSelect.params, [CRM_SYNC_ORPHAN_TIMEOUT_MS]);
  assert.equal(db.closed, true);
});

test('one recent row conflicts even when other persisted running rows are stale', async () => {
  const db = createFakeDb({
    rows: [
      { run_id: 92, status: 'running', started_at: '2026-07-24 09:00:00', is_recent: false },
      { run_id: 90, status: 'running', started_at: '2026-07-24 10:45:00', is_recent: true },
    ],
  });
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
  }));

  await assert.rejects(
    service.start({ actorUserId: 3 }),
    (error) => error.code === 'CRM_SYNC_CONFLICT',
  );

  const runningSelect = db.calls.find(
    (call) => call.type === 'execute' && /^SELECT .* FROM crm_sync_run/.test(call.sql),
  );
  assert.doesNotMatch(runningSelect.sql, /LIMIT 1/);
  assert.equal(db.calls.some(
    (call) => call.type === 'execute' && /status = 'interrupted'/.test(call.sql),
  ), false);
  assert.equal(db.calls.some(
    (call) => call.type === 'execute' && /^INSERT INTO crm_sync_run/.test(call.sql),
  ), false);
});

test('all expired running rows are atomically interrupted before a new run is inserted', async () => {
  const db = createFakeDb({
    rows: [
      { run_id: 90, status: 'running', started_at: '2026-07-24 09:00:00', is_recent: false },
      { run_id: 91, status: 'running', started_at: '2026-07-24 09:15:00', is_recent: false },
    ],
    nextRunId: 101,
  });
  const gate = deferred();
  const service = createCrmSyncService(dependencies({
    createConnection: async () => db.connection,
    syncObjects: async () => gate.promise,
  }));

  const status = await service.start({ actorUserId: 3 });

  assert.equal(status.runId, 101);
  const events = db.calls.map((call) => (
    call.type === 'execute'
      ? call.sql.match(/^(LOCK|SELECT|UPDATE|INSERT)/)?.[1]
      : call.type.toUpperCase()
  )).filter(Boolean);
  assert.deepEqual(events.slice(0, 7), ['BEGIN', 'LOCK', 'SELECT', 'UPDATE', 'INSERT', 'COMMIT', 'END']);
  const interrupted = db.calls.find((call) => call.type === 'execute' && /^UPDATE crm_sync_run/.test(call.sql));
  assert.match(interrupted.sql, /status = 'interrupted'/);
  assert.match(interrupted.sql, /status = 'running'/);
  assert.deepEqual(interrupted.params, []);
  assert.deepEqual(db.state.rows.filter((row) => row.status === 'interrupted').map((row) => row.run_id), [90, 91]);

  gate.resolve({ runId: 101, status: 'success', recordCount: 0, results: [] });
});

test('persisted run stays running through test-object sync and blocks a separate service instance', async () => {
  const state = createDbState();
  const dbs = [];
  const objectSyncStarted = deferred();
  const objectSyncGate = deferred();
  const deps = dependencies({
    createConnection: async () => {
      const db = createFakeDb({ state });
      dbs.push(db);
      return db.connection;
    },
    createSession: async () => ({
      config: CONFIG,
      base: {},
      fetchImpl: async (url) => ({
        json: async () => (url.includes('describe')
          ? { errorCode: 0, data: { describe: { fields: {} } } }
          : { errorCode: 0, data: { total: 0, dataList: [] } }),
      }),
    }),
    syncObjects: async (connection, session, objects, { runId }) => {
      objectSyncStarted.resolve();
      await objectSyncGate.promise;
      return { runId, status: 'success', recordCount: 0, results: [] };
    },
  });
  const firstService = createCrmSyncService(deps);
  const secondService = createCrmSyncService(deps);

  const started = await firstService.start({ actorUserId: 10 });
  await objectSyncStarted.promise;

  const persisted = state.rows.find((row) => row.run_id === started.runId);
  assert.equal(persisted.status, 'running');
  assert.equal(persisted.finished_at, null);
  await assert.rejects(
    secondService.start({ actorUserId: 11 }),
    (error) => error.code === 'CRM_SYNC_CONFLICT',
  );

  objectSyncGate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
});

test('CLI execution preserves object overrides and skip-mapping through the lower-level function', async () => {
  const objects = ['AccountObj', 'SaleContractObj'];
  let receivedObjects;
  let mappingCalls = 0;
  const deps = dependencies({
    syncObjects: async (connection, session, selected, { runId }) => {
      receivedObjects = selected;
      return { runId, status: 'partial', recordCount: 0, results: [] };
    },
    mapRevenue: async () => {
      mappingCalls += 1;
      return { mapped: 0, skipped: [], unmappedDepartments: [] };
    },
  });

  const result = await executeCrmSync({ objects, skipMapping: true }, deps);

  assert.equal(receivedObjects, objects);
  assert.equal(mappingCalls, 0);
  assert.equal(result.status, 'partial');
  assert.equal(result.errorMessage, null);
  assert.equal(result.revenue, null);
});
