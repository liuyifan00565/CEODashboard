SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_usage_daily_upsert_key`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_usage_daily_upsert_key`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_usage_daily'
  ) THEN
    ALTER TABLE `fact_compute_usage_daily`
      MODIFY COLUMN `id` bigint NOT NULL AUTO_INCREMENT COMMENT '记录ID';

    IF NOT EXISTS (
      SELECT 1
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'fact_compute_usage_daily'
        AND INDEX_NAME = 'uniq_stat_date'
    ) THEN
      ALTER TABLE `fact_compute_usage_daily`
        ADD UNIQUE KEY `uniq_stat_date` (`stat_date`);
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_usage_daily_upsert_key`();

DROP PROCEDURE IF EXISTS `ensure_compute_usage_daily_upsert_key`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260716_compute_usage_daily_upsert_key', 'compute usage daily auto increment and stat date upsert key')
ON DUPLICATE KEY UPDATE description = VALUES(description);
