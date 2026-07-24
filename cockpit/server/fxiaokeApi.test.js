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
  const finalUpdate = statements.at(-1);
  assert.match(finalUpdate.sql, /UPDATE crm_sync_run/);
  assert.equal(finalUpdate.params[0], 'partial');
});
