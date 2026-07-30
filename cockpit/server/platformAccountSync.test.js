import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ACCOUNT_PAGE_SIZE,
  REFRESH_PAGE_SIZE,
  BOARD_PAGE_SIZE,
  beijingDateRange,
  persistPlatformAccounts,
  rebuildOpeningDailyFromAccounts,
  writeAccountLevelDaily,
  beijingDayWindow,
  loadPlatformAccountDaily,
  loadPlatformAccountListPages,
  loadPlatformAccountSnapshot,
  mergePlatformAccountRows,
  platformAccountConfigFromEnv,
  platformAccountListFields,
  upsertPlatformAccountListRows,
  writePlatformAccountDaily,
  writePlatformAccounts,
  yesterdayBeijingDate,
} from './platformAccountSync.js';

// 北京时间 2026-07-01 00:00:00 至 2026-07-30 23:59:59 的完整 30 天窗口。
const WINDOW = { start_time: 1782835200, end_time: 1785427199 };

function account(overrides = {}) {
  return {
    id: '6118',
    userId: 176592,
    owner: '青麦电商',
    company: '青麦电商有限公司',
    industry: '女装',
    accountLevel: 2,
    salesOwner: '发哥',
    successOwner: '郑惠敏',
    balance: 2040,
    yesterdayUsage: 8,
    dayChangePct: 33.33,
    last7DaysUsage: 24,
    openedAt: '2026-07-27 19:44:23',
    phone: '19975276906',
    status: 1,
    expiresAt: '2026-08-04',
    ...overrides,
  };
}

test('merges board metrics onto accounts by upstream id', () => {
  const merged = mergePlatformAccountRows(
    [account()],
    [{ id: 6118, deduct_points: 1000, video_deduct_points: 2.4, voc_deduct_points: 6.8, avg_ai_reply_rate: 0.81 }],
    WINDOW,
  );

  assert.equal(merged.matched, 1);
  assert.equal(merged.unmatchedAccounts, 0);
  assert.equal(merged.unmatchedBoardRows, 0);
  const [row] = merged.rows;
  assert.equal(row.accountId, 6118);
  assert.equal(row.userId, 176592);
  assert.equal(row.usageWindowPoints, 1000);
  assert.equal(row.videoWindowPoints, 2.4);
  assert.equal(row.vocWindowPoints, 6.8);
  // 上游按 0-1 小数返回回复率，落库统一换算成 0-100，避免把 0.81 当成 0.81%。
  assert.equal(row.avgAiReplyRate, 81);
  assert.equal(row.usage7dPoints, 24);
  assert.equal(row.balancePoints, 2040);
});

test('takes lifetime usage from the wide-window pass, not the 30-day pass', () => {
  const { rows } = mergePlatformAccountRows(
    [account()],
    [{ id: 6118, deduct_points: 1532442.6 }],
    WINDOW,
    [{ id: 6118, deduct_points: 3525448.8 }],
  );
  assert.equal(rows[0].usageWindowPoints, 1532442.6);
  assert.equal(rows[0].usageTotalPoints, 3525448.8);
});

test('leaves lifetime usage at zero when the wide-window pass has no row', () => {
  const { rows } = mergePlatformAccountRows([account()], [{ id: 6118, deduct_points: 100 }], WINDOW, []);
  assert.equal(rows[0].usageWindowPoints, 100);
  assert.equal(rows[0].usageTotalPoints, 0);
});

test('keeps accounts that the usage board never returned, with zeroed window metrics', () => {
  const merged = mergePlatformAccountRows([account({ id: '9001' })], [], WINDOW);

  assert.equal(merged.matched, 0);
  assert.equal(merged.unmatchedAccounts, 1);
  assert.equal(merged.rows[0].usageWindowPoints, 0);
  assert.equal(merged.rows[0].avgAiReplyRate, 0);
});

test('stamps every row with the requested Beijing window so the usage figure is self-describing', () => {
  const { rows } = mergePlatformAccountRows([account()], [], WINDOW);
  assert.equal(rows[0].usageWindowStart, '2026-07-01');
  assert.equal(rows[0].usageWindowEnd, '2026-07-30');
});

