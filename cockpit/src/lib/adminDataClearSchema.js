export const ADMIN_DATA_CLEAR_CONFIRMATION = '清除所选业务数据';

export const ADMIN_DATA_CLEAR_GROUPS = Object.freeze([
  { key: 'revenue', label: '经营回款', grainLabel: '日级 + 月度', monthly: true },
  { key: 'target', label: '目标（含算力目标）', grainLabel: '月度', monthly: true },
  { key: 'cost', label: '渠道/人力成本', grainLabel: '月度', monthly: true },
  { key: 'opening', label: '开户', grainLabel: '日级', monthly: false },
  { key: 'versionSales', label: '版本销售', grainLabel: '日级', monthly: false },
  { key: 'renewal', label: '续费', grainLabel: '日级', monthly: false },
  { key: 'compute', label: '算力（外部同步事实）', grainLabel: '日级 + 周期', monthly: false },
  { key: 'delivery', label: '交付', grainLabel: '日级', monthly: false },
  { key: 'presaleTrial', label: '售前试用', grainLabel: '按试用开始日', monthly: false },
]);

const GROUP_KEYS = new Set(ADMIN_DATA_CLEAR_GROUPS.map((group) => group.key));

export class AdminDataClearScopeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AdminDataClearScopeError';
    this.code = code;
    this.statusCode = 400;
  }
}

function strictDate(value, fieldName) {
  const text = String(value || '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new AdminDataClearScopeError(`${fieldName}格式必须为 YYYY-MM-DD`, 'INVALID_CLEAR_DATE');
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (new Date(utc).toISOString().slice(0, 10) !== text) {
    throw new AdminDataClearScopeError(`${fieldName}不是有效日期`, 'INVALID_CLEAR_DATE');
  }
  return text;
}

function addUtcDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthsBetween(startDate, endDate) {
  const months = [];
  let cursor = `${startDate.slice(0, 7)}-01`;
  const last = `${endDate.slice(0, 7)}-01`;
  while (cursor <= last) {
    months.push(cursor.slice(0, 7));
    const date = new Date(`${cursor}T00:00:00.000Z`);
    date.setUTCMonth(date.getUTCMonth() + 1);
    cursor = date.toISOString().slice(0, 10);
  }
  return months;
}

export function normalizeAdminDataClearScope(input = {}) {
  const startDate = strictDate(input.startDate, '开始日期');
  const endDate = strictDate(input.endDate, '结束日期');
  if (endDate < startDate) throw new AdminDataClearScopeError('结束日期不能早于开始日期', 'REVERSED_CLEAR_RANGE');
  if (!Array.isArray(input.groupKeys) || input.groupKeys.length === 0) {
    throw new AdminDataClearScopeError('请至少选择一类业务数据', 'EMPTY_CLEAR_GROUPS');
  }
  const groupKeys = [];
  for (let index = 0; index < input.groupKeys.length; index += 1) {
    if (!Object.hasOwn(input.groupKeys, index)) {
      throw new AdminDataClearScopeError('业务数据类别无效', 'INVALID_CLEAR_GROUPS');
    }
    groupKeys.push(String(input.groupKeys[index]));
  }
  if (new Set(groupKeys).size !== groupKeys.length || groupKeys.some((key) => !GROUP_KEYS.has(key))) {
    throw new AdminDataClearScopeError('业务数据类别无效', 'INVALID_CLEAR_GROUPS');
  }
  const endExclusive = addUtcDays(endDate, 1);
  return {
    startDate,
    endDate,
    endExclusive,
    months: monthsBetween(startDate, endDate),
    startEpoch: Math.floor(Date.parse(`${startDate}T00:00:00+08:00`) / 1000),
    endExclusiveEpoch: Math.floor(Date.parse(`${endExclusive}T00:00:00+08:00`) / 1000),
    groupKeys,
  };
}

function sameOrderedValues(actual, expected) {
  return Array.isArray(actual)
    && actual.length === expected.length
    && actual.every((value, index) => value === expected[index]);
}

export function isAdminDataClearPreviewComplete(preview, range = {}, selectedKeys = []) {
  try {
    const expected = normalizeAdminDataClearScope({
      startDate: range.startDate,
      endDate: range.endDate,
      groupKeys: selectedKeys,
    });
    if (preview?.scope?.startDate !== expected.startDate
      || preview?.scope?.endDate !== expected.endDate
      || !sameOrderedValues(preview?.scope?.groupKeys, expected.groupKeys)
      || !sameOrderedValues(preview?.months, expected.months)
      || !Array.isArray(preview?.groups)
      || preview.groups.length !== expected.groupKeys.length) return false;

    let rowTotal = 0;
    for (let index = 0; index < preview.groups.length; index += 1) {
      const group = preview.groups[index];
      if (group?.key !== expected.groupKeys[index]
        || !Number.isSafeInteger(group?.rows)
        || group.rows < 0) return false;
      rowTotal += group.rows;
    }
    return Number.isSafeInteger(preview.totalRows)
      && preview.totalRows >= 0
      && preview.totalRows === rowTotal;
  } catch {
    return false;
  }
}

export function shiftAdminDataClearMonth(monthKey, offset) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey));
  const month = Number(match?.[2]);
  if (!match || month < 1 || month > 12) {
    throw new AdminDataClearScopeError('日历月份无效', 'INVALID_CLEAR_MONTH');
  }
  const date = new Date(`${monthKey}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + Number(offset || 0));
  return date.toISOString().slice(0, 7);
}

export function buildAdminDataClearCalendarDays(monthKey) {
  const normalizedMonth = shiftAdminDataClearMonth(monthKey, 0);
  const first = new Date(`${normalizedMonth}-01T00:00:00.000Z`);
  const mondayOffset = (first.getUTCDay() + 6) % 7;
  first.setUTCDate(first.getUTCDate() - mondayOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + index);
    const dateText = date.toISOString().slice(0, 10);
    return { date: dateText, day: date.getUTCDate(), inMonth: dateText.startsWith(normalizedMonth) };
  });
}

export function applyAdminDataClearDate(range = {}, dateValue) {
  const date = strictDate(dateValue, '选择日期');
  if (!range.startDate || range.endDate || date < range.startDate) {
    return { startDate: date, endDate: '' };
  }
  return { startDate: range.startDate, endDate: date };
}
