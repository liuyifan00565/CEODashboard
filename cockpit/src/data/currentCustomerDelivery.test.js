import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MONTH_IMPORT_DEPENDENT_KEYS,
  UNASSIGNED_CHANNEL_KEY,
  applyAgeBandFilter,
  buildComparisonSeries,
  applyCurrentTrialCounts,
  buildDealVersionBreakdown,
  buildPresaleTrialSnapshot,
} from './presaleTrialDelivery.js';

const BASE_DISTRIBUTION = [
  { key: 'online', name: '线上', count: 7, currentTrials: 7, expectedAmountWan: 12.5, versionBreakdown: [{ key: 'qihang', name: '启航版', currentTrials: 7 }] },
  { key: 'south', name: '华南线下', count: 3, currentTrials: 3, expectedAmountWan: 4.2, versionBreakdown: [] },
];

test('快照数量覆盖各渠道试用数，预计金额保持售前口径不变', () => {
  const merged = applyCurrentTrialCounts(BASE_DISTRIBUTION, [
    { channelKey: 'online', count: 120 },
    { channelKey: 'south', count: 45 },
  ]);

  assert.equal(merged[0].count, 120);
  assert.equal(merged[0].currentTrials, 120);
  assert.equal(merged[0].expectedAmountWan, 12.5, '金额继续用旧数据，不被快照改写');
  assert.deepEqual(merged[0].versionBreakdown, BASE_DISTRIBUTION[0].versionBreakdown);
  assert.equal(merged[1].count, 45);
});

test('快照里没有出现的渠道计为 0，而不是保留旧数量', () => {
  const merged = applyCurrentTrialCounts(BASE_DISTRIBUTION, [{ channelKey: 'online', count: 120 }]);
  assert.equal(merged[1].count, 0);
  assert.equal(merged[1].currentTrials, 0);
});

test('解析不到销售归属的账号单独成一个待归属渠道，不摊进真实渠道', () => {
  const merged = applyCurrentTrialCounts(BASE_DISTRIBUTION, [
    { channelKey: 'online', count: 120 },
    { channelKey: UNASSIGNED_CHANNEL_KEY, count: 18 },
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged[2].key, UNASSIGNED_CHANNEL_KEY);
  assert.equal(merged[2].name, '待归属');
  assert.equal(merged[2].count, 18);
  assert.equal(merged[2].expectedAmountWan, 0, '待归属没有预计金额');
});

test('快照可用但试用数为空时各渠道归零，只有无快照才沿用原分布', () => {
  const merged = applyCurrentTrialCounts(BASE_DISTRIBUTION, []);
  assert.equal(merged[0].count, 0);
  assert.equal(merged[0].currentTrials, 0);
  assert.equal(merged[1].count, 0);
  assert.equal(merged[1].currentTrials, 0);
  assert.equal(applyCurrentTrialCounts(BASE_DISTRIBUTION, null), BASE_DISTRIBUTION);
});

test('成交版本占比按成交事件汇总，数量多的排前面', () => {
  const rows = buildDealVersionBreakdown([
    { versionKey: 'level-9', versionName: '启航版', channelKey: 'online' },
    { versionKey: 'level-6', versionName: '卓越版', channelKey: 'south' },
    { versionKey: 'level-9', versionName: '启航版', channelKey: 'south' },
    { versionKey: 'level-9', versionName: '启航版', channelKey: 'online' },
  ]);

  assert.deepEqual(rows, [
    { key: 'level-9', name: '启航版', count: 3 },
    { key: 'level-6', name: '卓越版', count: 1 },
  ]);
});

test('没有成交事件时版本占比为空数组', () => {
  assert.deepEqual(buildDealVersionBreakdown([]), []);
});

const SNAPSHOT_INPUT = {
  monthKey: '2026-07',
  asOfDate: '2026-07-28',
  channels: [
    { id: '1', key: 'online', name: '线上', sortOrder: 0 },
    { id: '2', key: 'south', name: '华南线下', sortOrder: 1 },
  ],
  trials: [],
};

test('快照可用时两张饼图切到自动同步口径，并带出快照日期', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      trialChannelCounts: [{ channelKey: 'online', count: 88 }],
      deals: [{ versionKey: 'level-9', versionName: '启航版', channelKey: 'online' }],
    },
  });

  assert.equal(snapshot.usesCurrentCustomerSnapshot, true);
  assert.equal(snapshot.currentCustomerSnapshotDate, '2026-07-28');
  assert.equal(snapshot.currentCustomerDealCount, 1);
  assert.equal(snapshot.distribution.find((row) => row.key === 'online').count, 88);
  assert.deepEqual(snapshot.conversionVersionBreakdown, [{ key: 'level-9', name: '启航版', count: 1 }]);
  assert.deepEqual(snapshot.conversionVersionBreakdownByChannel.online, [{ key: 'level-9', name: '启航版', count: 1 }]);
  // south 本月没有成交，不进渠道构成，也就没有可下钻的环图分支。
  assert.equal(snapshot.conversionVersionBreakdownByChannel.south, undefined);
  assert.deepEqual(snapshot.channelConversion, [
    { key: 'online', channelKey: 'online', name: '线上', convertedCustomers: 1, share: 100 },
  ]);
});

