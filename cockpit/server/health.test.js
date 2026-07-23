import assert from 'node:assert/strict';
import test from 'node:test';

import { handleHealthRequest } from './health.js';

function createResponse() {
  let body = '';
  return {
    headers: {},
    statusCode: undefined,
    end(chunk) {
      body += chunk;
    },
    json() {
      return JSON.parse(body);
    },
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
  };
}

test('returns ok after SELECT 1 and closes the connection', async () => {
  let ended = 0;
  const response = createResponse();

  await handleHealthRequest({}, response, {
    connectionFactory: async () => ({
      async execute(sql) {
        assert.equal(sql, 'SELECT 1');
        return [[{ 1: 1 }], []];
      },
      async end() {
        ended += 1;
      },
    }),
    imageTag: 'test-image',
  });

  assert.equal(ended, 1);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.json().status, 'ok');
  assert.equal(response.json().dbReachable, true);
  assert.equal(response.json().imageTag, 'test-image');
});

test('returns a safe degraded response and closes the connection when the query fails', async () => {
  let ended = 0;
  const response = createResponse();

  await handleHealthRequest({}, response, {
    connectionFactory: async () => ({
      async execute() {
        throw new Error('secret-db-host fact_private');
      },
      async end() {
        ended += 1;
      },
    }),
  });

  const body = JSON.stringify(response.json());
  assert.equal(ended, 1);
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().status, 'degraded');
  assert.equal(response.json().dbReachable, false);
  assert.doesNotMatch(body, /secret-db-host|fact_private/);
  assert.doesNotMatch(body, /DB_HOST|DB_PASSWORD|database/i);
});
