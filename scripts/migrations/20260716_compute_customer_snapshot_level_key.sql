SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_snapshot_level_key`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_snapshot_level_key`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN
    UPDATE `fact_compute_customer_snapshot`
    SET `level` = 0
    WHERE `level` IS NULL;

    ALTER TABLE `fact_compute_customer_snapshot`
      MODIFY COLUMN `level` tinyint unsigned NOT NULL DEFAULT 0 COMMENT '版本等级枚举；0 表示接口未返回';

    IF EXISTS (
      SELECT 1
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'fact_compute_customer_snapshot'
        AND INDEX_NAME = 'uniq_snapshot_customer'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        DROP INDEX `uniq_snapshot_customer`;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'fact_compute_customer_snapshot'
        AND INDEX_NAME = 'uniq_snapshot_customer_level'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD UNIQUE KEY `uniq_snapshot_customer_level` (`snapshot_date`, `phone`, `nick_name`, `level`);
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_snapshot_level_key`();

DROP PROCEDURE IF EXISTS `ensure_compute_snapshot_level_key`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260716_compute_customer_snapshot_level_key', 'level-aware compute customer snapshot dedup key')
ON DUPLICATE KEY UPDATE description = VALUES(description);
