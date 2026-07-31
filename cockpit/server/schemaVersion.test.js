import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertRequiredSchemaStructure,
  assertRequiredSchemaVersions,
  REQUIRED_COLUMNS,
  REQUIRED_FOREIGN_KEYS,
  REQUIRED_INDEXES,
  REQUIRED_SCHEMA_VERSIONS,
} from './schemaVersion.js';

test('requires compute sync, presale lifecycle, customer fields, and account system versions', () => {
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260709_compute_token_usage'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_compute_usage_daily_upsert_key'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_compute_customer_snapshot_level_key'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_presale_trial_lifecycle'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_presale_trial_customer_fields'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_account_system'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260721_user_staff_identity'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_customer_name_matching'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260721_customer_master_identity'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260728_sales_roster_channels'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260720_daily_data_correction'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260721_revenue_fact_attribution'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260721_data_maintenance_integrity'));
  assert.deepEqual(REQUIRED_COLUMNS.biz_delivery_target_monthly, [
    'delivery_target_id', 'year_month', 'engineer_id', 'target_count',
  ]);
  assert.deepEqual(
    REQUIRED_INDEXES.biz_delivery_target_monthly.uq_delivery_target_month_engineer.parts,
    ['column:year_month', 'column:engineer_id'],
  );
  assert.deepEqual(REQUIRED_COLUMNS.dim_customer, [
    'customer_id', 'customer_code', 'canonical_name', 'normalized_name',
    'is_enabled', 'created_at', 'updated_at',
  ]);
  assert.deepEqual(REQUIRED_COLUMNS.dim_customer_alias, [
    'alias_id', 'customer_id', 'alias_name', 'normalized_name', 'created_at',
  ]);
  assert.ok(REQUIRED_COLUMNS.fact_revenue_order.includes('customer_id'));
  assert.ok(REQUIRED_COLUMNS.fact_presale_trial.includes('customer_id'));
  assert.ok(REQUIRED_COLUMNS.fact_customer_refund.includes('customer_id'));
  assert.deepEqual(
    REQUIRED_INDEXES.dim_customer_alias.uq_dim_customer_alias_normalized_name.parts,
    ['column:normalized_name'],
  );
  // 账号「关联人员」已下线：dim_user 只保留可见页面清单，不再有指向 dim_staff 的唯一列。
  assert.ok(REQUIRED_COLUMNS.dim_user.includes('visible_pages'));
  assert.ok(!REQUIRED_COLUMNS.dim_user.includes('staff_id'));
  assert.equal(REQUIRED_INDEXES.dim_user, undefined);
  assert.ok(!REQUIRED_FOREIGN_KEYS.some((foreignKey) => (
    foreignKey.join('.') === 'dim_user.staff_id.dim_staff.staff_id'
  )));
});

function connectionReturning(rows) {
  return {
    async execute(sql, params) {
      assert.match(sql, /FROM schema_migrations/);
      assert.deepEqual(params, REQUIRED_SCHEMA_VERSIONS);
      return [rows];
    },
  };
}

test('accepts a database with every required migration', async () => {
  const rows = REQUIRED_SCHEMA_VERSIONS.map((version) => ({ version }));
  await assert.doesNotReject(assertRequiredSchemaVersions(connectionReturning(rows)));
});

test('reports exactly which required migrations are missing', async () => {
  const missing = REQUIRED_SCHEMA_VERSIONS.slice(1);
  await assert.rejects(
    assertRequiredSchemaVersions(connectionReturning([{ version: REQUIRED_SCHEMA_VERSIONS[0] }])),
    new RegExp(missing.join(', ')),
  );
});

test('turns a missing migration table into an actionable error', async () => {
  const connection = {
    async execute() {
      throw new Error("Table 'schema_migrations' doesn't exist");
    },
  };
  await assert.rejects(
    assertRequiredSchemaVersions(connection),
    /npm run db:migrate.*bash update\.sh \/opt\/ceodashboard/,
  );
});

