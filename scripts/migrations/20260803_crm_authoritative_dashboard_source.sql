-- 更新时间: 2026-08-03 CST
-- 更新内容: 将纷享销客 CRM 明确为 2026-08 起的经营回款与目标权威来源；
--          保留上游已消失记录的可审计标记，并记录目标来源与行哈希。

ALTER TABLE crm_object_record
  ADD COLUMN IF NOT EXISTS source_absent_at TIMESTAMP NULL;

CREATE INDEX IF NOT EXISTS idx_crm_object_record_source_presence
  ON crm_object_record (object_api_name, source_absent_at);

ALTER TABLE biz_target_monthly
  ADD COLUMN IF NOT EXISTS source_system TEXT NOT NULL DEFAULT 'manual';

ALTER TABLE biz_target_monthly
  ADD COLUMN IF NOT EXISTS source_row_hash TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_biz_target_monthly_source
  ON biz_target_monthly (source_system, year_month);
