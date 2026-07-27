// 更新时间: 2026-07-20 22:00:00 CST
// 更新内容: 风险及超期统计只纳入有效到期日在所选月的试用，历史超期仍保留在到期明细中。
import { chinaReportingDateKey } from '../lib/reportingDate.js';

/** @typedef {'good' | 'risk' | 'neutral'} ComparisonTone */
/** @typedef {'good' | 'warn' | 'risk' | 'neutral'} BusinessStatusTone */

import { notifyAuthResponse } from '../lib/auth.js';

export const DELIVERY_CAPACITY_LIMIT = 14;
export const NEAR_DEADLINE_DAYS = 5;

function previousMonthKey(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

export function resolveDefaultPresaleTrialMonth(now = new Date()) {
  return chinaReportingDateKey(now).slice(0, 7);
}

export const DEFAULT_PRESALE_TRIAL_MONTH = resolveDefaultPresaleTrialMonth();
export const PRESALE_TRIAL_MONTH_OPTIONS = Object.freeze([
  Object.freeze({ value: DEFAULT_PRESALE_TRIAL_MONTH, label: '本月' }),
  Object.freeze({ value: previousMonthKey(DEFAULT_PRESALE_TRIAL_MONTH), label: '上月' }),
]);

export const PRESALE_TRIAL_VERSION_CATALOG = Object.freeze([
  Object.freeze({ key: 'qihang', name: '启航版', standardPriceWan: 1.68, sortOrder: 10 }),
  Object.freeze({ key: 'zhuoyue', name: '卓越版', standardPriceWan: 3.98, sortOrder: 20 }),
  Object.freeze({ key: 'zhizun', name: '至尊版', standardPriceWan: 9.98, sortOrder: 30 }),
  Object.freeze({ key: 'custom', name: '定制版', standardPriceWan: 18.8, sortOrder: 40 }),
]);

const COMPARISON_DEFINITIONS = Object.freeze({
  newTrials: { label: '新增试用用户', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '个', decimals: 0 },
  convertedCustomers: { label: '完成成交用户', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '个', decimals: 0 },
  conversionRate: { label: '试用转化率', mode: 'pp', favorableDirection: 'up', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '%', decimals: 1 },
  expectedAmountWan: { label: '总预计成交金额', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '万', decimals: 1 },
  urgentRisk: { label: '风险及超期用户', mode: 'percent', favorableDirection: 'down', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '个', decimals: 0 },
  averageTrialDays: { label: '平均试用周期', mode: 'days', favorableDirection: 'down', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '天', decimals: 1 },
});

const COMPARISON_KEYS = Object.freeze(Object.keys(COMPARISON_DEFINITIONS));

function roundToOne(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

function roundToTwo(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function dateOnly(value) {
  return value ? String(value).slice(0, 10) : '';
}

function endOfDate(value) {
  return `${dateOnly(value)} 23:59:59`;
}

function cutoffTimestamp(value) {
  const normalized = String(value || '');
  return normalized.length > 10 ? normalized : endOfDate(normalized);
}

function parseDate(dateString) {
  const [year, month, day] = String(dateString).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(dateString, days) {
  const date = parseDate(dateString);
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function differenceInDays(fromDate, toDate) {
  return Math.round((parseDate(dateOnly(toDate)) - parseDate(dateOnly(fromDate))) / 86400000);
}

function monthKeyOf(value) {
  return dateOnly(value).slice(0, 7);
}

function toMonthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}年${month}月`;
}

function customerKey(trial) {
  return String(trial.customerId || trial.id);
}

function uniqueByCustomer(trials, compare = (left, right) => `${left.trialStartDate}-${left.id}`.localeCompare(`${right.trialStartDate}-${right.id}`)) {
  const seen = new Set();
  return [...trials]
    .sort(compare)
    .filter((trial) => {
      const key = customerKey(trial);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function eventOccurredBy(value, asOfDate) {
  return Boolean(value && String(value) <= endOfDate(asOfDate));
}

function getExtensionDaysAsOf(trial, asOfDate) {
  return (trial.extensions || []).reduce((sum, extension) => (
    eventOccurredBy(extension.approvedAt, asOfDate)
      ? sum + Number(extension.additionalDays || 0)
      : sum
  ), 0);
}

function getEffectiveExpiryDate(trial, asOfDate) {
  return addDays(trial.baseExpiryDate, getExtensionDaysAsOf(trial, asOfDate));
}

function resolveAssignment(trial, asOfValue) {
  const cutoff = cutoffTimestamp(asOfValue);
  const assignmentHistory = trial.assignments || [];
  const assignments = assignmentHistory
    .filter((assignment) => assignment.assignedAt <= cutoff && (!assignment.endedAt || assignment.endedAt > cutoff))
    .sort((left, right) => right.assignedAt.localeCompare(left.assignedAt));
  if (assignments[0]) return assignments[0];
  if (assignmentHistory.length) return null;
  if (!trial.configOwnerId) return null;
  return {
    staffId: String(trial.configOwnerId),
    staffName: trial.configOwnerName || '未命名人员',
    channelKey: trial.channelKey,
    channelName: trial.channelName,
    assignedAt: `${trial.trialStartDate} 00:00:00`,
    endedAt: null,
  };
}

function isConfigurationComplete(trial, asOfDate) {
  return [
    trial.initializationCompletedAt,
    trial.productSyncCompletedAt,
    trial.scriptSupplementCompletedAt,
  ].every((value) => eventOccurredBy(value, asOfDate));
}

function isOpenAsOf(trial, asOfDate) {
  if (!trial.trialStartDate || trial.trialStartDate > asOfDate) return false;
  return ![
    trial.trialCompletedAt,
    trial.dealAt,
    trial.cancelledAt,
    trial.lostAt,
  ].some((value) => eventOccurredBy(value, asOfDate));
}

function isWonAsOf(trial, asOfDate) {
  return eventOccurredBy(trial.trialCompletedAt, asOfDate) && eventOccurredBy(trial.dealAt, asOfDate);
}

function isConvertedAsOf(trial, asOfDate) {
  return eventOccurredBy(trial.dealAt, asOfDate);
}

function getRiskState(trial, asOfDate) {
  if (!trial.isOpen) return '';
  const daysRemaining = differenceInDays(asOfDate, trial.effectiveExpiryDate);
  if (daysRemaining < 0) return 'overdue';
  if (daysRemaining < NEAR_DEADLINE_DAYS) return 'near';
  return '';
}

function getStageKey(trial, asOfDate, monthKey) {
  if (trial.riskState && monthKeyOf(trial.effectiveExpiryDate) === monthKey) return 'risk-overdue';
  if (!eventOccurredBy(trial.firstLoginAt, asOfDate)) return 'pending';
  if (!isConfigurationComplete(trial, asOfDate)) return 'configuring';
  return 'trial';
}

function isForecastEligible(trial, monthKey, asOfDate) {
  if (!trial.isOpen) return false;
  return monthKeyOf(trial.effectiveExpiryDate) === monthKey
    && differenceInDays(asOfDate, trial.effectiveExpiryDate) >= NEAR_DEADLINE_DAYS;
}

function enrichTrial(trial, asOfDate, monthKey) {
  const enriched = {
    ...trial,
    effectiveExpiryDate: getEffectiveExpiryDate(trial, asOfDate),
    extensionDaysAsOf: getExtensionDaysAsOf(trial, asOfDate),
    owner: resolveAssignment(trial, asOfDate),
    isOpen: isOpenAsOf(trial, asOfDate),
    isWon: isWonAsOf(trial, asOfDate),
  };
  enriched.riskState = getRiskState(enriched, asOfDate);
  enriched.stageKey = getStageKey(enriched, asOfDate, monthKey);
  return enriched;
}

function formatSigned(value, suffix) {
  const normalized = Math.abs(value) < 0.05 ? 0 : roundToOne(value);
  const prefix = normalized > 0 ? '+' : '';
  return `${prefix}${normalized.toFixed(1)}${suffix}`;
}

function formatMetricValue(value, definition) {
  return `${Number(value).toFixed(definition.decimals)}${definition.valueSuffix}`;
}

export function calculateConversionRate(closedDeals, behaviorUsers) {
  if (!Number.isFinite(behaviorUsers) || behaviorUsers <= 0) return 0;
  return roundToOne((closedDeals / behaviorUsers) * 100);
}

export function formatComparisonChange(metricKey, currentValue, previousValue) {
  const definition = COMPARISON_DEFINITIONS[metricKey];
  if (!definition) throw new Error(`未知的交付比较指标：${metricKey}`);
  const difference = Number(currentValue || 0) - Number(previousValue || 0);
  let changeLabel;
  if (definition.mode === 'percent') {
    changeLabel = Number(previousValue || 0) === 0 ? '—' : formatSigned((difference / previousValue) * 100, '%');
  } else if (definition.mode === 'pp') {
    changeLabel = formatSigned(difference, 'pp');
  } else {
    changeLabel = formatSigned(difference, '天');
  }
  if (Math.abs(difference) < Number.EPSILON) return { changeLabel, status: '持平', statusTone: 'neutral' };
  const favorable = definition.favorableDirection === 'up' ? difference > 0 : difference < 0;
  return {
    changeLabel,
    status: favorable ? definition.positiveStatus : definition.negativeStatus,
    statusTone: favorable ? 'good' : 'risk',
  };
}

export function buildComparisonRows(currentMetrics, previousMetrics) {
  return COMPARISON_KEYS.map((key) => {
    const current = Number(currentMetrics?.[key] || 0);
    const previous = Number(previousMetrics?.[key] || 0);
    return {
      key,
      label: COMPARISON_DEFINITIONS[key].label,
      currentLabel: formatMetricValue(current, COMPARISON_DEFINITIONS[key]),
      previousLabel: formatMetricValue(previous, COMPARISON_DEFINITIONS[key]),
      currentRaw: current,
      previousRaw: previous,
      ...formatComparisonChange(key, current, previous),
    };
  });
}

function buildChannelStatus(conversionRate, sampleSize) {
  if (sampleSize <= 0) return { status: '暂无样本', statusTone: 'neutral' };
  if (conversionRate >= 45) return { status: '正常', statusTone: 'good' };
  if (conversionRate >= 30) return { status: '关注', statusTone: 'warn' };
  return { status: '风险', statusTone: 'risk' };
}

function getStaffLoadState(currentAssigned, capacityLimit) {
  const ratio = capacityLimit > 0 ? currentAssigned / capacityLimit : 0;
  if (ratio > 1) return { loadStatus: '超负荷', loadTone: 'risk' };
  if (ratio >= 0.8) return { loadStatus: '偏高', loadTone: 'warn' };
  return { loadStatus: '正常', loadTone: 'good' };
}

function toComparisonMetrics(kpis) {
  return Object.fromEntries(COMPARISON_KEYS.map((key) => [key, kpis[key]]));
}

function versionPrice(trial, versionByKey) {
  if (Number(trial.expectedPriceWan) > 0) return Number(trial.expectedPriceWan);
  return Number(versionByKey.get(trial.expectedVersionKey)?.standardPriceWan || 0);
}

function buildBehaviorCohort(trials, monthKey, asOfDate) {
  const monthStart = `${monthKey}-01`;
  const entries = trials.flatMap((trial) => {
    const firstBehavior = (trial.behaviors || [])
      .filter((behavior) => behavior.type === 'trial_usage')
      .map((behavior) => dateOnly(behavior.at))
      .filter((date) => date >= monthStart && date <= asOfDate)
      .sort()[0];
    return firstBehavior ? [{ trial, behaviorAt: firstBehavior }] : [];
  }).sort((left, right) => `${left.behaviorAt}-${left.trial.id}`.localeCompare(`${right.behaviorAt}-${right.trial.id}`));
  const seen = new Set();
  return entries.filter((entry) => {
    const key = customerKey(entry.trial);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isTrialPoolMember(trial, monthStart, asOfDate) {
  if (!trial.trialStartDate || trial.trialStartDate > asOfDate) return false;
  return ![
    trial.dealAt,
    trial.cancelledAt,
    trial.lostAt,
  ].some((value) => value && dateOnly(value) < monthStart);
}

function buildDynamicCatalog(sourceRows, trials, keyField, nameField) {
  const byKey = new Map(sourceRows.map((row) => [row.key, { ...row }]));
  trials.forEach((trial) => {
    const key = trial[keyField];
    if (key && !byKey.has(key)) byKey.set(key, { key, name: trial[nameField] || key, sortOrder: byKey.size });
  });
  return [...byKey.values()].sort((left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0));
}

function buildConversionVersionBreakdown(versionCatalog, convertedDeals) {
  const versionsWithUnselected = [
    ...versionCatalog,
    { key: 'unselected', name: '未标记版本', sortOrder: 999 },
  ];
  return versionsWithUnselected.map((version) => ({
    key: version.key,
    name: version.name,
    count: convertedDeals.filter((deal) => deal.versionKey === version.key).length,
  })).filter((row) => row.count > 0);
}

function assignmentEventsForStaff(trial, staffId, channelKey, monthKey, asOfDate) {
  const cutoff = endOfDate(asOfDate);
  return (trial.assignments || []).filter((assignment) => (
    String(assignment.staffId) === String(staffId)
    && assignment.channelKey === channelKey
    && monthKeyOf(assignment.assignedAt) === monthKey
    && assignment.assignedAt <= cutoff
  ));
}

function configurationCompletedAfterAssignment(trial, assignment, asOfDate) {
  if (!assignment) return false;
  const completionTimes = [
    trial.initializationCompletedAt,
    trial.productSyncCompletedAt,
    trial.scriptSupplementCompletedAt,
  ];
  return completionTimes.every((completedAt) => (
    eventOccurredBy(completedAt, asOfDate)
    && completedAt >= assignment.assignedAt
    && (!assignment.endedAt || completedAt < assignment.endedAt)
  ));
}

export function buildPresaleTrialSnapshot({
  monthKey,
  asOfDate,
  updatedAt = '',
  monthLabel = toMonthLabel(monthKey),
  previousMonthLabel = toMonthLabel(previousMonthKey(monthKey)),
  channels = [],
  staff = [],
  versions = PRESALE_TRIAL_VERSION_CATALOG,
  trials = [],
  previousMetrics = {},
  source = 'mysql',
  containsSeedData = false,
  canExtend = false,
  monthOptions = PRESALE_TRIAL_MONTH_OPTIONS,
}) {
  const monthStart = `${monthKey}-01`;
  const preparedTrials = trials
    .filter((trial) => trial.trialStartDate && trial.trialStartDate <= asOfDate)
    .map((trial) => enrichTrial(trial, asOfDate, monthKey));
  const allTrialsByCustomer = new Map();
  preparedTrials.forEach((trial) => {
    const key = customerKey(trial);
    if (!allTrialsByCustomer.has(key)) allTrialsByCustomer.set(key, []);
    allTrialsByCustomer.get(key).push(trial);
  });
  const operationalTrials = uniqueByCustomer(
    preparedTrials.filter((trial) => trial.isOpen),
    (left, right) => right.trialStartDate.localeCompare(left.trialStartDate) || String(right.id).localeCompare(String(left.id)),
  );
  const currentTrials = operationalTrials.filter((trial) => differenceInDays(asOfDate, trial.effectiveExpiryDate) >= 0);
  const trialPoolCustomers = uniqueByCustomer(
    preparedTrials.filter((trial) => isTrialPoolMember(trial, monthStart, asOfDate)),
    (left, right) => right.trialStartDate.localeCompare(left.trialStartDate) || String(right.id).localeCompare(String(left.id)),
  );
  const behaviorCohort = buildBehaviorCohort(preparedTrials, monthKey, asOfDate);
  const convertedCohort = behaviorCohort.filter((entry) => (
    allTrialsByCustomer.get(customerKey(entry.trial))?.some((trial) => (
      trial.isWon
      && dateOnly(trial.trialCompletedAt) >= entry.behaviorAt
      && dateOnly(trial.dealAt) >= entry.behaviorAt
    ))
  ));
  const forecastTrials = currentTrials.filter((trial) => isForecastEligible(trial, monthKey, asOfDate));
  const versionCatalog = buildDynamicCatalog(versions, preparedTrials, 'expectedVersionKey', 'expectedVersionName');
  const versionByKey = new Map(versionCatalog.map((version) => [version.key, version]));
  const purchasedVersionCatalog = buildDynamicCatalog(versions, preparedTrials, 'purchasedVersionKey', 'purchasedVersionName');
  const pricedForecastTrials = forecastTrials.filter((trial) => trial.expectedVersionKey && versionPrice(trial, versionByKey) > 0);
  const monthlyExpiryTrials = operationalTrials.filter((trial) => monthKeyOf(trial.effectiveExpiryDate) === monthKey);
  const nearDeadlineTrials = monthlyExpiryTrials.filter((trial) => trial.riskState === 'near');
  const overdueTrials = monthlyExpiryTrials.filter((trial) => trial.riskState === 'overdue');
  const wonThisMonth = uniqueByCustomer(preparedTrials.filter((trial) => (
    isConvertedAsOf(trial, asOfDate) && monthKeyOf(trial.dealAt) === monthKey && dateOnly(trial.dealAt) <= asOfDate
  )));
  const monthlyConvertedDeals = wonThisMonth.map((trial) => ({
    channelKey: trial.channelKey,
    versionKey: trial.purchasedVersionKey || 'unselected',
  }));
  const validCycleTrials = wonThisMonth.filter((trial) => differenceInDays(trial.trialStartDate, trial.dealAt) >= 0);
  const averageTrialDays = validCycleTrials.length
    ? roundToOne(validCycleTrials.reduce((sum, trial) => sum + differenceInDays(trial.trialStartDate, trial.dealAt), 0) / validCycleTrials.length)
    : 0;
  const expectedAmountWan = roundToTwo(pricedForecastTrials.reduce((sum, trial) => sum + versionPrice(trial, versionByKey), 0));
  const currentMonthActiveTrials = currentTrials.filter((trial) => monthKeyOf(trial.trialStartDate) === monthKey);
  const historicalCarryover = currentTrials.length - currentMonthActiveTrials.length;
  const newTrials = uniqueByCustomer(preparedTrials.filter((trial) => monthKeyOf(trial.trialStartDate) === monthKey)).length;
  const kpis = {
    currentTrials: currentTrials.length,
    currentMonthActiveTrials: currentMonthActiveTrials.length,
    historicalCarryover,
    newTrials,
    convertedCustomers: wonThisMonth.length,
    conversionBase: trialPoolCustomers.length,
    cohortConvertedCustomers: convertedCohort.length,
    conversionCohort: behaviorCohort.length,
    conversionRate: calculateConversionRate(wonThisMonth.length, trialPoolCustomers.length),
    forecastUserCount: forecastTrials.length,
    pricedForecastUserCount: pricedForecastTrials.length,
    expectedAmountWan,
    closedAmountWan: roundToTwo(wonThisMonth.reduce((sum, trial) => sum + Number(trial.actualDealAmountWan || 0), 0)),
    urgentRisk: nearDeadlineTrials.length + overdueTrials.length,
    nearDeadline: nearDeadlineTrials.length,
    overdue: overdueTrials.length,
    averageTrialDays,
    averageTrialCustomerCount: validCycleTrials.length,
    operationalTrials: operationalTrials.length,
  };

  const channelCatalog = buildDynamicCatalog(channels, preparedTrials, 'channelKey', 'channelName');
  const distribution = channelCatalog.map((channel) => {
    const channelForecastTrials = forecastTrials.filter((trial) => trial.channelKey === channel.key);
    const channelPricedForecastTrials = pricedForecastTrials.filter((trial) => trial.channelKey === channel.key);
    const channelCurrentTrials = currentTrials.filter((trial) => trial.channelKey === channel.key);
    const channelOperationalTrials = operationalTrials.filter((trial) => trial.channelKey === channel.key);
    const versionsWithUnselected = [...versionCatalog, { key: 'unselected', name: '未选择版本', standardPriceWan: 0, sortOrder: 999 }];
    const versionBreakdown = versionsWithUnselected.map((version) => {
      const matches = (trial) => (trial.expectedVersionKey || 'unselected') === version.key;
      const currentVersionTrials = channelCurrentTrials.filter(matches);
      const forecastVersionTrials = channelForecastTrials.filter(matches);
      const pricedForecastVersionTrials = channelPricedForecastTrials.filter(matches);
      return {
        key: version.key,
        name: version.name,
        currentTrials: currentVersionTrials.length,
        forecastUsers: forecastVersionTrials.length,
        standardPriceWan: Number(version.standardPriceWan || 0),
        expectedAmountWan: roundToTwo(pricedForecastVersionTrials.reduce((sum, trial) => sum + versionPrice(trial, versionByKey), 0)),
      };
    }).filter((row) => row.currentTrials > 0 || row.forecastUsers > 0);
    return {
      key: channel.key,
      name: channel.name,
      count: channelCurrentTrials.length,
      currentTrials: channelCurrentTrials.length,
      openTrials: channelOperationalTrials.length,
      expectedAmountWan: roundToTwo(channelPricedForecastTrials.reduce((sum, trial) => sum + versionPrice(trial, versionByKey), 0)),
      unassignedOwners: channelOperationalTrials.filter((trial) => !trial.owner).length,
      versionBreakdown,
    };
  });

  const stages = [
    { key: 'pending', name: '待配置', tone: 'neutral' },
    { key: 'configuring', name: '配置中', tone: 'info' },
    { key: 'trial', name: '试用中', tone: 'primary' },
    { key: 'risk-overdue', name: '风险及超期', tone: 'risk' },
  ].map((stage) => ({ ...stage, count: operationalTrials.filter((trial) => trial.stageKey === stage.key).length }));

  const riskAlerts = [
    { key: 'near-deadline', text: `${nearDeadlineTrials.length}个用户距离试用到期不足${NEAR_DEADLINE_DAYS}天`, tone: 'warn' },
    { key: 'overdue', text: `${overdueTrials.length}个用户已超过试用期`, tone: 'risk' },
    { key: 'missing-version', text: `${operationalTrials.filter((trial) => !trial.expectedVersionKey).length}个在办用户尚未选择意向版本`, tone: 'neutral' },
  ];

  const channelConversion = distribution.map((channel) => {
    const channelTrialPool = trialPoolCustomers.filter((trial) => trial.channelKey === channel.key);
    const channelBehavior = behaviorCohort.filter((entry) => entry.trial.channelKey === channel.key);
    const closedDeals = wonThisMonth.filter((trial) => trial.channelKey === channel.key).length;
    const cohortClosedDeals = convertedCohort.filter((entry) => entry.trial.channelKey === channel.key).length;
    const conversionRate = calculateConversionRate(closedDeals, channelTrialPool.length);
    return {
      key: channel.key,
      channelKey: channel.key,
      name: channel.name,
      currentTrials: channel.currentTrials,
      trialPoolUsers: channelTrialPool.length,
      trialBehaviorUsers: channelBehavior.length,
      closedDeals,
      cohortClosedDeals,
      conversionRate,
      expectedAmountWan: channel.expectedAmountWan,
      ...buildChannelStatus(conversionRate, channelTrialPool.length),
    };
  });
  const conversionVersionBreakdown = buildConversionVersionBreakdown(purchasedVersionCatalog, monthlyConvertedDeals);
  const conversionVersionBreakdownByChannel = Object.fromEntries(distribution.map((channel) => [
    channel.key,
    buildConversionVersionBreakdown(
      purchasedVersionCatalog,
      monthlyConvertedDeals.filter((deal) => deal.channelKey === channel.key),
    ),
  ]));

  const staffById = new Map(staff.map((row) => [String(row.id), row]));
  preparedTrials.forEach((trial) => (trial.assignments || []).forEach((assignment) => {
    if (!staffById.has(String(assignment.staffId))) {
      staffById.set(String(assignment.staffId), { id: String(assignment.staffId), name: assignment.staffName });
    }
  }));
  const staffLoadsByChannel = Object.fromEntries(distribution.map((channel) => {
    const candidateIds = new Set();
    preparedTrials.forEach((trial) => (trial.assignments || []).forEach((assignment) => {
      if (assignment.channelKey === channel.key && assignment.assignedAt <= endOfDate(asOfDate)) candidateIds.add(String(assignment.staffId));
    }));
    operationalTrials.forEach((trial) => {
      if (trial.owner?.channelKey === channel.key && trial.owner?.staffId) candidateIds.add(String(trial.owner.staffId));
    });
    const staffRows = [...candidateIds].map((staffId) => {
      const staffRow = staffById.get(staffId) || { id: staffId, name: `人员${staffId}` };
      const activeAssigned = operationalTrials.filter((trial) => (
        String(trial.owner?.staffId || '') === staffId && trial.owner?.channelKey === channel.key
      ));
      const monthlyAssignments = preparedTrials.flatMap((trial) => assignmentEventsForStaff(trial, staffId, channel.key, monthKey, asOfDate)
        .map((assignment) => ({ trial, assignment })));
      const uniqueMonthlyAssignments = [];
      const seenCustomers = new Set();
      monthlyAssignments.sort((left, right) => left.assignment.assignedAt.localeCompare(right.assignment.assignedAt)).forEach((entry) => {
        const key = customerKey(entry.trial);
        if (!seenCustomers.has(key)) {
          seenCustomers.add(key);
          uniqueMonthlyAssignments.push(entry);
        }
      });
      const configurationCompleted = uniqueMonthlyAssignments.filter(({ trial, assignment }) => (
        configurationCompletedAfterAssignment(trial, assignment, asOfDate)
      )).length;
      const convertedTrials = wonThisMonth.filter((trial) => {
        const dealOwner = resolveAssignment(trial, trial.dealAt);
        return dealOwner?.channelKey === channel.key && String(dealOwner.staffId || '') === staffId;
      });
      const converted = convertedTrials.length;
      const riskOverdue = activeAssigned.filter((trial) => (
        Boolean(trial.riskState) && monthKeyOf(trial.effectiveExpiryDate) === monthKey
      )).length;
      const staffForecastTrials = pricedForecastTrials.filter((trial) => (
        String(trial.owner?.staffId || '') === staffId && trial.owner?.channelKey === channel.key
      ));
      const handledCustomers = new Map();
      const addHandledTrial = (trial) => {
        const key = customerKey(trial);
        const existing = handledCustomers.get(key);
        if (!existing) {
          handledCustomers.set(key, {
            primaryTrial: trial,
            purchaseTrial: trial.isWon ? trial : null,
          });
          return;
        }
        if (!existing.purchaseTrial && trial.isWon) existing.purchaseTrial = trial;
      };
      activeAssigned.forEach(addHandledTrial);
      uniqueMonthlyAssignments.forEach(({ trial }) => addHandledTrial(trial));
      convertedTrials.forEach(addHandledTrial);
      const customers = [...handledCustomers.values()].map(({ primaryTrial: trial, purchaseTrial }) => {
        const daysRemaining = differenceInDays(asOfDate, trial.effectiveExpiryDate);
        const accountOpenedDate = trial.accountOpenedDate || purchaseTrial?.accountOpenedDate || null;
        const riskLabel = trial.riskState === 'overdue'
          ? `已超期 ${Math.abs(daysRemaining)} 天`
          : trial.riskState === 'near'
            ? `临期 · 剩余 ${daysRemaining} 天`
            : '正常';
        return {
          id: trial.id,
          customerName: trial.customerName,
          accountOpenedDate: accountOpenedDate && accountOpenedDate <= asOfDate ? accountOpenedDate : null,
          trialExpiryDate: trial.effectiveExpiryDate,
          purchasedVersionName: purchaseTrial?.purchasedVersionName || null,
          paidAmountWan: purchaseTrial?.actualDealAmountWan != null ? Number(purchaseTrial.actualDealAmountWan) : null,
          riskLabel,
          riskTone: trial.riskState === 'overdue' ? 'risk' : trial.riskState === 'near' ? 'warn' : 'good',
        };
      }).sort((left, right) => (
        left.trialExpiryDate.localeCompare(right.trialExpiryDate)
        || left.customerName.localeCompare(right.customerName, 'zh-CN')
      ));
      return {
        key: `${channel.key}-staff-${staffId}`,
        staffId,
        name: staffRow.name,
        currentAssigned: activeAssigned.length,
        monthlyTotal: uniqueMonthlyAssignments.length,
        configurationCompleted,
        completionRate: calculateConversionRate(configurationCompleted, uniqueMonthlyAssignments.length),
        converted,
        riskOverdue,
        expectedAmountWan: roundToTwo(staffForecastTrials.reduce((sum, trial) => sum + versionPrice(trial, versionByKey), 0)),
        customers,
        ...getStaffLoadState(activeAssigned.length, DELIVERY_CAPACITY_LIMIT),
      };
    }).filter((row) => row.currentAssigned > 0 || row.monthlyTotal > 0 || row.converted > 0)
      .sort((left, right) => right.riskOverdue - left.riskOverdue || right.currentAssigned - left.currentAssigned || left.name.localeCompare(right.name, 'zh-CN'));
    return [channel.key, staffRows];
  }));

  const extensionCandidates = operationalTrials.map((trial) => ({
    id: trial.id,
    customerName: trial.customerName,
    channelKey: trial.channelKey,
    channelName: trial.channelName || trial.channelKey,
    configOwner: trial.owner?.staffName || null,
    expectedVersionName: trial.expectedVersionName || versionByKey.get(trial.expectedVersionKey)?.name || '未选择',
    standardPriceWan: versionPrice(trial, versionByKey),
    baseExpiryDate: trial.baseExpiryDate,
    expiryDate: trial.effectiveExpiryDate,
    extensionDays: trial.extensionDaysAsOf,
    daysRemaining: differenceInDays(asOfDate, trial.effectiveExpiryDate),
    riskState: trial.riskState,
    forecastEligible: isForecastEligible(trial, monthKey, asOfDate),
  })).sort((left, right) => left.expiryDate.localeCompare(right.expiryDate) || left.customerName.localeCompare(right.customerName, 'zh-CN'));

  return {
    source,
    containsSeedData,
    canExtend,
    hasData: preparedTrials.length > 0,
    monthKey,
    monthLabel,
    previousMonthLabel,
    asOfDate,
    updatedAt,
    monthOptions,
    kpis,
    distribution,
    stages,
    riskAlerts,
    comparisonRows: buildComparisonRows(toComparisonMetrics(kpis), previousMetrics),
    channelConversion,
    conversionVersionBreakdown,
    conversionVersionBreakdownByChannel,
    staffLoadsByChannel,
    extensionCandidates,
    trials: preparedTrials,
    unassignedOwners: operationalTrials.filter((trial) => !trial.owner).length,
    capacityLimit: DELIVERY_CAPACITY_LIMIT,
  };
}

export const CONVERSION_TREND_MONTHS = 6;

function shiftMonthKey(monthKey, offset) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}

function monthEndDate(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

// 近 N 个月月度试用转化率，口径与交付看板一致：当月成交客户 ÷ 当月试用池客户。
// 历史月截至月末，所选月截至接口给出的 asOfDate（北京时间 D-1）。
export function buildConversionRateTrend({ trials = [], monthKey, asOfDate, months = CONVERSION_TREND_MONTHS }) {
  return Array.from({ length: months }, (unused, index) => {
    const key = shiftMonthKey(monthKey, index - months + 1);
    const cutoff = key === monthKey ? dateOnly(asOfDate) : monthEndDate(key);
    const pool = uniqueByCustomer(trials.filter((trial) => isTrialPoolMember(trial, `${key}-01`, cutoff)));
    const converted = uniqueByCustomer(trials.filter((trial) => (
      monthKeyOf(trial.dealAt) === key && isConvertedAsOf(trial, cutoff)
    )));
    return {
      monthKey: key,
      label: toMonthLabel(key),
      rate: calculateConversionRate(converted.length, pool.length),
      convertedCustomers: converted.length,
      conversionBase: pool.length,
    };
  });
}

async function fetchJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, options);
  notifyAuthResponse(response);
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) throw new Error(payload?.error || `请求失败（HTTP ${response.status}）`);
  return payload;
}

export async function loadPresaleTrialDashboard(monthKey = DEFAULT_PRESALE_TRIAL_MONTH, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持加载售前试用数据库数据。');
  const payload = await fetchJson(fetchImpl, `/api/presale-trials?month=${encodeURIComponent(monthKey)}`);
  const previousSnapshot = buildPresaleTrialSnapshot({
    ...payload,
    monthKey: payload.previousMonthKey,
    asOfDate: payload.previousAsOfDate,
    monthLabel: payload.previousMonthLabel,
    previousMonthLabel: toMonthLabel(previousMonthKey(payload.previousMonthKey)),
    canExtend: false,
    previousMetrics: {},
  });
  return buildPresaleTrialSnapshot({
    ...payload,
    previousMetrics: toComparisonMetrics(previousSnapshot.kpis),
  });
}

export async function loadPresaleConversionTrend(monthKey = DEFAULT_PRESALE_TRIAL_MONTH, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持加载售前试用数据库数据。');
  const payload = await fetchJson(fetchImpl, `/api/presale-trials?month=${encodeURIComponent(monthKey)}`);
  return buildConversionRateTrend({
    trials: payload.trials,
    monthKey: payload.monthKey,
    asOfDate: payload.asOfDate,
  });
}

function createRequestKey() {
  if (globalThis.crypto?.randomUUID) return `trial-extension:${globalThis.crypto.randomUUID()}`;
  return `trial-extension:${Date.now()}:${Math.random().toString(36).slice(2, 12)}`;
}

export async function saveTrialExtension({ trialId, additionalDays, reason = '', requestKey = createRequestKey() }, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持保存试用延期。');
  return fetchJson(fetchImpl, '/api/presale-trial-extensions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trialId, additionalDays, reason, requestKey }),
  });
}
