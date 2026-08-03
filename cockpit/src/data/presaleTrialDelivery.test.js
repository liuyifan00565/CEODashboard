import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COHORT_GRACE_DAYS,
  CONVERSION_TREND_MONTHS,
  DELIVERY_CAPACITY_LIMIT,
  MONTH_OPTION_COUNT,
  NEAR_DEADLINE_DAYS,
  PRESALE_TRIAL_MONTH_OPTIONS,
  PRESALE_TRIAL_VERSION_CATALOG,
  buildComparisonRows,
  buildConversionCohorts,
  buildConversionRateTrend,
  buildPresaleTrialSnapshot,
  buildTrialInventory,
  buildVersionFunnel,
  calculateConversionRate,
  cohortMembersOfMonth,
  formatComparisonChange,
  loadPresaleConversionTrend,
  loadPresaleTrialDashboard,
  resolveDefaultPresaleTrialMonth,
} from './presaleTrialDelivery.js';

const CHANNELS = [
  { key: 'east', name: '华东线下', sortOrder: 1 },
  { key: 'online', name: '线上', sortOrder: 2 },
  { key: 'agent', name: '代理', sortOrder: 3 },
];
const STAFF = [
  { id: '1', name: '陈晨' },
  { id: '2', name: '韩宇' },
  { id: '3', name: '周宁' },
];

function assignment(staffId, staffName, channelKey, assignedAt, endedAt = null) {
  return { staffId, staffName, channelKey, channelName: channelKey, assignedAt, endedAt };
}

function trial(overrides) {
  const start = overrides.trialStartDate || '2026-07-01';
  const field = (name, fallback) => Object.prototype.hasOwnProperty.call(overrides, name) ? overrides[name] : fallback;
  return {
    id: overrides.id,
    customerId: overrides.customerId || `customer-${overrides.id}`,
    customerName: overrides.customerName || `客户${overrides.id}`,
    channelKey: overrides.channelKey || 'east',
    channelName: overrides.channelName || '华东线下',
    configOwnerId: overrides.configOwnerId || null,
    configOwnerName: overrides.configOwnerName || null,
    expectedVersionKey: field('expectedVersionKey', 'qihang'),
    expectedVersionName: field('expectedVersionName', '启航版'),
    expectedPriceWan: field('expectedPriceWan', 1.68),
    accountOpenedDate: field('accountOpenedDate', start),
    purchasedVersionKey: field('purchasedVersionKey', null),
    purchasedVersionName: field('purchasedVersionName', null),
    trialStartDate: start,
    baseExpiryDate: overrides.baseExpiryDate || '2026-08-01',
    firstLoginAt: field('firstLoginAt', `${start} 09:00:00`),
    initializationCompletedAt: field('initializationCompletedAt', `${start} 10:00:00`),
    productSyncCompletedAt: field('productSyncCompletedAt', `${start} 11:00:00`),
    scriptSupplementCompletedAt: field('scriptSupplementCompletedAt', `${start} 12:00:00`),
    trialCompletedAt: overrides.trialCompletedAt || null,
    dealAt: overrides.dealAt || null,
    cancelledAt: overrides.cancelledAt || null,
    lostAt: overrides.lostAt || null,
    actualDealAmountWan: field('actualDealAmountWan', 0),
    status: overrides.status || 'active',
    behaviors: overrides.behaviors || [],
    assignments: overrides.assignments || [],
  };
}

function buildFixture() {
  return [
    trial({
      id: 'A', trialStartDate: '2026-01-10', baseExpiryDate: '2026-07-21',
      configOwnerId: '1', configOwnerName: '陈晨',
      assignments: [assignment('1', '陈晨', 'east', '2026-01-10 09:00:00')],
      behaviors: [
        { type: 'trial_usage', at: '2026-07-02 10:00:00' },
        { type: 'trial_usage', at: '2026-07-03 10:00:00' },
      ],
    }),
    trial({
      id: 'B', channelKey: 'online', channelName: '线上', trialStartDate: '2026-07-01', baseExpiryDate: '2026-07-16',
      configOwnerId: '2', configOwnerName: '韩宇', firstLoginAt: null,
      initializationCompletedAt: null, productSyncCompletedAt: null, scriptSupplementCompletedAt: null,
      assignments: [assignment('2', '韩宇', 'online', '2026-07-01 09:00:00')],
      behaviors: [{ type: 'trial_usage', at: '2026-07-04 10:00:00' }],
    }),
    trial({
      id: 'C', trialStartDate: '2026-05-01', baseExpiryDate: '2026-07-15',
      configOwnerId: '1', configOwnerName: '陈晨',
      assignments: [assignment('1', '陈晨', 'east', '2026-05-01 09:00:00')],
    }),
    trial({
      id: 'D', trialStartDate: '2026-06-20', baseExpiryDate: '2026-07-08',
      configOwnerId: '1', configOwnerName: '陈晨', status: 'won',
      trialCompletedAt: '2026-07-08 10:00:00', dealAt: '2026-07-10 15:00:00', actualDealAmountWan: 1.55,
      accountOpenedDate: '2026-06-18', purchasedVersionKey: 'qihang', purchasedVersionName: '启航版',
      assignments: [assignment('1', '陈晨', 'east', '2026-06-20 09:00:00')],
      behaviors: [{ type: 'trial_usage', at: '2026-07-01 10:00:00' }],
    }),
    trial({
      id: 'E', channelKey: 'online', channelName: '线上', trialStartDate: '2026-07-02', baseExpiryDate: '2026-07-12',
      configOwnerId: '2', configOwnerName: '韩宇', status: 'completed',
      trialCompletedAt: '2026-07-12 10:00:00',
      assignments: [assignment('2', '韩宇', 'online', '2026-07-02 09:00:00')],
      behaviors: [{ type: 'trial_usage', at: '2026-07-05 10:00:00' }],
    }),
    trial({
      id: 'F', trialStartDate: '2026-07-17', baseExpiryDate: '2026-08-17',
      assignments: [assignment('1', '陈晨', 'east', '2026-07-17 09:00:00')],
    }),
    trial({
      id: 'G', channelKey: 'agent', channelName: '代理', trialStartDate: '2026-03-01', baseExpiryDate: '2026-07-24',
      configOwnerId: '3', configOwnerName: '周宁',
      assignments: [assignment('3', '周宁', 'agent', '2026-03-01 09:00:00')],
    }),
    trial({
      id: 'I', trialStartDate: '2026-07-01', baseExpiryDate: '2026-07-12',
      configOwnerId: '1', configOwnerName: '陈晨', status: 'won',
      trialCompletedAt: '2026-07-12 10:00:00', dealAt: '2026-07-16 15:00:00', actualDealAmountWan: 3.66,
      assignments: [assignment('1', '陈晨', 'east', '2026-07-01 09:00:00')],
    }),
  ];
}

