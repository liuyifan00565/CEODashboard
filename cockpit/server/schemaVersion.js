import { createDbConnection, isPostgres, queryRows } from './db.js';
import { REQUIRED_SCHEMA_VERSIONS } from './migrationManifest.js';

export { REQUIRED_SCHEMA_VERSIONS };

const RECOVERY_GUIDANCE = '源码/开发环境执行 npm run db:migrate；阿里云生产环境在交付包目录执行 bash update.sh /opt/ceodashboard';

export const REQUIRED_COLUMNS = Object.freeze({
  dim_role: ['role_key', 'can_write_business_data', 'can_access_maintenance', 'can_manage_accounts', 'can_bulk_import', 'can_clear_data'],
  dim_user: ['user_id', 'username', 'password_hash', 'display_name', 'staff_id', 'role', 'is_enabled', 'must_change_password', 'password_changed_at', 'created_at', 'updated_at'],
  admin_audit_log: ['audit_id', 'actor_user_id', 'target_user_id', 'action_type', 'status', 'target_type', 'target_id', 'metadata_json', 'error_summary', 'created_at'],
  dim_customer: ['customer_id', 'customer_code', 'canonical_name', 'normalized_name', 'is_enabled', 'created_at', 'updated_at'],
  dim_customer_alias: ['alias_id', 'customer_id', 'alias_name', 'normalized_name', 'created_at'],
  fact_presale_trial: ['trial_id', 'trial_code', 'customer_id', 'account_opened_date', 'purchased_version_id', 'actual_deal_amount_yuan'],
  fact_presale_trial_behavior: ['behavior_id', 'trial_id', 'behavior_type', 'behavior_at'],
  fact_presale_trial_assignment: ['assignment_id', 'trial_id', 'channel_id', 'staff_id', 'assigned_at'],
  fact_presale_trial_extension: ['extension_id', 'trial_id', 'additional_days', 'request_key', 'approved_at'],
  fact_customer_refund: [
    'refund_id', 'customer_id', 'customer_name', 'customer_name_normalized', 'refund_at', 'payment_at',
    'refund_amount_yuan', 'sales_staff_id', 'source_workbook', 'source_sheet',
    'source_row_no', 'source_row_hash',
  ],
  dim_compute_level: ['level', 'level_name'],
  fact_compute_platform_period: ['start_time', 'end_time', 'total_points', 'incr_points', 'deduct_points'],
  fact_compute_usage_daily: [
    'stat_date', 'deduct_points', 'incr_points', 'pool_points', 'ocr_deduct_points',
    'voc_deduct_points', 'video_deduct_points', 'reply_intercept_deduct_points',
    'dialogue_test_deduct_points', 'synced_at',
  ],
  fact_compute_customer_summary_period: [
    'start_time', 'end_time', 'customer_num', 'customer_total', 'deduct_points',
    'pool_points', 'avg_ai_reply_rate', 'new_customer_num', 'new_shop_num',
    'video_deduct_points', 'voc_deduct_points', 'synced_at',
  ],
  dim_platform_account: [
    'account_id', 'user_id', 'nick_name', 'phone', 'level', 'sales_manager', 'customer_manager',
    'balance_points', 'usage_window_points', 'usage_total_points', 'avg_ai_reply_rate',
    'usage_window_start', 'usage_window_end', 'customer_id', 'synced_at',
  ],
  fact_platform_account_daily: [
    'stat_date', 'account_id', 'deduct_points', 'video_deduct_points', 'voc_deduct_points',
    'avg_ai_reply_rate', 'synced_at',
  ],
  fact_account_level_daily: ['stat_date', 'account_id', 'level', 'synced_at'],
  fact_current_customer_deal: [
    'account_id', 'deal_date', 'from_level', 'to_level', 'nick_name', 'company_name',
    'sales_manager', 'channel_key', 'customer_id', 'synced_at',
  ],
  fact_revenue_daily: ['record_uid'],
  fact_revenue_order: ['record_uid', 'order_no', 'customer_id'],
  fact_opening_account_daily: ['record_uid'],
  fact_version_sales_daily: ['record_uid'],
  fact_renewal_daily: ['record_uid'],
  fact_delivery_order: ['record_uid', 'delivery_order_code'],
  biz_delivery_target_monthly: ['delivery_target_id', 'year_month', 'engineer_id', 'target_count'],
  business_daily_dataset_state: ['dataset_key', 'authority_scope', 'generation', 'last_change_set_id', 'updated_at'],
  business_daily_change_request: [
    'request_id', 'request_key', 'actor_user_id', 'dataset_key', 'operation', 'record_uid',
    'expected_version', 'payload_json', 'state_hash', 'status', 'result_json', 'expires_at',
    'change_set_id', 'created_at', 'updated_at',
  ],
  business_daily_change_set: [
    'change_set_id', 'request_id', 'request_key', 'actor_user_id', 'kind', 'reason',
    'origin_change_set_id', 'row_count', 'created_at', 'undo_expires_at',
    'reverted_by_change_set_id', 'reverted_at', 'superseded_at', 'superseded_source',
    'superseded_by_actor_user_id', 'superseded_by_audit_id', 'payload_purged_at', 'metadata_json',
  ],
  business_daily_change_item: [
    'item_id', 'change_set_id', 'dataset_key', 'record_uid', 'action', 'record_date',
    'before_version', 'after_version', 'before_hash', 'after_hash', 'before_json', 'after_json',
    'superseded_at', 'superseded_source', 'superseded_by_actor_user_id', 'superseded_by_audit_id',
  ],
  business_daily_record_head: [
    'dataset_key', 'record_uid', 'authority_scope', 'version', 'is_deleted', 'current_hash',
    'last_change_set_id', 'last_source', 'updated_at',
  ],
});

