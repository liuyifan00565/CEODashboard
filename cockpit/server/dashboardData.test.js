/*
 * 更新时间: 2026-07-17 CST
 * 更新内容: 覆盖后端业务月份切换、历史月边界、参数校验与算力真实 D-1 边界。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  applyRefundsToRecoveredRows,
  buildDashboardSnapshot,
  chinaOpeningReportingWindow,
  chinaReportingDates,
  chinaTodayYMD,
  dashboardFactWindow,
  handleDashboardDataRequest,
  mapDashboardRowsToSnapshot,
  parseDashboardMonthRequest,
} from './dashboardData.js';

test('maps mysql dashboard rows into strict live dashboard snapshot', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    useRevenueOrders: true,
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3002, channel_key: 'south', channel_name: '华南线下', zone_name: '华南战区' },
      { channel_id: 3003, channel_key: 'east', channel_name: '华东线下', zone_name: '华东战区' },
      { channel_id: 3004, channel_key: 'agent', channel_name: '代理' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-06', staff_id: 2001, staff_name: '王丽英', channel_key: 'online', channel_name: '线上', recovered_wan: 136.8, target_wan: 128 },
      { year_month: '2026-06', staff_id: 2002, staff_name: '李思雨', channel_key: 'online', channel_name: '线上', recovered_wan: 107.2, target_wan: 112 },
      { year_month: '2026-06', staff_id: 2003, staff_name: '杨磊', channel_key: 'south', channel_name: '华南线下', recovered_wan: 98, target_wan: 110 },
      { year_month: '2026-06', staff_id: 2004, staff_name: '马骏', channel_key: 'east', channel_name: '华东线下', recovered_wan: 86, target_wan: 120 },
      { year_month: '2026-06', staff_id: 2005, staff_name: '南唐代理', channel_key: 'agent', channel_name: '代理', recovered_wan: 92, target_wan: 110 },
    ],
    monthlyTargets: [
      { year_month: '2026-01', target_wan: 315.7, opening_target: 24, order_target: 60 },
      { year_month: '2026-02', target_wan: 338.8, opening_target: 27, order_target: 66 },
      { year_month: '2026-03', target_wan: 369.6, opening_target: 29, order_target: 72 },
      { year_month: '2026-04', target_wan: 392.7, opening_target: 30, order_target: 76 },
      { year_month: '2026-05', target_wan: 361.9, opening_target: 28, order_target: 69 },
      { year_month: '2026-06', target_wan: 415.8, opening_target: 31, order_target: 80 },
      { year_month: '2026-07', target_wan: 431.2, opening_target: 33, order_target: 82 },
      { year_month: '2026-08', target_wan: 400.4, opening_target: 31, order_target: 77 },
      { year_month: '2026-09', target_wan: 423.5, opening_target: 32, order_target: 82 },
      { year_month: '2026-10', target_wan: 454.3, opening_target: 35, order_target: 87 },
      { year_month: '2026-11', target_wan: 469.7, opening_target: 35, order_target: 90 },
      { year_month: '2026-12', target_wan: 500.5, opening_target: 39, order_target: 97 },
    ],
    channelTargets: [
      { channel_key: 'online', target_wan: 156.6 },
      { channel_key: 'south', target_wan: 105.84 },
      { channel_key: 'east', target_wan: 97.2 },
      { channel_key: 'agent', target_wan: 56.16 },
    ],
    yearChannelTargets: [
      { channel_key: 'online', target_wan: 1835.7 },
      { channel_key: 'south', target_wan: 1240.68 },
      { channel_key: 'east', target_wan: 1139.4 },
      { channel_key: 'agent', target_wan: 658.32 },
    ],
    channelCosts: [
      { channel_key: 'online', operations_wan: 31.11, labor_wan: 40 },
      { channel_key: 'south', operations_wan: 19.31, labor_wan: 20 },
      { channel_key: 'east', operations_wan: 17.7, labor_wan: 12 },
      { channel_key: 'agent', operations_wan: 9.12, labor_wan: 10 },
    ],
    laborCosts: [
      { cost_type: 'sales', amount_wan: 54.41 },
      { cost_type: 'marketing', amount_wan: 27.21 },
    ],
    channelCostTrend: [
      { year_month: '2026-05', channel_key: 'online', operations_wan: 35, labor_wan: 45 },
      { year_month: '2026-05', channel_key: 'south', operations_wan: 20, labor_wan: 27 },
      { year_month: '2026-06', channel_key: 'online', operations_wan: 31.11, labor_wan: 40 },
      { year_month: '2026-06', channel_key: 'south', operations_wan: 19.31, labor_wan: 20 },
      { year_month: '2026-06', channel_key: 'east', operations_wan: 17.7, labor_wan: 12 },
      { year_month: '2026-06', channel_key: 'agent', operations_wan: 9.12, labor_wan: 10 },
    ],
    laborCostTrend: [
      { year_month: '2026-05', cost_type: 'sales', amount_wan: 50 },
      { year_month: '2026-05', cost_type: 'marketing', amount_wan: 22 },
      { year_month: '2026-06', cost_type: 'sales', amount_wan: 54.41 },
      { year_month: '2026-06', cost_type: 'marketing', amount_wan: 27.21 },
    ],
    versionSales: [
      { version_key: 'qihang', version_name: '启航版', standard_price_yuan: 16800, units: 36, recovered_wan: 98, mom_rate: 8.2, channel_key: 'online' },
      { version_key: 'zhuoyue', version_name: '卓越版', standard_price_yuan: 39800, units: 27, recovered_wan: 136, mom_rate: 12.4, channel_key: 'south' },
    ],
    renewalRows: [
      { channel_key: 'online', channel_name: '线上', version_key: 'qihang', due_count: 20, renewed_count: 18, renewal_wan: 88, prev_due_count: 18, prev_renewed_count: 15 },
    ],
    openingRows: [
      { metric: 'monthOpenings', value: 325, previous: 200 },
      { metric: 'yesterdayOpenings', value: 12, previous: 10 },
    ],
  });

  assert.equal(snapshot.source, 'mysql');
  assert.deepEqual(snapshot.meta, {
    businessMonth: '2026-06',
    businessAsOfDate: '2026-06-30',
    latestAvailableMonth: '2026-06',
    previousAvailableMonth: '2026-05',
    isHistorical: false,
    monthLabel: '2026年6月',
    annualTarget: 4874,
  });
  assert.equal(snapshot.kpi.monthRecovered, 520);
  assert.equal(snapshot.kpi.monthTarget, 416);
  assert.equal(snapshot.kpi.yearRecovered, 520);
  assert.equal(snapshot.kpi.yearTarget, 4874);
  assert.equal(snapshot.kpi.monthRefund, 0);
  assert.equal(snapshot.kpi.yearRefund, 0);
  assert.equal(snapshot.kpi.totalCost, 186);
  assert.equal(snapshot.kpi.adCost, 77);
  assert.equal(snapshot.kpi.operationsCost, 77);
  assert.equal(snapshot.kpi.laborCost, 109);
  // ROI 已完全移除：接口不再返回 roi、channelRoi 或 kpiDerived.roi。
  assert.equal(snapshot.kpiDerived.roi, undefined);
  assert.equal(snapshot.kpiDerived.channelRoi, undefined);
  assert.equal(snapshot.channelRoi, undefined);
  assert.ok(snapshot.channelExpenseRatio.every((row) => row.roi === undefined));
  // 费比分母统一为不含税回款：186 ÷ (520 ÷ 1.06) = 37.9%，线上 71 ÷ (244 ÷ 1.06) = 30.8%。
  assert.equal(snapshot.kpiDerived.costRatio, 37.9);
  assert.equal(snapshot.channelExpenseRatio.find((row) => row.key === 'online').costRatio, 30.8);
  assert.equal(snapshot.kpiDerived.monthCompletion, 125);
  assert.equal(snapshot.kpiDerived.yearCompletion, 10.7);
  assert.equal(snapshot.operatingOverviewMetrics.remainingMonthlyRequired, 726);
  assert.deepEqual(
    snapshot.channels.map((channel) => [channel.key, channel.recovered, channel.target, channel.yearTarget, channel.warn]),
    [['online', 244, 157, 1836, false], ['south', 98, 106, 1241, false], ['east', 86, 97, 1139, false], ['agent', 92, 56, 658, false]]
  );
  assert.equal(snapshot.monthlyTrend.at(-1).recovered, 520);
  // 告警改按费比判定：>53% 标红，>0 且 <=35.3% 标优，结果与原 roi<2 / roi>=3 一致。
  assert.deepEqual(
    snapshot.channelExpenseRatio.map((row) => [row.key, row.costRatio, row.warn, row.strong]),
    [['online', 30.8, false, true], ['south', 42.2, false, false], ['east', 37, false, false], ['agent', 21.9, false, true]]
  );
  assert.deepEqual(snapshot.costTrend.map((row) => [row.yearMonth, row.adCost, row.laborCost, row.totalCost]), [
    ['2026-05', 55, 72, 127],
    ['2026-06', 77, 109, 186],
  ]);
  assert.deepEqual(snapshot.costTrend.map((row) => row.operationsCost), [55, 77]);
  assert.deepEqual(snapshot.costTrend.at(-1).channels, { online: 71, south: 39, east: 30, agent: 19 });
  assert.deepEqual(snapshot.renewalRows[0].periods.day, { due: 0, renewed: 0, revenue: 0, prevDue: 0, prevRenewed: 0 });
  assert.deepEqual(snapshot.renewalRows[0].periods.month, { due: 20, renewed: 18, revenue: 88, prevDue: 18, prevRenewed: 15 });
  assert.deepEqual(snapshot.renewalRows[0].periods.year, { due: 0, renewed: 0, revenue: 0, prevDue: 0, prevRenewed: 0 });
  assert.equal(snapshot.salesMemberRows.find((row) => row.key === 'staff-2004').group, 'east');
  assert.deepEqual(snapshot.openingAccountMetrics[1], {
    key: 'yesterday-openings',
    title: '昨日开户数',
    metric: 'yesterdayOpenings',
    value: 12,
    unit: '户',
    delta: 20,
    compareLabel: '较前日',
    keywords: ['开户', '昨日开户数'],
  });
});

test('normalizes imported paid version keys for main page version rows and drilldown', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    versionSales: [
      { version_key: 'may-ddb573c119c6', version_name: '启航版', standard_price_yuan: 16800, units: 44, recovered_wan: 73.92, channel_key: 'online' },
      { version_key: 'june-fff32c676cd4', version_name: '启航版+算力充值', standard_price_yuan: 26800, units: 1, recovered_wan: 2.68, channel_key: 'online' },
      { version_key: 'may-83f1ad46ffe2', version_name: '创世版', standard_price_yuan: 119800, units: 1, recovered_wan: 11.98, channel_key: 'east' },
    ],
    versionDetailRows: [
      { date: '2026-06-10', yearMonth: '2026-06', year: '2026', channelKey: 'online', versionKey: 'may-ddb573c119c6', versionName: '启航版', price: 16800, units: 2, recovered: 3.36 },
      { date: '2026-06-10', yearMonth: '2026-06', year: '2026', channelKey: 'online', versionKey: 'june-fff32c676cd4', versionName: '启航版+算力充值', price: 26800, units: 1, recovered: 2.68 },
      { date: '2026-06-11', yearMonth: '2026-06', year: '2026', channelKey: 'east', versionKey: 'may-83f1ad46ffe2', versionName: '创世版', price: 119800, units: 1, recovered: 11.98 },
    ],
  });

  assert.deepEqual(
    snapshot.versions.map((row) => [row.key, row.name, row.channelKey, row.price, row.units, row.recovered]),
    [
      ['qihang', '启航版', 'online', 16800, 45, 77],
      ['custom', '定制版', 'east', 188000, 1, 12],
    ],
  );
  assert.deepEqual(
    snapshot.detailRows.versions.map((row) => [row.date, row.channelKey, row.versionKey, row.versionName, row.units, row.recovered]),
    [
      ['2026-06-10', 'online', 'qihang', '启航版', 3, 6.04],
      ['2026-06-11', 'east', 'custom', '定制版', 1, 11.98],
    ],
  );
});

test('computes order-backed version MoM after normalizing main versions', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    versionSales: [
      { comparison_period: 'current', version_key: 'july-qihang', version_name: '启航版', channel_key: 'online', units: 6, recovered_wan: 60 },
      { comparison_period: 'previous', version_key: 'june-qihang', version_name: '启航版+算力充值', channel_key: 'online', units: 4, recovered_wan: 40 },
      { comparison_period: 'current', version_key: 'july-custom', version_name: '创世版', channel_key: 'east', units: 1, recovered_wan: 20 },
      { comparison_period: 'previous', version_key: 'june-custom', version_name: '定制版', channel_key: 'east', units: 2, recovered_wan: 40 },
      { comparison_period: 'current', version_key: 'july-zhuoyue', version_name: '卓越版', channel_key: 'south', units: 1, recovered_wan: 15 },
    ],
  });

  assert.deepEqual(
    snapshot.versions.map((row) => [row.key, row.units, row.recovered, row.previousRecovered, row.mom]),
    [
      ['qihang', 6, 60, 40, 50],
      ['custom', 1, 20, 40, -50],
      ['zhuoyue', 1, 15, 0, null],
    ],
  );
});

test('keeps legacy fact_version_sales_daily mom_rate behavior', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    versionSales: [
      { version_key: 'qihang', version_name: '启航版', channel_key: 'online', units: 2, recovered_wan: 20, mom_rate: 8.2 },
    ],
  });
  assert.equal(snapshot.versions[0].mom, 8.2);
  assert.equal(Object.hasOwn(snapshot.versions[0], 'previousRecovered'), false);
});

test('falls back to legacy sales plus marketing labor until every enabled channel labor is configured', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    channels: [
      { channel_key: 'online', channel_name: '线上' },
      { channel_key: 'east', channel_name: '华东线下' },
    ],
    channelCosts: [
      { channel_key: 'online', operations_wan: 30, labor_wan: 20 },
      { channel_key: 'east', operations_wan: 18, labor_wan: null },
    ],
    laborCosts: [
      { cost_type: 'sales', amount_wan: 54 },
      { cost_type: 'marketing', amount_wan: 27 },
    ],
  });

  assert.equal(snapshot.kpi.operationsCost, 48);
  assert.equal(snapshot.kpi.laborCost, 81);
  assert.equal(snapshot.kpi.totalCost, 129);
  assert.equal(snapshot.costTrend[0].laborCost, 81);
});

test('includes delivery labor in company cost after channel sales labor becomes authoritative', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    channels: [
      { channel_key: 'online', channel_name: '线上' },
      { channel_key: 'east', channel_name: '华东线下' },
    ],
    channelCosts: [
      { channel_key: 'online', operations_wan: 30, labor_wan: 20 },
      { channel_key: 'east', operations_wan: 18, labor_wan: 10 },
    ],
    laborCosts: [
      { cost_type: 'sales', amount_wan: 99 },
      { cost_type: 'marketing', amount_wan: 7 },
      { cost_type: 'delivery', amount_wan: 5 },
    ],
  });

  assert.equal(snapshot.kpi.operationsCost, 48);
  assert.equal(snapshot.kpi.laborCost, 42);
  assert.equal(snapshot.kpi.totalCost, 90);
  assert.equal(snapshot.costTrend[0].laborCost, 42);
});

test('chinaTodayYMD 在任意进程时区下都返回北京时间当地的今天', () => {
  // 容器默认跑 UTC，但业务在中国（UTC+8）。构造一个「北京时间月初凌晨」的时间戳：
  // 2026-09-01 00:30 北京时间 == 2026-08-31 16:30 UTC。直接 new Date() 在 UTC 进程里会算成 8 月 31，
  // chinaTodayYMD 必须仍给出 2026-09-01。
  const beijingMidnightEarlySep = Date.UTC(2026, 8, 1, 0, 30) - 8 * 3600 * 1000; // == 2026-08-31T16:30:00Z
  const realNow = Date.now;
  globalThis.Date.now = () => beijingMidnightEarlySep;
  try {
    const today = chinaTodayYMD();
    assert.equal(today.yearMonth, '2026-09');
    assert.equal(today.day, 1);
  } finally {
    globalThis.Date.now = realNow;
  }
});

test('chinaReportingDates 固定返回北京时间 D-1 与 D-2', () => {
  const beijingJuly17Morning = Date.UTC(2026, 6, 17, 9, 0) - 8 * 3600 * 1000;
  assert.deepEqual(chinaReportingDates(beijingJuly17Morning), {
    today: '2026-07-17',
    todayYearMonth: '2026-07',
    reportingDate: '2026-07-16',
    previousDate: '2026-07-15',
  });

  const beijingMonthStart = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;
  assert.deepEqual(chinaReportingDates(beijingMonthStart), {
    today: '2026-08-01',
    todayYearMonth: '2026-08',
    reportingDate: '2026-07-31',
    previousDate: '2026-07-30',
  });
});

test('parseDashboardMonthRequest accepts one strict completed reporting month only', () => {
  const beijingAugustFirst = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;

  assert.equal(parseDashboardMonthRequest('/api/dashboard-data', beijingAugustFirst), null);
  assert.equal(parseDashboardMonthRequest('/api/dashboard-data?month=2026-07', beijingAugustFirst), '2026-07');

  for (const requestUrl of [
    '/api/dashboard-data?month=',
    '/api/dashboard-data?month=2026-7',
    '/api/dashboard-data?month=2026-13',
    '/api/dashboard-data?month=2026-08',
    '/api/dashboard-data?month=2026-06&month=2026-07',
  ]) {
    assert.throws(
      () => parseDashboardMonthRequest(requestUrl, beijingAugustFirst),
      (error) => error.statusCode === 400,
      requestUrl,
    );
  }
});

test('dashboard handler returns HTTP 400 for an invalid month before opening the database', async () => {
  let statusCode;
  let body;
  const res = {
    headersSent: false,
    writeHead(code) {
      statusCode = code;
      this.headersSent = true;
    },
    end(value) {
      body = value;
    },
  };

  await handleDashboardDataRequest({ url: '/api/dashboard-data?month=' }, res);

  assert.equal(statusCode, 400);
  assert.match(JSON.parse(body).error, /YYYY-MM/);
});

test('dashboard fact windows exclude Beijing D0 while keeping historical periods complete', () => {
  const beijingJuly17Morning = Date.UTC(2026, 6, 17, 9, 0) - 8 * 3600 * 1000;

  assert.deepEqual(dashboardFactWindow('2026-07', beijingJuly17Morning), {
    today: '2026-07-17',
    todayYearMonth: '2026-07',
    reportingDate: '2026-07-16',
    previousDate: '2026-07-15',
    reportingMonth: '2026-07',
    monthStart: '2026-07-01',
    monthEndExclusive: '2026-07-17',
    yearStart: '2026-01-01',
    yearEndExclusive: '2026-07-17',
    previousMonthStart: '2026-06-01',
    previousMonthEndExclusive: '2026-07-01',
    previousYearStart: '2025-01-01',
    previousYearEndExclusive: '2025-07-17',
  });

  const historicalMonthInCurrentYear = dashboardFactWindow('2026-06', beijingJuly17Morning);
  assert.equal(historicalMonthInCurrentYear.monthEndExclusive, '2026-07-01');
  assert.equal(historicalMonthInCurrentYear.yearEndExclusive, '2026-07-01');
  assert.equal(historicalMonthInCurrentYear.reportingDate, '2026-06-30');
  assert.equal(historicalMonthInCurrentYear.previousDate, '2026-06-29');
  assert.equal(historicalMonthInCurrentYear.reportingMonth, '2026-06');
  assert.equal(historicalMonthInCurrentYear.previousYearEndExclusive, '2025-07-01');

  const historicalYear = dashboardFactWindow('2025-12', beijingJuly17Morning);
  assert.equal(historicalYear.monthEndExclusive, '2026-01-01');
  assert.equal(historicalYear.yearEndExclusive, '2026-01-01');
});

test('local opening fallback uses the D-1 reporting month and has no month-start gap', () => {
  const beijingAugustFirst = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;
  assert.deepEqual(chinaOpeningReportingWindow(beijingAugustFirst), {
    currentMonthStart: '2026-07-01',
    currentMonthEndExclusive: '2026-08-01',
    previousMonthStart: '2026-06-01',
    previousMonthEndExclusive: '2026-07-01',
    reportingDate: '2026-07-31',
    previousDate: '2026-07-30',
  });
  assert.deepEqual(chinaOpeningReportingWindow(beijingAugustFirst, '2026-06'), {
    currentMonthStart: '2026-06-01',
    currentMonthEndExclusive: '2026-07-01',
    previousMonthStart: '2026-05-01',
    previousMonthEndExclusive: '2026-06-01',
    reportingDate: '2026-06-30',
    previousDate: '2026-06-29',
  });
});

test('current-month operating pace counts only completed D-1 days', () => {
  const beijingJuly17Morning = Date.UTC(2026, 6, 17, 9, 0) - 8 * 3600 * 1000;
  const realNow = Date.now;
  globalThis.Date.now = () => beijingJuly17Morning;
  try {
    const snapshot = mapDashboardRowsToSnapshot({ latestMonth: '2026-07' });
    assert.equal(snapshot.operatingOverviewMetrics.monthTimeProgress, 53.3);
  } finally {
    globalThis.Date.now = realNow;
  }
});

test('historical June snapshot caps every business window at June month-end while compute stays on true D-1', async () => {
  const beijingAugustFirst = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;
  const calls = [];
  const computeCandidates = [
    { stat_date: '2026-07-31', usage_points: 10000, added_points: 0, capacity_points: 20000, target_points: 25000 },
    { stat_date: '2026-08-01', usage_points: 90000, added_points: 0, capacity_points: 90000, target_points: 90000 },
    { stat_date: '2026-08-02', usage_points: 80000, added_points: 0, capacity_points: 80000, target_points: 80000 },
  ];
  const connection = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('SELECT MAX(actual_month) AS latestMonth')) return [[{ latestMonth: '2026-07' }]];
      if (sql.includes('information_schema.tables')) return [[]];
      if (sql.includes('SELECT stat_date, usage_points, added_points, capacity_points, target_points')) {
        return [computeCandidates.filter((row) => row.stat_date < params[0])];
      }
      return [[]];
    },
  };

  const snapshot = await buildDashboardSnapshot(connection, {
    requestedMonth: '2026-06',
    now: beijingAugustFirst,
  });

  assert.deepEqual(
    calls.filter(({ sql, params }) => (sql.match(/\?/g) ?? []).length !== params.length),
    [],
    'every generated SQL statement must bind every selected-month boundary placeholder',
  );
  assert.deepEqual(snapshot.meta, {
    businessMonth: '2026-06',
    businessAsOfDate: '2026-06-30',
    latestAvailableMonth: '2026-07',
    previousAvailableMonth: '2026-06',
    isHistorical: true,
    monthLabel: '2026年6月',
    annualTarget: 0,
  });
  assert.deepEqual(snapshot.computeUsageTrend.map((row) => row.range), ['2026-07-31']);

  const yearlyRevenue = calls.find(({ sql }) => sql.includes("SELECT to_char(r.stat_date, 'YYYY')"));
  assert.deepEqual(yearlyRevenue?.params, ['2026-07-01']);

  const delivery = calls.find(({ sql }) => sql.includes('FROM fact_delivery_order d'));
  assert.deepEqual(delivery?.params, ['2026-06-01', '2026-07-01']);

  const renewal = calls.find(({ sql }) => sql.includes("SELECT 'month' AS period_kind"));
  assert.deepEqual(renewal?.params, [
    '2026-06-01', '2026-07-01',
    '2026-05-01', '2026-06-01',
    '2026-01-01', '2026-07-01',
    '2025-01-01', '2025-07-01',
    '2026-06-30', '2026-06-29',
  ]);

  const opening = calls.find(({ sql }) => sql.includes("SELECT 'monthOpenings' AS metric"));
  assert.deepEqual(opening?.params, [
    '2026-05-01', '2026-06-01',
    '2026-06-01', '2026-07-01',
    '2026-06-29', '2026-06-30',
  ]);

  const computeLatestQueries = calls.filter(({ sql }) => sql.includes('fact_compute') && sql.includes('MAX(stat_date)'));
  assert.ok(computeLatestQueries.length >= 2);
  assert.ok(computeLatestQueries.every(({ sql, params }) => (
    (sql.includes('stat_date < ?') || sql.includes('stat_date < (SELECT today FROM reporting_boundary)'))
    && params.includes('2026-08-01')
  )));
});

test('an explicit empty business month never falls back, while an omitted month uses the DB latest month', async () => {
  const beijingAugustFirst = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;
  const connection = {
    async execute(sql) {
      if (sql.includes('SELECT MAX(actual_month) AS latestMonth')) return [[{ latestMonth: '2026-07' }]];
      if (sql.includes('information_schema.tables')) return [[]];
      return [[]];
    },
  };

  const emptyMay = await buildDashboardSnapshot(connection, {
    requestedMonth: '2026-05',
    now: beijingAugustFirst,
  });
  assert.equal(emptyMay.meta.businessMonth, '2026-05');
  assert.equal(emptyMay.meta.latestAvailableMonth, '2026-07');
  assert.equal(emptyMay.meta.previousAvailableMonth, '2026-06');
  assert.equal(emptyMay.meta.isHistorical, true);
  assert.equal(emptyMay.kpi.monthRecovered, 0);

  const latest = await buildDashboardSnapshot(connection, { now: beijingAugustFirst });
  assert.equal(latest.meta.businessMonth, '2026-07');
  assert.equal(latest.meta.businessAsOfDate, '2026-07-31');
  assert.equal(latest.meta.isHistorical, false);
});

test('order and authoritative monthly branches bind the same selected-month caps', async () => {
  const beijingAugustFirst = Date.UTC(2026, 7, 1, 0, 30) - 8 * 3600 * 1000;
  const calls = [];
  const connection = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('SELECT MAX(actual_month) AS latestMonth')) return [[{ latestMonth: '2026-07' }]];
      if (sql.includes('information_schema.tables')) return [[{ exists: 1 }]];
      if (sql.startsWith('SELECT 1 FROM fact_revenue_order')) return [[{ exists: 1 }]];
      if (sql.startsWith('SELECT 1 FROM v_revenue_company_monthly_allocated')) return [[{ exists: 1 }]];
      return [[]];
    },
  };

  await buildDashboardSnapshot(connection, { requestedMonth: '2026-07', now: beijingAugustFirst });

  assert.deepEqual(
    calls.filter(({ sql, params }) => (sql.match(/\?/g) ?? []).length !== params.length),
    [],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.startsWith('SELECT 1 FROM fact_revenue_order'))?.params,
    ['2026-01-01', '2026-08-01'],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.startsWith('SELECT 1 FROM v_revenue_company_monthly_allocated'))?.params,
    ['2026', '2026-07'],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.includes('FROM fact_revenue_order o') && sql.includes('COALESCE(v.version_name'))?.params,
    ['2026-07-01', '2026-08-01', '2026-06-01', '2026-08-01'],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.includes('source_orders'))?.params,
    ['2026-07-01', '2026-08-01'],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.includes('FROM v_revenue_company_monthly_allocated m'))?.params,
    ['2026', '2026-07'],
  );
});

test('prefers daily revenue facts over sales member monthly rows for recovered metrics', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3002, channel_key: 'south', channel_name: '华南线下' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-06', staff_id: 2001, staff_name: '王丽英', channel_key: 'online', channel_name: '线上', recovered_wan: 300, target_wan: 240 },
      { year_month: '2026-06', staff_id: 2002, staff_name: '李思雨', channel_key: 'south', channel_name: '华南线下', recovered_wan: 220, target_wan: 110 },
    ],
    revenueDaily: [
      { year_month: '2026-01', channel_key: 'online', recovered_wan: 100 },
      { year_month: '2026-05', channel_key: 'online', recovered_wan: 120 },
      { year_month: '2026-06', channel_key: 'online', recovered_wan: 170.95 },
      { year_month: '2026-06', channel_key: 'south', recovered_wan: 118.75 },
    ],
    monthlyTargets: [
      { year_month: '2026-01', target_wan: 315.7 },
      { year_month: '2026-02', target_wan: 338.8 },
      { year_month: '2026-03', target_wan: 369.6 },
      { year_month: '2026-04', target_wan: 392.7 },
      { year_month: '2026-05', target_wan: 361.9 },
      { year_month: '2026-06', target_wan: 415.8 },
    ],
    channelTargets: [
      { channel_key: 'online', target_wan: 156.6 },
      { channel_key: 'south', target_wan: 105.84 },
    ],
    yearChannelTargets: [
      { channel_key: 'online', target_wan: 1835.7 },
      { channel_key: 'south', target_wan: 1240.68 },
    ],
    refundRows: [
      { year_month: '2026-06', channel_key: 'online', refund_wan: 20 },
      { year_month: '2026-06', channel_key: 'south', refund_wan: 5 },
    ],
  });

  assert.equal(snapshot.kpi.monthRecovered, 265);
  assert.equal(snapshot.kpi.monthTarget, 416);
  assert.equal(snapshot.kpi.lastMonthRecovered, 120);
  assert.equal(snapshot.kpi.yearRecovered, 485);
  assert.equal(snapshot.kpi.monthRefund, 25);
  assert.equal(snapshot.kpi.yearRefund, 25);
  assert.deepEqual(
    snapshot.channels.map((channel) => [channel.key, channel.recovered, channel.target, channel.yearTarget]),
    [['online', 151, 157, 1836], ['south', 114, 106, 1241]]
  );
  assert.deepEqual(
    snapshot.monthlyTrend.map((row) => [row.month, row.target, row.recovered]),
    [['1月', 316, 100], ['2月', 339, 0], ['3月', 370, 0], ['4月', 393, 0], ['5月', 362, 120], ['6月', 416, 265]]
  );
});

test('deducts monthly channel refunds when falling back to sales member recovered rows', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    previousMonth: '2026-05',
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3002, channel_key: 'south', channel_name: '华南线下' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-05', staff_id: 2001, staff_name: '王丽英', channel_key: 'online', channel_name: '线上', recovered_wan: 120, target_wan: 150 },
      { year_month: '2026-06', staff_id: 2001, staff_name: '王丽英', channel_key: 'online', channel_name: '线上', recovered_wan: 200, target_wan: 160 },
      { year_month: '2026-06', staff_id: 2002, staff_name: '李思雨', channel_key: 'south', channel_name: '华南线下', recovered_wan: 100, target_wan: 120 },
    ],
    revenueDaily: [],
    previousMonthSales: [
      { year_month: '2026-05', channel_key: 'online', recovered_wan: 120 },
    ],
    monthlyTargets: [
      { year_month: '2026-05', target_wan: 150 },
      { year_month: '2026-06', target_wan: 280 },
    ],
    channelTargets: [
      { channel_key: 'online', target_wan: 160 },
      { channel_key: 'south', target_wan: 120 },
    ],
    yearChannelTargets: [
      { channel_key: 'online', target_wan: 310 },
      { channel_key: 'south', target_wan: 120 },
    ],
    refundRows: [
      { year_month: '2026-05', channel_key: 'online', refund_wan: 10 },
      { year_month: '2026-06', channel_key: 'online', refund_wan: 20 },
      { year_month: '2026-06', channel_key: 'south', refund_wan: 5 },
    ],
  });

  assert.equal(snapshot.kpi.monthRecovered, 275);
  assert.equal(snapshot.kpi.lastMonthRecovered, 110);
  assert.equal(snapshot.kpi.yearRecovered, 385);
  assert.equal(snapshot.kpi.monthRefund, 25);
  assert.equal(snapshot.kpi.yearRefund, 35);
  assert.deepEqual(
    snapshot.channels.map((channel) => [channel.key, channel.recovered, channel.yearRecovered]),
    [['online', 180, 290], ['south', 95, 95]]
  );
  assert.deepEqual(
    snapshot.monthlyTrend.map((row) => [row.month, row.recovered]),
    [['5月', 110], ['6月', 275]]
  );
});

test('keeps gross minus refund exactly conserved even when refund exceeds or has no gross revenue', () => {
  const rows = applyRefundsToRecoveredRows([
    { year_month: '2026-01', channel_key: 'online', recovered_wan: 1 },
    { year_month: '2026-01', channel_key: 'online', recovered_wan: 1 },
    { year_month: '2026-01', channel_key: 'online', recovered_wan: 1 },
    { year_month: '2026-02', channel_key: 'online', recovered_wan: 80 },
    { year_month: '2026-03', channel_key: null, recovered_wan: 1 },
  ], [
    { year_month: '2026-01', channel_key: 'online', refund_wan: 0.01 },
    { year_month: '2026-02', channel_key: 'online', refund_wan: 100 },
    { year_month: '2026-02', channel_key: 'south', refund_wan: 5 },
    { year_month: '2026-03', channel_key: null, refund_wan: 2 },
  ]);

  const januaryNet = rows.filter((row) => row.year_month === '2026-01').reduce((sum, row) => sum + row.recovered_wan, 0);
  assert.equal(januaryNet, 2.99);
  assert.equal(rows.find((row) => row.year_month === '2026-02' && row.channel_key === 'online')?.recovered_wan, -20);
  assert.deepEqual(
    rows.find((row) => row.year_month === '2026-02' && row.channel_key === 'south'),
    {
      year_month: '2026-02',
      channel_key: 'south',
      gross_recovered_wan: 0,
      refund_wan: 5,
      recovered_wan: -5,
    },
  );
  assert.equal(rows.find((row) => row.year_month === '2026-03')?.recovered_wan, -1);
  assert.equal(Number(rows.reduce((sum, row) => sum + row.recovered_wan, 0).toFixed(2)), -23.01);
});

test('does not expose maintained departments or unified aggregates as people', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-07', staff_id: 8101, staff_name: '人员辅助聚合', channel_key: 'online', recovered_wan: 99, target_wan: 0 },
    ],
    revenueDaily: [
      { year_month: '2026-06', channel_key: 'online', recovered_wan: 12 },
      { year_month: '2026-07', channel_key: 'online', recovered_wan: 0 },
    ],
    monthlyTargets: [
      { year_month: '2026-07', target_wan: 100 },
      { year_month: '2026-12', target_wan: 80 },
    ],
    channelTargets: [
      { channel_key: 'online', target_wan: 100 },
    ],
    yearChannelTargets: [
      { channel_key: 'online', target_wan: 180 },
    ],
    memberTargets: [
      { year_month: '2026-07', department_id: 1010, department_name: '照样组', channel_key: 'online', target_wan: 100 },
      { year_month: '2026-12', department_id: 1010, department_name: '照样组', channel_key: 'online', target_wan: 80 },
    ],
    memberRecovered: [
      { year_month: '2026-06', department_id: 1010, department_name: '照样组', channel_key: 'online', recovered_wan: 12 },
    ],
  });

  assert.deepEqual(snapshot.salesMemberRows, []);
});

test('keeps person-level revenue tracking when sales monthly rows contain real staff revenue', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-04',
    useRevenueOrders: true,
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3002, channel_key: 'south', channel_name: '华南线下' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-01', staff_id: 8101, staff_name: '黄李莉', channel_key: 'online', channel_name: '线上', recovered_wan: 18.5, target_wan: 0 },
      { year_month: '2026-04', staff_id: 8101, staff_name: '黄李莉', channel_key: 'online', channel_name: '线上', recovered_wan: 32.5, target_wan: 40 },
      { year_month: '2026-04', staff_id: 8102, staff_name: '张栩鸿', channel_key: 'south', channel_name: '华南线下', recovered_wan: 12.8, target_wan: 30 },
    ],
    revenueDaily: [
      { year_month: '2026-01', channel_key: 'online', recovered_wan: 18.5 },
      { year_month: '2026-04', channel_key: 'online', recovered_wan: 32.5 },
      { year_month: '2026-04', channel_key: 'south', recovered_wan: 12.8 },
    ],
    monthlyTargets: [
      { year_month: '2026-01', target_wan: 18.5 },
      { year_month: '2026-04', target_wan: 70 },
    ],
    channelTargets: [
      { channel_key: 'online', target_wan: 40 },
      { channel_key: 'south', target_wan: 30 },
    ],
    yearChannelTargets: [
      { channel_key: 'online', target_wan: 40 },
      { channel_key: 'south', target_wan: 30 },
    ],
    channelSourceBreakdown: [
      { sourceKey: '7101', sourceName: '小红书', channelKey: 'online', recovered: 19.8, dealCount: 6, customerCount: 5, periodStart: '2026-01-03', periodEnd: '2026-04-08' },
    ],
    revenueDetailRows: [
      {
        date: '2026-04-08',
        yearMonth: '2026-04',
        year: '2026',
        channelKey: 'online',
        value: 3.98,
        salesAmount: 4.28,
        salesName: '黄李莉',
        customerName: '杭州某客户',
        groupName: '企微A群',
        systemOwnerName: '李骥川',
        versionName: '卓越版',
        orderNo: 'SO-20260408-001',
        price: 3.98,
        refund: 0.3,
        channelName: '线上',
        remark: '客户潜力高',
        otherNote: '赠送插件',
        sourceSheet: '4月',
        sourceRowNo: 8,
      },
    ],
    refundRows: [{ year_month: '2026-04', channel_key: 'online', refund_wan: 0.3 }],
  });

  const huang = snapshot.salesMemberRows.find((row) => row.key === 'staff-8101');
  assert.ok(huang);
  assert.equal(huang.name, '黄李莉');
  assert.equal(huang.group, 'online');
  assert.equal(Object.hasOwn(huang, 'monthTarget'), false);
  assert.equal(huang.monthRecovered, 32);
  assert.equal(huang.yearRecovered, 51);
  assert.equal(snapshot.detailRows.revenueOrders[0].customerName, '杭州某客户');
  assert.equal(snapshot.detailRows.revenueOrders[0].versionName, '卓越版');
  assert.equal(snapshot.kpi.monthRecovered, 45);
  assert.equal(snapshot.detailRows.revenueOrders[0].otherNote, '赠送插件');
  assert.equal(snapshot.channelSourceBreakdown[0].sourceName, '小红书');
  assert.equal(snapshot.channelSourceBreakdown[0].dealCount, 6);
});

test('uses authoritative monthly company facts without double-counting order rows or refunds', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    useRevenueOrders: true,
    useRevenueMonthly: true,
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3004, channel_key: 'agent', channel_name: '代理' },
    ],
    salesMemberMonthly: [
      { year_month: '2026-04', staff_id: 8101, staff_name: '黄李莉', channel_key: 'online', recovered_wan: 109.88, target_wan: 0 },
    ],
    revenueDaily: [
      { year_month: '2026-05', channel_key: 'online', recovered_wan: 189.61 },
      { year_month: '2026-05', channel_key: 'agent', recovered_wan: 106.8 },
      { year_month: '2026-06', channel_key: 'online', recovered_wan: 127.9 },
      { year_month: '2026-06', channel_key: 'agent', recovered_wan: 101.25 },
    ],
    monthlyRevenueTotals: [
      { year_month: '2026-04', recovered_wan: 226.37 },
      { year_month: '2026-05', recovered_wan: 436.77 },
      { year_month: '2026-06', recovered_wan: 303.64 },
    ],
    revenueStructureRows: [
      { year_month: '2026-05', structure_key: 'special', structure_name: '特殊渠道', recovered_wan: 100 },
    ],
    monthlyTargets: [
      { year_month: '2026-05', target_wan: 300 },
      { year_month: '2026-06', target_wan: 500 },
    ],
    refundRows: [
      { year_month: '2026-05', channel_key: 'online', refund_wan: 3.98 },
      { year_month: '2026-06', channel_key: 'online', refund_wan: 8.66 },
    ],
  });

  assert.equal(snapshot.kpi.monthRecovered, 295);
  assert.equal(snapshot.kpi.yearRecovered, 954);
  assert.equal(snapshot.kpi.monthRefund, 9);
  assert.equal(snapshot.kpi.yearRefund, 13);
  assert.equal(snapshot.kpi.yearTarget, 800);
  assert.equal(snapshot.meta.annualTarget, 800);
  assert.equal(snapshot.channels.find((row) => row.key === 'online').recovered, 119);
  assert.equal(snapshot.channels.find((row) => row.key === 'agent').recovered, 101);
  assert.equal(snapshot.salesMemberRows.find((row) => row.key === 'staff-8101')?.yearRecovered, 110);
  assert.deepEqual(snapshot.revenueStructure.month, []);
  assert.deepEqual(snapshot.revenueStructure.year, [{ key: 'special', name: '特殊渠道', recovered: 100 }]);
  assert.deepEqual(snapshot.monthlyTrend.map((row) => [row.month, row.recovered]), [
    ['4月', 226],
    ['5月', 433],
    ['6月', 295],
  ]);
});

// 玺承并入特殊渠道展示口径：年度只有一条结构行，名称固定为「特殊渠道」而不是玺承。
test('merges every structure row into the special channel bucket', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    useRevenueMonthly: true,
    channels: [{ channel_id: 3001, channel_key: 'online', channel_name: '线上' }],
    monthlyRevenueTotals: [{ year_month: '2026-06', recovered_wan: 295 }],
    revenueStructureRows: [
      { year_month: '2026-01', structure_key: 'special', structure_name: '特殊渠道', recovered_wan: 223.96 },
      { year_month: '2026-05', structure_key: 'special', structure_name: '特殊渠道', recovered_wan: 100 },
    ],
  });

  assert.deepEqual(snapshot.revenueStructure.year, [{ key: 'special', name: '特殊渠道', recovered: 324 }]);
});

// 未归属桶（结构行收入 + 无渠道退款）只进公司合计，不得变成第五个经营渠道。
test('unassigned structure bucket reaches company totals but never becomes a channel row', () => {
  const snapshot = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    useRevenueMonthly: true,
    channels: [
      { channel_id: 3001, channel_key: 'online', channel_name: '线上' },
      { channel_id: 3004, channel_key: 'agent', channel_name: '代理' },
    ],
    // 月度合计取自 total 行，本身已包含未归属金额。
    monthlyRevenueTotals: [{ year_month: '2026-06', recovered_wan: 303.64 }],
    revenueDaily: [
      { year_month: '2026-06', channel_key: 'online', recovered_wan: 127.9 },
      { year_month: '2026-06', channel_key: 'agent', recovered_wan: 114.25 },
    ],
    refundRows: [
      { year_month: '2026-06', channel_key: 'online', refund_wan: 8.66 },
      // channel_key 为空即未归属退款（玺承退款）。
      { year_month: '2026-06', channel_key: null, refund_wan: 1.84 },
    ],
  });

  // 公司口径退款包含未归属的 1.84 万：8.66 + 1.84 = 10.5 → 11。
  assert.equal(snapshot.kpi.monthRefund, 11);
  // 渠道列表只有真实经营渠道，没有 null / __unassigned__ 行。
  assert.deepEqual(snapshot.channels.map((row) => row.key), ['online', 'agent']);
  // 线上只承担自己的退款，不承担未归属退款：127.9 - 8.66 = 119.24 → 119。
  assert.equal(snapshot.channels.find((row) => row.key === 'online').recovered, 119);
});

// 结构行名称由 SQL 固定为「特殊渠道」，避免年度汇总借用当年第一条结构行（2026-01 玺承）的名字。
test('annual structure label never borrows an individual structure row name', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /'special' AS structure_key, '特殊渠道' AS structure_name/);
  assert.doesNotMatch(source, /COALESCE\(source_name_raw, '特殊渠道'\) AS structure_name/);
});

test('pre-aggregates renewal facts before joining version sales', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /LEFT JOIN fact_renewal_daily r ON r\.version_id = f\.version_id/);
  assert.match(source, /FROM fact_renewal_daily[\s\S]*GROUP BY version_id/);
});

test('filters maintained targets to department-level dashboard rows', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /FROM v_target_monthly_effective t[\s\S]*AND t\.staff_id IS NULL/);
  assert.match(source, /JOIN dim_department d ON d\.department_id = t\.department_id/);
  assert.match(source, /LEFT JOIN dim_channel c ON c\.channel_id = t\.channel_id/);
  assert.ok(source.includes('GROUP BY t.year_month, d.department_id, d.department_name, c.channel_key'));
});

test('reads every legacy dashboard recovered aggregation from the canonical gross revenue view', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /FROM v_revenue_gross_canonical/);
  assert.doesNotMatch(source, /FROM fact_revenue_daily/);
  assert.match(source, /JOIN dim_department d ON d\.department_id = r\.department_id/);
  assert.match(source, /FROM v_revenue_company_monthly_allocated/);
  assert.match(source, /FROM v_revenue_refund_canonical/);
  assert.doesNotMatch(source, /SUM\(m\.net_amount_yuan\)/);
});

test('keeps current-year monthly trend isolated while retaining refund-only current months', () => {
  const isolated = mapDashboardRowsToSnapshot({
    latestMonth: '2026-06',
    channels: [{ channel_id: 3001, channel_key: 'online', channel_name: '线上' }],
    revenueDaily: [{ year_month: '2026-06', channel_key: 'online', recovered_wan: 100 }],
    refundRows: [{ year_month: '2025-01', channel_key: 'online', refund_wan: 10 }],
  });

  assert.equal(isolated.kpi.monthRecovered, 100);
  assert.deepEqual(isolated.monthlyTrend.map((row) => [row.month, row.recovered]), [['6月', 100]]);

  const refundOnly = mapDashboardRowsToSnapshot({
    latestMonth: '2026-07',
    channels: [{ channel_id: 3001, channel_key: 'online', channel_name: '线上' }],
    refundRows: [{ year_month: '2026-07', channel_key: 'online', refund_wan: 5 }],
  });

  assert.equal(refundOnly.kpi.monthRecovered, -5);
  assert.deepEqual(refundOnly.monthlyTrend.map((row) => [row.month, row.recovered]), [['7月', -5]]);
});

test('selects dashboard business month only from completed facts through the Beijing reporting month', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /const DASHBOARD_MONTH_PATTERN =/);
  assert.match(source, /export function parseDashboardMonthRequest/);
  assert.match(source, /async function selectDashboardBusinessMonth/);
  assert.match(source, /const latestAvailableMonth = await loadLatestActualMonth\(connection, now\)/);
  assert.match(source, /const businessMonth = requestedMonth == null[\s\S]*latestAvailableMonth[\s\S]*validateDashboardMonth\(requestedMonth, now\)/);
  assert.doesNotMatch(source, /DASHBOARD_MONTH_OVERRIDE|TEMP_DASHBOARD_MONTH_OVERRIDE/);
  assert.match(source, /async function loadLatestActualMonth/);
  assert.match(source, /to_char\(MAX\(stat_date\), 'YYYY-MM'\) AS actual_month[\s\S]*FROM v_revenue_gross_canonical[\s\S]*WHERE stat_date < \?/);
  assert.ok(source.includes('MAX(year_month) AS actual_month'));
  assert.match(source, /FROM v_revenue_refund_canonical[\s\S]*refund_amount_yuan <> 0[\s\S]*year_month <= \?/);
  assert.match(source, /latestRows\[0\]\?\.latestMonth \|\| dates\.reportingDate\.slice\(0, 7\)/);
  assert.doesNotMatch(source, /SELECT MAX\(year_month\) AS actual_month[\s\S]*FROM fact_sales_member_monthly/);
  assert.match(source, /FROM fact_revenue_order/);
  assert.match(source, /LEFT JOIN dim_channel_source cs ON cs\.source_id = o\.channel_source_id/);
  assert.match(source, /GROUP BY "sourceKey", "sourceName", "channelKey"[\s\S]*?\[factWindow\.monthStart, factWindow\.monthEndExclusive\]\) : Promise\.resolve\(\[\]\)/);
  assert.match(source, /businessMonth: latestMonth, latestAvailableMonth[\s\S]*selectDashboardBusinessMonth\(connection, \{ requestedMonth, now \}\)/);
  assert.doesNotMatch(source, /SELECT MAX\(year_month\) AS latestMonth FROM fact_sales_member_monthly/);
});

test('queries self-operated order revenue when the real Excel detail table is available', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /async function revenueOrderRowsExist/);
  assert.match(source, /tableExists\(connection, 'fact_revenue_order'\)/);
  assert.match(source, /const useRevenueOrders = await revenueOrderRowsExist\(connection, factWindow\.yearStart, factWindow\.yearEndExclusive\);/);
  assert.match(source, /FROM fact_revenue_order o[\s\S]*COALESCE\(s\.staff_name, o\.sales_name_raw/);
  assert.match(source, /revenueOrders: rows\.revenueDetailRows \?\? \[\]/);
  assert.match(source, /salesName/);
  assert.match(source, /customerName/);
  assert.match(source, /systemOwnerName/);
  assert.match(source, /versionName/);
  assert.match(source, /orderNo/);
  assert.match(source, /SUM\(o\.sales_amount_yuan\)/);
  assert.doesNotMatch(source, /LEFT JOIN fact_sales_member_monthly/);
  assert.doesNotMatch(source, /WHERE staff_id IS NOT NULL[\s\S]*GROUP BY year_month, staff_id/);
  assert.match(source, /FROM v_revenue_refund_canonical/);
  assert.match(source, /salesAmount/);
  assert.match(source, /otherNote/);
  assert.match(source, /sourceRowNo/);
});

test('keeps persisted fact channel ahead of the staff current assignment', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(
    source,
    /const STAFF_OR_FACT_CHANNEL_KEY_SQL = `COALESCE\(NULLIF\(c\.channel_key, ''\), NULLIF\(s\.channel_key, ''\), CASE/,
  );
  assert.doesNotMatch(
    source,
    /const STAFF_OR_FACT_CHANNEL_KEY_SQL = `COALESCE\(NULLIF\(s\.channel_key, ''\)/,
  );
});

test('keeps daily revenue trend on true daily facts only', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');

  assert.match(source, /useRevenueOrders \? queryRows\(connection, `[\s\S]*FROM fact_revenue_order o[\s\S]*to_char\(o\.stat_date, 'YYYY-MM-DD'\) AS day_key[\s\S]*SUM\(o\.net_amount_yuan\)/);
  assert.match(source, /\) : useRevenueMonthly \? Promise\.resolve\(\[\]\) : queryRows\(connection, `[\s\S]*FROM v_revenue_gross_canonical r/);
  assert.doesNotMatch(source, /公司月度模式以当月校准渠道汇总作为月初点/);
});

test('returns net recovered values in legacy revenue detail rows', () => {
  const source = readFileSync(new URL('./dashboardData.js', import.meta.url), 'utf8');
  assert.match(source, /WITH revenue_detail AS[\s\S]*FROM v_revenue_gross_canonical/);
  assert.match(source, /allocated_refund_yuan[\s\S]*gross_yuan - allocated_refund_yuan/);
  assert.match(source, /AS "grossValue"[\s\S]*AS refund/);
});