function snapshot(overrides = {}) {
  return buildPresaleTrialSnapshot({
    monthKey: '2026-07',
    asOfDate: '2026-07-16',
    monthLabel: '2026年7月',
    previousMonthLabel: '2026年6月',
    channels: CHANNELS,
    staff: STAFF,
    versions: PRESALE_TRIAL_VERSION_CATALOG,
    trials: buildFixture(),
    previousMetrics: {},
    source: 'mysql',
    ...overrides,
  });
}

function sum(rows, field) {
  return rows.reduce((total, row) => total + Number(row[field] || 0), 0);
}

test('keeps shared thresholds and version standard prices explicit', () => {
  assert.equal(DELIVERY_CAPACITY_LIMIT, 14);
  assert.equal(NEAR_DEADLINE_DAYS, 5);
  assert.deepEqual(
    PRESALE_TRIAL_VERSION_CATALOG.map(({ name, standardPriceWan }) => [name, standardPriceWan]),
    [['启航版', 1.68], ['卓越版', 3.98], ['至尊版', 9.98], ['定制版', 18.8]],
  );
});

test('uses truthful platform-opening fallback when the selected month has no presale detail or deal events', () => {
  const result = snapshot({
    trials: [trial({
      id: 'june-history',
      trialStartDate: '2026-06-10',
      baseExpiryDate: '2026-06-30',
    })],
    currentCustomer: {
      available: true,
      snapshotDate: '2026-07-30',
      trialChannelCounts: [{ channelKey: 'online', count: 1 }],
      trialCohortsByMonth: [{
        monthKey: '2026-07', stillTrial: 1, won: 0, lapsed: 0, officialUnknown: 2,
      }],
      dealTrackingRange: { start: '2026-05-20', end: '2026-06-30' },
      monthlyConversionPool: [],
      deals: [],
      monthlyPlatformOpenings: [
        {
          accountKey: 'trial-1', channelKey: 'online', versionKey: 'level-2',
          versionName: '试用版', customerName: '七月试用', openedAt: '2026-07-03', level: 2,
        },
        {
          accountKey: 'official-1', channelKey: 'online', versionKey: 'level-9',
          versionName: '启航版', customerName: '七月启航', openedAt: '2026-07-08', level: 9,
        },
        {
          accountKey: 'official-2', channelKey: 'agent', versionKey: 'level-6',
          versionName: '卓越版', customerName: '七月卓越', openedAt: '2026-07-12', level: 6,
        },
      ],
    },
  });

  assert.equal(result.hasPresaleDetailForMonth, false);
  assert.equal(result.conversionDataMode, 'official-opening');
  assert.deepEqual(result.platformOpeningCounts, { trial: 1, official: 2 });
  assert.equal(result.channelConversion.reduce((sum, row) => sum + row.convertedCustomers, 0), 2);
  assert.deepEqual(result.conversionVersionBreakdown.map((row) => [row.name, row.count]), [
    ['启航版', 1],
    ['卓越版', 1],
  ]);
  assert.deepEqual(result.dealCustomers.map((row) => [row.customerName, row.dealAt, row.openedAt]), [
    ['七月启航', '', '2026-07-08'],
    ['七月卓越', '', '2026-07-12'],
  ]);
});

test('defaults the presale request month to the Beijing D-1 month', () => {
  assert.equal(resolveDefaultPresaleTrialMonth(new Date('2026-07-16T16:00:00.000Z')), '2026-07');
  assert.equal(resolveDefaultPresaleTrialMonth(new Date('2026-07-31T16:00:00.000Z')), '2026-07');
  assert.equal(resolveDefaultPresaleTrialMonth(new Date('2026-12-31T16:00:00.000Z')), '2026-12');
});

test('current trials include every earlier unexpired user and exclude future, overdue and closed rows', () => {
  const result = snapshot();
  assert.equal(result.kpis.currentTrials, 3);
  assert.equal(result.kpis.historicalCarryover, 2);
  assert.equal(result.kpis.currentMonthActiveTrials, 1);
  assert.deepEqual(result.expiryWatchlist.map((row) => row.id), ['C', 'B', 'A', 'G']);
  assert.equal(result.expiryWatchlist.find((row) => row.id === 'G').expiryDate, '2026-07-24');
  assert.ok(!result.trials.some((row) => row.id === 'F'));
});

test('D0 starts, behaviors, deals and assignments do not enter a D-1 snapshot', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'active-on-cutoff',
        trialStartDate: '2026-07-01',
        baseExpiryDate: '2026-07-16',
        behaviors: [{ type: 'trial_usage', at: '2026-07-17 00:00:00' }],
        assignments: [assignment('1', '陈晨', 'east', '2026-07-17 00:00:00')],
      }),
      trial({
        id: 'deal-on-d0',
        trialStartDate: '2026-07-01',
        baseExpiryDate: '2026-07-15',
        status: 'won',
        trialCompletedAt: '2026-07-15 10:00:00',
        dealAt: '2026-07-17 00:00:00',
        behaviors: [{ type: 'trial_usage', at: '2026-07-10 10:00:00' }],
      }),
      trial({ id: 'starts-on-d0', trialStartDate: '2026-07-17', baseExpiryDate: '2026-08-17' }),
    ],
  });

  assert.equal(result.kpis.currentTrials, 1);
  assert.equal(result.kpis.conversionCohort, 1);
  assert.equal(result.kpis.convertedCustomers, 0);
  assert.equal(result.kpis.urgentRisk, 1);
  assert.equal(result.unassignedOwners, 1);
  assert.deepEqual(result.expiryWatchlist.map((row) => [row.id, row.expiryDate]), [
    ['active-on-cutoff', '2026-07-16'],
  ]);
  assert.ok(!result.trials.some((row) => row.id === 'starts-on-d0'));
});

