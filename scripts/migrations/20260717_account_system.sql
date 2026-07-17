-- 更新时间: 2026-07-17 22:25:00 CST
-- 更新内容: 固化三级账号权限、强制改密字段、角色外键与管理审计表；迁移可安全重复执行。

DROP PROCEDURE IF EXISTS migrate_account_system;
DELIMITER $$

CREATE PROCEDURE migrate_account_system()
BEGIN
  DECLARE migration_already_applied INT DEFAULT 0;

  SELECT COUNT(*) INTO migration_already_applied
  FROM schema_migrations
  WHERE version = '20260717_account_system';

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_role'
      AND COLUMN_NAME = 'can_write_business_data'
  ) THEN
    ALTER TABLE dim_role
      ADD COLUMN can_write_business_data TINYINT(1) NOT NULL DEFAULT 0 AFTER role_name;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_role'
      AND COLUMN_NAME = 'can_manage_accounts'
  ) THEN
    ALTER TABLE dim_role
      ADD COLUMN can_manage_accounts TINYINT(1) NOT NULL DEFAULT 0 AFTER can_access_maintenance;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_role'
      AND COLUMN_NAME = 'can_bulk_import'
  ) THEN
    ALTER TABLE dim_role
      ADD COLUMN can_bulk_import TINYINT(1) NOT NULL DEFAULT 0 AFTER can_manage_accounts;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_role'
      AND COLUMN_NAME = 'can_clear_data'
  ) THEN
    ALTER TABLE dim_role
      ADD COLUMN can_clear_data TINYINT(1) NOT NULL DEFAULT 0 AFTER can_bulk_import;
  END IF;

  INSERT INTO dim_role (
    role_key, role_name, can_write_business_data, can_access_maintenance,
    can_manage_accounts, can_bulk_import, can_clear_data
  ) VALUES
    ('super_admin', '超级管理员', 1, 1, 1, 1, 1),
    ('admin', '管理员', 1, 1, 0, 0, 0),
    ('employee', '员工', 0, 0, 0, 0, 0)
  ON DUPLICATE KEY UPDATE
    role_name = VALUES(role_name),
    can_write_business_data = VALUES(can_write_business_data),
    can_access_maintenance = VALUES(can_access_maintenance),
    can_manage_accounts = VALUES(can_manage_accounts),
    can_bulk_import = VALUES(can_bulk_import),
    can_clear_data = VALUES(can_clear_data);

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND COLUMN_NAME = 'must_change_password'
  ) THEN
    ALTER TABLE dim_user
      ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 1 AFTER is_enabled;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND COLUMN_NAME = 'password_changed_at'
  ) THEN
    ALTER TABLE dim_user
      ADD COLUMN password_changed_at DATETIME NULL AFTER must_change_password;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND COLUMN_NAME = 'updated_at'
  ) THEN
    ALTER TABLE dim_user
      ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP AFTER created_at;
  END IF;

  IF migration_already_applied = 0 THEN
    UPDATE dim_user
    SET role = CASE
      WHEN username = 'admin' THEN 'super_admin'
      WHEN role = 'admin' THEN 'admin'
      ELSE 'employee'
    END,
    must_change_password = 1,
    password_changed_at = NULL;

  END IF;

  UPDATE dim_user
  SET role = 'employee', updated_at = NOW()
  WHERE role NOT IN ('super_admin', 'admin', 'employee');

  DELETE FROM dim_role
  WHERE role_key NOT IN ('super_admin', 'admin', 'employee');

  ALTER TABLE dim_user ALTER COLUMN role SET DEFAULT 'employee';

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dim_user'
      AND COLUMN_NAME = 'role' AND REFERENCED_TABLE_NAME = 'dim_role'
      AND REFERENCED_COLUMN_NAME = 'role_key'
  ) THEN
    ALTER TABLE dim_user
      ADD CONSTRAINT fk_dim_user_role
      FOREIGN KEY (role) REFERENCES dim_role (role_key)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
END$$

DELIMITER ;
CALL migrate_account_system();
DROP PROCEDURE migrate_account_system;

CREATE TABLE IF NOT EXISTS admin_audit_log (
  audit_id BIGINT NOT NULL AUTO_INCREMENT,
  actor_user_id BIGINT NOT NULL,
  target_user_id BIGINT NULL,
  action_type VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'success',
  target_type VARCHAR(64) NOT NULL,
  target_id VARCHAR(128) NULL,
  metadata_json JSON NULL,
  error_summary TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (audit_id),
  KEY idx_admin_audit_actor_created (actor_user_id, created_at),
  KEY idx_admin_audit_target_created (target_user_id, created_at),
  CONSTRAINT fk_admin_audit_actor
    FOREIGN KEY (actor_user_id) REFERENCES dim_user (user_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_admin_audit_target
    FOREIGN KEY (target_user_id) REFERENCES dim_user (user_id)
    ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账号与数据治理管理审计';

INSERT INTO schema_migrations (version, description)
VALUES ('20260717_account_system', '三级账号权限、强制改密、角色外键与管理审计')
ON DUPLICATE KEY UPDATE description = VALUES(description);
