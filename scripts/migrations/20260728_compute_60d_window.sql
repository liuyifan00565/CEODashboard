SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_60d_column`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_60d_column`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN
    -- 近 60 天消耗：健康分的「实际日均」口径。
    -- 7 天窗口太抖，单周波动就能把达成率带偏；60 天是稳态速率。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'deduct_points_60d'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `deduct_points_60d` bigint NOT NULL DEFAULT 0 COMMENT '近 60 个完整日消耗；健康分的实际日均口径' AFTER `deduct_points_30d`;
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_60d_column`();

DROP PROCEDURE IF EXISTS `ensure_compute_60d_column`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260728_compute_60d_window', 'compute customer 60-day usage window as the health score actual rate')
ON DUPLICATE KEY UPDATE description = VALUES(description);
