import { createDbConnection, queryRows } from './db.js';
import { REQUIRED_SCHEMA_VERSIONS } from './migrationManifest.js';

export { REQUIRED_SCHEMA_VERSIONS };

const RECOVERY_GUIDANCE = '源码/开发环境执行 npm run db:migrate；阿里云生产环境在交付包目录执行 bash update.sh /opt/ceodashboard';

const REQUIRED_COLUMNS = Object.freeze({
  dim_role: ['role_key', 'can_write_business_data', 'can_access_maintenance', 'can_manage_accounts', 'can_bulk_import', 'can_clear_data'],
  dim_user: ['user_id', 'username', 'password_hash', 'display_name', 'role', 'is_enabled', 'must_change_password', 'password_changed_at', 'created_at', 'updated_at'],
  admin_audit_log: ['audit_id', 'actor_user_id', 'target_user_id', 'action_type', 'status', 'target_type', 'target_id', 'metadata_json', 'error_summary', 'created_at'],
  fact_presale_trial: ['trial_id', 'trial_code', 'account_opened_date', 'purchased_version_id', 'actual_deal_amount_yuan'],
  fact_presale_trial_behavior: ['behavior_id', 'trial_id', 'behavior_type', 'behavior_at'],
  fact_presale_trial_assignment: ['assignment_id', 'trial_id', 'channel_id', 'staff_id', 'assigned_at'],
  fact_presale_trial_extension: ['extension_id', 'trial_id', 'additional_days', 'request_key', 'approved_at'],
  fact_customer_refund: [
    'refund_id', 'customer_name', 'customer_name_normalized', 'refund_at', 'payment_at',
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
  fact_compute_customer_snapshot: [
    'snapshot_date', 'phone', 'nick_name', 'level', 'sales_manager', 'customer_manager',
    'deduct_points', 'pool_points', 'avg_ai_reply_rate', 'video_deduct_points',
    'voc_deduct_points', 'synced_at',
  ],
  fact_compute_level_deduct_period: ['start_time', 'end_time', 'level', 'deduct_points', 'synced_at'],
  fact_compute_usage_range_period: ['start_time', 'end_time', 'usage_range', 'customer_count', 'synced_at'],
});

const REQUIRED_FOREIGN_KEYS = Object.freeze([
  ['dim_user', 'role', 'dim_role', 'role_key'],
  ['admin_audit_log', 'actor_user_id', 'dim_user', 'user_id'],
  ['admin_audit_log', 'target_user_id', 'dim_user', 'user_id'],
  ['fact_presale_trial_behavior', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_presale_trial_assignment', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_presale_trial_extension', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ['fact_customer_refund', 'sales_staff_id', 'dim_staff', 'staff_id'],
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
  const actualColumns = new Set(columnRows.map((row) => `${row.TABLE_NAME || row.table_name}.${row.COLUMN_NAME || row.column_name}`));
  const missingColumns = Object.entries(REQUIRED_COLUMNS).flatMap(([table, columns]) => (
    columns.filter((column) => !actualColumns.has(`${table}.${column}`)).map((column) => `${table}.${column}`)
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
    employee: [0, 0, 0, 0, 0],
  };
  const invalidRoles = [];
  if (roleRows.length !== 3) invalidRoles.push('角色行数必须恰好为 3');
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
    await assertRequiredSchemaStructure(connection);
  } finally {
    await connection.end();
  }
}