test('conversion deduplicates repeated usage while requiring both completion and deal by cutoff', () => {
  const result = snapshot();
  assert.equal(result.kpis.conversionCohort, 4);
  assert.equal(result.kpis.convertedCustomers, 2);
  assert.equal(result.kpis.conversionBase, 7);
  assert.equal(result.kpis.cohortConvertedCustomers, 1);
  assert.equal(result.kpis.poolConversionRate, 28.6);
  assert.equal(calculateConversionRate(1, 4), 25);
  assert.equal(calculateConversionRate(2, 7), 28.6);
  // 渠道模块已改为「本月成交客户来自哪些渠道」：各渠道成交数之和 = 本月成交客户数
  assert.equal(sum(result.channelConversion, 'convertedCustomers'), result.kpis.convertedCustomers);
});

test('monthly conversion count includes deals closed in the month regardless of trial usage month', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'old-usage-july-deal',
        channelKey: 'online',
        channelName: '线上',
        trialStartDate: '2026-06-01',
        baseExpiryDate: '2026-08-01',
        status: 'won',
        trialCompletedAt: '2026-07-12 10:00:00',
        dealAt: '2026-07-13 15:00:00',
        purchasedVersionKey: 'zhuoyue',
        purchasedVersionName: '卓越版',
        behaviors: [{ type: 'trial_usage', at: '2026-06-20 10:00:00' }],
      }),
      trial({
        id: 'july-usage-july-deal',
        channelKey: 'east',
        channelName: '华东线下',
        status: 'won',
        trialCompletedAt: '2026-07-10 10:00:00',
        dealAt: '2026-07-11 15:00:00',
        purchasedVersionKey: 'qihang',
        purchasedVersionName: '启航版',
        behaviors: [{ type: 'trial_usage', at: '2026-07-03 10:00:00' }],
      }),
    ],
  });

  assert.equal(result.kpis.convertedCustomers, 2);
  assert.equal(result.kpis.conversionBase, 2);
  assert.equal(result.kpis.cohortConvertedCustomers, 1);
  assert.equal(result.kpis.conversionCohort, 1);
  assert.equal(result.kpis.conversionRate, 100);
  assert.equal(sum(result.channelConversion, 'convertedCustomers'), 2);
  assert.deepEqual(
    result.conversionVersionBreakdown.map(({ key, count }) => [key, count]),
    [['qihang', 1], ['zhuoyue', 1]],
  );
});

test('conversion versions close by purchased version overall and by source channel', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'east-qihang',
        channelKey: 'east',
        channelName: '华东线下',
        status: 'won',
        trialCompletedAt: '2026-07-08 10:00:00',
        dealAt: '2026-07-09 15:00:00',
        purchasedVersionKey: 'qihang',
        purchasedVersionName: '启航版',
        behaviors: [{ type: 'trial_usage', at: '2026-07-03 10:00:00' }],
      }),
      trial({
        id: 'online-zhuoyue',
        channelKey: 'online',
        channelName: '线上',
        status: 'won',
        trialCompletedAt: '2026-07-10 10:00:00',
        dealAt: '2026-07-11 15:00:00',
        purchasedVersionKey: 'zhuoyue',
        purchasedVersionName: '卓越版',
        behaviors: [{ type: 'trial_usage', at: '2026-07-04 10:00:00' }],
      }),
    ],
  });

  assert.deepEqual(
    result.conversionVersionBreakdown.map(({ key, name, count }) => [key, name, count]),
    [['qihang', '启航版', 1], ['zhuoyue', '卓越版', 1]],
  );
  assert.deepEqual(
    result.conversionVersionBreakdownByChannel.east.map(({ key, count }) => [key, count]),
    [['qihang', 1]],
  );
  assert.deepEqual(
    result.conversionVersionBreakdownByChannel.online.map(({ key, count }) => [key, count]),
    [['zhuoyue', 1]],
  );
  assert.equal(
    result.conversionVersionBreakdown.reduce((total, row) => total + row.count, 0),
    sum(result.channelConversion, 'convertedCustomers'),
    '环图人数合计必须等于渠道构成的成交数合计',
  );
});

test('conversion versions include June deals even when trial completion is not separately marked', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'june-profile-deal',
        channelKey: 'online',
        channelName: '线上',
        trialStartDate: '2026-05-20',
        status: 'won',
        trialCompletedAt: null,
        dealAt: '2026-07-12 15:00:00',
        purchasedVersionKey: 'zhuoyue',
        purchasedVersionName: '卓越版',
      }),
    ],
  });

  assert.equal(result.kpis.convertedCustomers, 1);
  assert.equal(sum(result.channelConversion, 'convertedCustomers'), 1);
  assert.deepEqual(
    result.conversionVersionBreakdown.map(({ key, count }) => [key, count]),
    [['zhuoyue', 1]],
  );
  assert.deepEqual(
    result.conversionVersionBreakdownByChannel.online.map(({ key, count }) => [key, count]),
    [['zhuoyue', 1]],
  );
});

