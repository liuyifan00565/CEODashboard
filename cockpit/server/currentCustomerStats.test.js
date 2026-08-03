import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UNASSIGNED_CHANNEL_KEY,
  readCurrentTrialChannelCounts,
  readMonthlyConversionPool,
  readMonthlyCurrentCustomerDeals,
  readMonthlyPlatformOpenings,
  readTrialCohortsByOpenedMonth,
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

test('成交明细按成交事件的成交日期读取，售前显式渠道优先于销售代称', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'fact_current_customer_deal': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [
        { account_id: 'A1', deal_date: '2026-07-05', to_level: 9, source_channel_key: null, sales_manager: '雪姐', nick_name: '张三', company_name: '甲公司' },
        { account_id: 'A2', deal_date: '2026-07-08', to_level: 6, source_channel_key: 'agent', sales_manager: '陈总', nick_name: '', company_name: '乙公司' },
      ];
    },
  });
  const resolver = { staffByName: new Map(), aliasByName: new Map([['雪姐', 'east']]) };

  const deals = await readMonthlyCurrentCustomerDeals(connection, {
    monthStart: '2026-07-01',
    asOfDate: '2026-07-28',
    resolver,
  });

  assert.match(observedSql, /FROM fact_current_customer_deal/, '自动识别的跃迁事件是第一来源');
  assert.match(observedSql, /fact_presale_trial/, '售前人工成交日期补 2026-07 之前的历史');
  assert.match(observedSql, /e\.deal_date >= \?/, '按成交日期而不是开通时间圈定月份');
  assert.doesNotMatch(observedSql, /p\.opened_at\s*>=/, '开通时间不得再参与月份筛选');
  assert.match(observedSql, /channel\.channel_key AS source_channel_key/, '售前明细的显式渠道随成交事件带出');
  assert.deepEqual(observedParams, ['2026-07-01', '2026-07-28']);
  assert.equal(deals[0].channelKey, 'east', '代称表补上后立刻按新映射归属');
  assert.equal(deals[0].dealDate, '2026-07-05');
  assert.equal(deals[0].versionKey, 'level-9');
  assert.equal(deals[0].versionName, '启航版');
  assert.equal(deals[1].channelKey, 'agent', '售前明细已明确渠道时不再被平台代称降为待归属');
  assert.equal(deals[1].versionName, '卓越版');
  assert.equal(deals[1].customerName, '乙公司', '账号名为空时回落公司名');
});

test('同一账号在自动识别和售前表都有成交时只算一次，且以自动识别为准', async () => {
  let observedSql = '';
  const connection = stubConnection({
    'fact_current_customer_deal': (params, sql) => {
      observedSql = sql;
      return [];
    },
  });

  await readMonthlyCurrentCustomerDeals(connection, {
    monthStart: '2026-06-01',
    asOfDate: '2026-06-30',
    resolver: { staffByName: new Map(), aliasByName: new Map() },
  });

  assert.match(
    observedSql,
    /NOT EXISTS\s*\(\s*SELECT 1 FROM fact_current_customer_deal d2 WHERE d2\.account_id = p\.account_id\s*\)/,
    '售前记录只在自动识别没有该账号时才补进来',
  );
  assert.match(observedSql, /DISTINCT ON \(account_id\)/, '一个账号只保留最早一次成交');
  assert.match(observedSql, /data_origin, ''\) <> 'local_seed'/, '本地验收种子不进成交口径');
});

