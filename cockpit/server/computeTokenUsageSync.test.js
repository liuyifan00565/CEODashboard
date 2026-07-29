// 更新时间: 2026-07-29 CST
// 更新内容: 落库窗口改为北京时间近 30 个完整日（至 D-1），与后台管理系统「近 30 日」同口径。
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
      statements.push({ sql: normalized, params });
      return [{ affectedRows: 1 }];
    },
  };
}

test('buildComputeSyncWindow uses the trailing 30 complete Beijing days through D-1', () => {
  // 2026-06-16 00:00:00 +08 ~ 2026-07-15 23:59:59 +08，整 30 天。
  assert.deepEqual(buildComputeSyncWindow(new Date('2026-07-16T10:00:00+08:00')), {
    start_time: 1781539200,
    end_time: 1784131199,
    snapshot_date: '2026-07-15',
  });

  // 跨月不再让窗口塌回 1 天：8 月 1 号取到的仍是完整 30 天（2026-07-02 ~ 07-31）。
  assert.deepEqual(buildComputeSyncWindow(new Date('2026-08-01T00:30:00+08:00')), {
    start_time: 1782921600,
    end_time: 1785513599,
    snapshot_date: '2026-07-31',
  });

  // 窗口长度恒为 30 天——前端按天数外推的「几年烧完」才不会随月份长短漂移。
  for (const iso of ['2026-07-16T10:00:00+08:00', '2026-08-01T00:30:00+08:00', '2026-03-01T09:00:00+08:00']) {
    const window = buildComputeSyncWindow(new Date(iso));
    assert.equal((window.end_time - window.start_time + 1) / 86400, 30);
  }
});

test('buildOpeningBackfillRange uses current Beijing month through yesterday', () => {
  assert.deepEqual(buildOpeningBackfillRange(new Date('2026-07-16T10:00:00+08:00')), {
    startDate: '2026-07-01',
    endDate: '2026-07-15',
  });
});

// 各窗口的 start_time，终点同为 D-1 23:59:59。
// 主窗口已经就是近 30 天，所以近 30 天不再单列一个窗口——同步侧直接复用主窗口的结果。
const MAIN_WINDOW_START = 1781539200;
const WINDOW_7D_START = 1783526400;
const WINDOW_365D_START = 1752595200;
const WINDOW_PRIOR_YEAR_START = 1721059200;

function buildSnapshotFetchImpl({ calls, customerRowsByWindow, shortPage = false }) {
  return async (url, options) => {
    calls.push({ url, options });
    const parsedUrl = new URL(url);
    const { pathname, searchParams } = parsedUrl;
    const startTime = Number(searchParams.get('start_time'));

    if (pathname.endsWith('/getPlatformBoard')) {
      return jsonResponse({
        total: 100,
        incr: 5,
        deduct: 10,
        last_30_day_details: [{ date: 20260715, deduct: 10, incr: 5 }],
        last_30_day_pool: [{ date: 20260715, pool: 100 }],
      });
    }

    if (pathname.endsWith('/unused-customers')) {
      return jsonResponse({
        total: 1,
        list: [{
          user_id: 2,
          last_used_date: '2026-05-01T00:00:00+08:00',
          remark: '已联系待回复',
          web_remark: '等配置',
        }],
      });
    }

    // 开户数请求只取 new_customer_num，page_size 固定为 1。
    if (searchParams.get('page_size') === '1') {
      return jsonResponse({ new_customer_num: 154, customer_list: { total: 0, list: [] } });
    }

    const rows = customerRowsByWindow[startTime] ?? [];
    return jsonResponse({
      customer_num: 3,
      new_customer_num: 154,
      customer_list: {
        total: shortPage ? rows.length + 1 : rows.length,
        list: rows,
      },
      level_deduct_details: { details: [{ level: 9, deduct: 30 }] },
      range_customer_details: { details: [{ range: '算力用量=0', num: 1 }] },
    });
  };
}

function jsonResponse(data) {
  return { ok: true, status: 200, json: async () => ({ status_code: 200, data }) };
}

