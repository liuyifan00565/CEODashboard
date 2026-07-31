import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUSINESS_ROLLBACK_PRESERVED,
  BUSINESS_ROLLBACK_TABLES,
  adminDataRollbackWindow,
  getAdminDataRollbackStatus,
  rollbackAffectedDailyDatasets,
  rollbackSourceConfigFromEnv,
} from './adminDataRollback.js';

test('rollback window restores the reporting month to the preceding month end', () => {
  const window = adminDataRollbackWindow(new Date('2026-07-20T02:00:00.000Z'));
  assert.deepEqual(window, {
    currentMonth: '2026-07',
    currentMonthLabel: '2026年7月',
    rollbackMonth: '2026-06',
    rollbackMonthLabel: '2026年6月',
    cutoffExclusive: '2026-07-01 00:00:00',
    cutoffLabel: '2026-06-30 23:59（北京时间）',
    confirmation: '恢复到2026年6月末',
  });
});

test('rollback uses the Beijing calendar month even on the first day', () => {
  const window = adminDataRollbackWindow(new Date('2026-06-30T16:05:00.000Z'));
  assert.equal(window.currentMonth, '2026-07');
  assert.equal(window.rollbackMonth, '2026-06');
  assert.equal(window.cutoffExclusive, '2026-07-01 00:00:00');
});

test('rollback whitelist contains only business facts and targets', () => {
  assert.equal(BUSINESS_ROLLBACK_TABLES.length, 16);
  assert.ok(BUSINESS_ROLLBACK_TABLES.includes('fact_presale_trial'));
  assert.equal(BUSINESS_ROLLBACK_TABLES.includes('fact_presale_trial_extension'), false);
  assert.ok(BUSINESS_ROLLBACK_TABLES.includes('biz_target_monthly'));
  assert.ok(BUSINESS_ROLLBACK_TABLES.includes('fact_opening_account_daily'));
  assert.equal(BUSINESS_ROLLBACK_TABLES.some((table) => table.startsWith('fact_compute_')), false);
  assert.equal(BUSINESS_ROLLBACK_TABLES.some((table) => table.startsWith('dim_')), false);
  assert.equal(BUSINESS_ROLLBACK_TABLES.includes('fact_ai_interaction'), false);
  assert.ok(BUSINESS_ROLLBACK_PRESERVED.includes('外部积分事实数据'));
  assert.ok(BUSINESS_ROLLBACK_PRESERVED.some((label) => label.includes('基础资料')));
});

test('rollback invalidates only daily datasets whose source tables actually changed', () => {
  // 开户日报不再有可订正的业务行，因此回滚它不会让任何日级数据集失效。
  assert.deepEqual(rollbackAffectedDailyDatasets([
    { table: 'biz_channel_cost_monthly', total: 5 },
    { table: 'fact_opening_account_daily', total: 2 },
    { table: 'fact_delivery_order', total: 0 },
  ]), []);
  assert.deepEqual(rollbackAffectedDailyDatasets([
    { table: 'fact_delivery_order', total: 4 },
  ]), ['delivery_order']);
  assert.deepEqual(rollbackAffectedDailyDatasets([
    { table: 'fact_revenue_channel_monthly', total: 1 },
    { table: 'fact_version_sales_daily', total: 3 },
  ]), ['revenue_daily', 'revenue_order', 'version_sales_daily']);
  assert.deepEqual(rollbackAffectedDailyDatasets([
    { table: 'fact_revenue_order', total: 1 },
  ]), ['revenue_daily', 'revenue_order']);
});

test('rollback status fails closed without opening a database when no source is configured', async () => {
  let opened = false;
  const status = await getAdminDataRollbackStatus({
    now: new Date('2026-07-20T02:00:00.000Z'),
    env: {},
    connectionFactory: async () => {
      opened = true;
      throw new Error('must not open');
    },
  });
  assert.equal(opened, false);
  assert.equal(status.ready, false);
  assert.equal(status.code, 'ROLLBACK_SOURCE_NOT_CONFIGURED');
  assert.equal(status.rollbackMonth, '2026-06');
});

test('rollback status rejects an unsafe source identifier before connecting', async () => {
  let opened = false;
  const status = await getAdminDataRollbackStatus({
    now: new Date('2026-07-20T02:00:00.000Z'),
    env: {
      ROLLBACK_DB_HOST: 'rollback-db',
      ROLLBACK_DB_PORT: '3306',
      ROLLBACK_DB_NAME: 'ceo_dashboard`; DROP DATABASE ceo_dashboard; --',
      ROLLBACK_DB_USERNAME: 'reader',
      ROLLBACK_DB_PASSWORD: 'secret',
    },
    connectionFactory: async () => {
      opened = true;
      throw new Error('must not open');
    },
  });
  assert.equal(opened, false);
  assert.equal(status.ready, false);
  assert.equal(status.code, 'ROLLBACK_SOURCE_IDENTIFIER_INVALID');
});

test('rollback source configuration requires a separate non-root reader account', () => {
  assert.throws(() => rollbackSourceConfigFromEnv({
    ROLLBACK_DB_HOST: 'rollback-db',
    ROLLBACK_DB_PORT: '3306',
    ROLLBACK_DB_NAME: 'ceo_dashboard_rollback',
    ROLLBACK_DB_USERNAME: 'root',
    ROLLBACK_DB_PASSWORD: 'secret',
  }), (error) => error.code === 'ROLLBACK_SOURCE_ACCOUNT_UNSAFE');
  assert.throws(() => rollbackSourceConfigFromEnv({ ROLLBACK_DB_HOST: 'rollback-db' }),
    (error) => error.code === 'ROLLBACK_SOURCE_CONFIG_INCOMPLETE');
});

test('rollback source preserves BIGINT identifiers as exact strings', () => {
  const config = rollbackSourceConfigFromEnv({
    ROLLBACK_DB_HOST: 'rollback-db',
    ROLLBACK_DB_PORT: '3306',
    ROLLBACK_DB_NAME: 'ceo_dashboard_rollback',
    ROLLBACK_DB_USERNAME: 'rollback_reader',
    ROLLBACK_DB_PASSWORD: 'secret',
  });
  assert.equal(config.supportBigNumbers, true);
  assert.equal(config.bigNumberStrings, true);
  assert.equal(config.jsonStrings, true);
});