test('成交渠道构成按成交数倒序，解析不到销售的成交归入待归属', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      trialChannelCounts: [],
      deals: [
        { versionKey: 'level-9', versionName: '启航版', channelKey: 'south' },
        { versionKey: 'level-9', versionName: '启航版', channelKey: 'south' },
        { versionKey: 'level-6', versionName: '卓越版', channelKey: 'online' },
        { versionKey: 'level-6', versionName: '卓越版', channelKey: 'unassigned' },
      ],
    },
  });

  assert.deepEqual(
    snapshot.channelConversion.map(({ name, convertedCustomers, share }) => [name, convertedCustomers, share]),
    [['华南线下', 2, 50], ['待归属', 1, 25], ['线上', 1, 25]],
  );
  assert.equal(
    snapshot.channelConversion.reduce((total, row) => total + row.convertedCustomers, 0),
    snapshot.currentCustomerDealCount,
    '渠道构成合计必须等于本月成交总数',
  );
});

test('还没有任何快照时继续沿用手工导入口径', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: { available: false, snapshotDate: '', trialChannelCounts: [], deals: [] },
  });

  assert.equal(snapshot.usesCurrentCustomerSnapshot, false);
  assert.equal(snapshot.currentCustomerSnapshotDate, '');
  assert.equal(snapshot.currentCustomerDealCount, 0);
});

test('当前试用 KPI 走账号快照：总数等于各渠道之和，当月开通按 monthKey 查表', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      trialChannelCounts: [{ channelKey: 'online', count: 480 }, { channelKey: 'south', count: 74 }],
      trialCohortsByMonth: [
        { monthKey: '2025-08', stillTrial: 85 },
        { monthKey: '2026-07', stillTrial: 74 },
      ],
      deals: [],
    },
  });

  assert.equal(snapshot.kpis.currentTrials, 554, 'KPI 与分布环图同源，必须等于各渠道之和');
  assert.equal(snapshot.kpis.currentMonthActiveTrials, 74, '所选月开通数从按月明细里查，不再单独查库');
  assert.equal(snapshot.kpis.historicalCarryover, 480);
});

test('售前明细为空但快照有账号时，当前试用不再掉成 0', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      trialChannelCounts: [{ channelKey: 'online', count: 554 }],
      trialCohortsByMonth: [{ monthKey: '2026-07', stillTrial: 74 }],
      deals: [],
    },
  });

  assert.equal(snapshot.kpis.currentTrials, 554);
});

