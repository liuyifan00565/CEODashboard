// 更新时间: 2026-07-23
// 更新内容: 覆盖算力快照按客户概览稳定身份解析 customer_id 的唯一命中、多账号共享、歧义与重算清空。
import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveComputeCustomerIds } from './computeCustomerIdentity.js';

function makeConnection({ identityRows = [], nickNames = [] } = {}) {
  const statements = [];
  return {
    statements,
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT customer_id')) return [identityRows];
      if (normalized.startsWith('SELECT DISTINCT nick_name')) {
        return [nickNames.map((nick_name) => ({ nick_name }))];
      }
      statements.push({ sql: normalized, params });
      return [{ affectedRows: params.length ? params.length - 1 : 0 }];
    },
  };
}

function assignments(connection) {
  return connection.statements
    .filter((statement) => statement.sql.includes('SET customer_id = ?'))
    .map((statement) => ({ customerId: statement.params[0], names: statement.params.slice(1) }));
}

test('uniquely matched customer names inherit the customer overview id', async () => {
  const connection = makeConnection({
    identityRows: [{ customer_id: 42, name: '深圳 A 客户', normalized_name: '深圳a客户' }],
    nickNames: ['深圳A客户', '未在主档的店铺'],
  });

  const result = await resolveComputeCustomerIds(connection);

  assert.deepEqual(assignments(connection), [{ customerId: '42', names: ['深圳A客户'] }]);
  assert.equal(result.linkedCustomers, 1);
  assert.equal(result.unmatchedNames, 1);
});

test('multiple compute accounts of one customer share a single customer id', async () => {
  const connection = makeConnection({
    identityRows: [
      { customer_id: 7, name: 'XNDSFK', normalized_name: 'xndsfk' },
      { customer_id: 7, name: 'XNDSFK-主账号', normalized_name: 'xndsfk-主账号' },
      { customer_id: 7, name: 'XNDSFK-子账号', normalized_name: 'xndsfk-子账号' },
    ],
    nickNames: ['XNDSFK-主账号', 'XNDSFK-子账号'],
  });

  await resolveComputeCustomerIds(connection);

  assert.deepEqual(assignments(connection), [
    { customerId: '7', names: ['XNDSFK-主账号', 'XNDSFK-子账号'] },
  ]);
});

test('names pointing at more than one customer stay unlinked instead of guessing', async () => {
  const connection = makeConnection({
    identityRows: [
      { customer_id: 1, name: '同名客户', normalized_name: '同名客户' },
      { customer_id: 2, name: '同名客户', normalized_name: '同名客户' },
    ],
    nickNames: ['同名客户'],
  });

  const result = await resolveComputeCustomerIds(connection);

  assert.deepEqual(assignments(connection), []);
  assert.equal(result.ambiguousNames, 1);
  assert.equal(result.linkedCustomers, 0);
});

test('every run clears existing links first so removed customers stop leaking ids', async () => {
  const connection = makeConnection({ identityRows: [], nickNames: ['任意店铺'] });

  await resolveComputeCustomerIds(connection);

  assert.equal(connection.statements.length, 1);
  assert.match(connection.statements[0].sql, /SET customer_id = NULL WHERE customer_id IS NOT NULL/);
});