test('月度平台开户事实保留真实开户时间和当前版本，不伪造成交日期', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'FROM dim_platform_account p': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [
        {
          account_id: 'A1', level: 2, nick_name: '七月试用', company_name: '',
          sales_manager: '雪妮', opened_at: '2026-07-03 09:00:00',
        },
        {
          account_id: 'A2', level: 9, nick_name: '', company_name: '七月正式版',
          sales_manager: '', opened_at: '2026-07-08 10:00:00',
        },
      ];
    },
  });
  const resolver = { staffByName: new Map(), aliasByName: new Map([['雪妮', 'east']]) };

  const openings = await readMonthlyPlatformOpenings(connection, {
    monthStart: '2026-07-01',
    asOfDate: '2026-07-30',
    resolver,
  });

  assert.match(observedSql, /p\.opened_at::date >= \?/);
  assert.match(observedSql, /p\.opened_at::date <= \?/);
  assert.doesNotMatch(observedSql, /deal_date/);
  assert.deepEqual(observedParams, ['2026-07-01', '2026-07-30']);
  assert.deepEqual(openings, [
    {
      accountKey: 'A1', channelKey: 'east', versionKey: 'level-2', versionName: '试用版',
      customerName: '七月试用', openedAt: '2026-07-03', level: 2,
    },
    {
      accountKey: 'A2', channelKey: 'unassigned', versionKey: 'level-9', versionName: '启航版',
      customerName: '七月正式版', openedAt: '2026-07-08', level: 9,
    },
  ]);
});

test('账号按开通月份归队并拆四段：在试谓词与试用分布一致，旧月份在前', async () => {
  let observedSql = '';
  let observedParams = [];
  const connection = stubConnection({
    'to_char(p.opened_at': (params, sql) => {
      observedSql = sql;
      observedParams = params;
      return [
        { opened_month: '2025-08', still_trial: 85, won: 0, lapsed: 201, official_unknown: 94 },
        { opened_month: '2026-07', still_trial: 74, won: 3, lapsed: 53, official_unknown: 72 },
      ];
    },
  });

  const months = await readTrialCohortsByOpenedMonth(connection, { snapshotDate: '2026-07-28' });

  assert.deepEqual(months, [
    { monthKey: '2025-08', stillTrial: 85, won: 0, lapsed: 201, officialUnknown: 94 },
    { monthKey: '2026-07', stillTrial: 74, won: 3, lapsed: 53, officialUnknown: 72 },
  ]);
  // 在试那一段与 readCurrentTrialChannelCounts 完全同一组谓词，否则各月之和不等于顶部 KPI
  assert.match(observedSql, /l\.level = \?/);
  assert.match(observedSql, /p\.expires_at >= \?/);
  assert.match(observedSql, /p\.status = 1/);
  assert.match(observedSql, /ORDER BY to_char\(p\.opened_at, 'YYYY-MM'\)/, '旧月份在前，前端据此把最近月份画在最右');
  // 已成交按**开通月**归队，靠 LEFT JOIN 成交事件判定，不按 deal_date 换月
  assert.match(observedSql, /LEFT JOIN conv c ON c\.account_id = p\.account_id/);
  assert.doesNotMatch(observedSql, /deal_date >=/, '成交日期只用来判定有没有成交，不参与归月');
  assert.deepEqual(observedParams, [2, '2026-07-28', 2, '2026-07-28', '2026-07-28']);
});

test('没有快照日时按月分组返回空数组，不查库', async () => {
  const connection = stubConnection({});
  assert.deepEqual(await readTrialCohortsByOpenedMonth(connection, { snapshotDate: '' }), []);
});

test('月度成交池同时返回 API 成交的试用周期汇总，供四个月对比复用', async () => {
  let observedSql = '';
  const connection = stubConnection({
    'WITH conv AS': (params, sql) => {
      observedSql = sql;
      return [{
        month_key: '2026-07', age_band: 'new', pool_count: 1130, deal_count: 9,
        trial_days_total: 198, trial_days_count: 9,
      }];
    },
  });

  const rows = await readMonthlyConversionPool(connection, {
    fromMonth: '2026-07-01',
    toMonth: '2026-07-31',
  });

  assert.match(observedSql, /p\.opened_at::date AS opened_date/);
  assert.match(observedSql, /SUM\(deal_date - opened_date\)/);
  assert.deepEqual(rows, [{
    monthKey: '2026-07', ageBand: 'new', poolCount: 1130, dealCount: 9,
    trialDaysTotal: 198, trialDaysCount: 9,
  }]);
});