test('conversion does not reuse a customer deal that happened before the monthly trial behavior', () => {
  const customerId = 'repeat-customer';
  const result = snapshot({
    trials: [
      trial({
        id: 'old-win', customerId, trialStartDate: '2026-05-01', baseExpiryDate: '2026-06-10', status: 'won',
        trialCompletedAt: '2026-06-09 10:00:00', dealAt: '2026-06-10 15:00:00',
      }),
      trial({
        id: 'new-trial', customerId, trialStartDate: '2026-07-01', baseExpiryDate: '2026-08-01',
        behaviors: [{ type: 'trial_usage', at: '2026-07-03 10:00:00' }],
      }),
    ],
  });
  assert.equal(result.kpis.conversionCohort, 1);
  assert.equal(result.kpis.conversionBase, 1);
  assert.equal(result.kpis.convertedCustomers, 0);
  assert.equal(result.kpis.cohortConvertedCustomers, 0);
  assert.equal(result.kpis.conversionRate, 0);
});

test('pool conversion stays available as a reference metric alongside the cohort rate', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'june-start-july-deal',
        channelKey: 'online',
        channelName: '线上',
        trialStartDate: '2026-06-10',
        baseExpiryDate: '2026-08-10',
        status: 'won',
        trialCompletedAt: '2026-07-08 10:00:00',
        dealAt: '2026-07-09 15:00:00',
        behaviors: [{ type: 'trial_usage', at: '2026-06-20 10:00:00' }],
      }),
      trial({
        id: 'july-active',
        channelKey: 'online',
        channelName: '线上',
        trialStartDate: '2026-07-02',
        baseExpiryDate: '2026-08-02',
        behaviors: [{ type: 'trial_usage', at: '2026-07-03 10:00:00' }],
      }),
      trial({
        id: 'lost-before-month',
        channelKey: 'online',
        channelName: '线上',
        trialStartDate: '2026-06-01',
        baseExpiryDate: '2026-07-20',
        status: 'lost',
        lostAt: '2026-06-25 12:00:00',
      }),
      trial({
        id: 'won-before-month',
        channelKey: 'east',
        channelName: '华东线下',
        trialStartDate: '2026-05-01',
        baseExpiryDate: '2026-07-20',
        status: 'won',
        trialCompletedAt: '2026-06-20 10:00:00',
        dealAt: '2026-06-25 15:00:00',
      }),
    ],
  });

  assert.equal(result.kpis.convertedCustomers, 1);
  assert.equal(result.kpis.conversionBase, 2);
  assert.equal(result.kpis.poolConversionRate, 50);
  // 顶部转化率已改为开始月份队列：7 月只开了 july-active 一条且未成交。
  assert.equal(result.kpis.conversionRate, 0);
  assert.equal(result.kpis.cohortStartedCustomers, 1);
  // 渠道模块只回答「本月成交来自哪里」：没有成交的渠道不占一行，
  // 否则一屏全是 0 行，反而看不出成交集中在哪个渠道。
  assert.equal(sum(result.channelConversion, 'convertedCustomers'), result.kpis.convertedCustomers);
  assert.deepEqual(
    result.channelConversion.map(({ key, convertedCustomers, share }) => [key, convertedCustomers, share]),
    [['online', 1, 100]],
    'east 的成交发生在 6 月，不该出现在 7 月的渠道构成里',
  );
});

function cohortFixture() {
  return [
    // 5 月队列：到期 06-02，第 20 天成交，落在到期 + 7 天内。
    trial({
      id: 'may-won', trialStartDate: '2026-05-02', baseExpiryDate: '2026-06-02', status: 'won',
      trialCompletedAt: '2026-05-20 10:00:00', dealAt: '2026-05-22 15:00:00',
    }),
    trial({
      id: 'may-lost', trialStartDate: '2026-05-03', baseExpiryDate: '2026-06-03', status: 'lost',
      lostAt: '2026-05-30 10:00:00',
    }),
    // 61 天长试用：第 45 天成交，按开始日锚 30 天窗会被误判为未转化，锚到期日则正常计入。
    trial({
      id: 'june-long-trial-deal', trialStartDate: '2026-06-01', baseExpiryDate: '2026-08-01', status: 'won',
      trialCompletedAt: '2026-07-14 10:00:00', dealAt: '2026-07-16 15:00:00',
    }),
    trial({ id: 'june-open', trialStartDate: '2026-06-02', baseExpiryDate: '2026-08-02' }),
    // 真·超窗：到期 06-10 + 7 天 = 06-17，却拖到 07-15 才成交。
    trial({
      id: 'june-very-late-deal', trialStartDate: '2026-06-03', baseExpiryDate: '2026-06-10', status: 'won',
      trialCompletedAt: '2026-06-10 10:00:00', dealAt: '2026-07-15 15:00:00',
    }),
    // 7 月队列：统计日时试用期还没走完。
    trial({ id: 'july-open', trialStartDate: '2026-07-05', baseExpiryDate: '2026-08-05' }),
  ];
}

test('conversion cohorts group by start month and count deals up to each trial expiry plus grace', () => {
  const cohorts = buildConversionCohorts({ trials: cohortFixture(), asOfDate: '2026-07-16' });
  assert.deepEqual(cohorts.map((row) => row.monthKey), ['2026-05', '2026-06', '2026-07']);

  const may = cohorts.find((row) => row.monthKey === '2026-05');
  assert.equal(may.startedCustomers, 2);
  assert.equal(may.wonInWindowCustomers, 1);
  assert.equal(may.lostCustomers, 1);
  assert.equal(may.conversionRate, 50);
  assert.equal(may.isMature, true);

  // 61 天试用第 45 天成交要算转化（旧的开始日锚 30 天窗会误杀）；
  // 到期 06-10 却拖到 07-15 的才是真超窗，只进累计成交。
  const june = cohorts.find((row) => row.monthKey === '2026-06');
  assert.equal(june.startedCustomers, 3);
  assert.equal(june.wonInWindowCustomers, 1);
  assert.equal(june.wonTotalCustomers, 2);
  assert.equal(june.conversionRate, 33.3);
  assert.equal(june.maturedCustomers, 1);
  assert.equal(june.isMature, false);

  const july = cohorts.find((row) => row.monthKey === '2026-07');
  assert.equal(july.startedCustomers, 1);
  assert.equal(july.maturedCustomers, 0);
  assert.equal(july.pendingCustomers, 1);
  assert.equal(july.isMature, false);
  assert.equal(july.graceDays, COHORT_GRACE_DAYS);
});

