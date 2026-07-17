import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUSINESS_WRITE_LOCK_NAME,
  BusinessWriteLockError,
  acquireBusinessWriteLock,
  releaseBusinessWriteLock,
  withBusinessWriteLock,
} from './businessWriteLock.js';

test('business write lock uses a single named MySQL advisory lock', async () => {
  const calls = [];
  const connection = {
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }], []];
      return [[{ released: 1 }], []];
    },
  };
  assert.equal(await acquireBusinessWriteLock(connection, 0), true);
  assert.equal(await releaseBusinessWriteLock(connection), true);
  assert.deepEqual(calls[0].params, [BUSINESS_WRITE_LOCK_NAME, 0]);
  assert.deepEqual(calls[1].params, [BUSINESS_WRITE_LOCK_NAME]);
});

test('withBusinessWriteLock reports 409 on conflict and always releases after work', async () => {
  const conflictConnection = {
    async execute() {
      return [[{ acquired: 0 }], []];
    },
  };
  await assert.rejects(
    withBusinessWriteLock(conflictConnection, async () => 'never'),
    (error) => error instanceof BusinessWriteLockError && error.statusCode === 409,
  );

  let released = false;
  const connection = {
    async execute(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }], []];
      released = true;
      return [[{ released: 1 }], []];
    },
  };
  await assert.rejects(withBusinessWriteLock(connection, async () => {
    throw new Error('write failed');
  }), /write failed/);
  assert.equal(released, true);
});

test('release failures discard the connection without masking success or the original write error', async () => {
  let destroyedAfterSuccess = false;
  const successConnection = {
    async execute(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }], []];
      throw new Error('release transport failed');
    },
    destroy() {
      destroyedAfterSuccess = true;
    },
  };
  assert.equal(await withBusinessWriteLock(successConnection, async () => 'committed'), 'committed');
  assert.equal(destroyedAfterSuccess, true);

  let destroyedAfterFailure = false;
  const failedWorkConnection = {
    async execute(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }], []];
      return [[{ released: 0 }], []];
    },
    destroy() {
      destroyedAfterFailure = true;
    },
  };
  await assert.rejects(
    withBusinessWriteLock(failedWorkConnection, async () => { throw new Error('original write failed'); }),
    /original write failed/,
  );
  assert.equal(destroyedAfterFailure, true);
});
