-- 更新时间: 2026-07-23 15:40:00 CST
-- 更新内容: 新增纷享销客 CRM 落库表：同步批次、对象记录（JSONB 原样保留）、对象字段结构快照。
--          CRM 数据先独立落库，不直接写入 fact_/dim_ 现有事实表，避免与 Excel 导入口径冲突。

CREATE TABLE IF NOT EXISTS crm_sync_run (
  run_id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP NULL,
  status TEXT NOT NULL DEFAULT 'running',
  object_count INTEGER NOT NULL DEFAULT 0,
  record_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NULL
);

-- 一张通用落库表：CRM 字段在 8 月上线前仍会调整，JSONB 原样保留可避免字段变更导致丢数。
CREATE TABLE IF NOT EXISTS crm_object_record (
  object_api_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  name TEXT NULL,
  owner_id TEXT NULL,
  owner_name TEXT NULL,
  own_department_id TEXT NULL,
  life_status TEXT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  crm_created_at TIMESTAMP NULL,
  crm_modified_at TIMESTAMP NULL,
  payload JSONB NOT NULL,
  synced_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (object_api_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_object_record_modified
  ON crm_object_record (object_api_name, crm_modified_at);

-- 字段结构快照：上线前后跑 describe 做差异比对，字段变更可见而非静默失效。
CREATE TABLE IF NOT EXISTS crm_object_schema (
  object_api_name TEXT NOT NULL,
  field_api_name TEXT NOT NULL,
  label TEXT NULL,
  field_type TEXT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  options JSONB NULL,
  captured_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (object_api_name, field_api_name)
);
