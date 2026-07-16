-- 更新时间: 2026-07-16 23:30:00 CST
-- 更新内容: 为存量售前试用表幂等新增客户开户日期与实际购买版本，并允许未知付款金额保持为空。

DROP PROCEDURE IF EXISTS migrate_presale_trial_customer_fields;
DELIMITER $$

CREATE PROCEDURE migrate_presale_trial_customer_fields()
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_presale_trial'
      AND COLUMN_NAME = 'account_opened_date'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD COLUMN account_opened_date DATE NULL
      COMMENT '客户实际开户日期；未知时保持为空'
      AFTER config_owner_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_presale_trial'
      AND COLUMN_NAME = 'purchased_version_id'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD COLUMN purchased_version_id BIGINT NULL
      COMMENT '实际购买版本；未成交或未知时保持为空'
      AFTER expected_version_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_presale_trial'
      AND INDEX_NAME = 'idx_presale_trial_purchased_version'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD KEY idx_presale_trial_purchased_version (purchased_version_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_presale_trial'
      AND COLUMN_NAME = 'purchased_version_id'
      AND REFERENCED_TABLE_NAME = 'dim_product_version'
      AND REFERENCED_COLUMN_NAME = 'version_id'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD CONSTRAINT fk_presale_trial_purchased_version
      FOREIGN KEY (purchased_version_id) REFERENCES dim_product_version (version_id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_presale_trial'
      AND COLUMN_NAME = 'actual_deal_amount_yuan'
      AND IS_NULLABLE = 'NO'
  ) THEN
    ALTER TABLE fact_presale_trial
      MODIFY COLUMN actual_deal_amount_yuan DECIMAL(18,2) NULL
      COMMENT '实际付款金额；未知时保持为空';
  END IF;
END$$

DELIMITER ;
CALL migrate_presale_trial_customer_fields();
DROP PROCEDURE migrate_presale_trial_customer_fields;

INSERT INTO schema_migrations (version, description)
VALUES ('20260717_presale_trial_customer_fields', '新增客户开户日期与实际购买版本并允许未知付款金额为空')
ON DUPLICATE KEY UPDATE description = VALUES(description);