export const REQUIRED_INDEXES = Object.freeze({
  dim_user: Object.freeze({
    uq_dim_user_staff_id: Object.freeze({
      unique: true,
      parts: Object.freeze(['column:staff_id']),
    }),
  }),
  dim_customer: Object.freeze({
    uq_dim_customer_code: Object.freeze({
      unique: true,
      parts: Object.freeze(['column:customer_code']),
    }),
  }),
  dim_customer_alias: Object.freeze({
    uq_dim_customer_alias_normalized_name: Object.freeze({
      unique: true,
      parts: Object.freeze(['column:normalized_name']),
    }),
  }),
  fact_presale_trial: Object.freeze({
    idx_presale_trial_customer_id: Object.freeze({
      unique: false,
      parts: Object.freeze(['column:customer_id']),
    }),
  }),
  fact_customer_refund: Object.freeze({
    idx_customer_refund_customer: Object.freeze({
      unique: false,
      parts: Object.freeze(['column:customer_id']),
    }),
  }),
  dim_platform_account: Object.freeze({
    dim_platform_account_idx_customer_id: Object.freeze({
      unique: false,
      parts: Object.freeze(['column:customer_id']),
    }),
  }),
  biz_delivery_target_monthly: Object.freeze({
    uq_delivery_target_month_engineer: Object.freeze({
      unique: true,
      parts: Object.freeze(['column:year_month', 'column:engineer_id']),
    }),
  }),
  fact_revenue_order: Object.freeze({
    idx_revenue_order_customer: Object.freeze({
      unique: false,
      parts: Object.freeze(['column:customer_id']),
    }),
    uq_fact_revenue_order_order_no: Object.freeze({
      unique: true,
      parts: Object.freeze(['column:order_no']),
    }),
  }),
  fact_revenue_daily: Object.freeze({
    uq_fact_revenue_daily_business_key: Object.freeze({
      unique: true,
      parts: Object.freeze([
        'column:stat_date',
        'expression:(channel_idisnull)', 'expression:coalesce(channel_id,0)',
        'expression:(staff_idisnull)', 'expression:coalesce(staff_id,0)',
        'expression:(department_idisnull)', 'expression:coalesce(department_id,0)',
        'expression:(version_idisnull)', 'expression:coalesce(version_id,0)',
        'column:order_type',
      ]),
    }),
  }),
  fact_opening_account_daily: Object.freeze({
    uq_fact_opening_daily_business_key: Object.freeze({
      unique: true,
      parts: Object.freeze([
        'column:stat_date',
        'expression:(channel_idisnull)', 'expression:coalesce(channel_id,0)',
        'expression:(staff_idisnull)', 'expression:coalesce(staff_id,0)',
        'expression:(opening_metric_typeisnull)', "expression:coalesce(opening_metric_type,'')",
      ]),
    }),
  }),
  fact_version_sales_daily: Object.freeze({
    uq_fact_version_sales_daily_business_key: Object.freeze({
      unique: true,
      parts: Object.freeze([
        'column:stat_date', 'column:version_id',
        'expression:(channel_idisnull)', 'expression:coalesce(channel_id,0)',
      ]),
    }),
  }),
  fact_renewal_daily: Object.freeze({
    uq_fact_renewal_daily_business_key: Object.freeze({
      unique: true,
      parts: Object.freeze([
        'column:stat_date',
        'expression:(channel_idisnull)', 'expression:coalesce(channel_id,0)',
        'expression:(version_idisnull)', 'expression:coalesce(version_id,0)',
      ]),
    }),
  }),
  business_daily_change_item: Object.freeze({
    idx_daily_change_item_pending: Object.freeze({
      unique: false,
      parts: Object.freeze(['column:dataset_key', 'column:superseded_at', 'column:change_set_id']),
    }),
  }),
});