test('normalizes blank upstream dates to null instead of empty strings', () => {
  const { rows } = mergePlatformAccountRows(
    [account({ openedAt: '', expiresAt: '' })],
    [],
    WINDOW,
  );
  assert.equal(rows[0].openedAt, null);
  assert.equal(rows[0].expiresAt, null);
});

test('pages both upstream sources and requests the drift-free board sort', () => {
  const boardPages = [];
  const listPages = [];
  const boardRow = (id) => ({ id, deduct_points: id, video_deduct_points: 0, voc_deduct_points: 0, avg_ai_reply_rate: 0.5 });

  const fetchImpl = async (url, options) => {
    if (String(url).includes('getCustomerBoardList')) {
      const params = new URL(String(url)).searchParams;
      boardPages.push({
        page: Number(params.get('page')),
        sortType: Number(params.get('sort_type')),
        startTime: Number(params.get('start_time')),
      });
      const page = Number(params.get('page'));
      const list = page === 1
        ? Array.from({ length: BOARD_PAGE_SIZE }, (unused, index) => boardRow(index + 1))
        : [boardRow(BOARD_PAGE_SIZE + 1)];
      return { ok: true, status: 200, json: async () => ({ status_code: 200, data: { customer_list: { total: BOARD_PAGE_SIZE + 1, list } } }) };
    }
    const body = JSON.parse(options.body);
    listPages.push(body.page);
    const list = body.page === 1
      ? Array.from({ length: ACCOUNT_PAGE_SIZE }, (unused, index) => ({ id: index + 1, user_id: index + 1, nick_name: `店铺${index + 1}` }))
      : [{ id: ACCOUNT_PAGE_SIZE + 1, user_id: ACCOUNT_PAGE_SIZE + 1, nick_name: '末页店铺' }];
    return { ok: true, status: 200, json: async () => ({ status_code: 200, data: { total: ACCOUNT_PAGE_SIZE + 1, list } }) };
  };

  return loadPlatformAccountSnapshot({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    fetchImpl,
    now: new Date('2026-07-31T02:00:00Z'),
  }).then((snapshot) => {
    assert.deepEqual(listPages, [1, 2]);
    // 积分看板要翻两轮：30 天窗口和「开户至今」累计窗口，各自分页到底。
    assert.deepEqual(boardPages.map((entry) => entry.page), [1, 2, 1, 2]);
    // sort_type=1 按实时用量排序会漂移，全量分页必须固定用 sort_type=2。
    assert.deepEqual([...new Set(boardPages.map((entry) => entry.sortType))], [2]);
    const windows = [...new Set(boardPages.map((entry) => entry.startTime))].sort((a, b) => a - b);
    assert.equal(windows.length, 2);
    // 累计窗口的起点固定为 2020-01-01，远早于 30 天窗口。
    assert.equal(windows[0], Math.floor(Date.UTC(2020, 0, 1) / 1000));
    assert.equal(snapshot.rows.length, ACCOUNT_PAGE_SIZE + 1);
    assert.equal(snapshot.matched, ACCOUNT_PAGE_SIZE + 1);
    assert.equal(snapshot.accountTotal, ACCOUNT_PAGE_SIZE + 1);
    // 累计用量来自第二轮窗口，必须真的落到行上。
    assert.equal(snapshot.rows[0].usageTotalPoints, 1);
  });
});

test('rebuilds the mirror table so deleted upstream accounts disappear', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, count: params.length });
      return [{ affectedRows: 0 }];
    },
  };
  const { rows } = mergePlatformAccountRows(
    Array.from({ length: 250 }, (unused, index) => account({ id: String(index + 1) })),
    [],
    WINDOW,
  );

  const written = await writePlatformAccounts(connection, rows);

  assert.equal(written, 250);
  assert.match(statements[0].sql, /^DELETE FROM dim_platform_account/);
  // 先整表清空，再按 200 行一批插入：250 行拆成 200 + 50。
  assert.equal(statements.length, 3);
  const columns = statements[1].count / 200;
  assert.ok(Number.isInteger(columns), '第一批参数数量应当是列数的整数倍');
  assert.equal(statements[2].count, 50 * columns);
});

