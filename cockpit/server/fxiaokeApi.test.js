// 更新时间: 2026-07-23 15:40:00 CST
// 更新内容: 纷享销客客户端与落库逻辑的单元测试。

import assert from 'node:assert/strict';
import test from 'node:test';

import { assertFxiaokeConfig, createFxiaokeSession, queryObjectRecords } from './fxiaokeApi.js';
import { syncFxiaokeObjects } from './fxiaokeSync.js';

const CONFIG = {
  domain: 'open.example.com',
  appId: 'FSAID_x',
  appSecret: 'secret',
  permanentCode: 'code',
  currentOpenUserId: 'FSUID_x',
};

function jsonResponse(payload) {
  return { json: async () => payload };
}

test('assertFxiaokeConfig 缺配置时报错', () => {
  assert.throws(() => assertFxiaokeConfig({ ...CONFIG, appSecret: '' }), /FXIAOKE_APP_SECRET/);
});

test('公共参数走 body 而非 header', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return jsonResponse({ errorCode: 0, corpAccessToken: 'T', corpId: 'FSCID_x' });
  };

  const session = await createFxiaokeSession(CONFIG, fetchImpl);

  assert.equal(session.base.corpAccessToken, 'T');
  assert.equal(session.base.currentOpenUserId, 'FSUID_x');
  assert.equal(calls[0].headers['x-fs-userid'], undefined);
  assert.match(calls[0].url, /thirdTraceId=[0-9a-f-]{36}/);
});

test('接口返回非 0 错误码时抛出', async () => {
  const fetchImpl = async () => jsonResponse({ errorCode: 30002, errorMessage: 'not authorized' });
  await assert.rejects(() => createFxiaokeSession(CONFIG, fetchImpl), /30002/);
});

test('queryObjectRecords 按 total 翻页', async () => {
  const offsets = [];
  const session = {
    config: CONFIG,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      const offset = body.data.search_query_info.offset;
      offsets.push(offset);
      return jsonResponse({
        errorCode: 0,
        data: { total: 3, dataList: offset === 0 ? [{ _id: 'a' }, { _id: 'b' }] : [{ _id: 'c' }] },
      });
    },
    base: { corpAccessToken: 'T', corpId: 'C', currentOpenUserId: 'U' },
  };

  const { total, records } = await queryObjectRecords(session, 'AccountObj', { pageSize: 2 });

  assert.equal(total, 3);
  assert.deepEqual(records.map((row) => row._id), ['a', 'b', 'c']);
  assert.deepEqual(offsets, [0, 2]);
});

test('单个对象失败不中断其余对象', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params) => {
      statements.push({ sql, params });
      return [[{ run_id: 7 }]];
    },
  };
  const session = {
    config: CONFIG,
    base: {},
    fetchImpl: async (url) => (url.includes('describe')
      ? jsonResponse({ errorCode: 30002, errorMessage: 'not authorized' })
      : jsonResponse({ errorCode: 0, data: { total: 0, dataList: [] } })),
  };

  const result = await syncFxiaokeObjects(connection, session, ['AccountObj', 'ProductObj']);

  assert.equal(result.results.length, 2);
  assert.match(result.results[0].error, /30002/);
  assert.equal(statements.filter(({ sql }) => /INSERT INTO crm_sync_run/.test(sql)).length, 1);
  const finalUpdate = statements.at(-1);
  assert.match(finalUpdate.sql, /UPDATE crm_sync_run/);
  assert.match(finalUpdate.sql, /finished_at = CURRENT_TIMESTAMP/);
  assert.equal(finalUpdate.params[0], 'partial');
  assert.equal(result.status, 'partial');
});

