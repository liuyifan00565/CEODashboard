import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UNASSIGNED_CHANNEL_KEY,
  readCurrentTrialChannelCounts,
  readMonthlyCurrentCustomerDeals,
} from './currentCustomerStats.js';

function stubConnection(rowsBySqlFragment) {
  return {
    async execute(sql, params) {
      const entry = Object.entries(rowsBySqlFragment).find(([fragment]) => sql.includes(fragment));
      if (!entry) throw new Error(`未预期的查询：${sql}`);
      return [entry[1](params, sql), []];
    },
  };
}

test('试用分布按销售负责人聚合后解析渠道，解析不到的归入待归属', async () => {
  const connection = stubConnection({
    'FROM fact_account_level_daily': () => ([
      { sales_manager: '李四', trial_count: 10 },
      { sales_manager: '雪姐', trial_count: 4 },
      { sales_manager: '陈总', trial_count: 3 },
      { sales_manager: '', trial_count: 2 },
    ]),
  });
  const resolver = {
    staffByName: new Map([['李四', 'south']]),
    aliasByName: new Map([['雪姐', 'east']]),
  };

  const counts = await readCurrentTrialChannelCounts(connection, { snapshotDate: '2026-07-28', resolver });
  const byChannel = Object.fromEntries(counts.map((row) => [row.channelKey, row.count]));

  assert.equal(byChannel.south, 10);
  assert.equal(byChannel.east, 4);
  assert.equal(byChannel[UNASSIGNED_CHANNEL_KEY], 5, '未登记代称与空负责人合并为待归属');
});

test('没有快照日时试用分布返回空数组，不查库', async () => {
  const connection = stubConnection({});
  assert.deepEqual(await readCurrentTrialChannelCounts(connection, { snapshotDate: '', resolver: {} }), []);
});

test('当前试用分布统计全部月份中状态正常且快照日未到期的试用账号', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'FROM fact_account_level_daily': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [];
    },
  });

  await readCurrentTrialChannelCounts(connection, {
    snapshotDate: '2026-07-28',
    resolver: { staffByName: new Map(), aliasByName: new Map() },
  });

  assert.match(observedSql, /p\.expires_at >= \?/);
  assert.match(observedSql, /p\.status = 1/);
  assert.doesNotMatch(observedSql, /expires_at\s+IS\s+NULL/i);
  assert.doesNotMatch(observedSql, /opened_at/i);
  assert.deepEqual(observedParams, ['2026-07-28', 2, '2026-07-28']);
});

test('成交明细从平台账号维表按开通时间读取正式版，渠道解析不到即待归属', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'FROM dim_platform_account': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [
        { account_id: 'A1', opened_at: '2026-07-05 10:30:00', level: 9, sales_manager: '雪姐', nick_name: '张三', company_name: '甲公司' },
        { account_id: 'A2', opened_at: '2026-07-08 12:00:00', level: 6, sales_manager: '陈总', nick_name: '', company_name: '乙公司' },
      ];
    },
  });
  const resolver = { staffByName: new Map(), aliasByName: new Map([['雪姐', 'east']]) };

  const deals = await readMonthlyCurrentCustomerDeals(connection, {
    snapshotDate: '2026-07-28',
    monthStart: '2026-07-01',
    asOfDate: '2026-07-28',
    resolver,
  });

  assert.match(observedSql, /FROM dim_platform_account/);
  assert.match(observedSql, /level IN \(3, 4, 6, 7, 8, 9, 10, 11\)/);
  assert.doesNotMatch(observedSql, /fact_current_customer_deal/);
  assert.deepEqual(observedParams, ['2026-07-01', '2026-07-28']);
  assert.equal(deals[0].channelKey, 'east', '代称表补上后立刻按新映射归属');
  assert.equal(deals[0].dealDate, '2026-07-05');
  assert.equal(deals[0].versionKey, 'level-9');
  assert.equal(deals[0].versionName, '启航版');
  assert.equal(deals[1].channelKey, UNASSIGNED_CHANNEL_KEY, '解析不到时不回落历史猜测渠道');
  assert.equal(deals[1].versionName, '卓越版');
  assert.equal(deals[1].customerName, '乙公司', '账号名为空时回落公司名');
});