test('headline conversion rate follows the selected month cohort and exposes maturity', () => {
  const result = snapshot({ trials: cohortFixture() });
  assert.equal(result.kpis.conversionRate, 0);
  assert.equal(result.kpis.cohortStartedCustomers, 1);
  assert.equal(result.kpis.cohortWonCustomers, 0);
  assert.equal(result.kpis.cohortPendingCustomers, 1);
  assert.equal(result.kpis.cohortIsMature, false);
  assert.deepEqual(result.conversionTrend.map((row) => row.monthKey), ['2026-05', '2026-06', '2026-07']);
});

test('deals closed after expiry plus grace are surfaced as late conversions instead of vanishing', () => {
  const result = snapshot({ trials: cohortFixture(), monthKey: '2026-06', asOfDate: '2026-07-16', monthLabel: '2026年6月', previousMonthLabel: '2026年5月' });
  assert.equal(result.kpis.conversionRate, 33.3);
  assert.equal(result.kpis.cohortStartedCustomers, 3);
  assert.equal(result.kpis.cohortWonCustomers, 1);
  // 真超窗的那一个仍要在卡片上点出来，否则「成交了却没算进转化率」会被当成算错。
  assert.equal(result.kpis.cohortLateWonCustomers, 1);
});

test('trial inventory totals every historical trial and closes against the outcome split', () => {
  const inventory = buildTrialInventory({ trials: cohortFixture(), asOfDate: '2026-07-16' });
  assert.equal(inventory.totalCustomers, 6);
  assert.equal(inventory.wonCustomers, 3);
  assert.equal(inventory.lostCustomers, 1);
  // 在试 + 超期 + 转正 + 流失 必须等于累计总数，否则存量口径就漏人了。
  assert.equal(
    inventory.activeCustomers + inventory.overdueCustomers + inventory.wonCustomers + inventory.lostCustomers,
    inventory.totalCustomers,
  );
  assert.equal(inventory.firstMonthKey, '2026-05');
});

test('version funnel splits the selected month cohort by intended version', () => {
  const members = cohortMembersOfMonth(cohortFixture(), '2026-06', '2026-07-16');
  const funnel = buildVersionFunnel({
    members,
    versionCatalog: [{ key: 'qihang', name: '启航版' }, { key: 'zhuoyue', name: '卓越版' }],
    asOfDate: '2026-07-16',
  });
  const qihang = funnel.find((row) => row.key === 'qihang');
  // 夹具里 6 月三个成员意向版本都是默认的启航版，其中一个窗内成交。
  assert.equal(qihang.trialCustomers, 3);
  assert.equal(qihang.wonCustomers, 1);
  assert.equal(qihang.conversionRate, 33.3);
  // 没有试用的版本也要保留，CEO 要看到四个版本都在。
  assert.equal(funnel.find((row) => row.key === 'zhuoyue').trialCustomers, 0);
  assert.equal(funnel.find((row) => row.key === 'zhuoyue').conversionRate, 0);
});

test('month options reach back far enough to select a matured cohort', () => {
  assert.equal(PRESALE_TRIAL_MONTH_OPTIONS.length, MONTH_OPTION_COUNT);
  assert.equal(PRESALE_TRIAL_MONTH_OPTIONS[0].label, '本月');
  assert.equal(PRESALE_TRIAL_MONTH_OPTIONS[1].label, '上月');
  const keys = PRESALE_TRIAL_MONTH_OPTIONS.map((option) => option.value);
  assert.deepEqual([...keys].sort().reverse(), keys, '月份必须按从新到旧排列');
});

test('month-over-month conversion compares cohorts measured at the same as-of date', () => {
  const result = snapshot({ trials: cohortFixture(), monthKey: '2026-06', asOfDate: '2026-06-30', monthLabel: '2026年6月', previousMonthLabel: '2026年5月' });
  const row = result.comparisonRows.find((item) => item.key === 'conversionRate');
  // 6 月队列在 6-30 时一个都还没成交，5 月队列已经跑出 50%，对比必须体现这个落差。
  assert.equal(row.currentRaw, 0);
  assert.equal(row.previousRaw, 50);
  assert.deepEqual(result.conversionTrend.map((item) => item.monthKey), ['2026-05', '2026-06']);
});

test('average trial period ends on deal date rather than trial completion date', () => {
  const result = snapshot();
  assert.equal(result.kpis.averageTrialCustomerCount, 2);
  assert.equal(result.kpis.averageTrialDays, 17.5);
  assert.notEqual(result.kpis.averageTrialDays, 14.5);
});

test('forecast excludes near and overdue users, uses approved extension cutoff and closes by version and channel', () => {
  const result = snapshot();
  assert.equal(result.kpis.nearDeadline, 1);
  assert.equal(result.kpis.overdue, 1);
  assert.equal(result.kpis.urgentRisk, 2);
  assert.equal(result.kpis.pricedForecastUserCount, 2);
  assert.equal(result.kpis.expectedAmountWan, 3.36);
  assert.equal(sum(result.distribution, 'count'), result.kpis.currentTrials);
  assert.equal(
    result.distribution.flatMap((row) => row.versionBreakdown).reduce((total, row) => total + row.currentTrials, 0),
    result.kpis.currentTrials,
  );
  assert.equal(sum(result.distribution, 'expectedAmountWan'), result.kpis.expectedAmountWan);
  assert.equal(
    result.distribution.flatMap((row) => row.versionBreakdown).reduce((total, row) => total + row.expectedAmountWan, 0),
    result.kpis.expectedAmountWan,
  );
});