test('legacy self-owned runs sanitize secret-bearing CRM errors before persistence', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params) => {
      statements.push({ sql, params });
      return [[{ run_id: 17 }]];
    },
  };
  const session = {
    config: CONFIG,
    base: { corpAccessToken: 'corp-token-sensitive' },
    fetchImpl: async () => jsonResponse({
      errorCode: 30002,
      errorMessage: `secret=${CONFIG.appSecret} token=corp-token-sensitive payload={"_id":"raw-record-marker"}`,
    }),
  };

  const result = await syncFxiaokeObjects(connection, session, ['AccountObj']);

  assert.equal(result.status, 'partial');
  assert.ok(result.results[0].error.length <= 300);
  for (const unsafe of [CONFIG.appSecret, 'corp-token-sensitive', 'raw-record-marker']) {
    assert.equal(result.results[0].error.includes(unsafe), false);
  }
  const finalUpdate = statements.find(({ sql }) => /finished_at = CURRENT_TIMESTAMP/.test(sql));
  assert.ok(finalUpdate.params[3].length <= 300);
  assert.equal(finalUpdate.params[3].includes('raw-record-marker'), false);
});

test('syncFxiaokeObjects reports JSON-safe incremental progress for a supplied run', async () => {
  const statements = [];
  const snapshots = [];
  const connection = {
    execute: async (sql, params) => {
      statements.push({ sql, params });
      return [[{ run_id: 99 }]];
    },
  };
  const session = {
    config: CONFIG,
    base: {},
    fetchImpl: async (url, init) => {
      const apiName = JSON.parse(init.body)?.data?.apiName;
      if (url.includes('describe') && apiName === 'AccountObj') {
        return jsonResponse({ errorCode: 30002, errorMessage: 'not authorized' });
      }
      return url.includes('describe')
        ? jsonResponse({ errorCode: 0, data: { describe: { fields: {} } } })
        : jsonResponse({ errorCode: 0, data: { total: 0, dataList: [] } });
    },
  };

  const result = await syncFxiaokeObjects(connection, session, ['AccountObj', 'ProductObj'], {
    runId: 7,
    onProgress: async (snapshot) => snapshots.push(snapshot),
  });

  assert.equal(result.runId, 7);
  assert.equal(result.status, 'partial');
  assert.equal(statements.some(({ sql }) => /INSERT INTO crm_sync_run/.test(sql)), false);
  assert.equal(snapshots.length, 3);
  assert.deepEqual(snapshots[0], {
    runId: 7,
    totalObjectCount: 2,
    completedObjectCount: 1,
    failedObjectCount: 1,
    currentObject: 'AccountObj',
    recordCount: 0,
  });
  assert.doesNotThrow(() => JSON.stringify(snapshots[0]));
  assert.deepEqual(snapshots[1], {
    runId: 7,
    totalObjectCount: 2,
    completedObjectCount: 2,
    failedObjectCount: 1,
    currentObject: 'ProductObj',
    recordCount: 0,
  });
  assert.deepEqual(snapshots.at(-1), {
    runId: 7,
    totalObjectCount: 2,
    completedObjectCount: 2,
    failedObjectCount: 1,
    currentObject: null,
    recordCount: 0,
    status: 'partial',
  });
  const progressUpdates = statements.filter(({ sql }) => /current_object = \?/.test(sql));
  assert.deepEqual(progressUpdates.map(({ params }) => params), [
    [2, 1, 1, 'AccountObj', 0, 7],
    [2, 2, 1, 'ProductObj', 0, 7],
  ]);
  assert.equal(statements.filter(({ sql }) => /finished_at = CURRENT_TIMESTAMP/.test(sql)).length, 0);
  assert.equal(statements.some(({ sql }) => /SET finished_at|SET status =/.test(sql)), false);
});

test('syncFxiaokeObjects sends a success terminal progress snapshot', async () => {
  const snapshots = [];
  const connection = {
    execute: async () => [[{ run_id: 12 }]],
  };
  const session = {
    config: CONFIG,
    base: {},
    fetchImpl: async (url) => (url.includes('describe')
      ? jsonResponse({ errorCode: 0, data: { describe: { fields: {} } } })
      : jsonResponse({ errorCode: 0, data: { total: 0, dataList: [] } })),
  };

  const result = await syncFxiaokeObjects(connection, session, ['ProductObj'], {
    runId: 12,
    onProgress: async (snapshot) => snapshots.push(snapshot),
  });

  assert.equal(result.status, 'success');
  assert.deepEqual(snapshots.at(-1), {
    runId: 12,
    totalObjectCount: 1,
    completedObjectCount: 1,
    failedObjectCount: 0,
    currentObject: null,
    recordCount: 0,
    status: 'success',
  });
});
