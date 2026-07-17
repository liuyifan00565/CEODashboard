import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTH_REFRESH_EVENT,
  authAwareFetch,
  fetchCurrentUser,
} from './auth.js';

function response(status, body = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    },
  };
}

test('fetchCurrentUser only treats 401 as an unauthenticated session', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  globalThis.fetch = async () => response(401, { code: 'AUTH_REQUIRED' });
  assert.equal(await fetchCurrentUser(), null);

  globalThis.fetch = async () => response(200, { user: { id: 7, role: 'employee' } });
  assert.deepEqual(await fetchCurrentUser(), { id: 7, role: 'employee' });
});

test('fetchCurrentUser preserves service failures for the retry state', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  globalThis.fetch = async () => response(503, { error: '数据库暂时不可用' });
  await assert.rejects(
    fetchCurrentUser(),
    (error) => error.status === 503 && error.message === '数据库暂时不可用',
  );
});

test('authAwareFetch requests an identity refresh for 401 and 428 only', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  t.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.window = originalWindow;
  });

  const events = [];
  class TestCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  globalThis.window = {
    CustomEvent: TestCustomEvent,
    dispatchEvent(event) {
      events.push(event);
      return true;
    },
  };

  const statuses = [401, 428, 403];
  const requests = [];
  globalThis.fetch = async (input, init) => {
    requests.push({ input, init });
    return response(statuses.shift());
  };

  await authAwareFetch('/first');
  await authAwareFetch('/second', { method: 'POST' });
  await authAwareFetch('/third');

  assert.deepEqual(events.map((event) => [event.type, event.detail.status]), [
    [AUTH_REFRESH_EVENT, 401],
    [AUTH_REFRESH_EVENT, 428],
  ]);
  assert.equal(requests[0].init.credentials, 'include');
  assert.equal(requests[1].init.method, 'POST');
});
