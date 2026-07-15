-- 更新时间: 2026-07-15 17:45 CST
-- 更新内容: 合并 main 新增的 dim_role 角色权限表（含 admin/lyf 预置角色），随迁移一起显式建表，不再依赖运行时 ensureAuthSchema。
-- 更新时间: 2026-07-15 16:05 CST
-- 更新内容: 将保留的登录表与订单导入兼容列纳入显式迁移，替代请求和导入过程中的运行时 DDL。

CREATE TABLE IF NOT EXISTS dim_role (
  role_key VARCHAR(32) NOT NULL,
  role_name VARCHAR(64) NOT NULL,
  can_access_maintenance TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (role_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录角色权限';

INSERT INTO dim_role (role_key, role_name, can_access_maintenance)
VALUES ('admin', '管理员', 1)
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name), can_access_maintenance = VALUES(can_access_maintenance);

INSERT INTO dim_role (role_key, role_name, can_access_maintenance)
VALUES ('lyf', 'lyf', 0)
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name), can_access_maintenance = VALUES(can_access_maintenance);

CREATE TABLE IF NOT EXISTS dim_user (
  user_id BIGINT NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(64) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'admin',
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_user_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录账号';

CREATE TABLE IF NOT EXISTS user_session (
  session_token VARCHAR(64) NOT NULL,
  user_id BIGINT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL,
  PRIMARY KEY (session_token),
  KEY idx_user_session_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录会话';

DROP PROCEDURE IF EXISTS migrate_runtime_schema;
DELIMITER $$

CREATE PROCEDURE migrate_runtime_schema()
BEGIN
  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'
  ) THEN
    ALTER TABLE fact_revenue_order MODIFY COLUMN stat_date DATE NULL;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'channel_source_id'
    ) THEN
      ALTER TABLE fact_revenue_order ADD COLUMN channel_source_id BIGINT NULL AFTER channel_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'net_amount_yuan'
    ) THEN
      ALTER TABLE fact_revenue_order ADD COLUMN net_amount_yuan DECIMAL(18,2)
        GENERATED ALWAYS AS (sales_amount_yuan - refund_amount_yuan) STORED AFTER refund_amount_yuan;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'other_note'
    ) THEN
      ALTER TABLE fact_revenue_order ADD COLUMN other_note TEXT NULL AFTER remark;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'source_row_hash'
    ) THEN
      ALTER TABLE fact_revenue_order ADD COLUMN source_row_hash CHAR(64) NULL AFTER import_batch_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND INDEX_NAME = 'idx_revenue_order_channel_source'
    ) THEN
      ALTER TABLE fact_revenue_order ADD KEY idx_revenue_order_channel_source (channel_source_id);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND INDEX_NAME = 'uk_revenue_order_source_row_hash'
    ) THEN
      ALTER TABLE fact_revenue_order ADD UNIQUE KEY uk_revenue_order_source_row_hash (source_row_hash);
    END IF;
  END IF;
END$$

DELIMITER ;
CALL migrate_runtime_schema();
DROP PROCEDURE migrate_runtime_schema;

INSERT INTO schema_migrations (version, description)
VALUES ('20260715_runtime_schema', '登录表与订单导入结构显式迁移；业务请求不再执行 DDL')
ON DUPLICATE KEY UPDATE description = VALUES(description);
