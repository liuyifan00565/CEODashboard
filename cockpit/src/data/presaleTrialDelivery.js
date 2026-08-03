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
// 与服务端 buildMonthOptions 保持一致：队列要走完观察期才出最终数，只给两个月会让
// 任何一个成熟队列都选不到。这里是接口未返回时的兜底。
export const MONTH_OPTION_COUNT = 4;

function buildFallbackMonthOptions(currentMonthKey) {
  const options = [];
  let key = currentMonthKey;
  for (let index = 0; index < MONTH_OPTION_COUNT; index += 1) {
    const [year, month] = key.split('-').map(Number);
    const label = index === 0 ? '本月' : index === 1 ? '上月' : `${year}年${month}月`;
    options.push(Object.freeze({ value: key, label }));
    key = previousMonthKey(key);
  }
  return Object.freeze(options);
}

export const PRESALE_TRIAL_MONTH_OPTIONS = buildFallbackMonthOptions(DEFAULT_PRESALE_TRIAL_MONTH);

export const PRESALE_TRIAL_VERSION_CATALOG = Object.freeze([
  Object.freeze({ key: 'qihang', name: '启航版', standardPriceWan: 1.68, sortOrder: 10 }),
  Object.freeze({ key: 'zhuoyue', name: '卓越版', standardPriceWan: 3.98, sortOrder: 20 }),
  Object.freeze({ key: 'zhizun', name: '至尊版', standardPriceWan: 9.98, sortOrder: 30 }),
  Object.freeze({ key: 'custom', name: '定制版', standardPriceWan: 18.8, sortOrder: 40 }),
]);

const COMPARISON_DEFINITIONS = Object.freeze({
  newTrials: { label: '新增试用用户', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '个', decimals: 0 },
  convertedCustomers: { label: '完成成交用户', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '个', decimals: 0 },
  conversionRate: { label: '月度成交率', mode: 'rateDelta', favorableDirection: 'up', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '%', decimals: 1 },
  expectedAmountWan: { label: '总预计成交金额', mode: 'percent', favorableDirection: 'up', positiveStatus: '增长', negativeStatus: '下降', valueSuffix: '万', decimals: 1 },
  urgentRisk: { label: '风险及超期用户', mode: 'percent', favorableDirection: 'down', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '个', decimals: 0 },
  averageTrialDays: { label: '平均试用周期', mode: 'days', favorableDirection: 'down', positiveStatus: '改善', negativeStatus: '恶化', valueSuffix: '天', decimals: 1 },
});

const COMPARISON_KEYS = Object.freeze(Object.keys(COMPARISON_DEFINITIONS));

// 只有预计金额必须依赖售前明细中的意向版本/锁定价格。新增试用、成交、成交率和平均周期
// 优先读取账号与转化事件，Excel 仅在账号事实不可用时回退，避免 API 已有数据却被“未导入”盖掉。
export const MONTH_IMPORT_DEPENDENT_KEYS = Object.freeze([
  'expectedAmountWan',
]);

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

