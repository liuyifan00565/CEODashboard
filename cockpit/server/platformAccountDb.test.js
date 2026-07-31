import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPlatformAccountQuery,
  loadPlatformAccountPage,
  mapPlatformAccountRow,
} from './platformAccountDb.js';

test('returns every account when no filter is supplied', () => {
  const { where, params, orderBy } = buildPlatformAccountQuery({});
  assert.equal(where, '');
  assert.deepEqual(params, []);
  assert.equal(orderBy, 'opened_at DESC NULLS LAST');
});

test('filters by the selected column and account level', () => {
  const { where, params } = buildPlatformAccountQuery({
    searchField: 'sales_manager',
    query: ' 雪姐 ',
    level: '7',
  });
  assert.equal(where, 'WHERE sales_manager ILIKE ? AND level = ?');
  assert.deepEqual(params, ['%雪姐%', 7]);
});

// 上游 search_shop_name 匹配的是真实店铺名，而 get-list 只返回 shop_count，
// 本地无从复现，因此该筛选项已从页面移除；万一再传进来也必须退回昵称匹配，
// 不能悄悄按关联子账号名搜出一批语义不对的结果。
test('does not pretend to support the upstream shop-name filter', () => {
  const { where, params } = buildPlatformAccountQuery({
    searchField: 'search_shop_name',
    query: '旗舰店',
  });
  assert.equal(where, 'WHERE nick_name ILIKE ?');
  assert.deepEqual(params, ['%旗舰店%']);
});

test('falls back to the nickname column for an unknown search field', () => {
  const { where } = buildPlatformAccountQuery({ searchField: 'drop table', query: 'x' });
  assert.equal(where, 'WHERE nick_name ILIKE ?');
});

test('never interpolates an unknown sort field or direction into the order clause', () => {
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'nick_name; DROP TABLE dim_platform_account' }).orderBy,
    'opened_at DESC NULLS LAST',
  );
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'balance', sortDir: 'asc; DROP TABLE x' }).orderBy,
    'balance_points DESC NULLS LAST',
  );
});

test('a header sort maps to its whitelisted column in both directions', () => {
  assert.equal(buildPlatformAccountQuery({ sortField: 'balance' }).orderBy, 'balance_points DESC NULLS LAST');
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'last7DaysUsage', sortDir: 'asc' }).orderBy,
    'usage_7d_points ASC NULLS LAST',
  );
  // 累计用量是本次新增的可排序列。
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'usageTotal' }).orderBy,
    'usage_total_points DESC NULLS LAST',
  );
});

test('sorting by 较前日 compares the ratio and sinks rows without a previous day', () => {
  const { orderBy } = buildPlatformAccountQuery({ sortField: 'usageChange' });
  assert.match(orderBy, /^day_change_pct DESC NULLS LAST$/);
  assert.match(orderBy, /DESC NULLS LAST$/);
});

// 文本列是 NOT NULL DEFAULT ''，不转成 NULL 的话升序会让一整页「—」排在最前。
test('ascending text sorts sink blank values instead of leading with them', () => {
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'owner', sortDir: 'asc' }).orderBy,
    "NULLIF(nick_name, '') ASC NULLS LAST",
  );
  assert.equal(
    buildPlatformAccountQuery({ sortField: 'company', sortDir: 'asc' }).orderBy,
    "NULLIF(company_name, '') ASC NULLS LAST",
  );
});

test('a narrowed status selection filters on the upstream status flag, not a date guess', () => {
  const { where, params } = buildPlatformAccountQuery({ statuses: '1,0' });
  assert.equal(where, 'WHERE status IN (?, ?)');
  assert.deepEqual(params, [1, 0]);
});

// 三个全选是默认视图，不加条件，这样上游将来出现 0/1/3 之外的状态值也不会被悄悄藏掉。
test('selecting every status adds no condition at all', () => {
  assert.equal(buildPlatformAccountQuery({}).where, '');
  assert.equal(buildPlatformAccountQuery({ statuses: '1,0,3' }).where, '');
  assert.equal(buildPlatformAccountQuery({ statuses: [3, 0, 1] }).where, '');
});

test('clearing every status returns nothing rather than silently showing everything', () => {
  const { where, params } = buildPlatformAccountQuery({ statuses: '' });
  assert.equal(where, 'WHERE false');
  assert.deepEqual(params, []);
});

test('unknown status values are dropped instead of reaching the query', () => {
  const { where, params } = buildPlatformAccountQuery({ statuses: '1,9,abc' });
  assert.equal(where, 'WHERE status IN (?)');
  assert.deepEqual(params, [1]);
});

