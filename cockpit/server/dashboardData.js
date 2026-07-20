/*
 * 更新时间: 2026-07-17 CST
 * 更新内容: 增加后端业务月份切换、严格 month 参数校验与选月截止边界，算力继续使用真实 D-1。
 */
import mysql from 'mysql2/promise';
import { buildResourceHealth, percentValue } from './computeApi.js';

const DB_DEFAULTS = {
  host: '127.0.0.1',
  port: 3306,
  database: 'ceo_dashboard',
};

const DASHBOARD_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const STAFF_OR_FACT_CHANNEL_KEY_SQL = `COALESCE(NULLIF(s.channel_key, ''), CASE
  WHEN d.department_code = 'online-sales' THEN 'online'
  WHEN d.department_code = 'south-sales' THEN 'south'
  WHEN d.department_code = 'east-sales' THEN 'east'
  WHEN d.department_code = 'agent-sales' THEN 'agent'
  ELSE NULL
END, c.channel_key)`;

const CHANNEL_NAME_BY_KEY_SQL = (keySql) => `CASE ${keySql}
  WHEN 'online' THEN '线上'
  WHEN 'south' THEN '华南线下'
  WHEN 'east' THEN '华东线下'
  WHEN 'agent' THEN '代理'
  ELSE NULL
END`;

const CORE_VERSION_DEFINITIONS = [
  { key: 'qihang', name: '启航版', price: 16800, patterns: ['启航'] },
  { key: 'zhuoyue', name: '卓越版', price: 39800, patterns: ['卓越'] },
  { key: 'zhizun', name: '至尊版', price: 99800, patterns: ['至尊'] },
  { key: 'custom', name: '定制版', price: 188000, patterns: ['定制', '创世', '尊享'] },
];

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round0(value) {
  return Math.round(num(value));
}

function round1(value) {
  return Math.round(num(value) * 10) / 10;
}

function round2(value) {
  return Math.round(num(value) * 100) / 100;
}

function pct(part, total) {
  return num(total) ? round1((num(part) / num(total)) * 100) : 0;
}

function monthNumber(yearMonth) {
  return Number(String(yearMonth || '').slice(5, 7)) || 1;
}

function monthLabel(yearMonth) {
  const [year, month] = String(yearMonth || chinaTodayYMD().yearMonth).split('-');
  return `${year}年${Number(month)}月`;
}

function monthName(yearMonth) {
  return `${monthNumber(yearMonth)}月`;
}

/**
 * 中国当地（UTC+8）今天的年月日，与服务进程时区无关。
 * 容器默认跑 UTC，直接 new Date() 会在北京时间月初凌晨把「今天」算成上个月（与 Excel 日期单元格
 * 月份错位同类根因）。这里把时间戳加 8 小时后取 UTC 分量，任何时区下都得到北京时间当地的日历日期。
 */
