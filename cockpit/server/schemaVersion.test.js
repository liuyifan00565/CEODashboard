import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertRequiredSchemaStructure,
  assertRequiredSchemaVersions,
  REQUIRED_SCHEMA_VERSIONS,
} from './schemaVersion.js';

test('requires compute sync, presale lifecycle, customer fields, and account system versions', () => {
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260709_compute_token_usage'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_compute_usage_daily_upsert_key'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_compute_customer_snapshot_level_key'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260716_presale_trial_lifecycle'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_presale_trial_customer_fields'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_account_system'));
  assert.ok(REQUIRED_SCHEMA_VERSIONS.includes('20260717_customer_name_matching'));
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
    dim_user: ['user_id', 'username', 'password_hash', 'display_name', 'role', 'is_enabled', 'must_change_password', 'password_changed_at', 'created_at', 'updated_at'],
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