test('treats level 0 as "all versions" rather than a filter', () => {
  assert.equal(buildPlatformAccountQuery({ level: 0 }).where, '');
});

test('turning off a free version excludes that level outright', () => {
  const { where, params } = buildPlatformAccountQuery({ excludeLevels: '2' });
  assert.equal(where, 'WHERE level NOT IN (?)');
  assert.deepEqual(params, [2]);

  const both = buildPlatformAccountQuery({ excludeLevels: [2, 5] });
  assert.equal(both.where, 'WHERE level NOT IN (?, ?)');
  assert.deepEqual(both.params, [2, 5]);
});

// 两档都开着是默认视图，不加条件。
test('keeping both free versions on adds no condition', () => {
  assert.equal(buildPlatformAccountQuery({ excludeLevels: '' }).where, '');
  assert.equal(buildPlatformAccountQuery({ excludeLevels: [] }).where, '');
});

// 只有试用版和免费版可以被整档关掉，别的等级传进来必须落空。
test('refuses to exclude any level outside the free-tier whitelist', () => {
  assert.equal(buildPlatformAccountQuery({ excludeLevels: '3,4,abc' }).where, '');
  const { where, params } = buildPlatformAccountQuery({ excludeLevels: '5,7' });
  assert.equal(where, 'WHERE level NOT IN (?)');
  assert.deepEqual(params, [5]);
});

// 版本下拉与免费版本开关是两个独立条件：选中试用版又把试用版关掉就是空结果，
// 与「状态全不勾选返回空列表」同一个口径，任何一边都不做静默覆盖。
test('the version dropdown and the free-tier switch stack instead of overriding', () => {
  const { where, params } = buildPlatformAccountQuery({ level: '2', excludeLevels: '2' });
  assert.equal(where, 'WHERE level = ? AND level NOT IN (?)');
  assert.deepEqual(params, [2, 2]);
});

test('maps a stored row onto the shape the customer table renders', () => {
  const row = mapPlatformAccountRow({
    account_id: 6118,
    nick_name: '青麦电商',
    company_name: '青麦电商有限公司',
    industry_category: '女装',
    level: 9,
    sales_manager: '发哥',
    customer_manager: '郑惠敏',
    assigned_accounts: ['店铺一', '店铺二'],
    balance_points: 10200,
    usage_yesterday_points: 40,
    usage_prev_day_points: 30,
    usage_7d_points: 120,
    usage_window_points: 5000,
    avg_ai_reply_rate: '81.00',
    phone: '19975276906',
    status: 1,
    remark: '重点客户',
    opened_at_text: '2026-07-27 19:44:23',
    expires_at_text: '2026-08-04',
  });

  assert.equal(row.id, '6118');
  assert.equal(row.accountType, '启航版');
  assert.deepEqual(row.assignedAccounts, ['店铺一', '店铺二']);
  assert.equal(row.usage30Days, 5000);
  assert.equal(row.averageReplyRate, 81);
  assert.equal(row.openedAt, '2026-07-27 19:44:23');
  assert.equal(row.expiresAt, '2026-08-04');
});

test('pages with limit/offset and reports the sync time as the freshness stamp', async () => {
  const seen = [];
  const connection = {
    execute: async (sql, params = []) => {
      seen.push({ sql, params });
      if (sql.includes('COUNT(*)')) return [[{ total: 137 }]];
      if (sql.includes('MAX(synced_at)')) {
        return [[{ synced_at: '2026-07-28T06:12:00', window_start: '2026-06-28', window_end: '2026-07-27' }]];
      }
      return [[{ account_id: 1, level: 9, assigned_accounts: [] }]];
    },
  };

  const result = await loadPlatformAccountPage(connection, { page: '3', pageSize: '20', level: '9' });

  assert.equal(result.total, 137);
  assert.equal(result.page, 3);
  assert.equal(result.pageSize, 20);
  assert.equal(result.syncedAt, '2026-07-28T06:12:00');
  assert.deepEqual(result.usageWindow, { start: '2026-06-28', end: '2026-07-27' });
  const listQuery = seen.find((entry) => entry.sql.includes('LIMIT'));
  assert.deepEqual(listQuery.params, [9, 20, 40]);
});

test('caps the page size so one request cannot pull the whole table', async () => {
  const connection = {
    execute: async (sql) => {
      if (sql.includes('COUNT(*)')) return [[{ total: 0 }]];
      if (sql.includes('MAX(synced_at)')) return [[{ synced_at: null }]];
      return [[]];
    },
  };
  const result = await loadPlatformAccountPage(connection, { pageSize: '5000' });
  assert.equal(result.pageSize, 100);
});