test('risk and overdue statistics only include trials whose effective expiry is in the selected month', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'prior-month-overdue',
        trialStartDate: '2026-05-01',
        baseExpiryDate: '2026-06-30',
        assignments: [assignment('1', '陈晨', 'east', '2026-05-01 09:00:00')],
      }),
      trial({
        id: 'current-month-overdue',
        trialStartDate: '2026-06-01',
        baseExpiryDate: '2026-07-10',
        assignments: [assignment('1', '陈晨', 'east', '2026-06-01 09:00:00')],
      }),
      trial({
        id: 'next-month-active',
        trialStartDate: '2026-07-01',
        baseExpiryDate: '2026-08-01',
        assignments: [assignment('1', '陈晨', 'east', '2026-07-01 09:00:00')],
      }),
    ],
  });

  assert.equal(result.kpis.overdue, 1);
  assert.equal(result.kpis.urgentRisk, 1);
  assert.equal(result.stages.find((row) => row.key === 'risk-overdue').count, 1);
  assert.equal(result.staffLoadsByChannel.east[0].riskOverdue, 1);
  assert.equal(result.expiryWatchlist.find((row) => row.id === 'prior-month-overdue').riskState, 'overdue');
});

test('unselected versions never contribute a locked price to forecast amount', () => {
  const result = snapshot({
    trials: [trial({
      id: 'unselected-priced',
      expectedVersionKey: null,
      expectedVersionName: null,
      expectedPriceWan: 9.8,
      baseExpiryDate: '2026-07-31',
    })],
  });
  const channel = result.distribution.find((row) => row.key === 'east');
  const unselected = channel.versionBreakdown.find((row) => row.key === 'unselected');
  assert.equal(result.kpis.forecastUserCount, 1);
  assert.equal(result.kpis.pricedForecastUserCount, 0);
  assert.equal(result.kpis.expectedAmountWan, 0);
  assert.equal(sum(result.distribution, 'expectedAmountWan'), 0);
  assert.equal(unselected.forecastUsers, 1);
  assert.equal(unselected.expectedAmountWan, 0);
});

test('four stages are exclusive, risk overrides configuration and staff loads close by channel', () => {
  const result = snapshot();
  assert.deepEqual(result.stages.map(({ key, name }) => [key, name]), [
    ['pending', '待配置'],
    ['configuring', '配置中'],
    ['trial', '试用中'],
    ['risk-overdue', '风险及超期'],
  ]);
  assert.equal(sum(result.stages, 'count'), result.kpis.operationalTrials);
  assert.equal(result.stages.find((row) => row.key === 'risk-overdue').count, 2);
  const staffRows = Object.values(result.staffLoadsByChannel).flat();
  assert.equal(sum(staffRows, 'currentAssigned') + result.unassignedOwners, result.kpis.operationalTrials);
  assert.equal(sum(staffRows, 'riskOverdue'), result.kpis.urgentRisk);
  assert.ok(staffRows.every((row) => row.configurationCompleted <= row.monthlyTotal));
  const onlineHan = result.staffLoadsByChannel.online.find((row) => row.name === '韩宇');
  assert.ok(onlineHan.customers.some((row) => row.customerName === '客户B' && row.accountOpenedDate === '2026-07-01'));
  assert.equal(onlineHan.customers.find((row) => row.customerName === '客户B').paidAmountWan, null);
  const eastChen = result.staffLoadsByChannel.east.find((row) => row.name === '陈晨');
  assert.deepEqual(
    eastChen.customers.find((row) => row.customerName === '客户D'),
    {
      id: 'D', customerName: '客户D', accountOpenedDate: '2026-06-18', trialExpiryDate: '2026-07-08',
      purchasedVersionName: '启航版', paidAmountWan: 1.55, riskLabel: '正常', riskTone: 'good',
    },
  );
});

test('staff conversion stays inside its channel when one person serves multiple channels', () => {
  const result = snapshot({
    trials: [
      trial({
        id: 'east-win', channelKey: 'east', channelName: '华东线下', status: 'won',
        trialCompletedAt: '2026-07-10 10:00:00', dealAt: '2026-07-11 10:00:00',
        assignments: [assignment('1', '陈晨', 'east', '2026-07-01 09:00:00')],
      }),
      trial({
        id: 'online-win', channelKey: 'online', channelName: '线上', status: 'won',
        trialCompletedAt: '2026-07-12 10:00:00', dealAt: '2026-07-13 10:00:00',
        assignments: [assignment('1', '陈晨', 'online', '2026-07-02 09:00:00')],
      }),
    ],
  });
  assert.equal(result.staffLoadsByChannel.east.find((row) => row.staffId === '1').converted, 1);
  assert.equal(result.staffLoadsByChannel.online.find((row) => row.staffId === '1').converted, 1);
});

test('current staff load and forecast follow the effective assignment channel', () => {
  const result = snapshot({
    trials: [trial({
      id: 'cross-channel-active',
      channelKey: 'online',
      channelName: '线上',
      baseExpiryDate: '2026-07-31',
      assignments: [assignment('1', '陈晨', 'east', '2026-07-01 09:00:00')],
    })],
  });
  const eastChen = result.staffLoadsByChannel.east.find((row) => row.staffId === '1');
  const onlineChen = result.staffLoadsByChannel.online.find((row) => row.staffId === '1');
  assert.equal(eastChen.currentAssigned, 1);
  assert.equal(eastChen.expectedAmountWan, 1.68);
  assert.ok(eastChen.customers.some((row) => row.id === 'cross-channel-active'));
  assert.equal(onlineChen, undefined);
});

test('configuration completion requires all three steps inside the assignment window', () => {
  const result = snapshot({
    trials: [trial({
      id: 'split-completion',
      initializationCompletedAt: '2026-07-04 10:00:00',
      productSyncCompletedAt: '2026-07-06 11:00:00',
      scriptSupplementCompletedAt: '2026-07-07 12:00:00',
      assignments: [assignment('1', '陈晨', 'east', '2026-07-05 09:00:00')],
    })],
  });
  const eastChen = result.staffLoadsByChannel.east.find((row) => row.staffId === '1');
  assert.equal(eastChen.monthlyTotal, 1);
  assert.equal(eastChen.configurationCompleted, 0);
});

