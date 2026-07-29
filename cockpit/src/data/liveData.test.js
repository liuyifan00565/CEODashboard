// 更新时间: 2026-07-20 09:55:00 CST
// 更新内容: 覆盖指定经营月份请求，并锁定历史月份与迟到积分响应的双向隔离。
// 更新时间: 2026-07-16 17:15:00 CST
// 更新内容: 首页开户数统一使用积分接口本月自然月至昨日和昨日完整日的明确开户字段。
// 更新时间: 2026-07-16 12:06:00 CST
// 更新内容: 首页开户数统一使用积分接口本月自然月至当前时间和今日至当前时间的明确开户字段。
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHANNELS,
  CHANNEL_SOURCE_BREAKDOWN,
  COST_TREND,
  COMPUTE_OVERVIEW,
  KPI,
  KPI_CARDS,
  KPI_DERIVED,
  MONTHLY_TREND,
  OPENING_ACCOUNT_METRICS,
  OPERATING_OVERVIEW_METRICS,
  appendComputeCustomerRows,
  applyDashboardDataSnapshot,
  getChannelCompletionRows,
  getComputeCustomerRows,
  getComputeResourceHealth,
  getComputeUsageTrend,
  getKpiSeries,
  getRevenueOrderRows,
  getSalesMemberRows,
  getVersionDetailSeries,
} from './mock.js';
import { loadComputeCustomerPage, loadComputeData, loadDashboardData } from './liveData.js';