test('reads both upstream paths from server-only variables', () => {
  const config = platformAccountConfigFromEnv({
    COMPUTE_API_BASE_URL: 'https://pre.zhihuige.cc/csrc',
    COMPUTE_API_TOKEN: 'secret-token',
  });
  assert.equal(config.baseUrl, 'https://pre.zhihuige.cc/csrc');
  assert.equal(config.token, 'secret-token');
  assert.equal(config.customerBoardPath, '/api/v1/customer-management/getCustomerBoardList');
  assert.equal(config.listPath, '/api/v1/customer-management/get-list');
});

test('a stat date maps to the full Beijing calendar day', () => {
  const { start_time, end_time } = beijingDayWindow('2026-07-20');
  assert.equal(new Date(start_time * 1000).toISOString(), '2026-07-19T16:00:00.000Z');
  assert.equal(new Date(end_time * 1000).toISOString(), '2026-07-20T15:59:59.000Z');
  assert.equal(end_time - start_time + 1, 86400);
});

test('a backfill range is inclusive on both ends and crosses month boundaries', () => {
  assert.deepEqual(beijingDateRange('2026-06-29', '2026-07-02'), ['2026-06-29', '2026-06-30', '2026-07-01', '2026-07-02']);
  assert.deepEqual(beijingDateRange('2026-07-05', '2026-07-05'), ['2026-07-05']);
  assert.deepEqual(beijingDateRange('2026-07-05', '2026-07-04'), []);
});

test('yesterday is resolved in Beijing time, not the host timezone', () => {
  // 北京时间 2026-07-28 07:00，UTC 还停在 07-27 23:00。
  assert.equal(yesterdayBeijingDate(new Date('2026-07-27T23:00:00Z')), '2026-07-27');
});

test('drops accounts with no consumption that day, keeping component-only usage', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status_code: 200,
      data: {
        customer_list: {
          total: 4,
          list: [
            { id: 1, deduct: 500, video_deduct: 0, voc_deduct: 0, avg_ai_reply_rate: 0.5 },
            { id: 2, deduct: 0, video_deduct: 0, voc_deduct: 0, avg_ai_reply_rate: 0 },
            { id: 3, deduct: 0, video_deduct: 7, voc_deduct: 0, avg_ai_reply_rate: 0 },
            { id: 4, deduct: 0, video_deduct: 0, voc_deduct: 9, avg_ai_reply_rate: 0 },
          ],
        },
      },
    }),
  });

  const daily = await loadPlatformAccountDaily({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    statDate: '2026-07-20',
    fetchImpl,
  });

  assert.equal(daily.returnedAccounts, 4);
  // 账号 2 全零被丢弃；只有视频或 VOC 消耗的账号必须保留。
  assert.deepEqual(daily.rows.map((row) => row.accountId), [1, 3, 4]);
});

test('daily rows carry the requested day and normalize the reply rate to 0-100', async () => {
  const windows = [];
  const fetchImpl = async (url) => {
    const params = new URL(String(url)).searchParams;
    windows.push([Number(params.get('start_time')), Number(params.get('end_time'))]);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        status_code: 200,
        data: { customer_list: { total: 1, list: [{ id: 6118, deduct_points: 1000, video_deduct_points: 3, voc_deduct_points: 4, avg_ai_reply_rate: 0.66 }] } },
      }),
    };
  };

  const daily = await loadPlatformAccountDaily({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    statDate: '2026-07-20',
    fetchImpl,
  });

  assert.deepEqual(windows, [[beijingDayWindow('2026-07-20').start_time, beijingDayWindow('2026-07-20').end_time]]);
  assert.deepEqual(daily.rows, [{
    statDate: '2026-07-20',
    accountId: 6118,
    deductPoints: 1000,
    videoDeductPoints: 3,
    vocDeductPoints: 4,
    avgAiReplyRate: 66,
  }]);
});