export const REQUIRED_FOREIGN_KEYS = Object.freeze([
  ['dim_user', 'role', 'dim_role', 'role_key'],
  ['dim_user', 'staff_id', 'dim_staff', 'staff_id'],
  ['admin_audit_log', 'actor_user_id', 'dim_user', 'user_id'],
  ['admin_audit_log', 'target_user_id', 'dim_user', 'user_id'],
  ['dim_customer_alias', 'customer_id', 'dim_customer', 'customer_id'],
  ['fact_revenue_order', 'customer_id', 'dim_customer', 'customer_id'],
  ['fact_presale_trial', 'customer_id', 'dim_customer', 'customer_id'],
  ['fact_customer_refund', 'customer_id', 'dim_customer', 'customer_id'],
  ['dim_platform_account', 'customer_id', 'dim_customer', 'customer_id'],
  ['fact_presale_trial_behavior', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_presale_trial_assignment', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_presale_trial_extension', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_customer_refund', 'sales_staff_id', 'dim_staff', 'staff_id'],
  ['business_daily_change_request', 'actor_user_id', 'dim_user', 'user_id'],
  ['business_daily_change_set', 'actor_user_id', 'dim_user', 'user_id'],
  ['business_daily_change_item', 'change_set_id', 'business_daily_change_set', 'change_set_id'],
  ['business_daily_change_item', 'superseded_by_actor_user_id', 'dim_user', 'user_id'],
]);

export async function assertRequiredSchemaVersions(connection) {
  let rows;
  try {
    rows = await queryRows(
      connection,
      `SELECT version
       FROM schema_migrations
       WHERE version IN (${REQUIRED_SCHEMA_VERSIONS.map(() => '?').join(', ')})`,
      REQUIRED_SCHEMA_VERSIONS,
    );
  } catch (err) {
    throw new Error(`数据库迁移台账不可用；${RECOVERY_GUIDANCE}：${err.message}`);
  }

  const applied = new Set(rows.map((row) => row.version));
  const missing = REQUIRED_SCHEMA_VERSIONS.filter((version) => !applied.has(version));
  if (missing.length) {
    throw new Error(`数据库结构版本落后；${RECOVERY_GUIDANCE}；缺少：${missing.join(', ')}`);
  }
}

export async function assertRequiredSchemaStructure(connection) {
  const tableNames = Object.keys(REQUIRED_COLUMNS);
  const columnRows = await queryRows(
    connection,
    `SELECT TABLE_NAME, COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME IN (${tableNames.map(() => '?').join(', ')})`,
    tableNames,
  );
  const actualColumns = new Set(columnRows.map((row) => (
    `${row.TABLE_NAME || row.table_name}.${row.COLUMN_NAME || row.column_name}`
  )));
  const missingColumns = Object.entries(REQUIRED_COLUMNS).flatMap(([table, columns]) => (
    columns.filter((column) => !actualColumns.has(`${table}.${column}`)).map((column) => `${table}.${column}`)
  ));

  const indexRows = await queryRows(
    connection,
    `SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME, EXPRESSION, SEQ_IN_INDEX, NON_UNIQUE
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME IN (${Object.keys(REQUIRED_INDEXES).map(() => '?').join(', ')})`,
    Object.keys(REQUIRED_INDEXES),
  );
  const indexesByName = new Map();
  for (const row of indexRows) {
    const table = row.TABLE_NAME || row.table_name;
    const index = row.INDEX_NAME || row.index_name;
    const key = `${table}.${index}`;
    if (!indexesByName.has(key)) indexesByName.set(key, []);
    indexesByName.get(key).push(row);
  }
  const invalidIndexes = Object.entries(REQUIRED_INDEXES).flatMap(([table, indexes]) => (
    Object.entries(indexes).flatMap(([indexName, expected]) => {
      const rows = indexesByName.get(`${table}.${indexName}`);
      if (!rows) return [`${table}.${indexName}`];
      rows.sort((left, right) => Number(left.SEQ_IN_INDEX || left.seq_in_index) - Number(right.SEQ_IN_INDEX || right.seq_in_index));
      const parts = rows.map((row) => {
        const column = row.COLUMN_NAME || row.column_name;
        if (column) return `column:${String(column).toLowerCase()}`;
        const expression = String(row.EXPRESSION || row.expression || '')
          .toLowerCase()
          .replaceAll('`', '')
          .replaceAll('_utf8mb4', '')
          .replaceAll('\\', '')
          .replace(/\s+/g, '');
        return `expression:${expression}`;
      });
      const isUnique = Number(rows[0].NON_UNIQUE ?? rows[0].non_unique) === 0;
      return isUnique === expected.unique && parts.join('\0') === expected.parts.join('\0')
        ? []
        : [`${table}.${indexName}`];
    })
  ));

  const foreignKeyRows = await queryRows(
    connection,
    `SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`,
  );
  const actualForeignKeys = new Set(foreignKeyRows.map((row) => [
    row.TABLE_NAME || row.table_name,
    row.COLUMN_NAME || row.column_name,
    row.REFERENCED_TABLE_NAME || row.referenced_table_name,
    row.REFERENCED_COLUMN_NAME || row.referenced_column_name,
  ].join('.')));
  const missingForeignKeys = REQUIRED_FOREIGN_KEYS
    .filter((foreignKey) => !actualForeignKeys.has(foreignKey.join('.')))
    .map((foreignKey) => foreignKey.join(' → '));

  const roleRows = await queryRows(
    connection,
    `SELECT role_key, can_write_business_data, can_access_maintenance,
            can_manage_accounts, can_bulk_import, can_clear_data
     FROM dim_role
     ORDER BY role_key`,
  );
  const expectedRoles = {
    super_admin: [1, 1, 1, 1, 1],
    admin: [1, 1, 0, 0, 0],
    ceo: [1, 1, 1, 1, 1],
    employee: [0, 0, 0, 0, 0],
  };
  const invalidRoles = [];
  if (roleRows.length !== 4) invalidRoles.push('角色行数必须恰好为 4');
  for (const row of roleRows) {
    const expected = expectedRoles[row.role_key];
    const actual = [
      row.can_write_business_data,
      row.can_access_maintenance,
      row.can_manage_accounts,
      row.can_bulk_import,
      row.can_clear_data,
    ].map(Number);
    if (!expected || actual.some((value, index) => value !== expected[index])) {
      invalidRoles.push(`dim_role.${row.role_key || 'unknown'}`);
    }
  }

  const problems = [
    ...missingColumns.map((item) => `缺少列 ${item}`),
    ...invalidIndexes.map((item) => `索引定义缺失或错误 ${item}`),
    ...missingForeignKeys.map((item) => `缺少外键 ${item}`),
    ...invalidRoles.map((item) => `角色配置错误 ${item}`),
  ];
  if (problems.length) {
    throw new Error(`数据库结构检查失败，请重新执行 npm run db:migrate：${problems.join('；')}`);
  }
}

export async function verifyDatabaseSchema() {
  const connection = await createDbConnection();
  try {
    await assertRequiredSchemaVersions(connection);
    // 结构自检依赖 MySQL 专有目录（information_schema.statistics、REFERENCED_TABLE_NAME 等），
    // Postgres 下不可用；PG 结构由基线 DDL 保证，跳过运行期结构自检。
    if (!isPostgres()) await assertRequiredSchemaStructure(connection);
  } finally {
    await connection.end();
  }
}