test('applies mysql dashboard snapshot to mutable dashboard data exports', () => {
  applyDashboardDataSnapshot({
    source: 'mysql',
    meta: { monthLabel: '2026年6月', annualTarget: 4874 },
    kpi: {
      monthRecovered: 520,
      monthTarget: 580,
      lastMonthRecovered: 0,
      yearRecovered: 520,
      yearTarget: 4874,
      lastYearSameRecovered: 0,
      totalCost: 159,
      adCost: 77,
      laborCost: 82,
      received: 520,
      receivable: 60,
    },
    kpiDerived: {
      monthCompletion: 89.7,
      monthGap: 60,
      monthMoM: 0,
      yearCompletion: 10.7,
      yearGap: 4354,
      yearYoY: 0,
      costRatio: 30.6,
    },
    operatingOverviewMetrics: {
      monthTimeProgress: 100,
      monthPaceDelta: -10.3,
      riskImpactGap: 34,
      annualTimeProgress: 50,
      annualPaceDelta: -39.3,
      annualRemainingRate: 89.3,
      remainingMonths: 6,
      remainingMonthlyRequired: 726,
    },
    channels: [
      { key: 'online', name: '线上', recovered: 244, target: 240, warn: false },
      { key: 'east', name: '华东线下', recovered: 86, target: 120, warn: true },
      { key: 'channel_3005', name: '新增渠道', recovered: 0, target: 0, warn: true },
    ],
    channelExpenseRatio: [
      { key: 'online', name: '线上', recovered: 244, adCost: 31, laborCost: 0, cost: 31, costRatio: 12.7, basis: 'fee', warn: false, strong: true },
      { key: 'east', name: '华东线下', recovered: 86, adCost: 18, laborCost: 0, cost: 18, costRatio: 20.9, basis: 'fee', warn: false, strong: true },
    ],
    channelSourceBreakdown: [
      { sourceKey: '7101', sourceName: '小红书', channelKey: 'online', recovered: 68.4, dealCount: 18, customerCount: 14, periodStart: '2026-01-03', periodEnd: '2026-06-18' },
    ],
    monthlyTrend: [
      { month: '5月', target: 362, recovered: 0, completion: 0 },
      { month: '6月', target: 580, recovered: 520, completion: 89.7 },
    ],
    costTrend: [
      { yearMonth: '2026-05', label: '5月', adCost: 49, laborCost: 76, totalCost: 125, channels: { online: 30, east: 19 } },
      { yearMonth: '2026-06', label: '6月', adCost: 77, laborCost: 82, totalCost: 159, channels: { online: 31, east: 18 } },
    ],
    salesMemberRows: [
      { key: 'staff-2004', group: 'east', name: '马骏', target: 120, recovered: 86, monthTarget: 120, monthRecovered: 86, yearTarget: 720, yearRecovered: 430 },
    ],
    detailRows: {
      revenue: [
        { date: '2026-06-10', yearMonth: '2026-06', year: '2026', channelKey: 'online', orderType: 'new', value: 244 },
        { date: '2026-06-11', yearMonth: '2026-06', year: '2026', channelKey: 'east', orderType: 'renewal', value: 86 },
      ],
      revenueOrders: [
        {
          date: '2026-06-10',
          yearMonth: '2026-06',
          year: '2026',
          channelKey: 'online',
          orderType: 'new',
          value: 3.98,
          salesName: '黄李莉',
          customerName: '杭州某客户',
          groupName: '企微A群',
          systemOwnerName: '李骥川',
          versionName: '卓越版',
          orderNo: 'SO-20260610-001',
          price: 3.98,
          refund: 0,
          channelName: '线上',
        },
        {
          date: '2026-06-11',
          yearMonth: '2026-06',
          year: '2026',
          channelKey: 'east',
          orderType: 'renewal',
          value: 1.68,
          salesName: '张栩鸿',
          customerName: '宁波某客户',
          versionName: '启航版',
          orderNo: 'SO-20260611-001',
          price: 1.68,
          refund: 0,
          channelName: '华东线下',
        },
      ],
      openings: [
        { date: '2026-06-10', yearMonth: '2026-06', year: '2026', channelKey: 'online', value: 11 },
        { date: '2026-06-11', yearMonth: '2026-06', year: '2026', channelKey: 'east', value: 9 },
      ],
      versions: [
        { date: '2026-06-10', yearMonth: '2026-06', year: '2026', channelKey: 'online', versionKey: 'qihang', units: 2, recovered: 34 },
      ],
    },
  });

  assert.equal(KPI.monthRecovered, 520);
  assert.equal(KPI_DERIVED.yearCompletion, 10.7);
  assert.equal(OPERATING_OVERVIEW_METRICS.remainingMonthlyRequired, 726);
  assert.equal(CHANNELS.find((channel) => channel.key === 'east').completion, 71.7);
  assert.equal(MONTHLY_TREND.at(-1).recovered, 520);
  assert.equal(COST_TREND.at(-1).totalCost, 159);
  assert.equal(COST_TREND.at(-1).channels.online, 31);
  assert.equal(CHANNEL_SOURCE_BREAKDOWN[0].sourceName, '小红书');
  assert.equal(CHANNEL_SOURCE_BREAKDOWN[0].recovered, 68.4);
  assert.equal(getKpiSeries('cost', { salesKeys: ['online', 'east'] }).at(-1).value, 159);
  assert.equal(getKpiSeries('cost', { salesKeys: ['online'] }).at(-1).value, 31);
  assert.equal(getKpiSeries('recovered', { salesKeys: ['online'], orderType: 'new', dim: 'month' }).at(-1).value, 244);
  assert.equal(getRevenueOrderRows({ salesKeys: ['online'], dim: 'month', selectedLabel: '6月' })[0].orderNo, 'SO-20260610-001');
  assert.equal(getRevenueOrderRows({ salesKeys: ['east'], dim: 'day', selectedLabel: '2026-06-11' })[0].salesName, '张栩鸿');
  assert.equal(getKpiSeries('monthOpenings', { salesKeys: ['online', 'east'], dim: 'day' }).at(-1).value, 9);
  assert.equal(getVersionDetailSeries({ salesKeys: ['online'], mode: 'amount', dim: 'month', versionKey: 'qihang' }).at(-1).value, 34);
  assert.equal(KPI_CARDS.find((card) => card.key === 'month').value, 520);
  assert.equal(KPI_CARDS.find((card) => card.key === 'year').sub, '年度目标 4874 万');
  assert.equal(getChannelCompletionRows('month').find((row) => row.key === 'east').monthGap, 34);
  assert.equal(getSalesMemberRows('east', 'month')[0].recovered, 86);
  assert.equal(getSalesMemberRows('east', 'year')[0].recovered, 430);
});