test('re-running a day replaces it instead of doubling it', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, params });
      return [{ affectedRows: 0 }];
    },
  };

  const written = await writePlatformAccountDaily(connection, '2026-07-20', [
    { statDate: '2026-07-20', accountId: 1, deductPoints: 5, videoDeductPoints: 0, vocDeductPoints: 0, avgAiReplyRate: 0 },
  ]);

  assert.equal(written, 1);
  assert.match(statements[0].sql, /^DELETE FROM fact_platform_account_daily WHERE stat_date = \?/);
  assert.deepEqual(statements[0].params, ['2026-07-20']);
  assert.match(statements[1].sql, /^INSERT INTO fact_platform_account_daily/);
});

// --- 增量刷新 ---------------------------------------------------------------

function listFetchStub(pagesByNumber) {
  const requested = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    requested.push({ page: body.page, sortType: body.sort_type, pageSize: body.page_size });
    return {
      ok: true,
      status: 200,
      json: async () => ({ status_code: 200, data: { total: 5741, list: pagesByNumber[body.page] ?? [] } }),
    };
  };
  return { fetchImpl, requested };
}

function listRow(id, openedAt) {
  return { id, user_id: id, nick_name: `店铺${id}`, created_at: openedAt };
}

test('stops after the first page once it reaches accounts older than the watermark', async () => {
  // 整页 100 行，但最后一行已经比水位线旧，说明新开户的账号都在这一页里了。
  const page1 = Array.from({ length: REFRESH_PAGE_SIZE }, (unused, index) => (
    listRow(index + 1, index < 3 ? '2026-07-28 20:00:00' : '2026-07-20 10:00:00')
  ));
  const { fetchImpl, requested } = listFetchStub({ 1: page1 });

  const result = await loadPlatformAccountListPages({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    watermark: '2026-07-27 19:44:23',
    fetchImpl,
  });

  assert.equal(result.pages, 1);
  assert.equal(result.rows.length, REFRESH_PAGE_SIZE);
  // 开通时间降序：第 1 页就是最新开户的那一批账号。
  assert.deepEqual(requested, [{ page: 1, sortType: 1, pageSize: REFRESH_PAGE_SIZE }]);
});

test('keeps paging while a full page is still newer than the watermark', async () => {
  const fresh = (index) => listRow(index + 1, '2026-07-28 20:00:00');
  const page1 = Array.from({ length: REFRESH_PAGE_SIZE }, (unused, index) => fresh(index));
  const page2 = Array.from({ length: REFRESH_PAGE_SIZE }, (unused, index) => (
    index < 50 ? listRow(index + 101, '2026-07-28 08:00:00') : listRow(index + 101, '2026-07-10 08:00:00')
  ));
  const { fetchImpl, requested } = listFetchStub({ 1: page1, 2: page2 });

  const result = await loadPlatformAccountListPages({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    watermark: '2026-07-27 19:44:23',
    fetchImpl,
  });

  assert.deepEqual(requested.map((entry) => entry.page), [1, 2]);
  assert.equal(result.rows.length, REFRESH_PAGE_SIZE * 2);
});

test('an unsynced table only takes page 1 instead of walking the whole upstream list', async () => {
  const page1 = Array.from({ length: REFRESH_PAGE_SIZE }, (unused, index) => listRow(index + 1, '2026-07-28 20:00:00'));
  const { fetchImpl, requested } = listFetchStub({ 1: page1, 2: page1 });

  const result = await loadPlatformAccountListPages({
    baseUrl: 'https://example.test/csrc',
    token: 'secret',
    watermark: '',
    fetchImpl,
  });

  assert.deepEqual(requested.map((entry) => entry.page), [1]);
  assert.equal(result.rows.length, REFRESH_PAGE_SIZE);
});