test('loadExternalComputeTokenUsageSnapshot 单次大页拉取四个窗口并合并健康分输入', async () => {
  const calls = [];
  const snapshot = await loadExternalComputeTokenUsageSnapshot({
    baseUrl: 'https://pre.zhihuige.cc/csrc/',
    token: 'secret-token',
    platformBoardPath: '/csrc/api/v1/customer-management/getPlatformBoard',
    customerBoardPath: '/csrc/api/v1/customer-management/getCustomerBoardList',
    customerPageSize: 2,
    now: new Date('2026-07-16T10:00:00+08:00'),
    fetchImpl: buildSnapshotFetchImpl({
      calls,
      // 接口每个金额字段都返回两份：`deduct` 是底层计费单位，`deduct_points` 是积分，
      // 恒有 deduct = deduct_points × 5。夹具照搬这个形状，断言值一律是**积分**——
      // 同步层一旦退回去读不带后缀的字段，这里立刻变成 5 倍。
      customerRowsByWindow: {
        // 主窗口 = 近 30 天，同一份数据既当主列表也当 rows30d。
        [MAIN_WINDOW_START]: [
          { user_id: 1, phone: '1', nick_name: '一号', level: 9, deduct: 1500, deduct_points: 300, pool: 1500, pool_points: 300 },
          { user_id: 2, phone: '2', nick_name: '二号', level: 2, deduct: 100, deduct_points: 20, pool: 1000, pool_points: 200 },
          { user_id: 3, phone: '3', nick_name: '三号', level: 6, deduct: 50, deduct_points: 10, pool: 500, pool_points: 100 },
        ],
        [WINDOW_7D_START]: [
          { user_id: 1, deduct: 350, deduct_points: 70 },
          { user_id: 3, deduct: 0, deduct_points: 0 },
        ],
        [WINDOW_365D_START]: [
          { user_id: 1, deduct: 18250, deduct_points: 3650 },
          { user_id: 2, deduct: 3650, deduct_points: 730 },
        ],
        // 前一年有消耗即视为已满一年——只有 1 号客户满一年。
        [WINDOW_PRIOR_YEAR_START]: [
          { user_id: 1, deduct: 5000, deduct_points: 1000 },
        ],
      },
    }),
  });

  // 每个窗口只发一次请求，永不翻页——翻页正是客户漏采的根因。
  const boardCalls = calls
    .filter((call) => new URL(call.url).pathname.endsWith('/getCustomerBoardList'))
    .filter((call) => new URL(call.url).searchParams.get('page_size') !== '1');
  // 主窗口就是近 30 天，不再单独为近 30 天多发一次两万行的大页请求。
  assert.equal(boardCalls.length, 4, '主窗口（近30天）+ 近7天 + 近365天 + 前一年，各一次');
  assert.equal(
    boardCalls.filter((call) => new URL(call.url).searchParams.get('start_time') === String(MAIN_WINDOW_START)).length,
    1,
    '同一个窗口只发一次'
  );
  assert.equal(boardCalls.every((call) => new URL(call.url).searchParams.get('page') === '1'), true);
  assert.equal(calls.every((call) => call.options.headers['x-token'] === 'secret-token'), true);

  assert.equal(snapshot.customerRows.length, 3);
  const first = snapshot.customerRows.find((row) => row.user_id === 1);
  assert.equal(first.deduct_7d, 70);
  assert.equal(first.deduct_30d, 300);
  assert.equal(first.deduct_365d, 3650);
  assert.equal(first.deduct_prior_year, 1000, '前一年有消耗即已满一年');
  assert.equal(first.last_used_date, null, '有消耗的客户不在未使用列表里');

  const second = snapshot.customerRows.find((row) => row.user_id === 2);
  assert.equal(second.deduct_7d, 0, '近7天窗口没返回该客户即视为零消耗');
  assert.equal(second.deduct_365d, 730);
  assert.equal(second.deduct_prior_year, 0, '前一年无消耗即未满一年');
  assert.equal(second.last_used_date, '2026-05-01');
  assert.equal(second.ops_remark, '已联系待回复 / 等配置', '异常预警页的运营备注要一并落库');

  assert.deepEqual(snapshot.openingDailyRows, [{ date: '2026-07-15', openingCount: 154 }]);
  assert.deepEqual(snapshot.window, {
    start_time: MAIN_WINDOW_START,
    end_time: 1784131199,
    snapshot_date: '2026-07-15',
  });
});

test('loadExternalComputeTokenUsageSnapshot 单页没取全客户时直接报错而不是静默丢数据', async () => {
  await assert.rejects(
    loadExternalComputeTokenUsageSnapshot({
      baseUrl: 'https://pre.zhihuige.cc/csrc/',
      token: 'secret-token',
      platformBoardPath: '/csrc/api/v1/customer-management/getPlatformBoard',
      customerBoardPath: '/csrc/api/v1/customer-management/getCustomerBoardList',
      now: new Date('2026-07-16T10:00:00+08:00'),
      fetchImpl: buildSnapshotFetchImpl({
        calls: [],
        shortPage: true,
        customerRowsByWindow: {
          [MAIN_WINDOW_START]: [{ user_id: 1, phone: '1', nick_name: '一号', level: 9, deduct: 300, pool: 300 }],
        },
      }),
    }),
    /单页容量不足以取全客户明细/
  );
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
  });
  const customerInserts = connection.statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_compute_customer_snapshot'));
  const openingDeletes = connection.statements.filter((entry) => entry.sql.startsWith('DELETE FROM fact_opening_account_daily'));
  const openingInserts = connection.statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_opening_account_daily'));
  const periodPrunes = connection.statements.filter((entry) => entry.sql.startsWith('DELETE FROM fact_compute_'));
  // 清理条件按报告日整天扫、排除本次这一行（不再锁 start_time）——
  // 窗口口径变更时同一天会留下两行 end_time 相同、start_time 不同的记录，
  // 而读取侧只按 end_time 排序取第一行，留着就会在两套口径之间随机跳。
  assert.match(periodPrunes[0].sql, /end_time BETWEEN \? AND \? AND NOT \(start_time = \? AND end_time = \?\)/);
  assert.deepEqual(periodPrunes.map((entry) => entry.params), [
    [1784044800, 1784131199, 1781539200, 1784131199],
    [1784044800, 1784131199, 1781539200, 1784131199],
    [1784044800, 1784131199, 1781539200, 1784131199],
    [1784044800, 1784131199, 1781539200, 1784131199],
  ]);
  assert.equal(customerInserts.length, 3);
  assert.match(customerInserts[0].sql, /snapshot_date, user_id, phone, nick_name, level/);
  assert.match(customerInserts[0].sql, /deduct_points_7d, deduct_points_30d, deduct_points_365d/);
  assert.match(customerInserts[0].sql, /deduct_points_prior_year, reset_points_365d, last_used_date, opened_at/);
  assert.doesNotMatch(customerInserts[0].sql, /recharge/, '充值流水口径不准，已停用');
  assert.match(customerInserts[0].sql, /ON DUPLICATE KEY UPDATE/);
  assert.deepEqual(customerInserts.map((entry) => entry.params.slice(0, 5)), [
    ['2026-07-15', 0, '138****0000', '同名客户', 2],
    ['2026-07-15', 0, '138****0000', '同名客户', 9],
    ['2026-07-15', 0, '139****0000', '缺版本客户', 0],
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