test('loads compute-only api through explicit token data sync', async () => {
  const calls = [];
  const payload = await loadComputeData({
    fetchImpl: async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          source: 'mysql',
          computeOverview: {
            totalCapacity: 123456,
          },
        }),
      };
    },
  });

  assert.deepEqual(calls, ['/api/compute-data']);
  assert.equal(payload.computeOverview.totalCapacity, 123456);
  assert.equal(COMPUTE_OVERVIEW.totalCapacity, 123456);
});

test('uses explicit compute opening counts for homepage opening cards when compute data syncs', async () => {
  const payload = await loadComputeData({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'mysql',
          computeOverview: {
            customerCount: 8,
            monthOpeningCustomers: 93,
            yesterdayOpeningCustomers: 1,
          },
        computeUsageDistribution: [
          { name: '积分用量=0', value: 4 },
        ],
      }),
    }),
  });

  assert.equal(payload.computeOverview.customerCount, 8);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings')?.value, 93);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings')?.value, 1);
});

test('keeps dashboard opening metrics when compute overview lacks explicit opening counts', () => {
  applyDashboardDataSnapshot({
    source: 'mysql',
    openingAccountMetrics: [
      { key: 'month-openings', title: '本月开户数', metric: 'monthOpenings', value: 44, unit: '户', delta: 0, compareLabel: '较上月' },
      { key: 'yesterday-openings', title: '昨日开户数', metric: 'yesterdayOpenings', value: 5, unit: '户', delta: 0, compareLabel: '较前日' },
    ],
    computeOverview: {
      customerCount: 8,
    },
    computeUsageDistribution: [
      { name: '积分用量=0', value: 4 },
    ],
  });

  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings')?.value, 44);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings')?.value, 5);
});

test('requests a specific customer page for background pagination', async () => {
  const calls = [];
  const payload = await loadComputeCustomerPage({
    page: 3,
    pageSize: 150,
    fetchImpl: async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ source: 'mysql', rows: [{ phone: '9' }], total: 500, page: 3, pageSize: 150 }),
      };
    },
  });

  assert.deepEqual(calls, ['/api/compute-customers?page=3&pageSize=150']);
  assert.equal(payload.total, 500);
  assert.deepEqual(payload.rows, [{ phone: '9' }]);
});

test('requests a selected business month without overwriting external compute data', async () => {
  const calls = [];
  await loadComputeData({
    fetchImpl: async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ source: 'mysql', computeOverview: { totalCapacity: 999 } }),
      };
    },
  });

  const payload = await loadDashboardData({
    month: '2025-12',
    fetchImpl: async (url) => {
      calls.push(url);
      if (url === '/api/dashboard-data?month=2025-12') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            source: 'mysql',
            meta: { businessMonth: '2025-12', monthLabel: '2025年12月' },
            computeOverview: {
              totalCapacity: 111,
            },
          }),
        };
      }

      throw new Error(`unexpected request ${url}`);
    },
  });

  assert.deepEqual(calls, ['/api/compute-data', '/api/dashboard-data?month=2025-12']);
  assert.equal(payload.computeOverview.totalCapacity, 111);
  assert.equal(COMPUTE_OVERVIEW.totalCapacity, 999);
});

test('keeps the default dashboard request free of a month query', async () => {
  const calls = [];
  await loadDashboardData({
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, status: 200, json: async () => ({ source: 'mysql' }) };
    },
  });

  assert.deepEqual(calls, ['/api/dashboard-data']);
});

test('compute sync leaves the selected business drilldown rows intact', async () => {
  await loadDashboardData({
    month: '2026-06',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'mysql',
        meta: { businessMonth: '2026-06', monthLabel: '2026年6月' },
        detailRows: {
          revenueOrders: [{
            date: '2026-06-10',
            yearMonth: '2026-06',
            channelKey: 'online',
            orderNo: 'HISTORY-ORDER-1',
          }],
        },
      }),
    }),
  });

  await loadComputeData({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ source: 'mysql', computeOverview: { totalCapacity: 1001 } }),
    }),
  });

  assert.equal(getRevenueOrderRows({ salesKeys: ['online'], dim: 'month', selectedLabel: '6月' })[0]?.orderNo, 'HISTORY-ORDER-1');
});