test('the incremental upsert never writes board-sourced columns or the full-sync timestamp', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, params });
      return [[{ account_id: 1 }]];
    },
  };

  const counts = await upsertPlatformAccountListRows(connection, [
    { accountId: 1, userId: 1, nickName: 'A', phone: '', companyName: '', industryCategory: '', level: 2, salesManager: '', customerManager: '', shopCount: 0, status: 1, openedAt: '2026-07-28 20:00:00', expiresAt: null, balancePoints: 10, usageYesterdayPoints: 1, usagePrevDayPoints: 2, usage7dPoints: 3, remark: '', assignedAccounts: [] },
    { accountId: 2, userId: 2, nickName: 'B', phone: '', companyName: '', industryCategory: '', level: 2, salesManager: '', customerManager: '', shopCount: 0, status: 1, openedAt: '2026-07-28 19:00:00', expiresAt: null, balancePoints: 20, usageYesterdayPoints: 1, usagePrevDayPoints: 2, usage7dPoints: 3, remark: '', assignedAccounts: [] },
  ]);

  // DO NOTHING：冲突行不进 RETURNING，返回行数即真正新增的账号数。
  assert.deepEqual(counts, { inserted: 1, skipped: 1 });
  const [{ sql }] = statements;
  // 积分看板字段没有随刷新一起写入，否则一次没有看板数据的刷新会把它们清成 0。
  for (const column of ['usage_window_points', 'video_window_points', 'voc_window_points', 'avg_ai_reply_rate', 'usage_total_points']) {
    assert.doesNotMatch(sql, new RegExp(column), column);
  }
  // synced_at 只在插入时写死 NULL，冲突分支不碰它：它表示上一次全量同步。
  assert.match(sql, /NULL, CURRENT_TIMESTAMP\)/);
  assert.doesNotMatch(sql, /synced_at = /);
  assert.match(sql, /ON CONFLICT \(account_id\) DO NOTHING/);
  // 冲突时整行不动，refreshed_at 也不再更新。
  assert.doesNotMatch(sql, /refreshed_at = EXCLUDED/);
});

// 维表是整表重建的：上游一旦返回空列表就会把 dim_platform_account 清空，
// 当前客户页和积分页会同时变白，等级历史也会缺一天让成交识别把试用号全判成流失。
test('refuses to persist an empty account list instead of wiping the dimension', async () => {
  const connection = {
    execute: async () => { throw new Error('不应该执行任何写入'); },
  };
  await assert.rejects(
    () => persistPlatformAccounts(connection, { rows: [] }),
    /0 条记录/,
  );
});

// 开户日报整段重建，且只写到 D-1：算力页拿 MAX(stat_date) 当「昨日」，
// 写进当天会让它读到一个还在增长的半天。
test('opening rebuild replaces the whole external slice and stops at Beijing D-1', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, params });
      return [{ affectedRows: 3 }];
    },
  };

  const rows = await rebuildOpeningDailyFromAccounts(connection, new Date('2026-07-29T10:00:00+08:00'));
  assert.equal(rows, 3);

  const [remove, insert] = statements;
  assert.match(remove.sql, /DELETE FROM fact_opening_account_daily/);
  // 旧的算力看板口径也要一起清掉，否则会和推导出来的行重复计数。
  assert.deepEqual(remove.params, [
    'platform_opening_trial',
    'platform_opening_official',
    'platform_opening_other',
    'external_compute_new_customer',
  ]);

  assert.match(insert.sql, /INSERT INTO fact_opening_account_daily/);
  assert.match(insert.sql, /FROM dim_platform_account/);
  assert.match(insert.sql, /opened_at::date <= \?/);
  assert.deepEqual(insert.params, ['2026-07-28']);
  // 免费版(5)与个人版(1)落在 other，不能混进试用版或正式版。
  assert.match(insert.sql, /WHEN opening_level = 2 THEN 'platform_opening_trial'/);
  assert.match(insert.sql, /WHEN opening_level IN \(3, 4, 6, 7, 8, 9, 10, 11\) THEN 'platform_opening_official'/);
  assert.match(insert.sql, /ELSE 'platform_opening_other'/);
});

// 整段重建 + 当前等级会让历史自己改写：3 月开的试用号 6 月转正后，
// 当晚重建就把它记进 3 月的「新增正式版」，3 月的「新增试用版」同时少一个。
// 分组必须回到开通当时的等级，昨天看到的历史今天才不会变。
test('opening rebuild classifies converted accounts by their level at opening, not today', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, params });
      return [{ affectedRows: 0 }];
    },
  };

  await rebuildOpeningDailyFromAccounts(connection, new Date('2026-07-29T10:00:00+08:00'));
  const [, insert] = statements;

  assert.match(insert.sql, /fact_current_customer_deal/, '成交事件用来反推开通当时的等级');
  assert.match(
    insert.sql,
    /c\.deal_date > p\.opened_at::date/,
    '只有晚于开通日的转化才说明开通时是试用；当天开号当天付费按正式版记',
  );
  assert.match(
    insert.sql,
    /CASE WHEN c\.account_id IS NULL THEN p\.level ELSE 2 END AS opening_level/,
    '有转化记录的账号一律按试用版计入开户当天',
  );
});

