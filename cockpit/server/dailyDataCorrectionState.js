const DAILY_DATASET_KEYS = new Set([
  'revenue_daily',
  'revenue_order',
  'opening_daily',
  'version_sales_daily',
  'renewal_daily',
  'delivery_order',
]);

export async function invalidateDailyDatasetPreviews(connection, { datasets } = {}) {
  const requested = (Array.isArray(datasets) ? datasets : datasets == null ? [] : [datasets])
    .map((value) => String(value));
  const invalid = requested.filter((key) => !DAILY_DATASET_KEYS.has(key));
  if (invalid.length) {
    const error = new Error(`未知的日级数据类型：${[...new Set(invalid)].join(', ')}`);
    error.code = 'DAILY_DATASET_INVALID';
    throw error;
  }
  const keys = [...new Set(requested)].sort();
  for (const key of keys) {
    await connection.execute(
      `INSERT INTO business_daily_dataset_state
       (dataset_key, authority_scope, generation, updated_at)
       VALUES (?, ?, 1, CURRENT_TIMESTAMP(6))
       ON CONFLICT (dataset_key, authority_scope) DO UPDATE SET generation = business_daily_dataset_state.generation + 1,
         last_change_set_id = NULL, updated_at = CURRENT_TIMESTAMP(6)`,
      [key, 'business'],
    );
  }
  return { invalidatedDatasets: keys };
}
