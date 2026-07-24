// 更新时间: 2026-07-17 11:30:00 CST
// 更新内容: 算力接口落库窗口固定为北京时间本月至 D-1，并覆盖月初回落上月的边界与业务写锁。
// 更新时间: 2026-07-16 14:24:00 CST
// 更新内容: 回归覆盖同步脚本默认写入昨日开户数，并支持日级开户行持久化。
// 更新时间: 2026-07-16 12:06:00 CST
// 更新内容: 算力接口落库脚本默认窗口统一为本月自然月至当前时间。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildComputeSyncWindow,
  buildOpeningBackfillRange,
  loadExternalComputeTokenUsageSnapshot,
  loadExternalOpeningDailyRows,
  persistComputeTokenUsage,
  persistComputeSync,
  persistOpeningDailyRows,
} from './computeTokenUsageSync.js';

function makeConnection({ lockAcquired = true } = {}) {
  const events = [];
  const statements = [];
  return {
    events,
    statements,
    async beginTransaction() {
      events.push('begin');
    },
    async commit() {
      events.push('commit');
    },
    async rollback() {
      events.push('rollback');
    },
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('GET_LOCK')) {
        events.push('get-lock');
        return [[{ acquired: lockAcquired ? 1 : 0 }]];
      }
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      if (normalized.startsWith('SELECT customer_id, canonical_name AS name')) return [[]];
      if (normalized.startsWith('SELECT DISTINCT nick_name FROM fact_compute_customer_snapshot')) return [[]];
      statements.push({ sql: normalized, params });
      return [{ affectedRows: 1 }];
    },
  };
}

test('buildComputeSyncWindow uses the Beijing reporting month through D-1', () => {
  assert.deepEqual(buildComputeSyncWindow(new Date('2026-07-16T10:00:00+08:00')), {
    start_time: 1782835200,
    end_time: 1784131199,
    snapshot_date: '2026-07-15',
  });

  assert.deepEqual(buildComputeSyncWindow(new Date('2026-08-01T00:30:00+08:00')), {
    start_time: 1782835200,
    end_time: 1785513599,
    snapshot_date: '2026-07-31',
  });
});

test('buildOpeningBackfillRange uses current Beijing month through yesterday', () => {
  assert.deepEqual(buildOpeningBackfillRange(new Date('2026-07-16T10:00:00+08:00')), {
    startDate: '2026-07-01',
    endDate: '2026-07-15',
  });
});

test('loadExternalComputeTokenUsageSnapshot reads every customer page once', async () => {
  const calls = [];
  const snapshot = await loadExternalComputeTokenUsageSnapshot({
    baseUrl: 'https://pre.zhihuige.cc/csrc/',
    token: 'secret-token',
    platformBoardPath: '/csrc/api/v1/customer-management/getPlatformBoard',
    customerBoardPath: '/csrc/api/v1/customer-management/getCustomerBoardList',
    customerPageSize: 2,
    now: new Date('2026-07-16T10:00:00+08:00'),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const parsedUrl = new URL(url);
      const isPlatform = parsedUrl.pathname.endsWith('/getPlatformBoard');
      const page = Number(parsedUrl.searchParams.get('page') || 0);
      const customerRowsByPage = {
        1: [
          { phone: '1', nick_name: '一号', level: 9, deduct: 30, pool: 300 },
          { phone: '2', nick_name: '二号', level: 2, deduct: 20, pool: 200 },
        ],
        2: [
          { phone: '3', nick_name: '三号', level: 6, deduct: 10, pool: 100 },
        ],
      };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status_code: 200,
          data: isPlatform
            ? {
              total: 100,
              incr: 5,
              deduct: 10,
              last_30_day_details: [{ date: 20260715, deduct: 10, incr: 5 }],
              last_30_day_pool: [{ date: 20260715, pool: 100 }],
            }
            : {
              customer_num: 3,
              new_customer_num: 154,
              customer_list: {
                total: 3,
                list: customerRowsByPage[page] ?? [],
              },
              level_deduct_details: { details: [{ level: 9, deduct: 30 }] },
              range_customer_details: { details: [{ range: '算力用量=0', num: 1 }] },
            },
        }),
      };
    },
  });

  const customerPages = calls
    .filter((call) => new URL(call.url).pathname.endsWith('/getCustomerBoardList'))
    .filter((call) => new URL(call.url).searchParams.get('page_size') === '2')
    .map((call) => new URL(call.url).searchParams.get('page'));
  assert.deepEqual(customerPages, ['1', '2']);
  assert.equal(calls.every((call) => call.options.headers['x-token'] === 'secret-token'), true);
  assert.equal(snapshot.customerRows.length, 3);
  assert.equal(snapshot.customerBoard.new_customer_num, 154);
  assert.deepEqual(snapshot.openingDailyRows, [{ date: '2026-07-15', openingCount: 154 }]);
  assert.deepEqual(snapshot.window, {
    start_time: 1782835200,
    end_time: 1784131199,
    snapshot_date: '2026-07-15',
  });
});