export function chinaTodayYMD(now = Date.now()) {
  const shifted = new Date(now + 8 * 3600 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return {
    year,
    month,
    day,
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
  };
}

function ymdString({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function shiftDateString(dateString, days) {
  const [year, month, day] = String(dateString).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(days)));
  return date.toISOString().slice(0, 10);
}

function sameDayPreviousYear(dateString) {
  const [year, month, day] = String(dateString).split('-').map(Number);
  const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  return `${year - 1}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function invalidDashboardMonth(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function validateDashboardMonth(month, now = Date.now()) {
  if (!DASHBOARD_MONTH_PATTERN.test(String(month || ''))) {
    throw invalidDashboardMonth('month 必须是严格的 YYYY-MM 格式。');
  }
  const latestAllowedMonth = chinaReportingDates(now).reportingDate.slice(0, 7);
  if (month > latestAllowedMonth) {
    throw invalidDashboardMonth(`month 不能晚于北京时间 D-1 所在月份 ${latestAllowedMonth}。`);
  }
  return month;
}

export function parseDashboardMonthRequest(requestUrl, now = Date.now()) {
  const url = requestUrl instanceof URL ? requestUrl : new URL(String(requestUrl || '/'), 'http://localhost');
  const values = url.searchParams.getAll('month');
  if (!values.length) return null;
  if (values.length !== 1) throw invalidDashboardMonth('month 只能传一次。');
  return validateDashboardMonth(values[0], now);
}

/**
 * 看板日口径固定为北京时间 D-1；previousDate 用于“较前日”的 D-2 对比。
 * 中国不实行夏令时，因此直接按 24 小时回退可稳定得到前一自然日。
 */
export function chinaReportingDates(now = Date.now()) {
  const dayMs = 24 * 3600 * 1000;
  const today = chinaTodayYMD(now);
  const reportingDay = chinaTodayYMD(now - dayMs);
  const previousDay = chinaTodayYMD(now - 2 * dayMs);
  return {
    today: ymdString(today),
    todayYearMonth: today.yearMonth,
    reportingDate: ymdString(reportingDay),
    previousDate: ymdString(previousDay),
  };
}

export function chinaOpeningReportingWindow(now = Date.now(), selectedMonth = chinaReportingDates(now).reportingDate.slice(0, 7)) {
  const factWindow = dashboardFactWindow(selectedMonth, now);
  const currentMonthStart = factWindow.monthStart;
  const previousMonthStart = `${previousYearMonthValue(selectedMonth)}-01`;
  return {
    currentMonthStart,
    currentMonthEndExclusive: factWindow.monthEndExclusive,
    previousMonthStart,
    previousMonthEndExclusive: currentMonthStart,
    reportingDate: factWindow.reportingDate,
    previousDate: factWindow.previousDate,
  };
}

function nextYearMonthStart(yearMonth) {
  const [year, month] = String(yearMonth).split('-').map(Number);
  return month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

/**
 * 实际事实统一只读北京时间已完成日。历史月/年走完整自然边界；
 * 当前或未来月/年的上界收口到北京时间今日（不含 D0）。
 */
export function dashboardFactWindow(latestMonth, now = Date.now()) {
  const dates = chinaReportingDates(now);
  const latestYear = String(latestMonth).slice(0, 4);
  const monthNaturalEndExclusive = nextYearMonthStart(latestMonth);
  const monthEndExclusive = monthNaturalEndExclusive < dates.today ? monthNaturalEndExclusive : dates.today;
  const reportingDate = shiftDateString(monthEndExclusive, -1);
  const previousMonth = previousYearMonthValue(latestMonth);
  const previousYearAsOfDate = sameDayPreviousYear(reportingDate);
  return {
    today: dates.today,
    todayYearMonth: dates.todayYearMonth,
    reportingDate,
    previousDate: shiftDateString(reportingDate, -1),
    reportingMonth: latestMonth,
    monthStart: `${latestMonth}-01`,
    monthEndExclusive,
    yearStart: `${latestYear}-01-01`,
    yearEndExclusive: monthEndExclusive,
    previousMonthStart: `${previousMonth}-01`,
    previousMonthEndExclusive: `${latestMonth}-01`,
    previousYearStart: `${Number(latestYear) - 1}-01-01`,
    previousYearEndExclusive: shiftDateString(previousYearAsOfDate, 1),
  };
}

function previousYearMonthValue(yearMonth) {
  const [year, month] = String(yearMonth || chinaTodayYMD().yearMonth).split('-').map(Number);
  if (month > 1) return `${year}-${String(month - 1).padStart(2, '0')}`;
  return `${year - 1}-12`;
}

function sum(rows, field) {
  return rows.reduce((total, row) => total + num(row[field]), 0);
}

function byKey(rows, keyField) {
  return rows.reduce((map, row) => {
    map.set(row[keyField], row);
    return map;
  }, new Map());
}

function groupSum(rows, keyField, valueField) {
  const result = new Map();
  for (const row of rows) {
    const key = row[keyField];
    result.set(key, num(result.get(key)) + num(row[valueField]));
  }
  return result;
}

function groupSumBy(rows, keyFn, valueField) {
  const result = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!key) continue;
    result.set(key, num(result.get(key)) + num(row[valueField]));
  }
  return result;
}

function monthChannelKey(row) {
  const yearMonth = row?.year_month;
  const channelKey = row?.channel_key ?? '__unassigned__';
  return yearMonth && channelKey ? `${yearMonth}|${channelKey}` : '';
}

export function applyRefundsToRecoveredRows(recoveredRows = [], refundRows = []) {
  if (!refundRows.length) return recoveredRows;

  const rowIndexesByMonthChannel = new Map();
  recoveredRows.forEach((row, index) => {
    const key = monthChannelKey(row);
    if (!key) return;
    const indexes = rowIndexesByMonthChannel.get(key) ?? [];
    indexes.push(index);
    rowIndexesByMonthChannel.set(key, indexes);
  });
  const refundByMonthChannel = groupSumBy(refundRows, monthChannelKey, 'refund_wan');
  const result = recoveredRows.map((row) => ({ ...row }));

  for (const [key, refundValue] of refundByMonthChannel) {
    const refundCents = Math.round(num(refundValue) * 100);
    if (!refundCents) continue;
    const indexes = rowIndexesByMonthChannel.get(key) ?? [];
    if (!indexes.length) {
      const [yearMonth, channelKey] = key.split('|');
      result.push({
        year_month: yearMonth,
        channel_key: channelKey,
        gross_recovered_wan: 0,
        refund_wan: round2(refundCents / 100),
        recovered_wan: round2(-refundCents / 100),
      });
      continue;
    }

    const grossCents = indexes.map((index) => Math.round(num(result[index].recovered_wan) * 100));
    const grossTotalCents = grossCents.reduce((total, value) => total + value, 0);
    let allocatedCents = 0;
    indexes.forEach((index, position) => {
      const isLast = position === indexes.length - 1;
      const allocationCents = isLast
        ? refundCents - allocatedCents
        : Math.round(grossTotalCents ? refundCents * (grossCents[position] / grossTotalCents) : 0);
      allocatedCents += allocationCents;
      const row = result[index];
      const gross = num(row.recovered_wan);
      const allocatedRefund = allocationCents / 100;
      result[index] = {
        ...row,
        gross_recovered_wan: row.gross_recovered_wan ?? row.recovered_wan,
        refund_wan: round2(num(row.refund_wan) + allocatedRefund),
        recovered_wan: round2(gross - allocatedRefund),
      };
    });
  }

  return result;
}

function completionRow(row) {
  const completion = pct(row.recovered, row.target);
  return {
    ...row,
    completion,
    warn: row.warn ?? completion < 80,
  };
}

function makeKpiDerived(kpi) {
  return {
    monthCompletion: pct(kpi.monthRecovered, kpi.monthTarget),
    monthGap: Math.max(0, round0(kpi.monthTarget - kpi.monthRecovered)),
    monthMoM: kpi.lastMonthRecovered ? round1(((kpi.monthRecovered - kpi.lastMonthRecovered) / kpi.lastMonthRecovered) * 100) : 0,
    yearCompletion: pct(kpi.yearRecovered, kpi.yearTarget),
    yearGap: Math.max(0, round0(kpi.yearTarget - kpi.yearRecovered)),
    yearYoY: kpi.lastYearSameRecovered ? round1(((kpi.yearRecovered - kpi.lastYearSameRecovered) / kpi.lastYearSameRecovered) * 100) : 0,
    costRatio: pct(kpi.totalCost, kpi.monthRecovered),
    channelRoi: kpi.totalCost ? round2(kpi.monthRecovered / kpi.totalCost) : 0,
    roi: kpi.totalCost ? round2(kpi.monthRecovered / kpi.totalCost) : 0,
  };
}

function makeOperatingMetrics({ kpiDerived, latestMonth, channelRows }) {
  const currentMonth = monthNumber(latestMonth);
  const today = chinaTodayYMD();
  const todayYearMonth = today.yearMonth;
  const daysInMonth = 30;
  let daysElapsed;
  if (todayYearMonth > latestMonth) {
    daysElapsed = daysInMonth;
  } else if (todayYearMonth < latestMonth) {
    daysElapsed = 0;
  } else {
    // 首页只展示 D-1 已闭合数据，时间进度也只计已完整结束的自然日。
    daysElapsed = Math.min(daysInMonth, Math.max(0, today.day - 1));
  }
  const monthTimeProgress = round1((daysElapsed / daysInMonth) * 100);
  const annualTimeProgress = round1((currentMonth / 12) * 100);
  const remainingMonths = Math.max(12 - currentMonth, 1);
  const weakest = [...channelRows].sort((a, b) => a.completion - b.completion)[0];
  const riskImpactGap = weakest ? Math.max(0, round0(weakest.target - weakest.recovered)) : 0;
  const monthPaceDelta = round1(kpiDerived.monthCompletion - monthTimeProgress);
  const annualPaceDelta = round1(kpiDerived.yearCompletion - annualTimeProgress);
  const remainingMonthlyRequired = Math.max(0, Math.round(kpiDerived.yearGap / remainingMonths));

  return {
    monthTimeProgress,
    monthPaceDelta,
    riskImpactGap,
    annualTimeProgress,
    annualPaceDelta,
    annualRemainingRate: round1(100 - kpiDerived.yearCompletion),
    remainingMonths,
    remainingMonthlyRequired,
  };
}

function makeChannelRows({
  channels,
  currentRecoveredRows,
  currentSalesRows,
  currentTargetRows,
  yearlyRecovered,
  annualTarget,
  monthRecoveredTotal,
  monthTargetTotal,
  yearRecoveredRows = [],
  yearTargetRows = [],
}) {
  const recoveredByChannel = groupSum(currentRecoveredRows, 'channel_key', 'recovered_wan');
  const targetRows = currentTargetRows?.length ? currentTargetRows : currentSalesRows;
  const targetByChannel = groupSum(targetRows, 'channel_key', 'target_wan');
  const yearRecoveredByChannel = groupSum(yearRecoveredRows, 'channel_key', 'recovered_wan');
  const yearTargetByChannel = groupSum(yearTargetRows, 'channel_key', 'target_wan');
  return channels.map((channel) => {
    const recovered = round0(recoveredByChannel.get(channel.channel_key));
    const target = round0(targetByChannel.get(channel.channel_key));
    const yearRecovered = yearRecoveredRows.length
      ? round2(yearRecoveredByChannel.get(channel.channel_key))
      : monthRecoveredTotal ? round0(yearlyRecovered * (recovered / monthRecoveredTotal)) : recovered;
    const yearTarget = yearTargetRows.length
      ? round0(yearTargetByChannel.get(channel.channel_key))
      : monthTargetTotal ? round0(annualTarget * (target / monthTargetTotal)) : target;
    return completionRow({
      key: channel.channel_key,
      name: channel.channel_name,
      recovered,
      target,
      zone: channel.zone_name || undefined,
      cities: [],
      yearRecovered,
      yearTarget,
    });
  });
}

function makeChannelRoi({ channelRows, channelCosts }) {
  const costByChannel = byKey(channelCosts, 'channel_key');
  return channelRows.map((channel) => {
    const costRow = costByChannel.get(channel.key);
    const operations = num(costRow?.operations_wan ?? costRow?.investment_wan);
    const labor = num(costRow?.labor_wan);
    const investment = round0(operations + labor);
    const roi = investment ? round2(channel.recovered / investment) : 0;
    return {
      key: channel.key,
      name: channel.name,
      recovered: channel.recovered,
      investment,
      roi,
      costRatio: pct(investment, channel.recovered),
      warn: roi > 0 && roi < 2.5,
      strong: roi >= 4,
    };
  }).sort((a, b) => b.roi - a.roi);
}

function makeChannelExpenseRatio({ channelRows, channelCosts }) {
  const costByChannel = byKey(channelCosts, 'channel_key');
  return channelRows.map((channel) => {
    const costRow = costByChannel.get(channel.key);
    const operationsCost = round0(num(costRow?.operations_wan ?? costRow?.investment_wan));
    const laborCost = round0(num(costRow?.labor_wan));
    const cost = operationsCost + laborCost;
    const roi = cost ? round2(channel.recovered / cost) : 0;
    return {
      key: channel.key,
      name: channel.name,
      recovered: channel.recovered,
      adCost: operationsCost,
      laborCost,
      cost,
      costRatio: pct(cost, channel.recovered),
      roi,
      basis: 'fee',
      warn: roi > 0 && roi < 2.5,
      strong: roi >= 4,
    };
  });
}

function makeMonthlyTrend({ monthlyTargets, recoveredRows, latestMonth, currentMonthTarget }) {
  const latestYear = String(latestMonth).slice(0, 4);
  const recoveredByMonth = groupSum(recoveredRows, 'year_month', 'recovered_wan');
  const targetByMonth = groupSum(monthlyTargets, 'year_month', 'target_wan');
  const months = new Set([
    ...monthlyTargets.map((row) => row.year_month),
    ...recoveredRows.map((row) => row.year_month),
  ]);
  return [...months]
    .filter((yearMonth) => String(yearMonth).startsWith(latestYear)
      && monthNumber(yearMonth) <= monthNumber(latestMonth))
    .sort()
    .map((yearMonth) => {
      const recovered = round0(recoveredByMonth.get(yearMonth));
      const target = yearMonth === latestMonth ? currentMonthTarget : round0(targetByMonth.get(yearMonth));
      return {
        month: monthName(yearMonth),
        target,
        recovered,
        completion: pct(recovered, target),
      };
    });
}

function makeRevenueStructureRows(rows = [], latestMonth, latestYear) {
  const normalized = rows.map((row) => ({
    key: row.structure_key || 'special',
    name: row.structure_name || '特殊渠道',
    yearMonth: row.year_month,
    recovered: round0(row.recovered_wan),
  }));
  const yearly = new Map();
  normalized
    .filter((row) => String(row.yearMonth).startsWith(latestYear) && row.yearMonth <= latestMonth)
    .forEach((row) => {
      const current = yearly.get(row.key) ?? { key: row.key, name: row.name, recovered: 0 };
      current.recovered += row.recovered;
      yearly.set(row.key, current);
    });
  return {
    month: normalized.filter((row) => row.yearMonth === latestMonth),
    year: [...yearly.values()],
  };
}

// 本月每日回款，供经营总览趋势图的日视图使用；biz_target_monthly 无日粒度目标，只返回实际回款。
function makeDailyRevenueTrend(rows = []) {
  const recoveredByDay = groupSum((rows ?? []).filter((row) => row.day_key), 'day_key', 'recovered_wan');
  return [...recoveredByDay.entries()].sort(([left], [right]) => String(left).localeCompare(String(right))).map(([dayKey, recovered]) => ({
    day: String(dayKey).slice(5),
    date: dayKey,
    recovered: round0(recovered),
  }));
}

// 按自然年聚合的回款/目标，供经营总览趋势图的年视图使用；只返回数据库里实际存在的年份。
function makeYearlyTrend({ yearlyRecovered = [], yearlyTargets = [], latestYear }) {
  const normalizeYear = (rows) => rows.map((row) => ({
    ...row,
    year: String(row.year ?? row.year_month ?? '').slice(0, 4),
  })).filter((row) => !latestYear || row.year <= latestYear);
  const recoveredByYear = groupSum(normalizeYear(yearlyRecovered), 'year', 'recovered_wan');
  const targetByYear = groupSum(normalizeYear(yearlyTargets), 'year', 'target_wan');
  const years = new Set([...recoveredByYear.keys(), ...targetByYear.keys()]);
  return [...years].filter(Boolean).sort().map((year) => {
    const recovered = round0(recoveredByYear.get(year));
    const target = round0(targetByYear.get(year));
    return { year, target, recovered, completion: pct(recovered, target) };
  });
}

function makeCostTrend({ channelCosts = [], laborCosts = [], channels = [], latestMonth }) {
  const months = new Set();
  const channelByMonth = new Map();
  const operationsByMonth = new Map();
  const channelLaborByMonth = new Map();
  const configuredLaborChannelsByMonth = new Map();
  const legacyLaborByMonth = new Map();
  const marketingLaborByMonth = new Map();
  const enabledChannelKeys = channels.map((row) => row.channel_key).filter(Boolean);

  for (const row of channelCosts) {
    const yearMonth = row.year_month || latestMonth;
    if (!yearMonth) continue;
    months.add(yearMonth);
    const channels = channelByMonth.get(yearMonth) ?? {};
    const operations = num(row.operations_wan ?? row.investment_wan);
    const labor = num(row.labor_wan);
    channels[row.channel_key] = num(channels[row.channel_key]) + operations + labor;
    channelByMonth.set(yearMonth, channels);
    operationsByMonth.set(yearMonth, num(operationsByMonth.get(yearMonth)) + operations);
    channelLaborByMonth.set(yearMonth, num(channelLaborByMonth.get(yearMonth)) + labor);
    if (row.labor_wan != null && row.channel_key) {
      const configured = configuredLaborChannelsByMonth.get(yearMonth) ?? new Set();
      configured.add(row.channel_key);
      configuredLaborChannelsByMonth.set(yearMonth, configured);
    }
  }

  for (const row of laborCosts) {
    const yearMonth = row.year_month || latestMonth;
    if (!yearMonth) continue;
    months.add(yearMonth);
    legacyLaborByMonth.set(yearMonth, num(legacyLaborByMonth.get(yearMonth)) + num(row.amount_wan));
    if (row.cost_type === 'marketing') {
      marketingLaborByMonth.set(yearMonth, num(marketingLaborByMonth.get(yearMonth)) + num(row.amount_wan));
    }
  }

  return [...months]
    .filter((yearMonth) => !latestMonth || yearMonth <= latestMonth)
    .sort()
    .map((yearMonth) => {
      const channels = channelByMonth.get(yearMonth) ?? {};
      const roundedChannels = Object.fromEntries(
        Object.entries(channels).map(([channelKey, value]) => [channelKey, round0(value)])
      );
      const operationsCost = round0(operationsByMonth.get(yearMonth));
      const configuredChannels = configuredLaborChannelsByMonth.get(yearMonth) ?? new Set();
      const hasCompleteChannelLabor = enabledChannelKeys.length > 0
        && enabledChannelKeys.every((channelKey) => configuredChannels.has(channelKey));
      const laborCost = round0(hasCompleteChannelLabor
        ? num(channelLaborByMonth.get(yearMonth)) + num(marketingLaborByMonth.get(yearMonth))
        : legacyLaborByMonth.get(yearMonth));
      return {
        yearMonth,
        label: monthName(yearMonth),
        operationsCost,
        adCost: operationsCost,
        laborCost,
        totalCost: operationsCost + laborCost,
        channels: roundedChannels,
      };
    });
}

function makeStaffSalesMemberRows(salesRows, latestMonth, latestYear) {
  const memberMap = new Map();

  salesRows
    .filter((row) => String(row.year_month).startsWith(latestYear) && String(row.year_month) <= latestMonth)
    .forEach((row) => {
      const staffId = row.staff_id;
      const channelKey = row.channel_key;
      if (staffId == null || !channelKey) return;
      const key = `${channelKey}:${staffId}`;
      const current = memberMap.get(key) ?? {
        key: `staff-${staffId}`,
        group: channelKey,
        name: row.staff_name,
        monthRecovered: 0,
        yearRecovered: 0,
      };

      if (row.year_month === latestMonth) {
        current.monthRecovered += num(row.recovered_wan);
      }

      current.yearRecovered += num(row.recovered_wan);
      memberMap.set(key, current);
    });

  return [...memberMap.values()].map((row) => ({
    key: row.key,
    group: row.group,
    name: row.name,
    recovered: round0(row.monthRecovered),
    monthRecovered: round0(row.monthRecovered),
    yearRecovered: round0(row.yearRecovered),
  })).sort((a, b) => b.recovered - a.recovered);
}

function makeSalesMemberRows({
  salesRows,
  latestMonth,
  latestYear,
  useRevenueOrders,
}) {
  if (!useRevenueOrders) return [];
  return makeStaffSalesMemberRows(salesRows, latestMonth, latestYear);
}

function normalizeVersion(row = {}) {
  const rawText = [
    row.version_key,
    row.version_name,
    row.versionKey,
    row.versionName,
  ].filter(Boolean).join(' ');
  const definition = CORE_VERSION_DEFINITIONS.find((item) => (
    item.patterns.some((pattern) => rawText.includes(pattern))
  ));

  return definition ?? null;
}

function makeVersionRows(rows) {
  const grouped = new Map();

  for (const row of rows) {
    const normalized = normalizeVersion(row);
    const key = normalized?.key || row.version_key || row.version_name;
    if (!key) continue;
    const channelKey = row.channel_key || 'all';
    const groupKey = `${channelKey}:${key}`;
    const current = grouped.get(groupKey) ?? {
      key,
      name: normalized?.name || row.version_name,
      channelKey,
      price: normalized?.price || round0(row.standard_price_yuan),
      units: 0,
      recovered: 0,
      mom: 0,
      momWeight: 0,
      currentRenewalDue: 0,
      currentRenewalPaid: 0,
    };

    const units = num(row.units);
    current.units += units;
    current.recovered += num(row.recovered_wan);
    current.currentRenewalDue += num(row.current_renewal_due);
    current.currentRenewalPaid += num(row.current_renewal_paid);
    current.mom += num(row.mom_rate) * units;
    current.momWeight += units;
    grouped.set(groupKey, current);
  }

  return [...grouped.values()].map((row) => ({
    key: row.key,
    name: row.name,
    channelKey: row.channelKey,
    price: round0(row.price),
    units: round0(row.units),
    recovered: round0(row.recovered),
    mom: row.momWeight ? round1(row.mom / row.momWeight) : 0,
    currentRenewalDue: round0(row.currentRenewalDue),
    currentRenewalPaid: round0(row.currentRenewalPaid),
    currentRenewalRate: pct(row.currentRenewalPaid, row.currentRenewalDue),
  }));
}

function makeVersionDetailRows(rows) {
  const grouped = new Map();

  for (const row of rows) {
    const normalized = normalizeVersion(row);
    const versionKey = normalized?.key || row.versionKey || row.version_key;
    if (!versionKey) continue;
    const date = row.date;
    const channelKey = row.channelKey || row.channel_key || '';
    const groupKey = `${date}:${channelKey}:${versionKey}`;
    const current = grouped.get(groupKey) ?? {
      date,
      yearMonth: row.yearMonth,
      year: row.year,
      channelKey,
      versionKey,
      versionName: normalized?.name || row.versionName || row.version_name,
      price: normalized?.price || round0(row.price),
      units: 0,
      recovered: 0,
    };

    current.units += num(row.units);
    current.recovered += num(row.recovered);
    grouped.set(groupKey, current);
  }

  return [...grouped.values()].map((row) => ({
    ...row,
    price: round0(row.price),
    units: round0(row.units),
    recovered: round2(row.recovered),
  }));
}

function emptyRenewalPeriod() {
  return {
    due: 0,
    renewed: 0,
    revenue: 0,
    prevDue: 0,
    prevRenewed: 0,
  };
}

function emptyRenewalPeriods() {
  return {
    day: emptyRenewalPeriod(),
    month: emptyRenewalPeriod(),
    year: emptyRenewalPeriod(),
  };
}

function makeRenewalRows(rows) {
  const grouped = new Map();

  rows.forEach((row) => {
    const channel = row.channel_key;
    const version = row.version_key || 'all';
    const key = `${channel}::${version}`;
    const current = grouped.get(key) ?? {
      channel,
      channelName: row.channel_name,
      version,
      periods: emptyRenewalPeriods(),
    };
    current.periods[row.period_kind || 'month'] = {
      due: round0(row.due_count),
      renewed: round0(row.renewed_count),
      revenue: round0(row.renewal_wan),
      prevDue: round0(row.prev_due_count),
      prevRenewed: round0(row.prev_renewed_count),
    };
    grouped.set(key, current);
  });

  return [...grouped.values()];
}

function makeOpeningMetrics(rows) {
  const byMetric = byKey(rows, 'metric');
  const month = byMetric.get('monthOpenings') ?? {};
  const yesterday = byMetric.get('yesterdayOpenings') ?? byMetric.get('todayOpenings') ?? {};
  return [
    {
      key: 'month-openings',
      title: '本月开户数',
      metric: 'monthOpenings',
      value: round0(month.value),
      unit: '户',
      delta: month.previous ? round1(((num(month.value) - num(month.previous)) / num(month.previous)) * 100) : 0,
      compareLabel: '较上月',
      keywords: ['开户', '本月开户数'],
    },
    {
      key: 'yesterday-openings',
      title: '昨日开户数',
      metric: 'yesterdayOpenings',
      value: round0(yesterday.value),
      unit: '户',
      delta: yesterday.previous ? round1(((num(yesterday.value) - num(yesterday.previous)) / num(yesterday.previous)) * 100) : 0,
      compareLabel: '较前日',
      keywords: ['开户', '昨日开户数'],
    },
  ];
}

function makeComputeOverview(rows) {
  const overview = rows.computeOverview ?? {};
  return {
    totalCapacity: round0(overview.total_capacity),
    addedCapacity: round0(overview.added_capacity),
    consumedCapacity: round0(overview.consumed_capacity),
    customerCount: round0(overview.customer_count),
    customerUsage: round0(overview.customer_usage),
    customerBalance: round0(overview.customer_balance),
    newCustomers: round0(overview.new_customers),
    newStores: round0(overview.new_stores),
    averageReplyRate: percentValue(overview.average_reply_rate),
    totalCustomers: round0(overview.total_customers),
  };
}

function makeComputeTrend(rows) {
  return (rows.computeUsageDaily ?? []).map((row) => ({
    day: String(row.stat_date).slice(5),
    range: String(row.stat_date),
    usage: round0(num(row.usage_points) / 10000),
    addOn: round0(num(row.added_points) / 10000),
    capacity: round0(num(row.capacity_points) / 10000),
  }));
}

function makeComputeCustomerRows(rows) {
  return (rows.computeCustomerRows ?? []).map((row) => ({
    ...row,
    usage: round0(row.usage),
    balance: round0(row.balance),
    averageReplyRate: percentValue(row.averageReplyRate),
    videoUsage: round0(row.videoUsage),
    vocUsage: round0(row.vocUsage),
  }));
}

// 与实时外部接口路径共用 buildResourceHealth，本地库回退时资源健康推导口径一致。
function makeComputeResourceHealth(rows) {
  const agg = rows.computeResourceAgg;
  if (!agg) return [];
  return buildResourceHealth({
    deduct: num(agg.platform_deduct),
    reply_intercept_deduct: num(agg.reply_intercept_deduct),
    dialogue_test_deduct: num(agg.dialogue_test_deduct),
    last_30_day_details: [{
      ocr_deduct: num(agg.ocr_deduct),
      voc_deduct: num(agg.voc_deduct),
      video_deduct: num(agg.video_deduct),
      reply_intercept_deduct: num(agg.daily_reply_intercept_deduct),
      dialogue_test_deduct: num(agg.daily_dialogue_test_deduct),
    }],
  }, {
    deduct: num(agg.customer_deduct),
    voc_deduct: num(agg.customer_voc_deduct),
    video_deduct: num(agg.customer_video_deduct),
  });
}

function makeDeliveryRows(rows) {
  return (rows.deliveryRows ?? []).map((row) => {
    const deliveredCount = round0(row.delivered_count);
    const targetCount = round0(row.target_count);
    const valuePerPerson = round1(row.value_wan);
    return {
      key: `delivery-${row.engineer_id}`,
      name: row.engineer_name,
      deliveredCount,
      targetCount,
      targetConfigured: targetCount > 0,
      averageOrderPrice: deliveredCount ? round1(valuePerPerson / deliveredCount) : 0,
      valuePerPerson,
      completion: targetCount ? pct(deliveredCount, targetCount) : null,
      warn: targetCount ? deliveredCount / targetCount < 0.8 : false,
    };
  }).sort((a, b) => {
    const targetOrder = Number(b.targetConfigured) - Number(a.targetConfigured);
    if (targetOrder) return targetOrder;
    const completionOrder = Number(b.completion || 0) - Number(a.completion || 0);
    if (completionOrder) return completionOrder;
    return Number(b.deliveredCount || 0) - Number(a.deliveredCount || 0);
  });
}

export function mapDashboardRowsToSnapshot(rows) {
  const latestMonth = rows.latestMonth || rows.salesMemberMonthly?.[0]?.year_month || chinaTodayYMD().yearMonth;
  const latestYear = String(latestMonth).slice(0, 4);
  const previousMonth = rows.previousMonth || previousYearMonthValue(latestMonth);
  const latestAvailableMonth = rows.latestAvailableMonth || latestMonth;
  const previousAvailableMonth = rows.previousAvailableMonth || previousYearMonthValue(latestAvailableMonth);
  const refundRows = rows.refundRows ?? [];
  const revenueRefundRows = refundRows.filter((row) => String(row.year_month).startsWith(latestYear));
  const latestMonthRefundRows = refundRows.filter((row) => row.year_month === latestMonth);
  const salesRows = applyRefundsToRecoveredRows(rows.salesMemberMonthly ?? [], revenueRefundRows);
  const previousSalesRows = applyRefundsToRecoveredRows(
    rows.previousMonthSales ?? [],
    refundRows.filter((row) => row.year_month === previousMonth),
  );
  const lastYearSalesRows = applyRefundsToRecoveredRows(
    rows.lastYearSales ?? [],
    refundRows.filter((row) => row.year_month <= `${Number(latestYear) - 1}-${String(latestMonth).slice(5, 7)}`
      && String(row.year_month).startsWith(String(Number(latestYear) - 1))),
  );
  const currentSalesRows = salesRows.filter((row) => row.year_month === latestMonth);
  const yearSalesRows = salesRows.filter((row) => String(row.year_month).startsWith(latestYear) && row.year_month <= latestMonth);
  const rawRevenueRows = rows.revenueDaily ?? [];
  const monthlyTotalRows = rows.useRevenueMonthly
    ? applyRefundsToRecoveredRows(rows.monthlyRevenueTotals ?? [], revenueRefundRows)
    : [];
  const revenueRows = applyRefundsToRecoveredRows(rawRevenueRows, revenueRefundRows);
  const kpiRevenueRows = monthlyTotalRows.length ? monthlyTotalRows : revenueRows;
  const useRevenueDaily = monthlyTotalRows.length > 0 || rawRevenueRows.length > 0;
  const currentRevenueRows = revenueRows.filter((row) => row.year_month === latestMonth);
  const previousRevenueRows = kpiRevenueRows.filter((row) => row.year_month === previousMonth);
  const yearRevenueRows = revenueRows.filter((row) => String(row.year_month).startsWith(latestYear) && monthNumber(row.year_month) <= monthNumber(latestMonth));
  const currentKpiRevenueRows = kpiRevenueRows.filter((row) => row.year_month === latestMonth);
  const yearKpiRevenueRows = kpiRevenueRows.filter((row) => String(row.year_month).startsWith(latestYear) && monthNumber(row.year_month) <= monthNumber(latestMonth));
  const recoveredRows = useRevenueDaily ? kpiRevenueRows : yearSalesRows;
  const currentRecoveredRows = useRevenueDaily ? currentRevenueRows : currentSalesRows;
  const monthRefund = round0(sum(refundRows.filter((row) => row.year_month === latestMonth), 'refund_wan'));
  const yearRefund = round0(sum(refundRows.filter((row) => String(row.year_month).startsWith(latestYear) && monthNumber(row.year_month) <= monthNumber(latestMonth)), 'refund_wan'));
  const currentMonthRecovered = round0(sum(useRevenueDaily ? currentKpiRevenueRows : currentSalesRows, 'recovered_wan'));
  const currentMonthlyTarget = (rows.monthlyTargets ?? []).find((row) => row.year_month === latestMonth);
  const currentMonthTarget = round0(currentMonthlyTarget?.target_wan ?? sum(currentSalesRows, 'target_wan'));
  const annualTarget = round0(sum(rows.monthlyTargets ?? [], 'target_wan'));
  const yearRecovered = round0(sum(useRevenueDaily ? yearKpiRevenueRows : yearSalesRows, 'recovered_wan'));
  const operationsCost = round0((rows.channelCosts ?? []).reduce(
    (total, row) => total + num(row.operations_wan ?? row.investment_wan),
    0,
  ));
  const enabledChannelKeys = (rows.channels ?? []).map((row) => row.channel_key).filter(Boolean);
  const configuredLaborChannels = new Set((rows.channelCosts ?? [])
    .filter((row) => row.labor_wan != null && row.channel_key)
    .map((row) => row.channel_key));
  const hasCompleteChannelLabor = enabledChannelKeys.length > 0
    && enabledChannelKeys.every((channelKey) => configuredLaborChannels.has(channelKey));
  const marketingLaborCost = sum(
    (rows.laborCosts ?? []).filter((row) => row.cost_type === 'marketing'),
    'amount_wan',
  );
  const laborCost = round0(hasCompleteChannelLabor
    ? sum(rows.channelCosts ?? [], 'labor_wan') + marketingLaborCost
    : sum(rows.laborCosts ?? [], 'amount_wan'));
  const monthTargetGap = Math.max(0, currentMonthTarget - currentMonthRecovered);
  const kpi = {
    monthRecovered: currentMonthRecovered,
    monthTarget: currentMonthTarget,
    lastMonthRecovered: round0(sum(
      previousSalesRows.length ? previousSalesRows : previousRevenueRows,
      'recovered_wan',
    )),
    yearRecovered,
    yearTarget: annualTarget,
    lastYearSameRecovered: round0(sum(lastYearSalesRows, 'recovered_wan')),
    monthRefund,
    yearRefund,
    totalCost: operationsCost + laborCost,
    operationsCost,
    adCost: operationsCost,
    laborCost,
    received: currentMonthRecovered,
    receivable: monthTargetGap,
  };
  const kpiDerived = makeKpiDerived(kpi);
  const channels = makeChannelRows({
    channels: rows.channels ?? [],
    currentRecoveredRows,
    currentSalesRows,
    currentTargetRows: rows.channelTargets ?? [],
    yearlyRecovered: yearRecovered,
    annualTarget,
    monthRecoveredTotal: currentMonthRecovered,
    monthTargetTotal: currentMonthTarget,
    yearRecoveredRows: useRevenueDaily ? yearRevenueRows : yearSalesRows,
    yearTargetRows: rows.yearChannelTargets ?? [],
  });
  const operatingOverviewMetrics = makeOperatingMetrics({ kpiDerived, latestMonth, channelRows: channels });
  const deliveryRows = makeDeliveryRows(rows);
  const costTrend = makeCostTrend({
    channelCosts: rows.channelCostTrend ?? rows.channelCosts ?? [],
    laborCosts: rows.laborCostTrend ?? rows.laborCosts ?? [],
    channels: rows.channels ?? [],
    latestMonth,
  });
  const dailyRevenueRows = rows.useRevenueOrders
    ? rows.dailyRevenue ?? []
    : applyRefundsToRecoveredRows(rows.dailyRevenue ?? [], latestMonthRefundRows);
  return {
    source: 'mysql',
    generatedAt: new Date().toISOString(),
    meta: {
      businessMonth: latestMonth,
      businessAsOfDate: rows.businessAsOfDate || dashboardFactWindow(latestMonth).reportingDate,
      latestAvailableMonth,
      previousAvailableMonth,
      isHistorical: rows.isHistorical ?? latestMonth !== latestAvailableMonth,
      monthLabel: monthLabel(latestMonth),
      annualTarget,
    },
    kpi,
    kpiDerived,
    operatingOverviewMetrics,
    channels,
    revenueStructure: makeRevenueStructureRows(rows.revenueStructureRows ?? [], latestMonth, latestYear),
    channelRoi: makeChannelRoi({ channelRows: channels, channelCosts: rows.channelCosts ?? [] }),
    channelExpenseRatio: makeChannelExpenseRatio({ channelRows: channels, channelCosts: rows.channelCosts ?? [] }),
    channelSourceBreakdown: rows.channelSourceBreakdown ?? [],
    monthlyTrend: makeMonthlyTrend({ monthlyTargets: rows.monthlyTargets ?? [], recoveredRows, latestMonth, currentMonthTarget }),
    dailyRevenueTrend: makeDailyRevenueTrend(dailyRevenueRows),
    yearlyTrend: makeYearlyTrend({
      yearlyRecovered: applyRefundsToRecoveredRows(rows.yearlyRevenue ?? [], refundRows),
      yearlyTargets: rows.yearlyTargets ?? [],
      latestYear,
    }),
    costTrend,
    salesMemberRows: makeSalesMemberRows({
      salesRows: yearSalesRows,
      latestMonth,
      latestYear,
      useRevenueOrders: Boolean(rows.useRevenueOrders),
    }),
    versions: makeVersionRows(rows.versionSales ?? []),
    renewalRows: makeRenewalRows(rows.renewalRows ?? []),
    openingAccountMetrics: makeOpeningMetrics(rows.openingRows ?? []),
    computeOverview: makeComputeOverview(rows),
    computeUsageTrend: makeComputeTrend(rows),
    computeVersionConsumption: (rows.computeVersionConsumption ?? []).map((row) => ({ name: row.name, value: round0(row.value) })),
    computeUsageDistribution: (rows.computeUsageDistribution ?? []).map((row) => ({ name: row.name, value: round0(row.value) })),
    computeCustomerRows: makeComputeCustomerRows(rows),
    computeResourceHealth: makeComputeResourceHealth(rows),
    deliveryRows,
    detailRows: {
      revenue: rows.revenueDetailRows ?? [],
      revenueOrders: rows.revenueDetailRows ?? [],
      openings: rows.openingDetailRows ?? [],
      versions: makeVersionDetailRows(rows.versionDetailRows ?? []),
    },
  };
}

export function dbConfigFromEnv() {
  return {
    host: process.env.DB_HOST || process.env.MYSQL_HOST || DB_DEFAULTS.host,
    port: Number(process.env.DB_PORT || process.env.MYSQL_PORT || DB_DEFAULTS.port),
    user: process.env.DB_USERNAME || process.env.DB_USER || process.env.MYSQL_USER || 'root',
    password: process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || '',
    database: process.env.DB_NAME || process.env.DATABASE_NAME || DB_DEFAULTS.database,
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  };
}

async function queryRows(connection, sql, params = []) {
  const [rows] = await connection.execute(sql, params);
  return rows;
}

async function tableExists(connection, tableName) {
  const rows = await queryRows(
    connection,
    'SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1',
    [tableName],
  );
  return rows.length > 0;
}

async function revenueOrderRowsExist(connection, yearStart, yearEndExclusive) {
  if (!(await tableExists(connection, 'fact_revenue_order'))) return false;
  const rows = await queryRows(
    connection,
    'SELECT 1 FROM fact_revenue_order WHERE stat_date >= ? AND stat_date < ? LIMIT 1',
    [yearStart, yearEndExclusive],
  );
  return rows.length > 0;
}

async function revenueMonthlyRowsExist(connection, latestYear, latestAllowedMonth) {
  if (!(await tableExists(connection, 'fact_revenue_channel_monthly'))) return false;
  const rows = await queryRows(
    connection,
    "SELECT 1 FROM v_revenue_company_monthly_allocated WHERE `year_month` LIKE CONCAT(?, '%') AND `year_month` <= ? LIMIT 1",
    [latestYear, latestAllowedMonth],
  );
  return rows.length > 0;
}

async function loadLatestActualMonth(connection, now = Date.now()) {
  const dates = chinaReportingDates(now);
  const latestRows = await queryRows(
    connection,
    `SELECT MAX(actual_month) AS latestMonth
     FROM (
       SELECT DATE_FORMAT(MAX(stat_date), '%Y-%m') AS actual_month
       FROM v_revenue_gross_canonical
       WHERE stat_date < ?
       UNION ALL
       SELECT MAX(\`year_month\`) AS actual_month
       FROM v_revenue_refund_canonical
       WHERE refund_amount_yuan <> 0
         AND \`year_month\` <= ?
      ) actual_months`,
    [dates.today, dates.reportingDate.slice(0, 7)],
  );
  return latestRows[0]?.latestMonth || dates.reportingDate.slice(0, 7);
}

async function selectDashboardBusinessMonth(connection, { requestedMonth, now = Date.now() } = {}) {
  const latestAvailableMonth = await loadLatestActualMonth(connection, now);
  const businessMonth = requestedMonth == null
    ? latestAvailableMonth
    : validateDashboardMonth(requestedMonth, now);
  return { businessMonth, latestAvailableMonth };
}

export async function buildDashboardSnapshot(connection, { requestedMonth, now = Date.now() } = {}) {
  const { businessMonth: latestMonth, latestAvailableMonth } = await selectDashboardBusinessMonth(connection, { requestedMonth, now });
  const factWindow = dashboardFactWindow(latestMonth, now);
  const computeDates = chinaReportingDates(now);
  const openingWindow = chinaOpeningReportingWindow(now, latestMonth);
  const previousMonth = previousYearMonthValue(latestMonth);
  const previousAvailableMonth = previousYearMonthValue(latestAvailableMonth);
  const latestYear = String(latestMonth).slice(0, 4);
  const useRevenueOrders = await revenueOrderRowsExist(connection, factWindow.yearStart, factWindow.yearEndExclusive);
  const useRevenueMonthly = await revenueMonthlyRowsExist(connection, latestYear, latestMonth);
  const computeEndTimeExclusive = Math.floor(Date.parse(`${computeDates.today}T00:00:00+08:00`) / 1000);

  const [
    channels,
    salesMemberMonthly,
    revenueDaily,
    monthlyRevenueTotals,
    revenueStructureRows,
    dailyRevenue,
    yearlyRevenue,
    yearlyTargets,
    previousMonthSales,
    lastYearSales,
    monthlyTargets,
    channelTargets,
    yearChannelTargets,
    memberTargets,
    memberRecovered,
    channelCosts,
    laborCosts,
    channelCostTrend,
    laborCostTrend,
    refundRows,
    versionSales,
    renewalRows,
    openingRows,
    computeOverviewRows,
    computeUsageDaily,
    computeVersionConsumption,
    computeUsageDistribution,
    computeCustomerRows,
    computeResourceAggRows,
    deliveryRows,
    channelSourceBreakdown,
    revenueDetailRows,
    openingDetailRows,
    versionDetailRows,
  ] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_key, channel_name, zone_name FROM dim_channel WHERE is_enabled = 1 ORDER BY channel_id'),
    useRevenueOrders ? queryRows(connection, `
      SELECT *
      FROM (
        SELECT DATE_FORMAT(o.stat_date, '%Y-%m') AS \`year_month\`,
               o.staff_id,
               COALESCE(s.staff_name, o.sales_name_raw, CONCAT('销售', o.staff_id)) AS staff_name,
               ${STAFF_OR_FACT_CHANNEL_KEY_SQL} AS channel_key,
               COALESCE(c.channel_name, o.channel_name_raw, ${CHANNEL_NAME_BY_KEY_SQL(STAFF_OR_FACT_CHANNEL_KEY_SQL)}) AS channel_name,
               ROUND(SUM(o.sales_amount_yuan) / 10000, 2) AS recovered_wan
        FROM fact_revenue_order o
        LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
        LEFT JOIN dim_department d ON d.department_id = s.department_id
        LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
        WHERE o.stat_date >= ? AND o.stat_date < ?
        GROUP BY DATE_FORMAT(o.stat_date, '%Y-%m'), o.staff_id, s.staff_name, o.sales_name_raw,
                 ${STAFF_OR_FACT_CHANNEL_KEY_SQL},
                 COALESCE(c.channel_name, o.channel_name_raw, ${CHANNEL_NAME_BY_KEY_SQL(STAFF_OR_FACT_CHANNEL_KEY_SQL)})
      ) order_member_monthly
      WHERE staff_id IS NOT NULL AND channel_key IS NOT NULL
      ORDER BY \`year_month\`, staff_id
    `, [factWindow.yearStart, factWindow.yearEndExclusive]) : queryRows(connection, `
      SELECT *
      FROM (
        SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, r.staff_id, s.staff_name,
               ${STAFF_OR_FACT_CHANNEL_KEY_SQL} AS channel_key,
               COALESCE(c.channel_name, ${CHANNEL_NAME_BY_KEY_SQL(STAFF_OR_FACT_CHANNEL_KEY_SQL)}) AS channel_name,
               ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
        FROM v_revenue_gross_canonical r
        JOIN dim_staff s ON s.staff_id = r.staff_id
        LEFT JOIN dim_department d ON d.department_id = s.department_id
        LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
        WHERE r.stat_date >= ? AND r.stat_date < ?
        GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m'), r.staff_id, s.staff_name,
                 ${STAFF_OR_FACT_CHANNEL_KEY_SQL},
                 COALESCE(c.channel_name, ${CHANNEL_NAME_BY_KEY_SQL(STAFF_OR_FACT_CHANNEL_KEY_SQL)})
      ) member_monthly
      WHERE channel_key IS NOT NULL
      ORDER BY \`year_month\`, staff_id
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
    queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m'), c.channel_key
      ORDER BY \`year_month\`, c.channel_key
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
    useRevenueMonthly ? queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m')
      ORDER BY \`year_month\`
    `, [factWindow.yearStart, factWindow.yearEndExclusive]) : Promise.resolve([]),
    useRevenueMonthly ? queryRows(connection, `
      SELECT \`year_month\`, 'special' AS structure_key,
             COALESCE(source_name_raw, '特殊渠道') AS structure_name,
             ROUND(SUM(net_amount_yuan) / 10000, 2) AS recovered_wan
      FROM fact_revenue_channel_monthly
      WHERE \`year_month\` LIKE CONCAT(?, '%')
        AND \`year_month\` <= ?
        AND record_level = 'structure'
      GROUP BY \`year_month\`, COALESCE(source_name_raw, '特殊渠道')
      ORDER BY \`year_month\`, structure_name
    `, [latestYear, latestMonth]) : Promise.resolve([]),
    useRevenueOrders ? queryRows(connection, `
      SELECT DATE_FORMAT(o.stat_date, '%Y-%m-%d') AS day_key,
             DATE_FORMAT(o.stat_date, '%Y-%m') AS \`year_month\`,
             ${STAFF_OR_FACT_CHANNEL_KEY_SQL} AS channel_key,
             ROUND(SUM(o.net_amount_yuan) / 10000, 2) AS recovered_wan
      FROM fact_revenue_order o
      LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
      LEFT JOIN dim_department d ON d.department_id = s.department_id
      LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY DATE_FORMAT(o.stat_date, '%Y-%m-%d'), DATE_FORMAT(o.stat_date, '%Y-%m'),
               ${STAFF_OR_FACT_CHANNEL_KEY_SQL}
      HAVING channel_key IS NOT NULL
      ORDER BY day_key, channel_key
    `, [factWindow.monthStart, factWindow.monthEndExclusive]) : useRevenueMonthly ? Promise.resolve([]) : queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m-%d') AS day_key,
             DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m-%d'), DATE_FORMAT(r.stat_date, '%Y-%m'), c.channel_key
      ORDER BY day_key, c.channel_key
    `, [factWindow.monthStart, factWindow.monthEndExclusive]),
    queryRows(connection, `
      SELECT YEAR(r.stat_date) AS \`year\`, DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date < ?
      GROUP BY YEAR(r.stat_date), DATE_FORMAT(r.stat_date, '%Y-%m'), c.channel_key
      ORDER BY \`year\`, \`year_month\`, c.channel_key
    `, [factWindow.yearEndExclusive]),
    queryRows(connection, `
      SELECT LEFT(t.\`year_month\`, 4) AS \`year\`,
             ROUND(SUM(t.target_amount_yuan) / 10000, 2) AS target_wan
      FROM v_target_monthly_effective t
      WHERE t.staff_id IS NULL
        AND LEFT(t.\`year_month\`, 4) <= ?
      GROUP BY LEFT(t.\`year_month\`, 4)
      ORDER BY \`year\`
    `, [latestYear]),
    queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m'), c.channel_key
    `, [factWindow.previousMonthStart, factWindow.previousMonthEndExclusive]),
    queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date >= ? AND r.stat_date < ?
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m'), c.channel_key
    `, [factWindow.previousYearStart, factWindow.previousYearEndExclusive]),
    queryRows(connection, `
      SELECT t.\`year_month\`,
             ROUND(SUM(t.target_amount_yuan) / 10000, 2) AS target_wan,
             SUM(t.target_opening_count) AS opening_target,
             SUM(t.target_order_count) AS order_target
      FROM v_target_monthly_effective t
      WHERE t.\`year_month\` LIKE CONCAT(?, '%')
        AND t.staff_id IS NULL
      GROUP BY t.\`year_month\`
      ORDER BY t.\`year_month\`
    `, [latestYear]),
    queryRows(connection, `
      SELECT c.channel_key, ROUND(SUM(t.target_amount_yuan) / 10000, 2) AS target_wan
      FROM v_target_monthly_effective t
      LEFT JOIN dim_channel c ON c.channel_id = t.channel_id
      WHERE t.\`year_month\` = ?
        AND t.staff_id IS NULL
      GROUP BY c.channel_key
      HAVING channel_key IS NOT NULL
    `, [latestMonth]),
    queryRows(connection, `
      SELECT c.channel_key, ROUND(SUM(t.target_amount_yuan) / 10000, 2) AS target_wan
      FROM v_target_monthly_effective t
      LEFT JOIN dim_channel c ON c.channel_id = t.channel_id
      WHERE t.\`year_month\` LIKE CONCAT(?, '%')
        AND t.staff_id IS NULL
      GROUP BY c.channel_key
      HAVING channel_key IS NOT NULL
    `, [latestYear]),
    queryRows(connection, `
      SELECT t.\`year_month\`, d.department_id, d.department_name,
             c.channel_key,
             ROUND(SUM(t.target_amount_yuan) / 10000, 2) AS target_wan
      FROM v_target_monthly_effective t
      JOIN dim_department d ON d.department_id = t.department_id
      LEFT JOIN dim_channel c ON c.channel_id = t.channel_id
      WHERE t.\`year_month\` LIKE CONCAT(?, '%')
        AND t.staff_id IS NULL
      GROUP BY t.\`year_month\`, d.department_id, d.department_name, c.channel_key
      HAVING channel_key IS NOT NULL
      ORDER BY t.\`year_month\`, channel_key, d.department_id
    `, [latestYear]),
    queryRows(connection, `
      SELECT DATE_FORMAT(r.stat_date, '%Y-%m') AS \`year_month\`, d.department_id, d.department_name,
             c.channel_key,
             ROUND(SUM(r.recovered_amount_yuan) / 10000, 2) AS recovered_wan
      FROM v_revenue_gross_canonical r
      JOIN dim_department d ON d.department_id = r.department_id
      LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
      WHERE r.stat_date >= ? AND r.stat_date < ?
        AND d.is_enabled = 1
      GROUP BY DATE_FORMAT(r.stat_date, '%Y-%m'), d.department_id, d.department_name, c.channel_key
      ORDER BY \`year_month\`, channel_key, d.department_id
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
    queryRows(connection, `
      SELECT c.channel_key,
             ROUND(cost.operations_amount_yuan / 10000, 2) AS operations_wan,
             ROUND(cost.labor_amount_yuan / 10000, 2) AS labor_wan
      FROM biz_channel_cost_monthly cost
      JOIN dim_channel c ON c.channel_id = cost.channel_id
      WHERE cost.\`year_month\` = ?
    `, [latestMonth]),
    queryRows(connection, `
      SELECT cost_type, ROUND(amount_yuan / 10000, 2) AS amount_wan
      FROM biz_labor_cost_monthly
      WHERE \`year_month\` = ?
    `, [latestMonth]),
    queryRows(connection, `
      SELECT cost.\`year_month\`, c.channel_key,
             ROUND(SUM(cost.operations_amount_yuan) / 10000, 2) AS operations_wan,
             ROUND(SUM(cost.labor_amount_yuan) / 10000, 2) AS labor_wan
      FROM biz_channel_cost_monthly cost
      JOIN dim_channel c ON c.channel_id = cost.channel_id
      WHERE cost.\`year_month\` LIKE CONCAT(?, '%')
        AND cost.\`year_month\` <= ?
      GROUP BY cost.\`year_month\`, c.channel_key
      ORDER BY cost.\`year_month\`, c.channel_key
    `, [latestYear, latestMonth]),
    queryRows(connection, `
      SELECT \`year_month\`, cost_type, ROUND(SUM(amount_yuan) / 10000, 2) AS amount_wan
      FROM biz_labor_cost_monthly
      WHERE \`year_month\` LIKE CONCAT(?, '%')
        AND \`year_month\` <= ?
      GROUP BY \`year_month\`, cost_type
      ORDER BY \`year_month\`, cost_type
    `, [latestYear, latestMonth]),
    queryRows(connection, `
      SELECT refund.\`year_month\`, c.channel_key,
             ROUND(SUM(refund.refund_amount_yuan) / 10000, 2) AS refund_wan
      FROM v_revenue_refund_canonical refund
      LEFT JOIN dim_channel c ON c.channel_id = refund.channel_id
      WHERE refund.\`year_month\` <= ?
      GROUP BY refund.\`year_month\`, c.channel_key
      ORDER BY refund.\`year_month\`, c.channel_key
    `, [latestMonth]),
    useRevenueOrders ? queryRows(connection, `
      SELECT v.version_key,
             COALESCE(v.version_name, o.version_name_raw, '未标记版本') AS version_name,
             COALESCE(v.standard_price_yuan, AVG(NULLIF(o.price_amount_yuan, 0)), 0) AS standard_price_yuan,
             ${STAFF_OR_FACT_CHANNEL_KEY_SQL} AS channel_key,
             COUNT(*) AS units,
             ROUND(SUM(o.net_amount_yuan) / 10000, 2) AS recovered_wan,
             NULL AS mom_rate,
             0 AS current_renewal_due,
             0 AS current_renewal_paid
      FROM fact_revenue_order o
      LEFT JOIN dim_product_version v ON v.version_id = o.version_id
      LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
      LEFT JOIN dim_department d ON d.department_id = s.department_id
      LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY v.version_key, COALESCE(v.version_name, o.version_name_raw, '未标记版本'),
               v.standard_price_yuan, ${STAFF_OR_FACT_CHANNEL_KEY_SQL}
      ORDER BY recovered_wan DESC
    `, [factWindow.monthStart, factWindow.monthEndExclusive]) : queryRows(connection, `
      SELECT v.version_key, v.version_name, v.standard_price_yuan, c.channel_key,
             f.units,
             f.recovered_wan,
             f.mom_rate,
             COALESCE(r.current_renewal_due, 0) AS current_renewal_due,
             COALESCE(r.current_renewal_paid, 0) AS current_renewal_paid
      FROM (
        SELECT version_id, channel_id,
               SUM(units) AS units,
               ROUND(SUM(recovered_amount_yuan) / 10000, 2) AS recovered_wan,
               MAX(mom_rate) AS mom_rate
        FROM fact_version_sales_daily
        WHERE stat_date >= ? AND stat_date < ?
        GROUP BY version_id, channel_id
      ) f
      JOIN dim_product_version v ON v.version_id = f.version_id
      LEFT JOIN dim_channel c ON c.channel_id = f.channel_id
      LEFT JOIN (
        SELECT version_id, channel_id,
               SUM(due_count) AS current_renewal_due,
               SUM(renewed_count) AS current_renewal_paid
        FROM fact_renewal_daily
        WHERE stat_date >= ? AND stat_date < ?
        GROUP BY version_id, channel_id
      ) r ON r.version_id = f.version_id AND r.channel_id = f.channel_id
      ORDER BY f.recovered_wan DESC
    `, [
      factWindow.monthStart,
      factWindow.monthEndExclusive,
      factWindow.monthStart,
      factWindow.monthEndExclusive,
    ]),
    queryRows(connection, `
      SELECT *
      FROM (
        SELECT 'month' AS period_kind, c.channel_key, c.channel_name, v.version_key,
               cur.due_count, cur.renewed_count, cur.renewal_wan,
               COALESCE(p.prev_due_count, 0) AS prev_due_count,
               COALESCE(p.prev_renewed_count, 0) AS prev_renewed_count
        FROM (
          SELECT channel_id, version_id,
                 SUM(due_count) AS due_count,
                 SUM(renewed_count) AS renewed_count,
                 ROUND(SUM(renewal_amount_yuan) / 10000, 2) AS renewal_wan
          FROM fact_renewal_daily
          WHERE stat_date >= ? AND stat_date < ?
          GROUP BY channel_id, version_id
        ) cur
        LEFT JOIN dim_channel c ON c.channel_id = cur.channel_id
        LEFT JOIN dim_product_version v ON v.version_id = cur.version_id
        LEFT JOIN (
          SELECT channel_id, version_id,
                 SUM(due_count) AS prev_due_count,
                 SUM(renewed_count) AS prev_renewed_count
          FROM fact_renewal_daily
          WHERE stat_date >= ? AND stat_date < ?
          GROUP BY channel_id, version_id
        ) p ON p.channel_id = cur.channel_id AND p.version_id = cur.version_id

        UNION ALL

        SELECT 'year' AS period_kind, c.channel_key, c.channel_name, v.version_key,
               cur.due_count, cur.renewed_count, cur.renewal_wan,
               COALESCE(p.prev_due_count, 0) AS prev_due_count,
               COALESCE(p.prev_renewed_count, 0) AS prev_renewed_count
        FROM (
          SELECT channel_id, version_id,
                 SUM(due_count) AS due_count,
                 SUM(renewed_count) AS renewed_count,
                 ROUND(SUM(renewal_amount_yuan) / 10000, 2) AS renewal_wan
          FROM fact_renewal_daily
          WHERE stat_date >= ? AND stat_date < ?
          GROUP BY channel_id, version_id
        ) cur
        LEFT JOIN dim_channel c ON c.channel_id = cur.channel_id
        LEFT JOIN dim_product_version v ON v.version_id = cur.version_id
        LEFT JOIN (
          SELECT channel_id, version_id,
                 SUM(due_count) AS prev_due_count,
                 SUM(renewed_count) AS prev_renewed_count
          FROM fact_renewal_daily
          WHERE stat_date >= ? AND stat_date < ?
          GROUP BY channel_id, version_id
        ) p ON p.channel_id = cur.channel_id AND p.version_id = cur.version_id

        UNION ALL

        SELECT 'day' AS period_kind, c.channel_key, c.channel_name, v.version_key,
               cur.due_count, cur.renewed_count, cur.renewal_wan,
               COALESCE(p.prev_due_count, 0) AS prev_due_count,
               COALESCE(p.prev_renewed_count, 0) AS prev_renewed_count
        FROM (
          SELECT channel_id, version_id,
                 SUM(due_count) AS due_count,
                 SUM(renewed_count) AS renewed_count,
                 ROUND(SUM(renewal_amount_yuan) / 10000, 2) AS renewal_wan
          FROM fact_renewal_daily
          WHERE stat_date = ?
          GROUP BY channel_id, version_id
        ) cur
        LEFT JOIN dim_channel c ON c.channel_id = cur.channel_id
        LEFT JOIN dim_product_version v ON v.version_id = cur.version_id
        LEFT JOIN (
          SELECT channel_id, version_id,
                 SUM(due_count) AS prev_due_count,
                 SUM(renewed_count) AS prev_renewed_count
          FROM fact_renewal_daily
          WHERE stat_date = ?
          GROUP BY channel_id, version_id
        ) p ON p.channel_id = cur.channel_id AND p.version_id = cur.version_id
      ) renewal_periods
      ORDER BY period_kind, renewal_wan DESC
    `, [
      factWindow.monthStart,
      factWindow.monthEndExclusive,
      factWindow.previousMonthStart,
      factWindow.previousMonthEndExclusive,
      factWindow.yearStart,
      factWindow.yearEndExclusive,
      factWindow.previousYearStart,
      factWindow.previousYearEndExclusive,
      factWindow.reportingDate,
      factWindow.previousDate,
    ]),
    queryRows(connection, `
      SELECT 'monthOpenings' AS metric, SUM(opening_count) AS value,
             (SELECT COALESCE(SUM(opening_count), 0)
              FROM fact_opening_account_daily
              WHERE stat_date >= ? AND stat_date < ?) AS previous
      FROM fact_opening_account_daily
      WHERE stat_date >= ? AND stat_date < ?
      UNION ALL
      SELECT 'yesterdayOpenings' AS metric, SUM(opening_count) AS value,
             (SELECT COALESCE(SUM(opening_count), 0) FROM fact_opening_account_daily
              WHERE stat_date = ?) AS previous
      FROM fact_opening_account_daily
      WHERE stat_date = ?
    `, [
      openingWindow.previousMonthStart,
      openingWindow.previousMonthEndExclusive,
      openingWindow.currentMonthStart,
      openingWindow.currentMonthEndExclusive,
      openingWindow.previousDate,
      openingWindow.reportingDate,
    ]),
    queryRows(connection, `
      WITH reporting_boundary AS (
        SELECT ? AS end_time_exclusive, CAST(? AS DATE) AS today
      ), latest_usage_day AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_usage_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      ), latest_customer_day AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_customer_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      )
      SELECT
        COALESCE(
          (SELECT p.total_points FROM fact_compute_platform_period p
           WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY p.end_time DESC LIMIT 1),
          (SELECT u.capacity_points FROM fact_compute_usage_daily u
           WHERE u.stat_date = (SELECT stat_date FROM latest_usage_day) LIMIT 1)
        ) AS total_capacity,
        COALESCE(
          (SELECT p.incr_points FROM fact_compute_platform_period p
           WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY p.end_time DESC LIMIT 1),
          (SELECT COALESCE(SUM(u.added_points), 0) FROM fact_compute_usage_daily u
           WHERE u.stat_date < (SELECT today FROM reporting_boundary))
        ) AS added_capacity,
        COALESCE(
          (SELECT p.deduct_points FROM fact_compute_platform_period p
           WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY p.end_time DESC LIMIT 1),
          (SELECT COALESCE(SUM(u.usage_points), 0) FROM fact_compute_usage_daily u
           WHERE u.stat_date < (SELECT today FROM reporting_boundary))
        ) AS consumed_capacity,
        COALESCE(
          (SELECT s.customer_num FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COUNT(DISTINCT customer_phone_masked) FROM fact_compute_customer_daily
           WHERE stat_date = (SELECT stat_date FROM latest_customer_day))
        ) AS customer_count,
        COALESCE(
          (SELECT s.deduct_points FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COALESCE(SUM(usage_points), 0) FROM fact_compute_customer_daily
           WHERE stat_date = (SELECT stat_date FROM latest_customer_day))
        ) AS customer_usage,
        COALESCE(
          (SELECT s.pool_points FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COALESCE(SUM(balance_points), 0) FROM fact_compute_customer_daily
           WHERE stat_date = (SELECT stat_date FROM latest_customer_day))
        ) AS customer_balance,
        COALESCE(
          (SELECT s.customer_total FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COUNT(DISTINCT customer_phone_masked) FROM fact_compute_customer_daily
           WHERE stat_date < (SELECT today FROM reporting_boundary))
        ) AS total_customers,
        COALESCE(
          (SELECT s.new_customer_num FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COUNT(*) FROM fact_compute_customer_daily latest
         WHERE latest.stat_date = (SELECT stat_date FROM latest_customer_day)
           AND latest.customer_phone_masked IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM fact_compute_customer_daily earlier
             WHERE earlier.customer_phone_masked = latest.customer_phone_masked
               AND earlier.stat_date < latest.stat_date
            ))
        ) AS new_customers,
        COALESCE(
          (SELECT s.new_shop_num FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT COUNT(DISTINCT latest.customer_name) FROM fact_compute_customer_daily latest
         WHERE latest.stat_date = (SELECT stat_date FROM latest_customer_day)
           AND latest.customer_name IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM fact_compute_customer_daily earlier
             WHERE earlier.customer_name = latest.customer_name
               AND earlier.stat_date < latest.stat_date
            ))
        ) AS new_stores,
        COALESCE(
          (SELECT s.avg_ai_reply_rate FROM fact_compute_customer_summary_period s
           WHERE s.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
           ORDER BY s.end_time DESC LIMIT 1),
          (SELECT ROUND(AVG(average_reply_rate), 1) FROM fact_compute_customer_daily
           WHERE stat_date = (SELECT stat_date FROM latest_customer_day))
        ) AS average_reply_rate
    `, [computeEndTimeExclusive, computeDates.today]),
    queryRows(connection, `
      SELECT stat_date, usage_points, added_points, capacity_points, target_points
      FROM fact_compute_usage_daily
      WHERE stat_date < ?
      ORDER BY stat_date
    `, [computeDates.today]),
    queryRows(connection, `
      WITH reporting_boundary AS (
        SELECT ? AS end_time_exclusive, CAST(? AS DATE) AS today
      ), latest_period AS (
        SELECT MAX(end_time) AS end_time
        FROM fact_compute_level_deduct_period
        WHERE end_time < (SELECT end_time_exclusive FROM reporting_boundary)
      ), latest_daily AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_version_consumption_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      )
      SELECT l.level_name AS name, d.deduct_points AS value
      FROM fact_compute_level_deduct_period d
      JOIN dim_compute_level l ON l.level = d.level
      WHERE d.end_time = (SELECT end_time FROM latest_period)
        AND d.level <> 1
      UNION ALL
      SELECT version_name AS name, consumption_weight AS value
      FROM fact_compute_version_consumption_daily
      WHERE stat_date = (SELECT stat_date FROM latest_daily)
        AND NOT EXISTS (SELECT 1 FROM latest_period WHERE end_time IS NOT NULL)
      ORDER BY value DESC
    `, [computeEndTimeExclusive, computeDates.today]),
    queryRows(connection, `
      WITH reporting_boundary AS (
        SELECT ? AS end_time_exclusive, CAST(? AS DATE) AS today
      ), latest_period AS (
        SELECT MAX(end_time) AS end_time
        FROM fact_compute_usage_range_period
        WHERE end_time < (SELECT end_time_exclusive FROM reporting_boundary)
      ), latest_daily AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_usage_distribution_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      )
      SELECT usage_range AS name, customer_count AS value
      FROM fact_compute_usage_range_period
      WHERE end_time = (SELECT end_time FROM latest_period)
      UNION ALL
      SELECT b.bucket_name AS name, d.customer_weight AS value
      FROM fact_compute_usage_distribution_daily d
      JOIN dim_compute_usage_bucket b ON b.bucket_key = d.bucket_key
      WHERE d.stat_date = (SELECT stat_date FROM latest_daily)
        AND NOT EXISTS (SELECT 1 FROM latest_period WHERE end_time IS NOT NULL)
      ORDER BY name
    `, [computeEndTimeExclusive, computeDates.today]),
    queryRows(connection, `
      WITH reporting_boundary AS (
        SELECT CAST(? AS DATE) AS today
      ), latest_snapshot AS (
        SELECT MAX(snapshot_date) AS snapshot_date
        FROM fact_compute_customer_snapshot
        WHERE snapshot_date < (SELECT today FROM reporting_boundary)
      ), latest_daily AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_customer_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      )
      SELECT s.phone AS phone, s.nick_name AS owner,
             COALESCE(l.level_name, '') AS accountType,
             s.deduct_points AS \`usage\`, s.pool_points AS balance, s.avg_ai_reply_rate AS averageReplyRate,
             COALESCE(s.sales_manager, '') AS salesOwner, COALESCE(s.customer_manager, '') AS successOwner,
             s.video_deduct_points AS videoUsage, s.voc_deduct_points AS vocUsage
      FROM fact_compute_customer_snapshot s
      LEFT JOIN dim_compute_level l ON l.level = s.level
      WHERE s.snapshot_date = (SELECT snapshot_date FROM latest_snapshot)
      UNION ALL
      SELECT customer_phone_masked AS phone, customer_name AS owner, account_type AS accountType,
             usage_points AS \`usage\`, balance_points AS balance, average_reply_rate AS averageReplyRate,
             '' AS salesOwner, '' AS successOwner, 0 AS videoUsage, 0 AS vocUsage
      FROM fact_compute_customer_daily
      WHERE stat_date = (SELECT stat_date FROM latest_daily)
        AND NOT EXISTS (SELECT 1 FROM latest_snapshot WHERE snapshot_date IS NOT NULL)
      ORDER BY \`usage\` DESC
      LIMIT 20
    `, [computeDates.today]),
    queryRows(connection, `
      WITH reporting_boundary AS (
        SELECT ? AS end_time_exclusive, CAST(? AS DATE) AS today
      ), latest_usage_day AS (
        SELECT MAX(stat_date) AS stat_date
        FROM fact_compute_usage_daily
        WHERE stat_date < (SELECT today FROM reporting_boundary)
      )
      SELECT
        (SELECT p.deduct_points FROM fact_compute_platform_period p
         WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY p.end_time DESC LIMIT 1) AS platform_deduct,
        (SELECT p.reply_intercept_deduct_points FROM fact_compute_platform_period p
         WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY p.end_time DESC LIMIT 1) AS reply_intercept_deduct,
        (SELECT p.dialogue_test_deduct_points FROM fact_compute_platform_period p
         WHERE p.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY p.end_time DESC LIMIT 1) AS dialogue_test_deduct,
        (SELECT c.deduct_points FROM fact_compute_customer_summary_period c
         WHERE c.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY c.end_time DESC LIMIT 1) AS customer_deduct,
        (SELECT c.voc_deduct_points FROM fact_compute_customer_summary_period c
         WHERE c.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY c.end_time DESC LIMIT 1) AS customer_voc_deduct,
        (SELECT c.video_deduct_points FROM fact_compute_customer_summary_period c
         WHERE c.end_time < (SELECT end_time_exclusive FROM reporting_boundary)
         ORDER BY c.end_time DESC LIMIT 1) AS customer_video_deduct,
        SUM(d.ocr_deduct_points) AS ocr_deduct,
        SUM(d.voc_deduct_points) AS voc_deduct,
        SUM(d.video_deduct_points) AS video_deduct,
        SUM(d.reply_intercept_deduct_points) AS daily_reply_intercept_deduct,
        SUM(d.dialogue_test_deduct_points) AS daily_dialogue_test_deduct
      FROM fact_compute_usage_daily d
      WHERE d.stat_date >= DATE_SUB((SELECT stat_date FROM latest_usage_day), INTERVAL 29 DAY)
        AND d.stat_date < (SELECT today FROM reporting_boundary)
    `, [computeEndTimeExclusive, computeDates.today]),
    queryRows(connection, `
      SELECT d.engineer_id, COALESCE(s.staff_name, CONCAT('工程师', d.engineer_id)) AS engineer_name,
             COUNT(*) AS delivered_count,
             COALESCE(MAX(t.target_count), 0) AS target_count,
             ROUND(SUM(d.order_price_yuan) / 10000, 2) AS value_wan
      FROM fact_delivery_order d
      LEFT JOIN dim_staff s ON s.staff_id = d.engineer_id
      LEFT JOIN biz_delivery_target_monthly t ON t.engineer_id = d.engineer_id AND t.\`year_month\` = DATE_FORMAT(d.delivery_date, '%Y-%m')
      WHERE d.delivery_date >= ? AND d.delivery_date < ?
      GROUP BY d.engineer_id, s.staff_name
    `, [factWindow.monthStart, factWindow.monthEndExclusive]),
    useRevenueOrders ? queryRows(connection, `
      SELECT sourceKey, sourceName, channelKey,
        ROUND(SUM(net_amount_yuan) / 10000, 2) AS recovered,
        COUNT(*) AS dealCount,
        COUNT(DISTINCT customerKey) AS customerCount,
        DATE_FORMAT(MIN(stat_date), '%Y-%m-%d') AS periodStart,
        DATE_FORMAT(MAX(stat_date), '%Y-%m-%d') AS periodEnd
      FROM (
        SELECT
          COALESCE(CAST(cs.source_id AS CHAR), CONCAT('source-', COALESCE(NULLIF(TRIM(o.channel_name_raw), ''), 'unmarked'))) AS sourceKey,
          COALESCE(cs.source_name, NULLIF(TRIM(o.channel_name_raw), ''), '未标注') AS sourceName,
          COALESCE(${STAFF_OR_FACT_CHANNEL_KEY_SQL}, '') AS channelKey,
          o.net_amount_yuan,
          COALESCE(NULLIF(TRIM(o.customer_name), ''), NULLIF(TRIM(o.wechat_group_name), ''), o.order_no) AS customerKey,
          o.stat_date
        FROM fact_revenue_order o
        LEFT JOIN dim_channel_source cs ON cs.source_id = o.channel_source_id
        LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
        LEFT JOIN dim_department d ON d.department_id = s.department_id
        LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
        WHERE o.stat_date >= ? AND o.stat_date < ?
      ) source_orders
      GROUP BY sourceKey, sourceName, channelKey
      ORDER BY recovered DESC, dealCount DESC
    `, [factWindow.monthStart, factWindow.monthEndExclusive]) : Promise.resolve([]),
    useRevenueMonthly ? queryRows(connection, `
      SELECT
        CONCAT(m.\`year_month\`, '-01') AS \`date\`,
        m.\`year_month\` AS yearMonth,
        LEFT(m.\`year_month\`, 4) AS \`year\`,
        COALESCE(c.channel_key, '') AS channelKey,
        'monthly_channel_summary' AS orderType,
        ROUND((m.gross_amount_yuan - COALESCE(refund.refund_amount_yuan, 0)) / 10000, 2) AS \`value\`,
        ROUND(m.gross_amount_yuan / 10000, 2) AS salesAmount,
        '' AS orderNo,
        '' AS salesName,
        '' AS customerName,
        '' AS groupName,
        '' AS systemOwnerName,
        '' AS versionName,
        0 AS price,
        ROUND(COALESCE(refund.refund_amount_yuan, 0) / 10000, 2) AS refund,
        COALESCE(m.source_name_raw, c.channel_name, '') AS channelName,
        '' AS remark,
        '' AS otherNote,
        m.source_sheet AS sourceSheet,
        m.source_row_no AS sourceRowNo
      FROM v_revenue_company_monthly_allocated m
      LEFT JOIN dim_channel c ON c.channel_id = m.channel_id
      LEFT JOIN v_revenue_refund_canonical refund
        ON refund.\`year_month\` = m.\`year_month\`
       AND refund.channel_id <=> m.channel_id
      WHERE m.\`year_month\` LIKE CONCAT(?, '%')
        AND m.\`year_month\` <= ?
      ORDER BY m.\`year_month\`, m.source_id
    `, [latestYear, latestMonth]) : useRevenueOrders ? queryRows(connection, `
      SELECT
        DATE_FORMAT(o.stat_date, '%Y-%m-%d') AS \`date\`,
        DATE_FORMAT(o.stat_date, '%Y-%m') AS yearMonth,
        CAST(YEAR(o.stat_date) AS CHAR) AS \`year\`,
        COALESCE(${STAFF_OR_FACT_CHANNEL_KEY_SQL}, '') AS channelKey,
        COALESCE(o.order_type, 'self_operated') AS orderType,
        ROUND(o.net_amount_yuan / 10000, 2) AS \`value\`,
        ROUND(o.sales_amount_yuan / 10000, 2) AS salesAmount,
        o.order_no AS orderNo,
        COALESCE(s.staff_name, o.sales_name_raw, '') AS salesName,
        COALESCE(o.customer_name, '') AS customerName,
        COALESCE(o.wechat_group_name, '') AS groupName,
        COALESCE(o.system_owner_name, '') AS systemOwnerName,
        COALESCE(v.version_name, o.version_name_raw, '') AS versionName,
        ROUND(COALESCE(o.price_amount_yuan, 0) / 10000, 2) AS price,
        ROUND(COALESCE(o.refund_amount_yuan, 0) / 10000, 2) AS refund,
        COALESCE(o.channel_name_raw, c.channel_name, ${CHANNEL_NAME_BY_KEY_SQL(STAFF_OR_FACT_CHANNEL_KEY_SQL)}, '') AS channelName,
        COALESCE(o.remark, '') AS remark,
        COALESCE(o.other_note, '') AS otherNote,
        COALESCE(o.source_sheet, '') AS sourceSheet,
        o.source_row_no AS sourceRowNo
      FROM fact_revenue_order o
      LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
      LEFT JOIN dim_department d ON d.department_id = s.department_id
      LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
      LEFT JOIN dim_product_version v ON v.version_id = o.version_id
      WHERE o.stat_date >= ? AND o.stat_date < ?
      ORDER BY o.stat_date, o.order_id
    `, [factWindow.yearStart, factWindow.yearEndExclusive]) : queryRows(connection, `
      WITH revenue_detail AS (
        SELECT r.stat_date, COALESCE(c.channel_key, '') AS channel_key, r.order_type,
               SUM(r.recovered_amount_yuan) AS gross_yuan
        FROM v_revenue_gross_canonical r
        LEFT JOIN dim_channel c ON c.channel_id = r.channel_id
        WHERE r.stat_date >= ? AND r.stat_date < ?
        GROUP BY r.stat_date, c.channel_key, r.order_type
      ), monthly_gross AS (
        SELECT DATE_FORMAT(stat_date, '%Y-%m') AS \`year_month\`, channel_key, SUM(gross_yuan) AS gross_yuan
        FROM revenue_detail
        GROUP BY DATE_FORMAT(stat_date, '%Y-%m'), channel_key
      ), monthly_refund AS (
        SELECT refund.\`year_month\`, COALESCE(c.channel_key, '') AS channel_key,
               SUM(refund.refund_amount_yuan) AS refund_yuan
        FROM v_revenue_refund_canonical refund
        LEFT JOIN dim_channel c ON c.channel_id = refund.channel_id
        GROUP BY refund.\`year_month\`, COALESCE(c.channel_key, '')
      ), allocated_detail AS (
        SELECT detail.*,
               CASE WHEN monthly.gross_yuan <> 0
                 THEN COALESCE(refund.refund_yuan, 0) * detail.gross_yuan / monthly.gross_yuan
                 ELSE 0
               END AS allocated_refund_yuan
        FROM revenue_detail detail
        JOIN monthly_gross monthly
          ON monthly.\`year_month\` = DATE_FORMAT(detail.stat_date, '%Y-%m')
         AND monthly.channel_key = detail.channel_key
        LEFT JOIN monthly_refund refund
          ON refund.\`year_month\` = monthly.\`year_month\`
         AND refund.channel_key = monthly.channel_key
      )
      SELECT DATE_FORMAT(stat_date, '%Y-%m-%d') AS \`date\`,
             DATE_FORMAT(stat_date, '%Y-%m') AS yearMonth,
             CAST(YEAR(stat_date) AS CHAR) AS \`year\`,
             channel_key AS channelKey,
             order_type AS orderType,
             ROUND((gross_yuan - allocated_refund_yuan) / 10000, 2) AS \`value\`,
             ROUND(gross_yuan / 10000, 2) AS grossValue,
             ROUND(allocated_refund_yuan / 10000, 2) AS refund
      FROM allocated_detail
      ORDER BY stat_date, channel_key, order_type
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
    queryRows(connection, `
      SELECT
        DATE_FORMAT(o.stat_date, '%Y-%m-%d') AS \`date\`,
        DATE_FORMAT(o.stat_date, '%Y-%m') AS yearMonth,
        CAST(YEAR(o.stat_date) AS CHAR) AS \`year\`,
        COALESCE(c.channel_key, '') AS channelKey,
        SUM(o.opening_count) AS \`value\`
      FROM fact_opening_account_daily o
      LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY o.stat_date, c.channel_key
      ORDER BY o.stat_date, c.channel_key
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
    useRevenueOrders ? queryRows(connection, `
      SELECT
        DATE_FORMAT(o.stat_date, '%Y-%m-%d') AS \`date\`,
        DATE_FORMAT(o.stat_date, '%Y-%m') AS yearMonth,
        CAST(YEAR(o.stat_date) AS CHAR) AS \`year\`,
        COALESCE(${STAFF_OR_FACT_CHANNEL_KEY_SQL}, '') AS channelKey,
        v.version_key AS versionKey,
        COALESCE(v.version_name, o.version_name_raw, '未标记版本') AS versionName,
        COALESCE(v.standard_price_yuan, AVG(NULLIF(o.price_amount_yuan, 0)), 0) AS price,
        COUNT(*) AS units,
        ROUND(SUM(o.net_amount_yuan) / 10000, 2) AS recovered
      FROM fact_revenue_order o
      LEFT JOIN dim_product_version v ON v.version_id = o.version_id
      LEFT JOIN dim_staff s ON s.staff_id = o.staff_id
      LEFT JOIN dim_department d ON d.department_id = s.department_id
      LEFT JOIN dim_channel c ON c.channel_id = o.channel_id
      WHERE o.stat_date >= ? AND o.stat_date < ?
      GROUP BY o.stat_date, COALESCE(${STAFF_OR_FACT_CHANNEL_KEY_SQL}, ''),
               v.version_key, COALESCE(v.version_name, o.version_name_raw, '未标记版本'),
               v.standard_price_yuan
      ORDER BY o.stat_date, channelKey, v.version_key
    `, [factWindow.yearStart, factWindow.yearEndExclusive]) : queryRows(connection, `
      SELECT
        DATE_FORMAT(f.stat_date, '%Y-%m-%d') AS \`date\`,
        DATE_FORMAT(f.stat_date, '%Y-%m') AS yearMonth,
        CAST(YEAR(f.stat_date) AS CHAR) AS \`year\`,
        COALESCE(c.channel_key, '') AS channelKey,
        v.version_key AS versionKey,
        v.version_name AS versionName,
        v.standard_price_yuan AS price,
        SUM(f.units) AS units,
        ROUND(SUM(f.recovered_amount_yuan) / 10000, 2) AS recovered
      FROM fact_version_sales_daily f
      JOIN dim_product_version v ON v.version_id = f.version_id
      LEFT JOIN dim_channel c ON c.channel_id = f.channel_id
      WHERE f.stat_date >= ? AND f.stat_date < ?
      GROUP BY f.stat_date, c.channel_key, v.version_key, v.version_name, v.standard_price_yuan
      ORDER BY f.stat_date, c.channel_key, v.version_key
    `, [factWindow.yearStart, factWindow.yearEndExclusive]),
  ]);

  return mapDashboardRowsToSnapshot({
    latestMonth,
    latestAvailableMonth,
    previousAvailableMonth,
    businessAsOfDate: factWindow.reportingDate,
    isHistorical: latestMonth !== latestAvailableMonth,
    previousMonth,
    useRevenueOrders,
    useRevenueMonthly,
    channels,
    salesMemberMonthly,
    revenueDaily,
    monthlyRevenueTotals,
    revenueStructureRows,
    dailyRevenue,
    yearlyRevenue,
    yearlyTargets,
    previousMonthSales,
    lastYearSales,
    monthlyTargets,
    channelTargets,
    yearChannelTargets,
    memberTargets,
    memberRecovered,
    channelCosts,
    laborCosts,
    channelCostTrend,
    laborCostTrend,
    refundRows,
    versionSales,
    renewalRows,
    openingRows,
    computeOverview: computeOverviewRows[0],
    computeUsageDaily,
    computeVersionConsumption,
    computeUsageDistribution,
    computeCustomerRows,
    computeResourceAgg: computeResourceAggRows[0],
    deliveryRows,
    channelSourceBreakdown,
    revenueDetailRows,
    openingDetailRows,
    versionDetailRows,
  });
}

export async function handleDashboardDataRequest(req, res) {
  let connection;
  try {
    const now = Date.now();
    const requestedMonth = parseDashboardMonthRequest(req?.url || '/', now);
    connection = await mysql.createConnection(dbConfigFromEnv());
    const snapshot = await buildDashboardSnapshot(connection, { requestedMonth, now });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(snapshot));
  } catch (err) {
    const statusCode = Number(err?.statusCode) === 400 ? 400 : 500;
    if (!res.headersSent) {
      res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({
      error: statusCode === 400 ? err.message : `真实数据库数据接口异常：${err.message}`,
    }));
  } finally {
    await connection?.end();
  }
}
