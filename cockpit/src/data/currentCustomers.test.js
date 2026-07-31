import { test } from 'node:test';
import assert from 'node:assert/strict';

import { loadCurrentCustomers } from './currentCustomers.js';

test('loads current customers through the authenticated local proxy', async () => {
  const calls = [];
  const result = await loadCurrentCustomers({
    page: 2,
    pageSize: 50,
    searchField: 'company_name',
    query: '示例企业',
    level: 9,
    sortField: 'usageTotal',
    sortDir: 'asc',
    statuses: [1, 0],
    excludedLevels: [2],
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          rows: [{ id: '1', owner: '客户甲' }],
          total: 51,
          page: 2,
          pageSize: 50,
          fetchedAt: '2026-07-27T08:00:00.000Z',
        }),
      };
    },
  });

  const url = new URL(calls[0].url, 'http://internal');
  assert.equal(url.pathname, '/api/current-customers');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    page: '2',
    pageSize: '50',
    searchField: 'company_name',
    query: '示例企业',
    level: '9',
    sortField: 'usageTotal',
    sortDir: 'asc',
    statuses: '1,0',
    excludeLevels: '2',
  });
  assert.equal(calls[0].options.method, 'GET');
  assert.deepEqual(result.rows, [{ id: '1', owner: '客户甲' }]);
  assert.equal(result.total, 51);
});

test('surfaces the server error without exposing configuration', async () => {
  await assert.rejects(
    loadCurrentCustomers({
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        json: async () => ({ error: '当前客户接口未配置。' }),
      }),
    }),
    /当前客户接口未配置/,
  );
});
