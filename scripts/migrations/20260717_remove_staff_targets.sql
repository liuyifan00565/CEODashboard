-- 更新时间: 2026-07-17 23:40:00 CST
-- 更新内容: 停用人员级目标口径；清理人员目标行并移除旧人员月表目标金额列。

DELETE FROM biz_target_monthly
WHERE staff_id IS NOT NULL;

DROP PROCEDURE IF EXISTS migrate_remove_staff_targets;
DELIMITER $$

CREATE PROCEDURE migrate_remove_staff_targets()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_sales_member_monthly'
      AND COLUMN_NAME = 'target_amount_yuan'
  ) THEN
    ALTER TABLE fact_sales_member_monthly
      DROP COLUMN target_amount_yuan;
  END IF;
END$$

DELIMITER ;
CALL migrate_remove_staff_targets();
DROP PROCEDURE migrate_remove_staff_targets;

INSERT INTO schema_migrations (version, description)
VALUES ('20260717_remove_staff_targets', '移除人员级目标口径')
ON DUPLICATE KEY UPDATE description = VALUES(description);
