-- 更新时间: 2026-07-21
-- 更新内容: 登录账号可显式绑定唯一人员身份；不按显示名自动猜测或回填。

DROP PROCEDURE IF EXISTS migrate_user_staff_identity;
DELIMITER $$

CREATE PROCEDURE migrate_user_staff_identity()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing table: dim_user';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_staff'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing table: dim_staff';
  END IF;

  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user' AND COLUMN_NAME = 'staff_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM dim_user
      WHERE staff_id IS NOT NULL
      GROUP BY staff_id
      HAVING COUNT(*) > 1
      LIMIT 1
    ) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'dim_user.staff_id 存在重复人员绑定，请先解除冲突后再迁移';
    END IF;

    IF EXISTS (
      SELECT 1 FROM dim_user AS user_row
      LEFT JOIN dim_staff AS staff ON staff.staff_id = user_row.staff_id
      WHERE user_row.staff_id IS NOT NULL AND staff.staff_id IS NULL
      LIMIT 1
    ) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'dim_user.staff_id 存在无效人员引用，请先修复后再迁移';
    END IF;
  ELSE
    ALTER TABLE dim_user
      ADD COLUMN staff_id BIGINT NULL COMMENT '绑定人员ID；必须由管理员显式选择' AFTER display_name;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND INDEX_NAME = 'uq_dim_user_staff_id'
  ) THEN
    ALTER TABLE dim_user ADD UNIQUE KEY uq_dim_user_staff_id (staff_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND COLUMN_NAME = 'staff_id' AND REFERENCED_TABLE_NAME = 'dim_staff'
      AND REFERENCED_COLUMN_NAME = 'staff_id'
  ) THEN
    ALTER TABLE dim_user
      ADD CONSTRAINT fk_dim_user_staff
      FOREIGN KEY (staff_id) REFERENCES dim_staff (staff_id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END$$

DELIMITER ;
CALL migrate_user_staff_identity();
DROP PROCEDURE migrate_user_staff_identity;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260721_user_staff_identity',
  '登录账号增加可空且唯一的人员身份外键；不自动猜测历史关联'
)
ON DUPLICATE KEY UPDATE description = VALUES(description);
