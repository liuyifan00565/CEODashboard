import assert from 'node:assert/strict';
import test from 'node:test';

import { dbConfigFromEnv } from './db.js';
import { dbConfigFromEnv as dashboardDbConfigFromEnv } from './dashboardData.js';

test('production database connections preserve BIGINT values as strings', () => {
  const config = dbConfigFromEnv();

  assert.equal(config.supportBigNumbers, true);
  assert.equal(config.bigNumberStrings, true);
});

test('dashboard database connections preserve BIGINT values as strings', () => {
  const config = dashboardDbConfigFromEnv();

  assert.equal(config.supportBigNumbers, true);
  assert.equal(config.bigNumberStrings, true);
});
