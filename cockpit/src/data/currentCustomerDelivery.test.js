import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UNASSIGNED_CHANNEL_KEY,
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
      trialOpenedByMonth: [
        { monthKey: '2025-08', count: 85 },
        { monthKey: '2026-07', count: 74 },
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
      trialOpenedByMonth: [{ monthKey: '2026-07', count: 74 }],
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
      trialOpenedByMonth: [{ monthKey: '2025-08', count: 554 }],
      deals: [],
    },
  });

  assert.equal(snapshot.kpis.currentMonthActiveTrials, 0);
  assert.equal(snapshot.kpis.historicalCarryover, 554);
});
