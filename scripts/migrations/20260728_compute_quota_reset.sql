SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_quota_reset_column`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_quota_reset_column`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN
    -- 套餐重置量：近 365 天内余额在两笔充值之间「不降反升」的合计增量。
    -- 逐客户推导额度（定制额度口径）时要减掉它，否则重置前消耗掉的部分
    -- 和重置后补回的余额会被算两遍，期望虚高。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'reset_points_365d'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `reset_points_365d` bigint NOT NULL DEFAULT 0 COMMENT '近365天套餐重置增量；由充值流水的 before/after 余额差推得，仅用于扣减推导额度' AFTER `deduct_points_prior_year`;
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_quota_reset_column`();

DROP PROCEDURE IF EXISTS `ensure_compute_quota_reset_column`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260728_compute_quota_reset', 'compute customer quota reset points for per-customer quota derivation')
ON DUPLICATE KEY UPDATE description = VALUES(description);