test('same-day conversion belongs to the owner active at the exact deal time', () => {
  const result = snapshot({
    trials: [trial({
      id: 'same-day-transfer',
      channelKey: 'online',
      channelName: '线上',
      status: 'won',
      trialCompletedAt: '2026-07-10 09:00:00',
      dealAt: '2026-07-10 10:00:00',
      assignments: [
        assignment('1', '陈晨', 'online', '2026-07-01 09:00:00', '2026-07-10 15:00:00'),
        assignment('2', '韩宇', 'east', '2026-07-10 15:00:00'),
      ],
    })],
  });
  assert.equal(result.staffLoadsByChannel.online.find((row) => row.staffId === '1').converted, 1);
  assert.equal(result.staffLoadsByChannel.east.find((row) => row.staffId === '2').converted, 0);
});

test('unknown payment remains null for a won customer detail row', () => {
  const result = snapshot({
    trials: [trial({
      id: 'unknown-payment',
      status: 'won',
      trialCompletedAt: '2026-07-10 09:00:00',
      dealAt: '2026-07-10 10:00:00',
      actualDealAmountWan: null,
      purchasedVersionKey: 'qihang',
      purchasedVersionName: '启航版',
      assignments: [assignment('1', '陈晨', 'east', '2026-07-01 09:00:00')],
    })],
  });
  const customer = result.staffLoadsByChannel.east
    .find((row) => row.staffId === '1')
    .customers.find((row) => row.id === 'unknown-payment');
  assert.equal(customer.paidAmountWan, null);
});

test('customer detail keeps purchase data when the same customer starts a new active trial', () => {
  const customerId = 'repeat-after-win';
  const result = snapshot({
    trials: [
      trial({
        id: 'repeat-win',
        customerId,
        trialStartDate: '2026-06-20',
        baseExpiryDate: '2026-07-10',
        status: 'won',
        trialCompletedAt: '2026-07-09 09:00:00',
        dealAt: '2026-07-10 10:00:00',
        actualDealAmountWan: 3.66,
        purchasedVersionKey: 'zhuoyue',
        purchasedVersionName: '卓越版',
        assignments: [assignment('1', '陈晨', 'east', '2026-06-20 09:00:00')],
      }),
      trial({
        id: 'repeat-active',
        customerId,
        trialStartDate: '2026-07-12',
        baseExpiryDate: '2026-08-12',
        assignments: [assignment('1', '陈晨', 'east', '2026-07-12 09:00:00')],
      }),
    ],
  });
  const customers = result.staffLoadsByChannel.east.find((row) => row.staffId === '1').customers;
  assert.equal(customers.length, 1);
  assert.equal(customers[0].id, 'repeat-active');
  assert.equal(customers[0].purchasedVersionName, '卓越版');
  assert.equal(customers[0].paidAmountWan, 3.66);
});

test('historical staff ownership never falls back to a future assignment', () => {
  const result = snapshot({
    trials: [trial({
      id: 'future-owner', configOwnerId: '1', configOwnerName: '陈晨',
      assignments: [assignment('1', '陈晨', 'east', '2026-07-17 09:00:00')],
    })],
  });
  assert.equal(result.kpis.operationalTrials, 1);
  assert.equal(result.unassignedOwners, 1);
  assert.deepEqual(result.staffLoadsByChannel.east, []);
});

test('overlapping open lifecycles count the newest customer trial instead of an older overdue row', () => {
  const customerId = 'overlap-customer';
  const result = snapshot({
    trials: [
      trial({ id: 'older', customerId, trialStartDate: '2026-01-01', baseExpiryDate: '2026-07-10' }),
      trial({ id: 'newer', customerId, trialStartDate: '2026-07-01', baseExpiryDate: '2026-08-01' }),
    ],
  });
  assert.equal(result.kpis.operationalTrials, 1);
  assert.equal(result.kpis.currentTrials, 1);
  assert.equal(result.kpis.urgentRisk, 0);
  assert.deepEqual(result.expiryWatchlist.map((row) => row.id), ['newer']);
});

test('snapshot remains visible when current trials are zero but closed or overdue business data exists', () => {
  const onlyClosed = buildFixture().filter((row) => ['D', 'E', 'I'].includes(row.id));
  const result = snapshot({ trials: onlyClosed });
  assert.equal(result.kpis.currentTrials, 0);
  assert.equal(result.hasData, true);
  assert.equal(result.kpis.averageTrialCustomerCount, 2);
});

test('comparison helpers judge improvement by business direction', () => {
  assert.deepEqual(formatComparisonChange('urgentRisk', 5, 8), {
    changeLabel: '-37.5%', status: '改善', statusTone: 'good',
  });
  assert.deepEqual(formatComparisonChange('conversionRate', 39.1, 46.2), {
    changeLabel: '-7.1%', status: '恶化', statusTone: 'risk',
  });
  const rows = buildComparisonRows(
    { newTrials: 10, convertedCustomers: 5, conversionRate: 40, expectedAmountWan: 20, urgentRisk: 3, averageTrialDays: 10 },
    { newTrials: 10, convertedCustomers: 5, conversionRate: 40, expectedAmountWan: 20, urgentRisk: 3, averageTrialDays: 10 },
  );
  assert.ok(rows.every((row) => row.status === '持平' && row.statusTone === 'neutral'));
});

test('database loader builds current and comparable previous snapshots from one API payload', async () => {
  const calls = [];
  const payload = {
    source: 'mysql', containsSeedData: true, currentMonthKey: '2026-07',
    monthKey: '2026-07', asOfDate: '2026-07-16', previousMonthKey: '2026-06', previousAsOfDate: '2026-06-16',
    monthLabel: '2026年7月', previousMonthLabel: '2026年6月', updatedAt: '2026-07-16 21:00:00',
    monthOptions: [{ value: '2026-07', label: '本月' }, { value: '2026-06', label: '上月' }],
    channels: CHANNELS, staff: STAFF, versions: PRESALE_TRIAL_VERSION_CATALOG, trials: buildFixture(), canExtend: true,
  };
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => structuredClone(payload) };
  };
  const result = await loadPresaleTrialDashboard('2026-07', fetchImpl);
  assert.deepEqual(calls, ['/api/presale-trials?month=2026-07']);
  assert.equal(result.source, 'mysql');
  assert.equal(result.containsSeedData, true);
  assert.equal(result.kpis.currentTrials, 3);
  assert.equal(result.comparisonRows.length, 6);
});