test('historical business openings win over a late compute response and latest month restores compute openings', async () => {
  await loadComputeData({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'mysql',
        computeOverview: {
          monthOpeningCustomers: 93,
          yesterdayOpeningCustomers: 1,
        },
      }),
    }),
  });

  const loadBusinessOpenings = (meta, monthValue, dayValue) => loadDashboardData({
    month: meta.businessMonth,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'mysql',
        meta,
        openingAccountMetrics: [
          { key: 'month-openings', value: monthValue },
          { key: 'yesterday-openings', value: dayValue },
        ],
      }),
    }),
  });

  await loadBusinessOpenings({ businessMonth: '2026-06', monthLabel: '2026年6月', isHistorical: true }, 44, 5);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings')?.value, 44);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings')?.value, 5);

  await loadBusinessOpenings({ businessMonth: '2026-07', monthLabel: '2026年7月', isHistorical: false }, 55, 6);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'month-openings')?.value, 93);
  assert.equal(OPENING_ACCOUNT_METRICS.find((metric) => metric.key === 'yesterday-openings')?.value, 1);
});

test('uses only real external compute rows for customers and trend ranges', () => {
  applyDashboardDataSnapshot({
    source: 'mysql',
    computeOverview: {
      totalCustomers: 2,
    },
    computeUsageTrend: [
      { day: '07-08', range: '2026-07-08', usage: 592, addOn: 0, capacity: 267237 },
      { day: '07-07', range: '2026-07-07', usage: 600, addOn: 0, capacity: 266101 },
      { day: '06-30', range: '2026-06-30', usage: 521, addOn: 0, capacity: 259356 },
    ],
    computeCustomerRows: [
      { phone: '1', owner: '一号', accountType: '卓越版', salesOwner: '雪姐', successOwner: '龙涛', usage: 20, balance: 200, averageReplyRate: 80 },
      { phone: '2', owner: '二号', accountType: '创世版', salesOwner: '李莉', successOwner: '灵灵', usage: 10, balance: 100, averageReplyRate: 70 },
    ],
    computeResourceHealth: [
      { key: 'voc', name: 'VOC分析', usage: 1.5, value: 1200, trend: '1,200 点', state: '低频消耗', tone: 'neutral' },
    ],
  });

  assert.deepEqual(getComputeCustomerRows().map((row) => row.phone), ['1', '2']);
  const dayRows = getComputeUsageTrend({ dim: 'day', dateRange: ['2026-07-06', '2026-07-08'] });
  assert.deepEqual(dayRows.map((row) => row.range), ['2026-07-08', '2026-07-07']);
  assert.equal(dayRows.some((row) => row.range === '2026-07-06'), false);
  assert.deepEqual(getComputeUsageTrend({ dim: 'month', dateRange: ['2026-06-01', '2026-07-31'] }).map((row) => row.range), ['2026-07', '2026-06']);
  assert.deepEqual(getComputeUsageTrend({ dim: 'year', dateRange: ['2026-01-01', '2026-12-31'] }).map((row) => row.range), ['2026']);
  assert.equal(getComputeResourceHealth()[0].name, 'VOC分析');
});

test('merges background customer pages by phone instead of replacing the whole list', () => {
  applyDashboardDataSnapshot({
    source: 'mysql',
    computeCustomerRows: [
      { phone: '1', owner: '一号', usage: 20, balance: 200 },
      { phone: '2', owner: '二号', usage: 10, balance: 100 },
    ],
  });

  appendComputeCustomerRows([
    { phone: '2', owner: '二号（更新）', usage: 15, balance: 90 },
    { phone: '3', owner: '三号', usage: 5, balance: 50 },
  ]);

  assert.deepEqual(getComputeCustomerRows().map((row) => row.phone).sort(), ['1', '2', '3']);
  assert.equal(getComputeCustomerRows().find((row) => row.phone === '2').owner, '二号（更新）');
  assert.equal(getComputeCustomerRows().find((row) => row.phone === '1').owner, '一号');
});