test('所选月在按月明细里缺席时当月开通计 0，不报错也不回落总数', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      trialChannelCounts: [{ channelKey: 'online', count: 554 }],
      trialCohortsByMonth: [{ monthKey: '2025-08', stillTrial: 554 }],
      deals: [],
    },
  });

  assert.equal(snapshot.kpis.currentMonthActiveTrials, 0);
  assert.equal(snapshot.kpis.historicalCarryover, 554);
});

test('所选月没有任何售前明细行时标记为未导入，有行才算出了真实的 0', () => {
  const emptyMonth = buildPresaleTrialSnapshot({ ...SNAPSHOT_INPUT, trials: [] });
  assert.equal(emptyMonth.hasPresaleDetailForMonth, false, '7 月一行都没导入，不能把 0% 当业务结果');

  const startedButNotWon = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    trials: [{
      id: '1',
      trialCode: 'T1',
      customerId: 'C1',
      customerName: 'C1',
      channelKey: 'online',
      channelName: '线上',
      trialStartDate: '2026-07-02',
      baseExpiryDate: '2026-07-16',
      currentExpiryDate: '2026-07-16',
      behaviors: [],
      extensions: [],
      assignments: [],
    }],
  });
  assert.equal(startedButNotWon.hasPresaleDetailForMonth, true, '本月有新开试用，0 成交是真实结果');
});

test('对比带不把「未导入」算成环比恶化，但超期这类跨月指标照常给结论', () => {
  const monthlyComparison = [
    { monthKey: '2026-06', monthLabel: '2026年6月', hasPresaleDetail: true, metrics: { newTrials: 121, convertedCustomers: 52, conversionRate: 19.8, expectedAmountWan: 0, urgentRisk: 127, averageTrialDays: 30.3 } },
    { monthKey: '2026-07', monthLabel: '2026年7月', hasPresaleDetail: false, metrics: { newTrials: 0, convertedCustomers: 0, conversionRate: 0, expectedAmountWan: 0, urgentRisk: 30, averageTrialDays: 0 } },
  ];
  const byKey = Object.fromEntries(buildComparisonSeries(monthlyComparison).map((row) => [row.key, row]));

  for (const key of MONTH_IMPORT_DEPENDENT_KEYS) {
    assert.equal(byKey[key].points.at(-1).value, null, `${key} 在未导入的月份不能给数值`);
    assert.equal(byKey[key].points.at(-1).label, '未导入');
    assert.equal(byKey[key].status, '未导入', `${key} 不能因为没导入就判成恶化/下降`);
    assert.equal(byKey[key].changeLabel, '—');
  }

  // 风险及超期统计的是到期日落在本月的试用，来源是更早月份导入的行，本月没导入也是真数
  assert.equal(byKey.urgentRisk.points.at(-1).value, 30);
  assert.equal(byKey.urgentRisk.status, '改善');
});

function trialRow(overrides) {
  return {
    id: overrides.id,
    trialCode: `T${overrides.id}`,
    customerId: `C${overrides.id}`,
    customerName: `C${overrides.id}`,
    channelKey: 'online',
    channelName: '线上',
    behaviors: [],
    extensions: [],
    assignments: [],
    ...overrides,
  };
}

const TRACKING = { start: '2026-05-01', end: '2026-09-30' };

test('成交按开通月归队，不是成交月：一根柱就是一批账号', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: TRACKING,
      trialChannelCounts: [{ channelKey: 'online', count: 78 }],
      // 2026-04 开通的那批里有 6 个成交（成交日期落在 6 月），仍要记在 4 月这根柱上
      trialCohortsByMonth: [
        { monthKey: '2026-04', stillTrial: 4, won: 6, lapsed: 20, officialUnknown: 30 },
        { monthKey: '2026-07', stillTrial: 74, won: 0, lapsed: 5, officialUnknown: 12 },
      ],
      deals: [],
    },
  });

  const byMonth = Object.fromEntries(snapshot.accountConversionTrend.map((row) => [row.monthKey, row]));
  assert.equal(byMonth['2026-04'].won, 6, '成交跟着开通月走，不按 deal_at 换月');
  assert.equal(byMonth['2026-04'].knownCohort, 30, '分母 = 仍在试 + 已成交 + 到期未成交');
  assert.equal(byMonth['2026-04'].officialUnknown, 30, '去向不明单独一段，不进分母');
  // 6 月这根柱照样在（月份轴不跳月），但那笔成交记在 4 月，6 月自己是 0
  assert.equal(byMonth['2026-06'].won, 0, '成交月不再单独造一根柱');
  assert.equal(byMonth['2026-06'].knownCohort, 0, '空月补零，不是整根消失');
  assert.equal(snapshot.accountKnownDealTotal, 6);
  assert.equal(snapshot.accountUnknownTotal, 42);
});

