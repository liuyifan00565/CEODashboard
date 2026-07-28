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
      return [entry[1](params), []];
    },
  };
}

test('试用分布按销售负责人聚合后解析渠道，解析不到的归入待归属', async () => {
  const connection = stubConnection({
    'FROM fact_current_customer_snapshot': () => ([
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

test('成交明细按最新映射重新解析渠道，解析不到才回落落库值', async () => {
  const connection = stubConnection({
    'FROM fact_current_customer_deal': () => ([
      { account_key: 'A1', deal_date: '2026-07-05', to_level: 9, sales_manager: '雪姐', channel_key: null, nick_name: '张三', company_name: '甲公司' },
      { account_key: 'A2', deal_date: '2026-07-08', to_level: 6, sales_manager: '陈总', channel_key: 'agent', nick_name: '', company_name: '乙公司' },
      { account_key: 'A3', deal_date: '2026-07-09', to_level: 9, sales_manager: '陈总', channel_key: null, nick_name: '王五', company_name: '丙公司' },
    ]),
  });
  const resolver = { staffByName: new Map(), aliasByName: new Map([['雪姐', 'east']]) };

  const deals = await readMonthlyCurrentCustomerDeals(connection, {
    monthStart: '2026-07-01',
    asOfDate: '2026-07-28',
    resolver,
  });

  assert.equal(deals[0].channelKey, 'east', '代称表补上后立刻按新映射归属');
  assert.equal(deals[0].versionKey, 'level-9');
  assert.equal(deals[0].versionName, '启航版');
  assert.equal(deals[1].channelKey, 'agent', '解析不到时回落落库时的渠道');
  assert.equal(deals[1].versionName, '卓越版');
  assert.equal(deals[2].channelKey, UNASSIGNED_CHANNEL_KEY, '两处都没有即待归属');
  assert.equal(deals[1].customerName, '乙公司', '账号名为空时回落公司名');
});