test('loadExternalOpeningDailyRows reads one customer summary per day', async () => {
  const calls = [];
  const rows = await loadExternalOpeningDailyRows({
    baseUrl: 'https://pre.zhihuige.cc/csrc/',
    token: 'secret-token',
    customerBoardPath: '/csrc/api/v1/customer-management/getCustomerBoardList',
    startDate: '2026-07-14',
    endDate: '2026-07-15',
    fetchImpl: async (url) => {
      calls.push(url);
      const startTime = new URL(url).searchParams.get('start_time');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status_code: 200,
          data: {
            new_customer_num: startTime === '1783958400' ? 8 : 13,
            customer_list: { total: 0, list: [] },
          },
        }),
      };
    },
  });

  assert.deepEqual(rows, [
    { date: '2026-07-14', openingCount: 8 },
    { date: '2026-07-15', openingCount: 13 },
  ]);
  assert.deepEqual(calls.map((url) => new URL(url).searchParams.get('page_size')), ['1', '1']);
});

test('persistComputeTokenUsage upserts customer snapshots without merging different levels', async () => {
  const connection = makeConnection();
  const result = await persistComputeTokenUsage(connection, {
    window: {
      start_time: 1781539200,
      end_time: 1784131199,
      snapshot_date: '2026-07-15',
    },
    platformBoard: {
      total: 1000,
      incr: 200,
      deduct: 300,
      reply_intercept_deduct: 9,
      dialogue_test_deduct: 7,
      last_30_day_details: [
        { date: 20260715, deduct: 30, incr: 20, ocr_deduct: 3, voc_deduct: 4, video_deduct: 5, reply_intercept_deduct: 6, dialogue_test_deduct: 7 },
      ],
      last_30_day_pool: [
        { date: 20260715, pool: 1000 },
      ],
    },
    customerBoard: {
      customer_num: 2,
      deduct: 300,
      pool: 1000,
      avg_ai_reply_rate: 0.8,
      new_customer_num: 154,
      new_shop_num: 4751,
      video_deduct: 50,
      voc_deduct: 60,
      customer_list: { total: 2, list: [] },
      level_deduct_details: { details: [{ level: 2, deduct: 12 }, { level: 9, deduct: 34 }] },
      range_customer_details: { details: [{ range: '算力用量=0', num: 1 }] },
    },
    customerRows: [
      { phone: '138****0000', nick_name: '同名客户', level: 2, sales_manager: '销售A', customer_manager: '客成A', deduct: 0, pool: 100, avg_ai_reply_rate: 0.6 },
      { phone: '138****0000', nick_name: '同名客户', level: 2, sales_manager: '销售A', customer_manager: '客成A', deduct: 5, pool: 150, avg_ai_reply_rate: 0.65 },
      { phone: '138****0000', nick_name: '同名客户', level: 9, sales_manager: '销售A', customer_manager: '客成A', deduct: 10, pool: 200, avg_ai_reply_rate: 0.7 },
      { phone: '139****0000', nick_name: '缺版本客户', sales_manager: '销售B', customer_manager: '客成B', deduct: 10, pool: 200, avg_ai_reply_rate: 0.7 },
    ],
    openingDailyRows: [
      { date: '2026-07-15', openingCount: 13 },
    ],
  });

  assert.deepEqual(connection.events, ['get-lock', 'begin', 'commit', 'release-lock']);
  assert.deepEqual(result, {
    platformPeriods: 1,
    usageDays: 1,
    customerSummaries: 1,
    customerSnapshots: 3,
    levelPeriods: 2,
    usageRanges: 1,
    openingDays: 1,
    linkedCustomers: 0,
  });
  // 快照写完后必须重算客户身份，算力页的客户 ID 才会跟随客户概览的主数据。
  const identityReset = connection.statements.findIndex((entry) => (
    entry.sql.startsWith('UPDATE fact_compute_customer_snapshot SET customer_id = NULL')
  ));
  const lastSnapshotInsert = connection.statements.findLastIndex((entry) => (
    entry.sql.startsWith('INSERT INTO fact_compute_customer_snapshot')
  ));
  assert.ok(lastSnapshotInsert >= 0 && identityReset > lastSnapshotInsert);
  const customerInserts = connection.statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_compute_customer_snapshot'));
  const openingDeletes = connection.statements.filter((entry) => entry.sql.startsWith('DELETE FROM fact_opening_account_daily'));
  const openingInserts = connection.statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_opening_account_daily'));
  const periodPrunes = connection.statements.filter((entry) => entry.sql.startsWith('DELETE FROM fact_compute_'));
  assert.deepEqual(periodPrunes.map((entry) => entry.params), [
    [1781539200, 1784044800, 1784131199, 1784131199],
    [1781539200, 1784044800, 1784131199, 1784131199],
    [1781539200, 1784044800, 1784131199, 1784131199],
    [1781539200, 1784044800, 1784131199, 1784131199],
  ]);
  assert.equal(customerInserts.length, 3);
  assert.match(customerInserts[0].sql, /snapshot_date, phone, nick_name, level/);
  assert.match(customerInserts[0].sql, /ON CONFLICT \(snapshot_date, phone, nick_name, level\) DO UPDATE SET/);
  assert.deepEqual(customerInserts.map((entry) => entry.params.slice(0, 4)), [
    ['2026-07-15', '138****0000', '同名客户', 2],
    ['2026-07-15', '138****0000', '同名客户', 9],
    ['2026-07-15', '139****0000', '缺版本客户', 0],
  ]);
  assert.deepEqual(openingDeletes.map((entry) => entry.params), [['2026-07-15']]);
  assert.deepEqual(openingInserts.map((entry) => entry.params), [['2026-07-15', 13]]);
  assert.equal(connection.statements.some((entry) => /SELECT COALESCE\(MAX\(id\)/i.test(entry.sql)), false);
});

test('persistComputeTokenUsage returns 409 without starting a transaction when the business write lock is busy', async () => {
  const connection = makeConnection({ lockAcquired: false });
  await assert.rejects(
    persistComputeTokenUsage(connection, { window: {} }),
    (error) => error.code === 'BUSINESS_WRITE_LOCKED' && error.statusCode === 409,
  );
  assert.deepEqual(connection.events, ['get-lock']);
  assert.deepEqual(connection.statements, []);
});

test('persistOpeningDailyRows holds the business write lock for its whole transaction', async () => {
  const connection = makeConnection();
  const result = await persistOpeningDailyRows(connection, [{ date: '2026-07-15', openingCount: 13 }]);
  assert.deepEqual(result, { openingDays: 1 });
  assert.deepEqual(connection.events, ['get-lock', 'begin', 'commit', 'release-lock']);
  assert.equal(connection.statements.some((entry) => entry.sql.startsWith('DELETE FROM fact_opening_account_daily')), true);
  assert.equal(connection.statements.some((entry) => entry.sql.startsWith('INSERT INTO fact_opening_account_daily')), true);
});

test('persistComputeSync keeps snapshot and opening backfill in one lock and one transaction', async () => {
  const connection = makeConnection();
  const snapshot = {
    window: { start_time: 1, end_time: 2, snapshot_date: '2026-07-15' },
    platformBoard: {},
    customerBoard: {},
    customerRows: [],
    openingDailyRows: [],
  };
  const result = await persistComputeSync(connection, snapshot, [
    { date: '2026-07-14', openingCount: 11 },
  ]);
  assert.deepEqual(connection.events, ['get-lock', 'begin', 'commit', 'release-lock']);
  assert.deepEqual(result.openingBackfill, { openingDays: 1 });
  assert.equal(connection.events.filter((event) => event === 'get-lock').length, 1);
  assert.equal(connection.events.filter((event) => event === 'begin').length, 1);
});