test('两张图共用同一条月份轴：逐月连续，不跳月，也不各自裁剪', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: { start: '2026-05-20', end: '2026-06-30' },
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      // 队列侧只有 2026-03 和 2026-07：中间 04/05/06 在这张图上没有任何账号
      trialCohortsByMonth: [
        { monthKey: '2026-03', stillTrial: 0, won: 0, lapsed: 40, officialUnknown: 5 },
        { monthKey: '2026-07', stillTrial: 74, won: 0, lapsed: 0, officialUnknown: 0 },
      ],
      // 月度侧只有 2026-05 和 2026-06
      monthlyConversionPool: [
        { monthKey: '2026-05', ageBand: 'new', poolCount: 191, dealCount: 1 },
        { monthKey: '2026-06', ageBand: 'old', poolCount: 991, dealCount: 52 },
      ],
      deals: [],
    },
  });

  const cohortMonths = snapshot.accountConversionTrend.map((row) => row.monthKey);
  const rateMonths = snapshot.monthlyConversionRate.map((row) => row.monthKey);
  assert.deepEqual(
    cohortMonths,
    ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07'],
    '从最早到最晚逐月排开，04/05/06 补零而不是跳过',
  );
  assert.deepEqual(rateMonths, cohortMonths, '两张图刻度必须一根对一根，否则叠着看会错位');
});

test('成交率是这根柱自己的算术，下界把去向不明整段算作未成交', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: TRACKING,
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      trialCohortsByMonth: [
        { monthKey: '2026-05', stillTrial: 5, won: 5, lapsed: 15, officialUnknown: 25 },
        { monthKey: '2026-07', stillTrial: 74, won: 0, lapsed: 0, officialUnknown: 0 },
      ],
      deals: [],
    },
  });

  const may = snapshot.accountConversionTrend.find((row) => row.monthKey === '2026-05');
  assert.equal(may.conversionRate, 20, '5 ÷ (5+5+15) = 20%，图上除得出来');
  assert.equal(may.conversionRateLow, 10, '5 ÷ (25+25) = 10%，去向不明全算未成交');
});

test('成交追踪覆盖不到的队列不给率：假 0% 比断线更容易被读错', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: TRACKING,
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      trialCohortsByMonth: [
        // 追踪从 2026-05 才开始，3 月队列的成交发生在那之前，全部掉进去向不明
        { monthKey: '2026-03', stillTrial: 2, won: 0, lapsed: 40, officialUnknown: 60 },
        // 成交窗口整段在追踪终点 2026-09-30 之后，一笔都还观察不到
        { monthKey: '2026-10', stillTrial: 50, won: 0, lapsed: 3, officialUnknown: 9 },
        // 观察窗（月末 + 60 天）越过追踪终点，仍在继续成交，当前值只是下限
        { monthKey: '2026-08', stillTrial: 30, won: 3, lapsed: 10, officialUnknown: 5 },
        // 分母只有 3 个，一笔成交就能甩到 33%
        { monthKey: '2026-06', stillTrial: 1, won: 1, lapsed: 1, officialUnknown: 0 },
      ],
      deals: [],
    },
  });

  const byMonth = Object.fromEntries(snapshot.accountConversionTrend.map((row) => [row.monthKey, row]));
  assert.equal(byMonth['2026-03'].coverage, 'preTracking');
  assert.equal(byMonth['2026-03'].conversionRate, null, '追踪开始前的队列不给点');
  // 两种「不给点」原因相反，tooltip 文案不同，不能合成一个状态
  assert.equal(byMonth['2026-10'].coverage, 'postTracking');
  assert.equal(byMonth['2026-10'].conversionRate, null, '还观察不到的队列也不给点');
  assert.equal(byMonth['2026-08'].coverage, 'accruing');
  assert.equal(byMonth['2026-08'].conversionRate, 7, '仍在成交也给点，但标成空心');
  assert.equal(byMonth['2026-06'].conversionRate, null, '分母小于 20 不给率');
});

