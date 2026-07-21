-- 更新时间: 2026-07-21
-- 更新内容: 修复人员目标初始化漂移，删除已停用的销售人员月度事实表，
--           并为交付月度目标建立可安全写入的自增主键和月份/工程师唯一键。

DROP PROCEDURE IF EXISTS validate_data_maintenance_integrity;
DELIMITER $$

CREATE PROCEDURE validate_data_maintenance_integrity()
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'biz_delivery_target_monthly'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Missing table: biz_delivery_target_monthly';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM biz_delivery_target_monthly
    WHERE engineer_id IS NULL
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'biz_delivery_target_monthly 存在未归属工程师的目标，请先修复后再迁移';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM biz_delivery_target_monthly
    GROUP BY `year_month`, engineer_id
    HAVING COUNT(*) > 1
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'biz_delivery_target_monthly 存在重复月份工程师目标，请先修复后再迁移';
  END IF;
END$$

DELIMITER ;
CALL validate_data_maintenance_integrity();
DROP PROCEDURE validate_data_maintenance_integrity;

-- 旧完整初始化曾提前登记 20260717_remove_staff_targets，却保留人员目标行。
-- 新迁移再次执行清理，确保历史卷与 fresh init 最终状态一致。
DELETE FROM biz_target_monthly
WHERE staff_id IS NOT NULL;

DROP TABLE IF EXISTS fact_sales_member_monthly;

DROP PROCEDURE IF EXISTS migrate_delivery_target_integrity;
DELIMITER $$

CREATE PROCEDURE migrate_delivery_target_integrity()
BEGIN
  ALTER TABLE biz_delivery_target_monthly
    MODIFY COLUMN delivery_target_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '交付目标ID',
    MODIFY COLUMN engineer_id BIGINT NOT NULL COMMENT '实施工程师ID；交付目标归属';

  IF NOT EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'biz_delivery_target_monthly'
      AND INDEX_NAME = 'uq_delivery_target_month_engineer'
  ) THEN
    ALTER TABLE biz_delivery_target_monthly
      ADD UNIQUE KEY uq_delivery_target_month_engineer (`year_month`, engineer_id);
  END IF;
END$$

DELIMITER ;
CALL migrate_delivery_target_integrity();
DROP PROCEDURE migrate_delivery_target_integrity;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260721_data_maintenance_integrity',
  '清理旧人员目标与人员月表；交付目标增加自增主键和月份工程师唯一键'
)
ON DUPLICATE KEY UPDATE description = VALUES(description);
