import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchCrmSyncStatus, startCrmSync } from './crmSyncApi.js';

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
  };
}

test('fetchCrmSyncStatus uses auth-aware GET with no-store cache and returns the safe sync', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  const sync = { runId: 41, status: 'running' };
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    return jsonResponse(200, { ok: true, sync });
  };

  assert.deepEqual(await fetchCrmSyncStatus(), sync);
  assert.deepEqual(calls, [{
    input: '/api/crm-sync/status',
    init: {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    },
  }]);
});

test('startCrmSync uses auth-aware POST and returns the safe sync', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  const sync = { runId: 42, status: 'running' };
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    return jsonResponse(202, { ok: true, sync });
  };

  assert.deepEqual(await startCrmSync(), sync);
  assert.deepEqual(calls, [{
    input: '/api/crm-sync',
    init: {
      credentials: 'include',
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
  }]);
});

test('CRM sync API errors retain status, code, and safe response details', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const details = {
    ok: false,
    error: 'CRM sync is already running.',
    code: 'CRM_SYNC_CONFLICT',
    sync: { runId: 43, status: 'running' },
  };
  globalThis.fetch = async () => jsonResponse(409, details);

  await assert.rejects(
    startCrmSync(),
    (error) => error.status === 409
      && error.code === 'CRM_SYNC_CONFLICT'
      && error.details === details
      && error.message === details.error,
  );
});