test('没有账号快照时构成图回退售前明细四段，四段之和等于累计', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    monthKey: '2026-06',
    asOfDate: '2026-06-30',
    trials: [{
      id: '1',
      trialCode: 'T1',
      customerId: 'C1',
      customerName: 'C1',
      channelKey: 'online',
      channelName: '线上',
      trialStartDate: '2026-06-01',
      baseExpiryDate: '2026-06-20',
      currentExpiryDate: '2026-06-20',
      trialCompletedAt: '2026-06-18 10:00:00',
      dealAt: '2026-06-18 12:00:00',
      behaviors: [],
      extensions: [],
      assignments: [],
    }],
    currentCustomer: { available: false, snapshotDate: '', trialChannelCounts: [], trialCohortsByMonth: [], deals: [] },
  });

  const inventory = snapshot.trialInventory;
  assert.equal(inventory.source, 'presale');
  assert.equal(
    inventory.activeCustomers + inventory.overdueCustomers + inventory.wonCustomers + inventory.lostCustomers,
    inventory.totalCustomers,
  );
});

test('月度成交率：分子是分母的子集，账龄分档之和等于分母', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: { start: '2026-05-20', end: '2026-06-30' },
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      trialCohortsByMonth: [{ monthKey: '2026-07', stillTrial: 74, won: 0, lapsed: 0, officialUnknown: 0 }],
      monthlyConversionPool: [
        // 6 月整月落在追踪窗口内：分母 1296，成交 52 → 4.0%
        { monthKey: '2026-06', ageBand: 'new', poolCount: 152, dealCount: 22 },
        { monthKey: '2026-06', ageBand: 'd60', poolCount: 141, dealCount: 26 },
        { monthKey: '2026-06', ageBand: 'd180', poolCount: 12, dealCount: 3 },
        { monthKey: '2026-06', ageBand: 'old', poolCount: 991, dealCount: 1 },
        // 5 月只被覆盖了后 12 天：成交是下限
        { monthKey: '2026-05', ageBand: 'new', poolCount: 191, dealCount: 1 },
        { monthKey: '2026-05', ageBand: 'old', poolCount: 953, dealCount: 0 },
        // 7 月整月在追踪窗口之后
        { monthKey: '2026-07', ageBand: 'new', poolCount: 125, dealCount: 0 },
      ],
      deals: [],
    },
  });

  const byMonth = Object.fromEntries(snapshot.monthlyConversionRate.map((row) => [row.monthKey, row]));
  const june = byMonth['2026-06'];
  assert.equal(june.pool, 1296);
  assert.equal(june.deals, 52);
  assert.equal(june.conversionRate, 4, '52 ÷ 1296 = 4.0%，图上柱高就是分母，能直接除');
  assert.ok(june.deals <= june.pool, '分子必须落在分母里');
  assert.equal(
    Object.values(june.bands).reduce((sum, band) => sum + band.pool, 0),
    june.pool,
    '四档之和等于柱高，缺档补 0',
  );
  // 死试用把新开试用的真实成交率摊薄：这正是不收窄分母、改为分档展示的原因
  assert.equal(june.bands.new.deals / june.bands.new.pool > 0.14, true);
  assert.equal(june.bands.old.deals / june.bands.old.pool < 0.01, true);

  assert.equal(byMonth['2026-05'].coverage, 'partial', '窗口只覆盖半个月，画空心点');
  assert.equal(byMonth['2026-07'].coverage, 'untracked');
  assert.equal(byMonth['2026-07'].conversionRate, null, '窗口外不给点，0% 会被读成一个都没成');
});

