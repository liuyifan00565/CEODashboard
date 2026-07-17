// 更新时间: 2026-07-17 11:48:00 CST
// 更新内容: 统一前端北京时间 D-1 报告日与月累计默认范围，覆盖月初和年初回落。
const CHINA_TIME_ZONE = 'Asia/Shanghai';

function chinaDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHINA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function addDays(dateKey, days) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
}

export function chinaReportingDateKey(now = new Date()) {
  return addDays(chinaDateKey(now), -1);
}

export function reportingMonthToDateRange(now = new Date()) {
  const reportingDate = chinaReportingDateKey(now);
  return [`${reportingDate.slice(0, 7)}-01`, reportingDate];
}