test('four-month comparison uses account facts when July and August have no Excel lifecycle rows', async () => {
  const payload = {
    source: 'mysql', containsSeedData: false, currentMonthKey: '2026-08',
    monthKey: '2026-08', asOfDate: '2026-08-02', previousMonthKey: '2026-07', previousAsOfDate: '2026-07-31',
    monthLabel: '2026年8月', previousMonthLabel: '2026年7月', updatedAt: '2026-08-02 21:00:00',
    monthOptions: [{ value: '2026-08', label: '本月' }, { value: '2026-07', label: '上月' }],
    channels: CHANNELS, staff: STAFF, versions: PRESALE_TRIAL_VERSION_CATALOG, trials: [],
    currentCustomer: {
      available: true,
      snapshotDate: '2026-08-02',
      trialChannelCounts: [{ channelKey: 'online', count: 129 }],
      trialCohortsByMonth: [
        { monthKey: '2026-07', stillTrial: 126, won: 9, lapsed: 0, officialUnknown: 82 },
        { monthKey: '2026-08', stillTrial: 3, won: 4, lapsed: 0, officialUnknown: 4 },
      ],
      dealTrackingRange: { start: '2026-07-01', end: '2026-08-02' },
      monthlyConversionPool: [
        { monthKey: '2026-07', ageBand: 'new', poolCount: 1130, dealCount: 9, trialDaysTotal: 198, trialDaysCount: 9 },
        { monthKey: '2026-08', ageBand: 'new', poolCount: 546, dealCount: 4, trialDaysTotal: 20, trialDaysCount: 4 },
      ],
      deals: [],
      monthlyPlatformOpenings: [],
    },
  };
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => structuredClone(payload) });

  const result = await loadPresaleTrialDashboard('2026-08', fetchImpl);
  const byKey = Object.fromEntries(result.comparisonSeries.map((row) => [row.key, row]));

  assert.deepEqual(byKey.newTrials.points.map((point) => point.value), [135, 7]);
  assert.deepEqual(byKey.convertedCustomers.points.map((point) => point.value), [9, 4]);
  assert.deepEqual(byKey.conversionRate.points.map((point) => point.value), [0.8, 0.7]);
  assert.deepEqual(byKey.averageTrialDays.points.map((point) => point.value), [22, 5]);
  assert.deepEqual(byKey.expectedAmountWan.points.map((point) => point.value), [null, null]);
  assert.equal(byKey.expectedAmountWan.status, '未导入');
});

function conversionFixture() {
  return [
    trial({ id: 'T1', trialStartDate: '2026-05-05', dealAt: '2026-05-20 10:00:00' }),
    trial({ id: 'T2', trialStartDate: '2026-05-06' }),
    trial({ id: 'T3', trialStartDate: '2026-06-02', dealAt: '2026-06-25 10:00:00' }),
    trial({ id: 'T4', trialStartDate: '2026-06-03', lostAt: '2026-06-28 10:00:00' }),
  ];
}

test('conversion rate trend closes history at month end and the selected month at the reporting cutoff', () => {
  const trend = buildConversionRateTrend({
    trials: conversionFixture(),
    monthKey: '2026-07',
    asOfDate: '2026-07-16',
    months: 3,
  });

  assert.deepEqual(trend.map((row) => row.monthKey), ['2026-05', '2026-06', '2026-07']);
  assert.deepEqual(trend.map((row) => row.label), ['2026年5月', '2026年6月', '2026年7月']);
  // 5 月：试用池 T1、T2，成交 T1。
  assert.deepEqual(trend[0], { monthKey: '2026-05', label: '2026年5月', rate: 50, convertedCustomers: 1, conversionBase: 2 });
  // 6 月：T1 已在月初前成交退出池，池内 T2、T3、T4，成交 T3。
  assert.deepEqual(trend[1], { monthKey: '2026-06', label: '2026年6月', rate: 33.3, convertedCustomers: 1, conversionBase: 3 });
  // 7 月：T3 成交、T4 丢单都发生在月初前，池内只剩 T2，尚无成交。
  assert.deepEqual(trend[2], { monthKey: '2026-07', label: '2026年7月', rate: 0, convertedCustomers: 0, conversionBase: 1 });
});

test('conversion trend loader uses the account api monthly pool instead of Excel trial rows', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        monthKey: '2026-07',
        asOfDate: '2026-07-16',
        trials: conversionFixture(),
        currentCustomer: {
          available: true,
          dealTrackingRange: { start: '2026-02-01', end: '2026-07-16' },
          monthlyConversionPool: [
            { monthKey: '2026-06', ageBand: 'new', poolCount: 40, dealCount: 8 },
            { monthKey: '2026-06', ageBand: 'd60', poolCount: 60, dealCount: 4 },
            { monthKey: '2026-07', ageBand: 'new', poolCount: 50, dealCount: 10 },
            { monthKey: '2026-07', ageBand: 'old', poolCount: 150, dealCount: 2 },
          ],
        },
      }),
    };
  };

  const trend = await loadPresaleConversionTrend('2026-07', fetchImpl);
  assert.deepEqual(calls, ['/api/presale-trials?month=2026-07']);
  assert.equal(trend.length, CONVERSION_TREND_MONTHS);
  assert.equal(trend[trend.length - 1].monthKey, '2026-07');
  assert.equal(trend[0].monthKey, '2026-02');
  assert.deepEqual(trend.slice(-2), [
    {
      monthKey: '2026-06',
      label: '2026年6月',
      rate: 12,
      convertedCustomers: 12,
      conversionBase: 100,
      coverage: 'covered',
    },
    {
      monthKey: '2026-07',
      label: '2026年7月',
      rate: 6,
      convertedCustomers: 12,
      conversionBase: 200,
      coverage: 'partial',
    },
  ]);
});
