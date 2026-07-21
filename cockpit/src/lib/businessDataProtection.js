export const CUSTOMER_WORKBOOK_PAYMENT_SHEET = '销售回款表明细';
export const EXTERNAL_COMPUTE_OPENING = 'external_compute_new_customer';
export const MANUAL_DEPARTMENT_REVENUE = 'manual_department';

export function normalizeProtectionToken(value) {
  return value == null ? '' : String(value).normalize('NFKC').trim().toLowerCase();
}

export function isProtectedToken(value, reservedValue) {
  return normalizeProtectionToken(value) === normalizeProtectionToken(reservedValue);
}

// The customer-workbook importer intentionally writes no import_batch_id.
// Specialized business imports may reuse the same Excel sheet title, but they
// always carry a batch id and must remain ordinary revenue-order facts.
export function isCustomerWorkbookRevenueOrder(sourceSheet, importBatchId) {
  return isProtectedToken(sourceSheet, CUSTOMER_WORKBOOK_PAYMENT_SHEET)
    && importBatchId == null;
}
