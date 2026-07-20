const CHINA_OFFSET_MS = 8 * 3600 * 1000;
const DAY_MS = 86400000;

function normalizeNow(now) {
  if (now instanceof Date) return now.getTime();
  const value = Number(now);
  return Number.isFinite(value) ? value : Date.now();
}

export function chinaToday(now = Date.now()) {
  return new Date(normalizeNow(now) + CHINA_OFFSET_MS).toISOString().slice(0, 10);
}

export function chinaReportingDate(now = Date.now()) {
  return new Date(normalizeNow(now) + CHINA_OFFSET_MS - DAY_MS).toISOString().slice(0, 10);
}

export function chinaReportingMonth(now = Date.now()) {
  return chinaReportingDate(now).slice(0, 7);
}

export function isActualMonthDue(yearMonth, now = Date.now()) {
  return /^\d{4}-\d{2}$/.test(String(yearMonth || ''))
    && String(yearMonth) <= chinaReportingMonth(now);
}
