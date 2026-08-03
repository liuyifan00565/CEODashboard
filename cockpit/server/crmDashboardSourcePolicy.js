export const CRM_DASHBOARD_CUTOVER_DATE = '2026-08-01';
export const CRM_DASHBOARD_CUTOVER_MONTH = CRM_DASHBOARD_CUTOVER_DATE.slice(0, 7);

export function isCrmDashboardMonth(yearMonth) {
  return /^\d{4}-\d{2}$/.test(String(yearMonth ?? ''))
    && String(yearMonth) >= CRM_DASHBOARD_CUTOVER_MONTH;
}

export function assertManualTargetMonthAllowed(yearMonth) {
  if (!isCrmDashboardMonth(yearMonth)) return;
  const error = new Error(
    `${yearMonth} 起经营目标由纷享销客 CRM 统一提供，请在 CRM 中维护目标后重新同步。`,
  );
  error.code = 'CRM_TARGET_SOURCE_OWNED';
  throw error;
}