test('账龄筛选：分子分母同口径缩小，不是只砍分母把率抬上去', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: { start: '2026-05-20', end: '2026-06-30' },
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      trialCohortsByMonth: [{ monthKey: '2026-06', stillTrial: 8, won: 27, lapsed: 126, officialUnknown: 91 }],
      monthlyConversionPool: [
        { monthKey: '2026-06', ageBand: 'new', poolCount: 152, dealCount: 22 },
        { monthKey: '2026-06', ageBand: 'd60', poolCount: 141, dealCount: 26 },
        { monthKey: '2026-06', ageBand: 'd180', poolCount: 12, dealCount: 3 },
        { monthKey: '2026-06', ageBand: 'old', poolCount: 991, dealCount: 1 },
      ],
      deals: [],
    },
  });

  const all = applyAgeBandFilter(snapshot.monthlyConversionRate, null);
  const june = all.find((row) => row.monthKey === '2026-06');
  assert.equal(june.pool, 1296);
  assert.equal(june.deals, 52);
  assert.equal(june.conversionRate, 4, '默认全选就是「所有在试账号」口径');
  assert.equal(june.isAllAgeBands, true);

  // 勾掉「开通 6 月以上」：991 个可能成交和它自己的那 1 笔成交一起离开
  const fresh = applyAgeBandFilter(snapshot.monthlyConversionRate, ['new', 'd60', 'd180'])
    .find((row) => row.monthKey === '2026-06');
  assert.equal(fresh.pool, 305, '分母去掉 991');
  assert.equal(fresh.deals, 51, '分子也要去掉那 1 笔，否则就是只砍分母');
  assert.equal(fresh.conversionRate, 16.7);
  assert.equal(fresh.isAllAgeBands, false);
  assert.ok(fresh.deals <= fresh.pool, '分子必须仍落在分母里');

  // 全量口径留着，tooltip 要能说清被排除了多少
  assert.equal(fresh.poolAll, 1296);
  assert.equal(fresh.dealsAll, 52);
  // 四档拆分本身不受筛选影响，hover 仍能看到被排除那档的原始数字
  assert.equal(fresh.bands.old.pool, 991);
  assert.equal(fresh.bands.old.deals, 1);
});

test('账龄筛完分母太小就不给率：一笔成交不该把率甩到 25%', () => {
  const snapshot = buildPresaleTrialSnapshot({
    ...SNAPSHOT_INPUT,
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-28',
      dealTrackingRange: { start: '2026-05-20', end: '2026-06-30' },
      trialChannelCounts: [{ channelKey: 'online', count: 74 }],
      trialCohortsByMonth: [{ monthKey: '2026-06', stillTrial: 8, won: 27, lapsed: 126, officialUnknown: 0 }],
      monthlyConversionPool: [
        { monthKey: '2026-06', ageBand: 'new', poolCount: 152, dealCount: 22 },
        { monthKey: '2026-06', ageBand: 'd180', poolCount: 12, dealCount: 3 },
      ],
      deals: [],
    },
  });

  const only = applyAgeBandFilter(snapshot.monthlyConversionRate, ['d180'])
    .find((row) => row.monthKey === '2026-06');
  assert.equal(only.pool, 12);
  assert.equal(only.deals, 3);
  assert.equal(only.conversionRate, null, '分母只有 12，低于 MIN_RATE_DENOMINATOR 就不给率');
  // 空数组当成没筛，回落到全选，避免一个都不勾时图整个空掉
  const empty = applyAgeBandFilter(snapshot.monthlyConversionRate, [])
    .find((row) => row.monthKey === '2026-06');
  assert.equal(empty.pool, 164);
  assert.equal(empty.isAllAgeBands, true);
});