test('structure check rejects a complete migration ledger with a missing runtime column', async () => {
  const requiredColumns = {
    dim_role: ['role_key', 'can_write_business_data', 'can_access_maintenance', 'can_manage_accounts', 'can_bulk_import', 'can_clear_data'],
    dim_user: ['user_id', 'username', 'password_hash', 'display_name', 'visible_pages', 'role', 'is_enabled', 'must_change_password', 'password_changed_at', 'created_at', 'updated_at'],
    admin_audit_log: ['audit_id', 'actor_user_id', 'target_user_id', 'action_type', 'status', 'target_type', 'target_id', 'metadata_json', 'error_summary', 'created_at'],
    fact_presale_trial: ['trial_id', 'trial_code', 'account_opened_date', 'purchased_version_id', 'actual_deal_amount_yuan'],
    fact_presale_trial_behavior: ['behavior_id', 'trial_id', 'behavior_type', 'behavior_at'],
    fact_presale_trial_assignment: ['assignment_id', 'trial_id', 'channel_id', 'staff_id', 'assigned_at'],
    fact_presale_trial_extension: ['extension_id', 'trial_id', 'additional_days', 'request_key', 'approved_at'],
    dim_compute_level: ['level', 'level_name'],
    fact_compute_platform_period: ['start_time', 'end_time', 'total_points', 'incr_points', 'deduct_points'],
    fact_compute_usage_daily: ['stat_date', 'deduct_points', 'incr_points', 'pool_points', 'ocr_deduct_points', 'voc_deduct_points', 'video_deduct_points', 'reply_intercept_deduct_points', 'dialogue_test_deduct_points', 'synced_at'],
    fact_compute_customer_summary_period: ['start_time', 'end_time', 'customer_num', 'customer_total', 'deduct_points', 'pool_points', 'avg_ai_reply_rate', 'new_customer_num', 'new_shop_num', 'video_deduct_points', 'voc_deduct_points', 'synced_at'],
    fact_compute_customer_snapshot: ['snapshot_date', 'phone', 'nick_name', 'level', 'sales_manager', 'customer_manager', 'deduct_points', 'pool_points', 'avg_ai_reply_rate', 'video_deduct_points', 'voc_deduct_points', 'synced_at'],
    fact_compute_level_deduct_period: ['start_time', 'end_time', 'level', 'deduct_points', 'synced_at'],
    fact_compute_usage_range_period: ['start_time', 'end_time', 'usage_range', 'customer_count', 'synced_at'],
  };
  const columns = Object.entries(requiredColumns).flatMap(([table, names]) => names
    .filter((name) => !(table === 'dim_user' && name === 'must_change_password'))
    .map((name) => ({ TABLE_NAME: table, COLUMN_NAME: name })));
  const foreignKeys = [
    ['dim_user', 'role', 'dim_role', 'role_key'],
    ['admin_audit_log', 'actor_user_id', 'dim_user', 'user_id'],
    ['admin_audit_log', 'target_user_id', 'dim_user', 'user_id'],
    ['fact_presale_trial_behavior', 'trial_id', 'fact_presale_trial', 'trial_id'],
    ['fact_presale_trial_assignment', 'trial_id', 'fact_presale_trial', 'trial_id'],
    ['fact_presale_trial_extension', 'trial_id', 'fact_presale_trial', 'trial_id'],
  ].map(([TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME]) => ({
    TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME,
  }));
  const roles = [
    { role_key: 'admin', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 0, can_bulk_import: 0, can_clear_data: 0 },
    { role_key: 'ceo', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 1, can_bulk_import: 1, can_clear_data: 1 },
    { role_key: 'employee', can_write_business_data: 0, can_access_maintenance: 0, can_manage_accounts: 0, can_bulk_import: 0, can_clear_data: 0 },
    { role_key: 'super_admin', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 1, can_bulk_import: 1, can_clear_data: 1 },
  ];
  const connection = {
    async execute(sql) {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [columns];
      if (sql.includes('INFORMATION_SCHEMA.KEY_COLUMN_USAGE')) return [foreignKeys];
      if (sql.includes('FROM dim_role')) return [roles];
      return [[]];
    },
  };
  await assert.rejects(assertRequiredSchemaStructure(connection), /dim_user\.must_change_password/);
});

