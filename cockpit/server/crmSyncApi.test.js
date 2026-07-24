import assert from 'node:assert/strict';
import test from 'node:test';

import {
  handleCrmSyncStartRequest,
  handleCrmSyncStatusRequest,
} from './crmSyncApi.js';

const RUNNING_SYNC = {
  runId: 123,
  status: 'running',
  totalObjectCount: 23,
  completedObjectCount: 0,
};

function makeResponse() {
  return {
    statusCode: null,
    payload: null,
    writeHead(statusCode) { this.statusCode = statusCode; },
    end(body) { this.payload = JSON.parse(body); },
  };
}

function serviceError(code, message) {
  return Object.assign(new Error(message), { code });
}

test('start returns a 202 safe status and uses only the authenticated actor ID', async () => {
  let receivedOptions = null;
  const response = makeResponse();

  await handleCrmSyncStartRequest({
    method: 'POST',
    user: { id: 42 },
    body: {
      actorUserId: 999,
      objects: ['contact'],
      mapping: { revenue: 'override' },
      credentials: { appSecret: 'must-not-be-used' },
    },
  }, response, {
    crmSyncService: {
      async start(options) {
        receivedOptions = options;
        return RUNNING_SYNC;
      },
    },
  });

  assert.deepEqual(receivedOptions, { actorUserId: 42 });
  assert.equal(response.statusCode, 202);
  assert.deepEqual(response.payload, { ok: true, sync: RUNNING_SYNC });
});

test('status returns safe idle, running, and terminal sync states', async () => {
  for (const sync of [
    { runId: null, status: 'idle', totalObjectCount: 0, completedObjectCount: 0 },
    RUNNING_SYNC,
    { runId: 123, status: 'success', totalObjectCount: 23, completedObjectCount: 23 },
    { runId: 124, status: 'partial', totalObjectCount: 23, completedObjectCount: 20 },
    { runId: 125, status: 'failed', totalObjectCount: 23, completedObjectCount: 2 },
    { runId: 126, status: 'interrupted', totalObjectCount: 23, completedObjectCount: 3 },
  ]) {
    const response = makeResponse();
    await handleCrmSyncStatusRequest({ method: 'GET', user: { id: 42 } }, response, {
      crmSyncService: { async getStatus() { return sync; } },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.payload, { ok: true, sync });
  }
});

test('start conflict returns the current safe run', async () => {
  const response = makeResponse();
  await handleCrmSyncStartRequest({ method: 'POST', user: { id: 42 } }, response, {
    crmSyncService: {
      async start() { throw serviceError('CRM_SYNC_CONFLICT', 'do not expose this implementation detail'); },
      async getStatus() { return RUNNING_SYNC; },
    },
  });

  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.payload, {
    ok: false,
    error: 'CRM sync is already running.',
    code: 'CRM_SYNC_CONFLICT',
    sync: RUNNING_SYNC,
  });
});

test('start conflict falls back to a safe internal error when status lookup fails', async () => {
  const response = makeResponse();
  const secret = 'credential-that-must-not-leak';
  await handleCrmSyncStartRequest({ method: 'POST', user: { id: 42 } }, response, {
    crmSyncService: {
      async start() { throw serviceError('CRM_SYNC_CONFLICT', 'already running'); },
      async getStatus() { throw new Error(`boom ${secret}\nstack trace`); },
    },
  });

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.payload, {
    ok: false,
    error: 'CRM sync request failed.',
    code: 'CRM_SYNC_INTERNAL_ERROR',
  });
  assert.equal(JSON.stringify(response.payload).includes(secret), false);
});

test('start reports absent CRM configuration without exposing configuration values', async () => {
  const response = makeResponse();
  await handleCrmSyncStartRequest({ method: 'POST', user: { id: 42 } }, response, {
    crmSyncService: {
      async start() {
        throw serviceError('CRM_SYNC_NOT_CONFIGURED', 'Missing CRM configuration: FXIAOKE_APP_SECRET=leaked-secret');
      },
    },
  });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.payload, {
    ok: false,
    error: 'CRM sync is not configured.',
    code: 'CRM_SYNC_NOT_CONFIGURED',
  });
  assert.equal(JSON.stringify(response.payload).includes('leaked-secret'), false);
});

test('unexpected start and status errors return safe internal errors', async () => {
  for (const handler of [handleCrmSyncStartRequest, handleCrmSyncStatusRequest]) {
    const response = makeResponse();
    const secret = 'credential-that-must-not-leak';
    await handler({ method: 'POST', user: { id: 42 } }, response, {
      crmSyncService: {
        async start() { throw new Error(`boom ${secret}\nstack trace`); },
        async getStatus() { throw new Error(`boom ${secret}\nstack trace`); },
      },
    });

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.payload, {
      ok: false,
      error: 'CRM sync request failed.',
      code: 'CRM_SYNC_INTERNAL_ERROR',
    });
    assert.equal(JSON.stringify(response.payload).includes(secret), false);
    assert.equal(JSON.stringify(response.payload).includes('stack trace'), false);
  }
});