// 试用延期功能下线后到期日只有一个来源：导入维护的原始到期日。
function getEffectiveExpiryDate(trial) {
  return trial.baseExpiryDate;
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
    effectiveExpiryDate: getEffectiveExpiryDate(trial),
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

// 队列按「试用开始月份」分组。转化窗口锚在**有效到期日**而不是开始日：本地数据里试用期
// 从 6 天到 175 天都有（47% 超过 30 天），而成交实际都发生在到期后 2–4 天。若按开始日固定
// 30 天，60 天试用的客户在试用期过半时就被判为未转化，试用期越长的客户越吃亏。
// 锚到期日后，每个客户拿到「自己完整的试用期 + 宽限期」，长短试用才同口径。
export const COHORT_GRACE_DAYS = 7;
const COHORT_TREND_MAX_MONTHS = 12;

function cohortOutcome(trial, asOfDate) {
  if (eventOccurredBy(trial.dealAt, asOfDate)) return 'won';
  if (eventOccurredBy(trial.cancelledAt, asOfDate) || eventOccurredBy(trial.lostAt, asOfDate)) return 'lost';
  return 'open';
}

// 分子的截止线含统计日前已批准的延期：业务上给了更长时间，考核窗口就跟着长。
function cohortDeadline(trial, asOfDate, graceDays) {
  const expiry = trial.effectiveExpiryDate || getEffectiveExpiryDate(trial, asOfDate);
  return addDays(expiry, graceDays);
}

// 成熟度只看原始到期日，不跟随延期。看板上的延期提交即批准、单次最多 365 天且没有
// 次数上限，若成熟度也跟着延，一个被反复延期的客户就能让整月队列永远出不了最终数。
function cohortMaturityDate(trial, graceDays) {
  return addDays(trial.baseExpiryDate, graceDays);
}

function isWonWithinWindow(trial, asOfDate, graceDays) {
  return eventOccurredBy(trial.dealAt, asOfDate)
    && differenceInDays(trial.trialStartDate, trial.dealAt) >= 0
    && dateOnly(trial.dealAt) <= cohortDeadline(trial, asOfDate, graceDays);
}

export function cohortMembersOfMonth(trials, monthKey, asOfDate) {
  return uniqueByCustomer(trials.filter((trial) => (
    trial.trialStartDate
    && trial.trialStartDate <= asOfDate
    && monthKeyOf(trial.trialStartDate) === monthKey
  )));
}

// 按「试用意向版本」看转化力：灰底是该版本的队列人数，彩色填充是其中窗内成交的人数。
// 成交只要发生就算，不要求最后买的就是意向版本——意向启航版最后买卓越版是升单，
// 判成失败会把最好的结果算成最坏的。
export function buildVersionFunnel({
  members = [],
  versionCatalog = [],
  asOfDate,
  graceDays = COHORT_GRACE_DAYS,
}) {
  const rows = versionCatalog.map((version) => ({ key: version.key, name: version.name }));
  const unselectedCount = members.filter((trial) => !trial.expectedVersionKey).length;
  if (unselectedCount > 0) rows.push({ key: 'unselected', name: '未选择版本' });
  return rows.map((row) => {
    const versionMembers = members.filter((trial) => (
      row.key === 'unselected' ? !trial.expectedVersionKey : trial.expectedVersionKey === row.key
    ));
    const won = versionMembers.filter((trial) => isWonWithinWindow(trial, asOfDate, graceDays));
    return {
      ...row,
      trialCustomers: versionMembers.length,
      wonCustomers: won.length,
      conversionRate: calculateConversionRate(won.length, versionMembers.length),
    };
  });
}

export function buildConversionCohorts({
  trials = [],
  asOfDate,
  endMonthKey = '',
  graceDays = COHORT_GRACE_DAYS,
  maxMonths = COHORT_TREND_MAX_MONTHS,
}) {
  const byMonth = new Map();
  trials.forEach((trial) => {
    if (!trial.trialStartDate || trial.trialStartDate > asOfDate) return;
    const key = monthKeyOf(trial.trialStartDate);
    if (endMonthKey && key > endMonthKey) return;
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(trial);
  });
  return [...byMonth.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-maxMonths)
    .map(([key, monthTrials]) => {
      // 同一客户当月开多条试用只算一个队列成员，跨月再开试用则算一次新机会。
      const members = uniqueByCustomer(monthTrials);
      const wonInWindow = members.filter((trial) => isWonWithinWindow(trial, asOfDate, graceDays));
      const outcomes = members.map((trial) => cohortOutcome(trial, asOfDate));
      // 队列走完观察期 = 每个成员都过了自己的「原始到期 + 宽限」。
      const maturedCustomers = members.filter((trial) => cohortMaturityDate(trial, graceDays) <= asOfDate).length;
      return {
        monthKey: key,
        monthLabel: toMonthLabel(key),
        startedCustomers: members.length,
        wonInWindowCustomers: wonInWindow.length,
        wonTotalCustomers: outcomes.filter((outcome) => outcome === 'won').length,
        lostCustomers: outcomes.filter((outcome) => outcome === 'lost').length,
        openCustomers: outcomes.filter((outcome) => outcome === 'open').length,
        maturedCustomers,
        pendingCustomers: members.length - maturedCustomers,
        isMature: maturedCustomers === members.length,
        graceDays,
        conversionRate: calculateConversionRate(wonInWindow.length, members.length),
      };
    });
}

// 曾尝试过「同进度对比」（各队列走到 50% 进度那一刻的转化率），想在队列成熟前就
// 看出好坏。实测本地全部 10 笔成交都发生在到期之后 2–4 天，客户走完试用期之前
// 任何进度点的转化率都是 0，画出来是一条恒零线，反而会被读成「转化率为零」。
// 结论：这个业务没有早期信号，只能等队列成熟——因此月份选择器必须能回溯足够远。

// 队列视角：一个 x 位置 = 一个开通月 = 同一批账号，柱子的分段就是这批账号今天的去向。
// 转化率因此是这根柱自己的算术（已成交 ÷ 柱高），读者不用跨月对照，也不用相信图例。
// 上一版把「按开通月的在试」和「按成交月的成交」并排画在一条月份轴上，同一个刻度对两根柱
// 是两个时间基准，而且那条转化率线的分母根本没画出来，除不出图上的数——本文件不再这样做。
const OPENED_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

// 队列的成交窗口：最早一笔成交不会早于开通后约 20 天（试用期跑不完就不会付款），
// 最晚一笔按试用期 30 天 + 7 天宽限再留余量，取 60 天。
const COHORT_CONVERSION_START_DAYS = 20;
const COHORT_CONVERSION_WINDOW_DAYS = 60;

// 分母小于这个数就不给转化率：2025 年多数月只剩 1–10 个可判定账号，一笔成交能把率甩动 10%。
const MIN_RATE_DENOMINATOR = 20;

/**
 * 队列的成交窗口与成交追踪窗口的关系，决定这根柱的成交率能不能画。
 * 判的是**成交窗口**不是开通月：4 月开通的队列在 5 月成交，早晚要看 5 月追没追到。
 * - preTracking：成交窗口起点早于追踪起点，早期成交没记下，全掉进「正式版·无成交记录」。
 * - postTracking：整个成交窗口都在追踪终点之后，一笔都还观察不到。
 *   这两种算出来都是假的 0%，不给点——但原因相反，tooltip 必须分开说。
 * - accruing：窗口起点在追踪区间内但还没走完，队列仍在继续成交，当前值是下限，画空心点。
 * - covered：窗口完整落在追踪区间内，实心点。
 */
export function resolveCohortCoverage(monthKey, { start, end } = {}) {
  if (!start || !end) return 'preTracking';
  const windowStart = addDays(`${monthKey}-01`, COHORT_CONVERSION_START_DAYS);
  const windowEnd = addDays(monthEndDate(monthKey), COHORT_CONVERSION_WINDOW_DAYS);
  if (windowStart < start) return 'preTracking';
  if (windowStart > end) return 'postTracking';
  if (windowEnd > end) return 'accruing';
  return 'covered';
}

/**
 * 两张图共用的月份轴：从最早有数据的月排到最晚，中间一个月都不跳。
 * 各自只保留「有数据的月」会让两张图的刻度错位——本地 2024-10/11 队列图没有账号、
 * 月度图有分母，两张图叠在一起就对不上同一根柱。空月补零，不隐藏。
 */
export function monthKeyRange(fromMonthKey, toMonthKey) {
  if (!OPENED_MONTH_PATTERN.test(fromMonthKey || '') || !OPENED_MONTH_PATTERN.test(toMonthKey || '')) return [];
  const months = [];
  let [year, month] = fromMonthKey.split('-').map(Number);
  while (`${year}-${String(month).padStart(2, '0')}` <= toMonthKey) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return months;
}

export function buildAccountTrialCohorts(
  cohortsByMonth,
  snapshotDate,
  selectedMonthKey,
  dealTrackingRange = {},
  axisMonths = null,
) {
  const byMonth = new Map((cohortsByMonth || [])
    .filter((row) => OPENED_MONTH_PATTERN.test(String(row.monthKey)))
    .map((row) => [String(row.monthKey), row]));
  const keys = axisMonths?.length
    ? axisMonths
    : [...byMonth.keys()].sort((left, right) => left.localeCompare(right));

  const months = keys
    .map((monthKey) => {
      const row = byMonth.get(monthKey) || {};
      const stillTrial = Number(row.stillTrial || 0);
      const won = Number(row.won || 0);
      const lapsed = Number(row.lapsed || 0);
      const officialUnknown = Number(row.officialUnknown || 0);
      // 分母只认去向已知的三段。把「正式版·无成交记录」并进分母会低估（里面混着从没试用过的
      // 直签），并进分子会高估（当前正式版 1516 个，查得到跃迁日的只有 51 个）——所以它单独
      // 成一段，只用来给出转化率的下界。
      const knownCohort = stillTrial + won + lapsed;
      const coverage = resolveCohortCoverage(monthKey, dealTrackingRange);
      const ratable = (coverage === 'covered' || coverage === 'accruing')
        && knownCohort >= MIN_RATE_DENOMINATOR;
      return {
        monthKey,
        stillTrial,
        won,
        lapsed,
        officialUnknown,
        knownCohort,
        coverage,
        conversionRate: ratable ? calculateConversionRate(won, knownCohort) : null,
        conversionRateLow: ratable ? calculateConversionRate(won, knownCohort + officialUnknown) : null,
      };
    })
    .map((row) => ({
      ...row,
      monthLabel: toMonthLabel(row.monthKey),
      isSelected: row.monthKey === selectedMonthKey,
    }));

  return {
    source: 'account',
    totalCustomers: months.reduce((sum, row) => sum + row.stillTrial, 0),
    totalKnownDeals: months.reduce((sum, row) => sum + row.won, 0),
    totalUnknown: months.reduce((sum, row) => sum + row.officialUnknown, 0),
    dealTrackingRange: { start: dealTrackingRange?.start || '', end: dealTrackingRange?.end || '' },
    months,
    snapshotDate: snapshotDate || '',
  };
}

// 账龄分档，从新到旧；图上自下而上按这个顺序堆叠。
export const TRIAL_AGE_BANDS = Object.freeze([
  { key: 'new', label: '本月新开' },
  { key: 'd60', label: '开通 0-2 月' },
  { key: 'd180', label: '开通 2-6 月' },
  { key: 'old', label: '开通 6 月以上' },
]);

/**
 * 月度成交率的覆盖判定。这里比队列图简单：分子分母都按成交月归月，
 * 直接看该月与成交追踪窗口的关系即可，不用推算成交窗口。
 * - untracked：整月都在追踪窗口之外，一笔都观察不到。
 * - partial：与窗口有交集但没被完整覆盖，当月成交数是下限，画空心点。
 * - covered：整月落在窗口内，实心点。
 */
export function resolveMonthCoverage(monthKey, { start, end } = {}) {
  if (!start || !end) return 'untracked';
  const monthStart = `${monthKey}-01`;
  const monthEnd = monthEndDate(monthKey);
  if (monthEnd < start || monthStart > end) return 'untracked';
  return monthStart >= start && monthEnd <= end ? 'covered' : 'partial';
}

/**
 * 月度成交率：`当月成交 ÷ 当月所有可能发生的成交`，全部按成交月归月。
 *
 * 分母是「该月内任一时刻是试用账号的账号」（成交的算到成交前那一段），因此**分子必然是
 * 分母的子集**，图上柱高与成交数能直接相除。分母不按账龄收窄——收窄就破坏子集关系——而是
 * 按账龄摊成四段：本地 2026-06 的 1296 个可能成交里有 991 个开通超半年、成交率 0.1%，
 * 把新开试用真实的 15–18% 摊薄成 4.0%。摊开之后「卖得差」和「囤了太多死试用」才分得开。
 */
export function buildMonthlyConversionRate(
  poolRows = [],
  { selectedMonthKey, dealTrackingRange = {}, axisMonths = null } = {},
) {
  const byMonth = new Map();
  for (const row of poolRows || []) {
    const monthKey = String(row.monthKey);
    if (!OPENED_MONTH_PATTERN.test(monthKey)) continue;
    if (!byMonth.has(monthKey)) byMonth.set(monthKey, {
      monthKey, bands: {}, pool: 0, deals: 0, trialDaysTotal: 0, trialDaysCount: 0,
    });
    const month = byMonth.get(monthKey);
    const pool = Number(row.poolCount || 0);
    const deals = Number(row.dealCount || 0);
    month.bands[String(row.ageBand)] = { pool, deals };
    month.pool += pool;
    month.deals += deals;
    month.trialDaysTotal += Number(row.trialDaysTotal || 0);
    month.trialDaysCount += Number(row.trialDaysCount || 0);
  }

  // 与队列图共用月份轴，空月补零：两张图上下叠着看，刻度必须一根对一根。
  const keys = axisMonths?.length
    ? axisMonths
    : [...byMonth.keys()].sort((left, right) => left.localeCompare(right));

  const months = keys
    .map((monthKey) => byMonth.get(monthKey) || {
      monthKey, bands: {}, pool: 0, deals: 0, trialDaysTotal: 0, trialDaysCount: 0,
    })
    .map((row) => {
      const coverage = resolveMonthCoverage(row.monthKey, dealTrackingRange);
      const ratable = coverage !== 'untracked' && row.pool >= MIN_RATE_DENOMINATOR;
      return {
        ...row,
        // 每档都补齐，缺档在图上要画成 0 而不是断层。
        bands: Object.fromEntries(TRIAL_AGE_BANDS.map((band) => [
          band.key,
          row.bands[band.key] || { pool: 0, deals: 0 },
        ])),
        coverage,
        conversionRate: ratable ? calculateConversionRate(row.deals, row.pool) : null,
        averageTrialDays: row.trialDaysCount > 0
          ? roundToOne(row.trialDaysTotal / row.trialDaysCount)
          : null,
        averageTrialCustomerCount: row.trialDaysCount,
        // 全量口径留一份：账龄筛选之后 pool/deals 会变小，tooltip 仍要说清被排除掉多少。
        poolAll: row.pool,
        dealsAll: row.deals,
        monthLabel: toMonthLabel(row.monthKey),
        isSelected: row.monthKey === selectedMonthKey,
      };
    });

  return {
    months,
    totalDeals: months.reduce((sum, row) => sum + row.deals, 0),
    dealTrackingRange: { start: dealTrackingRange?.start || '', end: dealTrackingRange?.end || '' },
  };
}

/**
 * 按试用账龄筛选分母，成交率跟着只算被选中的档。
 *
 * 分子分母**同时**按同一组档筛选，子集关系因此原样保住：勾掉「开通 6 月以上」，
 * 那一档的 991 个可能成交和它自己的 1 笔成交一起离开，不是只砍分母把率抬上去。
 * 本地 2026-06：全选 52/1296 = 4.0%，去掉 6 月以上 51/305 = 16.7%——
 * 这两个数都对，差别在于问的是「所有在试账号」还是「还算新鲜的那批」。
 *
 * 分母变小之后 MIN_RATE_DENOMINATOR 照常生效：只勾「开通 2-6 月」时本地 6 月分母只有 12，
 * 一笔成交就能把率甩到 25%，这种月份不给率。
 */
export function applyAgeBandFilter(months = [], selectedKeys = null) {
  const allKeys = TRIAL_AGE_BANDS.map((band) => band.key);
  const keys = selectedKeys?.length ? allKeys.filter((key) => selectedKeys.includes(key)) : allKeys;
  return (months || []).map((row) => {
    const pool = keys.reduce((sum, key) => sum + (row.bands?.[key]?.pool || 0), 0);
    const deals = keys.reduce((sum, key) => sum + (row.bands?.[key]?.deals || 0), 0);
    const ratable = row.coverage !== 'untracked' && pool >= MIN_RATE_DENOMINATOR;
    return {
      ...row,
      pool,
      deals,
      selectedAgeBands: keys,
      isAllAgeBands: keys.length === allKeys.length,
      conversionRate: ratable ? calculateConversionRate(deals, pool) : null,
    };
  });
}

// 存量视角：截止统计日累计开过多少试用账号，现在分别落在哪个状态。
// 与队列视角对账：累计转正 = Σ 各月队列的累计成交。
export function buildTrialInventory({ trials = [], asOfDate }) {
  const members = uniqueByCustomer(
    trials.filter((trial) => trial.trialStartDate && trial.trialStartDate <= asOfDate),
  );
  const outcomes = members.map((trial) => cohortOutcome(trial, asOfDate));
  const wonCustomers = outcomes.filter((outcome) => outcome === 'won').length;
  const lostCustomers = outcomes.filter((outcome) => outcome === 'lost').length;
  const openMembers = members.filter((trial, index) => outcomes[index] === 'open');
  const overdueCustomers = openMembers.filter((trial) => (
    (trial.effectiveExpiryDate || getEffectiveExpiryDate(trial, asOfDate)) < asOfDate
  )).length;
  const startMonths = members.map((trial) => monthKeyOf(trial.trialStartDate)).sort();
  return {
    source: 'presale',
    totalCustomers: members.length,
    activeCustomers: openMembers.length - overdueCustomers,
    overdueCustomers,
    wonCustomers,
    lostCustomers,
    conversionRate: calculateConversionRate(wonCustomers, members.length),
    firstMonthKey: startMonths[0] || '',
    firstMonthLabel: startMonths[0] ? toMonthLabel(startMonths[0]) : '',
  };
}

export function formatComparisonChange(metricKey, currentValue, previousValue) {
  const definition = COMPARISON_DEFINITIONS[metricKey];
  if (!definition) throw new Error(`未知的交付比较指标：${metricKey}`);
  const difference = Number(currentValue || 0) - Number(previousValue || 0);
  let changeLabel;
  if (definition.mode === 'percent') {
    changeLabel = Number(previousValue || 0) === 0 ? '—' : formatSigned((difference / previousValue) * 100, '%');
  } else if (definition.mode === 'rateDelta') {
    changeLabel = formatSigned(difference, '%');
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

/** 销售负责人解析不到人员或代称时的占位渠道；与服务端 currentCustomerStats 保持同一个 key。 */
export const UNASSIGNED_CHANNEL_KEY = 'unassigned';
const UNASSIGNED_CHANNEL_NAME = '待归属';

/**
 * 用当前客户每日快照覆盖各渠道的试用数量。
 * 只覆盖数量：预计金额仍来自售前手工导入的意向版本×标准价，快照里没有意向版本，算不出金额。
 * 解析不到渠道的账号单独归入"待归属"，不摊到任何真实渠道上。
 */
export function applyCurrentTrialCounts(distribution, trialChannelCounts) {
  if (!Array.isArray(trialChannelCounts)) return distribution;
  const countByChannel = new Map(trialChannelCounts.map((row) => [row.channelKey, Number(row.count || 0)]));
  const merged = distribution.map((channel) => {
    const count = countByChannel.get(channel.key) ?? 0;
    countByChannel.delete(channel.key);
    return { ...channel, count, currentTrials: count };
  });

  const unassignedCount = countByChannel.get(UNASSIGNED_CHANNEL_KEY) || 0;
  if (unassignedCount > 0) {
    merged.push({
      key: UNASSIGNED_CHANNEL_KEY,
      name: UNASSIGNED_CHANNEL_NAME,
      count: unassignedCount,
      currentTrials: unassignedCount,
      openTrials: unassignedCount,
      expectedAmountWan: 0,
      unassignedOwners: 0,
      versionBreakdown: [],
    });
  }
  return merged;
}

/**
 * 本月成交客户的渠道构成：按成交数倒序，附各渠道占本月成交总数的比例。
 * 只统计真的产生了成交的渠道——把 0 成交的渠道也列出来会让整页都是 0 行，
 * 而「这个月成交来自哪里」这个问题里，没有成交的渠道不是答案的一部分。
 */
export function buildConversionChannelRows(deals = [], channels = []) {
  const nameByKey = new Map(channels.map((channel) => [channel.key, channel.name]));
  nameByKey.set(UNASSIGNED_CHANNEL_KEY, UNASSIGNED_CHANNEL_NAME);

  const counts = new Map();
  for (const deal of deals) {
    const key = deal.channelKey || UNASSIGNED_CHANNEL_KEY;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const total = deals.length;
  return [...counts]
    .map(([key, convertedCustomers]) => ({
      key,
      channelKey: key,
      name: nameByKey.get(key) || key,
      convertedCustomers,
      share: total > 0 ? roundToOne((convertedCustomers / total) * 100) : 0,
    }))
    .sort((left, right) => right.convertedCustomers - left.convertedCustomers
      || left.name.localeCompare(right.name));
}

/** 成交版本占比：直接按成交事件里的正式版本汇总，多的版本排在前面。 */
export function buildDealVersionBreakdown(deals = []) {
  const counts = new Map();
  for (const deal of deals) {
    const existing = counts.get(deal.versionKey);
    if (existing) existing.count += 1;
    else counts.set(deal.versionKey, { key: deal.versionKey, name: deal.versionName, count: 1 });
  }
  return [...counts.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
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
  monthOptions = PRESALE_TRIAL_MONTH_OPTIONS,
  currentCustomer = null,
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
  const conversionTrend = buildConversionCohorts({ trials: preparedTrials, asOfDate, endMonthKey: monthKey });
  const currentCohort = conversionTrend.find((row) => row.monthKey === monthKey) || null;
  const previousCohort = conversionTrend.find((row) => row.monthKey === previousMonthKey(monthKey)) || null;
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
  const selectedCohortMembers = cohortMembersOfMonth(preparedTrials, monthKey, asOfDate);
  const versionFunnel = buildVersionFunnel({ members: selectedCohortMembers, versionCatalog, asOfDate });
  const presaleTrialInventory = buildTrialInventory({ trials: preparedTrials, asOfDate });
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

  // 「当前试用」这一族改用平台账号快照；尚未产生快照（功能刚上线）才沿用手工导入口径。
  // 售前 Excel 明细只覆盖导入过的月份，某个月没上传 KPI 就掉成 0，而库里其实还有几百个在试账号：
  // 本地库 7 月按明细算是 0，账号维表同一天有 554 个未过期试用账号。
  // 账号口径不随月份选择器变化，取的是「此刻还活着的试用账号」，与下方分布环图同源。
  const usesCurrentCustomerSnapshot = Boolean(currentCustomer?.available);
  const snapshotTrialTotal = usesCurrentCustomerSnapshot
    ? (currentCustomer.trialChannelCounts || []).reduce((sum, row) => sum + Number(row.count || 0), 0)
    : 0;
  // 两张图共用一条月份轴，中间不跳月：它们上下叠着看，刻度必须一根对一根。
  // 各自只保留有数据的月会错位——本地 2024-10/11 队列图没有账号、月度图有分母。
  const chartAxisMonths = usesCurrentCustomerSnapshot
    ? (() => {
      const keys = [
        ...(currentCustomer.trialCohortsByMonth || []).map((row) => String(row.monthKey)),
        ...(currentCustomer.monthlyConversionPool || []).map((row) => String(row.monthKey)),
      ].filter((key) => OPENED_MONTH_PATTERN.test(key)).sort();
      return keys.length ? monthKeyRange(keys[0], keys[keys.length - 1]) : [];
    })()
    : [];
  const accountTrialInventory = usesCurrentCustomerSnapshot
    ? buildAccountTrialCohorts(
      currentCustomer.trialCohortsByMonth,
      currentCustomer.snapshotDate,
      monthKey,
      currentCustomer.dealTrackingRange,
      chartAxisMonths,
    )
    : null;
  // 队列图按开通月，这张按成交月——两条轴含义不同，所以是两张图，不是一张图上两组系列。
  const monthlyConversionRate = usesCurrentCustomerSnapshot
    ? buildMonthlyConversionRate(currentCustomer.monthlyConversionPool, {
      selectedMonthKey: monthKey,
      dealTrackingRange: currentCustomer.dealTrackingRange,
      axisMonths: chartAxisMonths,
    })
    : null;
  // 所选月开通数从同一份按月明细里取，不再单独查库，两处不可能对不上。
  const snapshotTrialOpenedInMonth = accountTrialInventory
    ? (accountTrialInventory.months.find((row) => row.monthKey === monthKey)?.stillTrial || 0)
    : 0;

  // 该月的售前 Excel 是否导入过：既没有本月开始的试用，也没有本月成交，就是没导入。
  // 这个标记只控制仍需售前字段的展示；账号/API 已有的新增、成交、成交率和周期不能被它盖掉。
  const hasPresaleDetailForMonth = newTrials > 0 || wonThisMonth.length > 0;
  // 在试构成图跟着走账号口径，各月之和恒等于顶部 KPI；没有快照才回退售前明细的四段存量条。
  const trialInventory = accountTrialInventory || presaleTrialInventory;

  const kpis = {
    currentTrials: usesCurrentCustomerSnapshot ? snapshotTrialTotal : currentTrials.length,
    currentMonthActiveTrials: usesCurrentCustomerSnapshot ? snapshotTrialOpenedInMonth : currentMonthActiveTrials.length,
    historicalCarryover: usesCurrentCustomerSnapshot
      ? snapshotTrialTotal - snapshotTrialOpenedInMonth
      : historicalCarryover,
    newTrials,
    convertedCustomers: wonThisMonth.length,
    // 试用转化率改为「本月开始的试用队列 / 开始后 30 天内成交」，历史池口径降为对照。
    conversionRate: currentCohort?.conversionRate || 0,
    cohortStartedCustomers: currentCohort?.startedCustomers || 0,
    cohortWonCustomers: currentCohort?.wonInWindowCustomers || 0,
    // 超窗成交进不了转化率分子，卡片上必须点出来，否则「0% 但确实成交了」会被当成算错。
    cohortLateWonCustomers: currentCohort
      ? currentCohort.wonTotalCustomers - currentCohort.wonInWindowCustomers
      : 0,
    cohortPendingCustomers: currentCohort?.pendingCustomers || 0,
    cohortIsMature: currentCohort ? currentCohort.isMature : true,
    conversionBase: trialPoolCustomers.length,
    poolConversionRate: calculateConversionRate(wonThisMonth.length, trialPoolCustomers.length),
    cohortConvertedCustomers: convertedCohort.length,
    conversionCohort: behaviorCohort.length,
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
  const baseDistribution = channelCatalog.map((channel) => {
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

  // 每日快照可用时，两张饼图改用自动同步口径；尚未产生快照（功能刚上线）则继续沿用手工导入口径。
  const distribution = usesCurrentCustomerSnapshot
    ? applyCurrentTrialCounts(baseDistribution, currentCustomer.trialChannelCounts)
    : baseDistribution;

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

  const currentCustomerDeals = usesCurrentCustomerSnapshot ? (currentCustomer.deals || []) : null;
  const monthlyPlatformOpenings = usesCurrentCustomerSnapshot
    ? (currentCustomer.monthlyPlatformOpenings || [])
    : [];
  const platformTrialOpeningCount = monthlyPlatformOpenings.filter((row) => Number(row.level) === 2).length;
  const platformOfficialOpenings = monthlyPlatformOpenings.filter((row) => Number(row.level) !== 2);
  // 没有售前明细和真实成交事件时，用「本月开户且当前为正式版」填充下钻。
  // opened_at 绝不当成交日；前端会切换标题和说明，避免把开户误读成成交。
  const usesPlatformOpeningFallback = Boolean(
    usesCurrentCustomerSnapshot
    && !hasPresaleDetailForMonth
    && currentCustomerDeals.length === 0
    && platformOfficialOpenings.length > 0
  );
  const currentCustomerOutcomeRows = usesPlatformOpeningFallback
    ? platformOfficialOpenings
    : currentCustomerDeals;
  const conversionSourceRows = currentCustomerOutcomeRows ?? monthlyConvertedDeals;
  // 环图与渠道模块始终使用同一批事实；有真实成交时按成交，没有时明确降级为正式版开户。
  const channelConversion = buildConversionChannelRows(
    conversionSourceRows,
    channels,
  );
  const conversionVersionBreakdown = currentCustomerOutcomeRows
    ? buildDealVersionBreakdown(currentCustomerOutcomeRows)
    : buildConversionVersionBreakdown(purchasedVersionCatalog, monthlyConvertedDeals);
  const conversionVersionBreakdownByChannel = Object.fromEntries(channelConversion.map((channel) => [
    channel.key,
    currentCustomerOutcomeRows
      ? buildDealVersionBreakdown(currentCustomerOutcomeRows.filter((row) => row.channelKey === channel.key))
      : buildConversionVersionBreakdown(
        purchasedVersionCatalog,
        monthlyConvertedDeals.filter((deal) => deal.channelKey === channel.key),
      ),
  ]));
  // 点渠道后版本漏斗只看该渠道的队列，保留原有的「渠道 → 版本」下钻。
  const versionFunnelByChannel = Object.fromEntries(distribution.map((channel) => [
    channel.key,
    buildVersionFunnel({
      members: selectedCohortMembers.filter((trial) => trial.channelKey === channel.key),
      versionCatalog,
      asOfDate,
    }),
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

  const expiryWatchlist = operationalTrials.map((trial) => ({
    id: trial.id,
    customerName: trial.customerName,
    channelKey: trial.channelKey,
    channelName: trial.channelName || trial.channelKey,
    configOwner: trial.owner?.staffName || null,
    expectedVersionName: trial.expectedVersionName || versionByKey.get(trial.expectedVersionKey)?.name || '未选择',
    standardPriceWan: versionPrice(trial, versionByKey),
    accountOpenedDate: trial.accountOpenedDate || null,
    accountTypeName: trial.purchasedVersionName || trial.purchasedVersionKey
      ? (trial.purchasedVersionName || versionByKey.get(trial.purchasedVersionKey)?.name || '已购版本')
      : '试用版',
    baseExpiryDate: trial.baseExpiryDate,
    expiryDate: trial.effectiveExpiryDate,
    daysRemaining: differenceInDays(asOfDate, trial.effectiveExpiryDate),
    riskState: trial.riskState,
    forecastEligible: isForecastEligible(trial, monthKey, asOfDate),
  })).sort((left, right) => left.expiryDate.localeCompare(right.expiryDate) || left.customerName.localeCompare(right.customerName, 'zh-CN'));

  return {
    source,
    containsSeedData,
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
    // 上月转化率必须取本次统计日下的上月队列：上月快照按它自己的统计日算，
    // 队列还没走完 30 天窗，直接拿来对比会把上月压成接近 0。
    comparisonRows: buildComparisonRows(toComparisonMetrics(kpis), {
      ...previousMetrics,
      conversionRate: previousCohort?.conversionRate || 0,
    }),
    conversionTrend,
    // 有账号快照就画按开通月的队列去向柱；没有快照才回退到售前明细的队列趋势。
    accountConversionTrend: accountTrialInventory?.months || null,
    accountKnownDealTotal: accountTrialInventory?.totalKnownDeals ?? 0,
    accountUnknownTotal: accountTrialInventory?.totalUnknown ?? 0,
    accountDealTrackingRange: accountTrialInventory?.dealTrackingRange || null,
    // 按成交月的月度成交率：分子分母同月同源，分子是分母的子集。
    monthlyConversionRate: monthlyConversionRate?.months || null,
    trialInventory,
    versionFunnel,
    versionFunnelByChannel,
    channelConversion,
    conversionVersionBreakdown,
    conversionVersionBreakdownByChannel,
    usesCurrentCustomerSnapshot,
    currentCustomerSnapshotDate: usesCurrentCustomerSnapshot ? currentCustomer.snapshotDate : '',
    hasPresaleDetailForMonth,
    currentCustomerDealCount: currentCustomerDeals ? currentCustomerDeals.length : 0,
    platformOpeningCounts: {
      trial: platformTrialOpeningCount,
      official: platformOfficialOpenings.length,
    },
    conversionDataMode: usesPlatformOpeningFallback ? 'official-opening' : 'deal',
    // 客户明细跟随环图同一批事实。开户回退没有成交日，只保留真实开户时间。
    dealCustomers: usesCurrentCustomerSnapshot
      ? (currentCustomerOutcomeRows || []).map((row) => ({
          id: `${usesPlatformOpeningFallback ? 'opening' : 'deal'}-${row.accountKey}`,
          customerName: row.customerName,
          channelKey: row.channelKey,
          versionKey: row.versionKey,
          versionName: row.versionName,
          dealAt: row.dealDate || '',
          openedAt: row.openedAt,
        }))
      : wonThisMonth.map((trial) => ({
          id: `deal-${trial.id}`,
          customerName: trial.customerName,
          channelKey: trial.channelKey,
          versionKey: trial.purchasedVersionKey || 'unselected',
          versionName: trial.purchasedVersionName || versionByKey.get(trial.purchasedVersionKey)?.name || '未标记版本',
          dealAt: String(trial.dealAt || '').slice(0, 10),
          openedAt: trial.accountOpenedDate || '',
        })),
    staffLoadsByChannel,
    expiryWatchlist,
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

// 售前 Excel 明细的旧试用池趋势，仅保留给无账号快照时的交付页回退口径。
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
    previousMetrics: {},
    // 上月快照用于环比基线；快照口径只覆盖两张饼图，不参与环比，这里显式关掉避免误用本月快照。
    currentCustomer: null,
  });
  const snapshot = buildPresaleTrialSnapshot({
    ...payload,
    previousMetrics: toComparisonMetrics(previousSnapshot.kpis),
  });
  const monthlyComparison = buildMonthlyComparison(payload, snapshot);
  return {
    ...snapshot,
    monthlyComparison,
    comparisonSeries: buildComparisonSeries(monthlyComparison),
  };
}

// 把 4 个月的指标转成每项一条折线：points 从旧到新，末尾两点仍给出环比结论。
export function buildComparisonSeries(monthlyComparison = []) {
  if (!monthlyComparison.length) return [];
  const latest = monthlyComparison[monthlyComparison.length - 1];
  const previous = monthlyComparison[monthlyComparison.length - 2];
  return COMPARISON_KEYS.map((key) => {
    const definition = COMPARISON_DEFINITIONS[key];
    // 每项指标独立判断来源可用性。账号/API 已经覆盖的月份不能再被 Excel 的“未导入”状态盖掉；
    // 预计金额仍依赖售前明细，缺失时继续留空，不能伪造成 0。
    const hasValue = (month) => {
      if (Object.prototype.hasOwnProperty.call(month?.metricAvailability || {}, key)) {
        return Boolean(month.metricAvailability[key]);
      }
      return !MONTH_IMPORT_DEPENDENT_KEYS.includes(key) || month?.hasPresaleDetail !== false;
    };
    const current = Number(latest.metrics?.[key] || 0);
    const prior = Number(previous?.metrics?.[key] || 0);
    const comparable = hasValue(latest) && hasValue(previous);
    return {
      key,
      label: definition.label,
      points: monthlyComparison.map((month) => ({
        monthKey: month.monthKey,
        monthLabel: month.monthLabel,
        value: hasValue(month) ? Number(month.metrics?.[key] || 0) : null,
        label: hasValue(month) ? formatMetricValue(Number(month.metrics?.[key] || 0), definition) : '未导入',
      })),
      currentRaw: comparable ? current : null,
      previousRaw: comparable ? prior : null,
      ...(comparable
        ? formatComparisonChange(key, current, prior)
        : { changeLabel: '—', status: '未导入', statusTone: 'neutral' }),
    };
  });
}

// 4 个月并排对比。账号/API 事实优先，售前 Excel 回退并补充意向版本预计金额；
// 每项指标独立判定来源，不能再用整月 Excel 导入状态一刀切。
function buildMonthlyComparison(payload, snapshot) {
  const months = (payload.monthOptions || []).map((option) => option.value);
  const cohortRateByMonth = new Map(snapshot.conversionTrend.map((row) => [row.monthKey, row.conversionRate]));
  const accountCohortByMonth = new Map((snapshot.accountConversionTrend || []).map((row) => [row.monthKey, row]));
  const accountRateByMonth = new Map((snapshot.monthlyConversionRate || []).map((row) => [row.monthKey, row]));
  return months.map((key) => {
    const isSelected = key === snapshot.monthKey;
    const monthSnapshot = isSelected ? snapshot : buildPresaleTrialSnapshot({
      ...payload,
      monthKey: key,
      asOfDate: resolveHistoricalAsOfDate(key, snapshot.asOfDate),
      monthLabel: toMonthLabel(key),
      previousMonthLabel: toMonthLabel(previousMonthKey(key)),
      previousMetrics: {},
    });
    const accountCohort = accountCohortByMonth.get(key);
    const accountRate = accountRateByMonth.get(key);
    const hasPresaleDetail = monthSnapshot.hasPresaleDetailForMonth;
    const hasAccountCohort = snapshot.usesCurrentCustomerSnapshot && Boolean(accountCohort);
    const hasTrackedAccountRate = snapshot.usesCurrentCustomerSnapshot
      && Boolean(accountRate)
      && accountRate.coverage !== 'untracked';
    const hasAccountAverage = hasTrackedAccountRate && accountRate.averageTrialCustomerCount > 0;
    const presaleMetrics = toComparisonMetrics(monthSnapshot.kpis);
    return {
      monthKey: key,
      monthLabel: toMonthLabel(key),
      isSelected,
      hasPresaleDetail,
      metrics: {
        ...presaleMetrics,
        newTrials: hasAccountCohort ? accountCohort.knownCohort : presaleMetrics.newTrials,
        convertedCustomers: hasTrackedAccountRate ? accountRate.deals : presaleMetrics.convertedCustomers,
        conversionRate: hasTrackedAccountRate && accountRate.conversionRate != null
          ? accountRate.conversionRate
          : (cohortRateByMonth.get(key) || 0),
        averageTrialDays: hasAccountAverage ? accountRate.averageTrialDays : presaleMetrics.averageTrialDays,
      },
      metricAvailability: {
        newTrials: hasAccountCohort || hasPresaleDetail,
        convertedCustomers: hasTrackedAccountRate || hasPresaleDetail,
        conversionRate: (hasTrackedAccountRate && accountRate.conversionRate != null) || hasPresaleDetail,
        expectedAmountWan: hasPresaleDetail,
        urgentRisk: true,
        averageTrialDays: hasAccountAverage || hasPresaleDetail,
      },
    };
  }).reverse();
}

// 已完成的月份用完整自然月；所选月本身沿用它的可比统计日，不能越过它看未来。
function resolveHistoricalAsOfDate(monthKey, currentAsOfDate) {
  const [year, month] = monthKey.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return monthEnd < currentAsOfDate ? monthEnd : currentAsOfDate;
}

export async function loadPresaleConversionTrend(monthKey = DEFAULT_PRESALE_TRIAL_MONTH, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持加载售前试用数据库数据。');
  const payload = await fetchJson(fetchImpl, `/api/presale-trials?month=${encodeURIComponent(monthKey)}`);
  if (!payload.currentCustomer?.available) throw new Error('当前客户成交追踪暂无数据');

  const axisMonths = Array.from(
    { length: CONVERSION_TREND_MONTHS },
    (unused, index) => shiftMonthKey(payload.monthKey, index - CONVERSION_TREND_MONTHS + 1),
  );
  return buildMonthlyConversionRate(payload.currentCustomer.monthlyConversionPool, {
    selectedMonthKey: payload.monthKey,
    dealTrackingRange: payload.currentCustomer.dealTrackingRange,
    axisMonths,
  }).months.map((row) => ({
    monthKey: row.monthKey,
    label: row.monthLabel,
    rate: row.conversionRate,
    convertedCustomers: row.deals,
    conversionBase: row.pool,
    coverage: row.coverage,
  }));
}