function completeStructureConnection({ alterColumns, alterIndexes } = {}) {
  let columns = Object.entries(REQUIRED_COLUMNS).flatMap(([table, names]) => names.map((name) => ({
    TABLE_NAME: table,
    COLUMN_NAME: name,
  })));
  let indexes = Object.entries(REQUIRED_INDEXES).flatMap(([table, definitions]) => (
    Object.entries(definitions).flatMap(([indexName, definition]) => definition.parts.map((part, index) => {
      const separator = part.indexOf(':');
      const type = part.slice(0, separator);
      const value = part.slice(separator + 1);
      return {
        TABLE_NAME: table,
        INDEX_NAME: indexName,
        COLUMN_NAME: type === 'column' ? value : null,
        EXPRESSION: type === 'expression'
          ? value.replace("''", "_utf8mb4\\'\\'")
          : null,
        SEQ_IN_INDEX: index + 1,
        NON_UNIQUE: definition.unique ? 0 : 1,
      };
    }))
  ));
  columns = alterColumns ? alterColumns(columns) : columns;
  indexes = alterIndexes ? alterIndexes(indexes) : indexes;
  const foreignKeys = REQUIRED_FOREIGN_KEYS.map(([
    TABLE_NAME,
    COLUMN_NAME,
    REFERENCED_TABLE_NAME,
    REFERENCED_COLUMN_NAME,
  ]) => ({ TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME }));
  const roles = [
    { role_key: 'admin', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 0, can_bulk_import: 0, can_clear_data: 0 },
    { role_key: 'ceo', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 1, can_bulk_import: 1, can_clear_data: 1 },
    { role_key: 'employee', can_write_business_data: 0, can_access_maintenance: 0, can_manage_accounts: 0, can_bulk_import: 0, can_clear_data: 0 },
    { role_key: 'super_admin', can_write_business_data: 1, can_access_maintenance: 1, can_manage_accounts: 1, can_bulk_import: 1, can_clear_data: 1 },
  ];
  return {
    async execute(sql) {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [columns];
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) return [indexes];
      if (sql.includes('INFORMATION_SCHEMA.KEY_COLUMN_USAGE')) return [foreignKeys];
      if (sql.includes('FROM dim_role')) return [roles];
      return [[]];
    },
  };
}

test('structure check accepts functional NULL-safe business keys and item-level supersede coverage', async () => {
  assert.ok(REQUIRED_COLUMNS.business_daily_change_item.includes('superseded_at'));
  assert.ok(REQUIRED_COLUMNS.business_daily_change_item.includes('superseded_by_actor_user_id'));
  assert.deepEqual(REQUIRED_INDEXES.fact_revenue_order.uq_fact_revenue_order_order_no.parts, ['column:order_no']);
  await assert.doesNotReject(assertRequiredSchemaStructure(completeStructureConnection()));
});

test('structure check rejects a natural-key index with the wrong functional expression', async () => {
  const connection = completeStructureConnection({
    alterIndexes: (indexes) => indexes.map((row) => (
      row.INDEX_NAME === 'uq_fact_revenue_daily_business_key' && row.SEQ_IN_INDEX === 2
        ? { ...row, EXPRESSION: 'coalesce(channel_id,0)' }
        : row
    )),
  });

  await assert.rejects(
    assertRequiredSchemaStructure(connection),
    /索引定义缺失或错误 fact_revenue_daily\.uq_fact_revenue_daily_business_key/,
  );
});

test('structure check rejects a non-unique or reordered natural-key index', async () => {
  const connection = completeStructureConnection({
    alterIndexes: (indexes) => indexes.map((row) => (
      row.INDEX_NAME === 'uq_fact_renewal_daily_business_key'
        ? { ...row, NON_UNIQUE: 1 }
        : row
    )),
  });

  await assert.rejects(
    assertRequiredSchemaStructure(connection),
    /索引定义缺失或错误 fact_renewal_daily\.uq_fact_renewal_daily_business_key/,
  );
});