// 等级历史必须覆盖全部账号（含零用量试用号），且同日重跑是替换而不是叠加。
test('level history replaces the day rather than appending, and keeps every account', async () => {
  const statements = [];
  const connection = {
    execute: async (sql, params = []) => {
      statements.push({ sql, params });
      return [{ affectedRows: 0 }];
    },
  };

  const rows = Array.from({ length: 250 }, (unused, index) => ({ accountId: index + 1, level: index % 11 }));
  const written = await writeAccountLevelDaily(connection, '2026-07-27', rows);

  assert.equal(written, 250, '零用量账号也要写进等级历史');
  assert.match(statements[0].sql, /^DELETE FROM fact_account_level_daily WHERE stat_date = \?/);
  assert.deepEqual(statements[0].params, ['2026-07-27']);
  assert.equal(statements.length, 3);
  assert.equal(statements[1].params.length, 200 * 3);
  assert.equal(statements[2].params.length, 50 * 3);
});

// 上游先给积分字段，旧字段是积分的 5 倍。两者都在时必须以积分为准，
// 只有积分缺失才按 /5 兜底——否则同一列会混进两种量纲。
test('prefers upstream point fields and falls back to legacy divided by five', () => {
  const both = mergePlatformAccountRows(
    [account()],
    [{ id: 6118, deduct_points: 1000, deduct: 5000 }],
    WINDOW,
  );
  assert.equal(both.rows[0].usageWindowPoints, 1000, '积分字段存在时不得再除以 5');

  const legacyOnly = mergePlatformAccountRows(
    [account()],
    [{ id: 6118, deduct: 5000 }],
    WINDOW,
  );
  assert.equal(legacyOnly.rows[0].usageWindowPoints, 1000, '仅有旧字段时换算成积分');
});

// 维表和逐日事实表是两条独立的取数路径，都必须走积分字段。
// 只改其中一条会让当天的逐日行比其它天大 5 倍，且总量对不上 MTD。
test('daily rows read upstream point fields, not the legacy five-times values', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status_code: 200,
      data: { customer_list: { total: 1, list: [
        { id: 6118, deduct_points: 1000, deduct: 5000, video_deduct_points: 2, video_deduct: 10, voc_deduct_points: 3, voc_deduct: 15, avg_ai_reply_rate: 0.5 },
      ] } },
    }),
  });
  const daily = await loadPlatformAccountDaily({
    baseUrl: 'https://example.test/csrc', token: 'secret', statDate: '2026-07-28', fetchImpl,
  });
  assert.equal(daily.rows[0].deductPoints, 1000, '有积分字段时不得回落到旧口径');
  assert.equal(daily.rows[0].videoDeductPoints, 2);
  assert.equal(daily.rows[0].vocDeductPoints, 3);
});

// 刷新按钮只补新账号和档案/状态变化。上游能给的最新用量只到 D-1，与昨夜全量同步相同；
// 余额虽实时，但只刷余额会让同一行里余额是「刚才」、用量是「昨天」。
// 因此已存在账号的积分列一律保持全量同步写入的值。
test('refresh only inserts new accounts and never touches existing rows', async () => {
  let sql = '';
  const connection = {
    execute: async (text) => { sql = text; return [[]]; },
  };
  await upsertPlatformAccountListRows(connection, [platformAccountListFields(account())]);

  assert.match(sql, /^INSERT INTO dim_platform_account/);
  // 刷新只负责补新账号；已有行的任何一列都不改写，表里每一行的所有字段保持同一个时点。
  assert.match(sql, /ON CONFLICT \(account_id\) DO NOTHING/);
  assert.doesNotMatch(sql, /DO UPDATE SET/);
  assert.doesNotMatch(sql, /EXCLUDED/);
});
