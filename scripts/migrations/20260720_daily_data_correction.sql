SET NAMES utf8mb4;

-- Every editable fact row gets a stable UUID. The expression default also covers
-- future Excel imports that intentionally replace rows without supplying UUIDs.
DROP PROCEDURE IF EXISTS `migrate_daily_fact_identity`;
DELIMITER $$

CREATE PROCEDURE `migrate_daily_fact_identity`()
BEGIN
  -- Run every duplicate check before the first ALTER/UPDATE. Existing real data is
  -- never merged implicitly: an ambiguous business key must be resolved manually.
  IF EXISTS (
    SELECT 1
    FROM `fact_revenue_order`
    WHERE `order_no` IS NULL OR CHAR_LENGTH(TRIM(`order_no`)) = 0
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing business key: fact_revenue_order.order_no';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT `order_no`
      FROM `fact_revenue_order`
      GROUP BY `order_no`
      HAVING COUNT(*) > 1
      LIMIT 1
    ) AS `duplicate_revenue_order`
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate business key: fact_revenue_order.order_no';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT `stat_date`, `channel_id`, `staff_id`, `department_id`, `version_id`, `order_type`
      FROM `fact_revenue_daily`
      GROUP BY `stat_date`, `channel_id`, `staff_id`, `department_id`, `version_id`, `order_type`
      HAVING COUNT(*) > 1
      LIMIT 1
    ) AS `duplicate_revenue_daily`
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate business key: fact_revenue_daily';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT `stat_date`, `channel_id`, `staff_id`, `opening_metric_type`
      FROM `fact_opening_account_daily`
      GROUP BY `stat_date`, `channel_id`, `staff_id`, `opening_metric_type`
      HAVING COUNT(*) > 1
      LIMIT 1
    ) AS `duplicate_opening_daily`
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate business key: fact_opening_account_daily';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT `stat_date`, `version_id`, `channel_id`
      FROM `fact_version_sales_daily`
      GROUP BY `stat_date`, `version_id`, `channel_id`
      HAVING COUNT(*) > 1
      LIMIT 1
    ) AS `duplicate_version_sales_daily`
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate business key: fact_version_sales_daily';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (
      SELECT `stat_date`, `channel_id`, `version_id`
      FROM `fact_renewal_daily`
      GROUP BY `stat_date`, `channel_id`, `version_id`
      HAVING COUNT(*) > 1
      LIMIT 1
    ) AS `duplicate_renewal_daily`
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate business key: fact_renewal_daily';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_revenue_daily` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  UPDATE `fact_revenue_daily` SET `record_uid` = UUID() WHERE `record_uid` IS NULL;
  ALTER TABLE `fact_revenue_daily` MODIFY COLUMN `record_uid`
    char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '日级修正稳定行标识';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND INDEX_NAME = 'uq_fact_revenue_daily_record_uid') THEN
    ALTER TABLE `fact_revenue_daily` ADD UNIQUE KEY `uq_fact_revenue_daily_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND INDEX_NAME = 'uq_fact_revenue_daily_business_key') THEN
    ALTER TABLE `fact_revenue_daily` ADD UNIQUE KEY `uq_fact_revenue_daily_business_key`
      (`stat_date`, (`channel_id` IS NULL), (COALESCE(`channel_id`, 0)),
       (`staff_id` IS NULL), (COALESCE(`staff_id`, 0)),
       (`department_id` IS NULL), (COALESCE(`department_id`, 0)),
       (`version_id` IS NULL), (COALESCE(`version_id`, 0)), `order_type`);
  END IF;
  ALTER TABLE `fact_revenue_daily` ALTER COLUMN `record_uid` SET DEFAULT (UUID());

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_revenue_order` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  UPDATE `fact_revenue_order` SET `record_uid` = UUID() WHERE `record_uid` IS NULL;
  ALTER TABLE `fact_revenue_order`
    MODIFY COLUMN `order_no` varchar(100) NOT NULL COMMENT '订单号；全局稳定业务键',
    MODIFY COLUMN `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin
      NOT NULL COMMENT '日级修正稳定行标识';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND INDEX_NAME = 'uq_fact_revenue_order_record_uid') THEN
    ALTER TABLE `fact_revenue_order` ADD UNIQUE KEY `uq_fact_revenue_order_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND INDEX_NAME = 'uq_fact_revenue_order_order_no') THEN
    ALTER TABLE `fact_revenue_order` ADD UNIQUE KEY `uq_fact_revenue_order_order_no` (`order_no`);
  END IF;
  ALTER TABLE `fact_revenue_order` ALTER COLUMN `record_uid` SET DEFAULT (UUID());

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_opening_account_daily' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_opening_account_daily` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  UPDATE `fact_opening_account_daily` SET `record_uid` = UUID() WHERE `record_uid` IS NULL;
  ALTER TABLE `fact_opening_account_daily`
    MODIFY COLUMN `id` bigint NOT NULL AUTO_INCREMENT COMMENT '记录ID',
    MODIFY COLUMN `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin
      NOT NULL COMMENT '日级修正稳定行标识';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_opening_account_daily' AND INDEX_NAME = 'uq_fact_opening_daily_record_uid') THEN
    ALTER TABLE `fact_opening_account_daily` ADD UNIQUE KEY `uq_fact_opening_daily_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_opening_account_daily' AND INDEX_NAME = 'uq_fact_opening_daily_business_key') THEN
    ALTER TABLE `fact_opening_account_daily` ADD UNIQUE KEY `uq_fact_opening_daily_business_key`
      (`stat_date`, (`channel_id` IS NULL), (COALESCE(`channel_id`, 0)),
       (`staff_id` IS NULL), (COALESCE(`staff_id`, 0)),
       (`opening_metric_type` IS NULL), (COALESCE(`opening_metric_type`, '')));
  END IF;
  ALTER TABLE `fact_opening_account_daily` ALTER COLUMN `record_uid` SET DEFAULT (UUID());

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_version_sales_daily' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_version_sales_daily` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  UPDATE `fact_version_sales_daily` SET `record_uid` = UUID() WHERE `record_uid` IS NULL;
  ALTER TABLE `fact_version_sales_daily`
    MODIFY COLUMN `id` bigint NOT NULL AUTO_INCREMENT COMMENT '记录ID',
    MODIFY COLUMN `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin
      NOT NULL COMMENT '日级修正稳定行标识';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_version_sales_daily' AND INDEX_NAME = 'uq_fact_version_sales_daily_record_uid') THEN
    ALTER TABLE `fact_version_sales_daily` ADD UNIQUE KEY `uq_fact_version_sales_daily_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_version_sales_daily' AND INDEX_NAME = 'uq_fact_version_sales_daily_business_key') THEN
    ALTER TABLE `fact_version_sales_daily` ADD UNIQUE KEY `uq_fact_version_sales_daily_business_key`
      (`stat_date`, `version_id`, (`channel_id` IS NULL), (COALESCE(`channel_id`, 0)));
  END IF;
  ALTER TABLE `fact_version_sales_daily` ALTER COLUMN `record_uid` SET DEFAULT (UUID());

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_renewal_daily' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_renewal_daily` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  UPDATE `fact_renewal_daily` SET `record_uid` = UUID() WHERE `record_uid` IS NULL;
  ALTER TABLE `fact_renewal_daily`
    MODIFY COLUMN `id` bigint NOT NULL AUTO_INCREMENT COMMENT '记录ID',
    MODIFY COLUMN `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin
      NOT NULL COMMENT '日级修正稳定行标识';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_renewal_daily' AND INDEX_NAME = 'uq_fact_renewal_daily_record_uid') THEN
    ALTER TABLE `fact_renewal_daily` ADD UNIQUE KEY `uq_fact_renewal_daily_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_renewal_daily' AND INDEX_NAME = 'uq_fact_renewal_daily_business_key') THEN
    ALTER TABLE `fact_renewal_daily` ADD UNIQUE KEY `uq_fact_renewal_daily_business_key`
      (`stat_date`, (`channel_id` IS NULL), (COALESCE(`channel_id`, 0)),
       (`version_id` IS NULL), (COALESCE(`version_id`, 0)));
  END IF;
  ALTER TABLE `fact_renewal_daily` ALTER COLUMN `record_uid` SET DEFAULT (UUID());

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_delivery_order' AND COLUMN_NAME = 'record_uid') THEN
    ALTER TABLE `fact_delivery_order` ADD COLUMN `record_uid`
      char(36) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '日级修正稳定行标识';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_delivery_order' AND COLUMN_NAME = 'delivery_order_code') THEN
    ALTER TABLE `fact_delivery_order` ADD COLUMN `delivery_order_code`
      varchar(100) NULL COMMENT '交付订单稳定业务编码';
  END IF;
  UPDATE `fact_delivery_order`
    SET `record_uid` = COALESCE(`record_uid`, UUID()),
        `delivery_order_code` = COALESCE(`delivery_order_code`, CONCAT('legacy-', `delivery_order_id`))
    WHERE `record_uid` IS NULL OR `delivery_order_code` IS NULL;
  ALTER TABLE `fact_delivery_order`
    MODIFY COLUMN `delivery_order_id` bigint NOT NULL AUTO_INCREMENT COMMENT '交付订单ID',
    MODIFY COLUMN `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin
      NOT NULL COMMENT '日级修正稳定行标识',
    MODIFY COLUMN `delivery_order_code` varchar(100) NOT NULL COMMENT '交付订单稳定业务编码';
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_delivery_order' AND INDEX_NAME = 'uq_fact_delivery_order_record_uid') THEN
    ALTER TABLE `fact_delivery_order` ADD UNIQUE KEY `uq_fact_delivery_order_record_uid` (`record_uid`);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_delivery_order' AND INDEX_NAME = 'uq_fact_delivery_order_code') THEN
    ALTER TABLE `fact_delivery_order` ADD UNIQUE KEY `uq_fact_delivery_order_code` (`delivery_order_code`);
  END IF;
  ALTER TABLE `fact_delivery_order` ALTER COLUMN `record_uid` SET DEFAULT (UUID());
END$$

DELIMITER ;
CALL `migrate_daily_fact_identity`();
DROP PROCEDURE `migrate_daily_fact_identity`;

CREATE TABLE IF NOT EXISTS `business_daily_dataset_state` (
  `dataset_key` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `authority_scope` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'business',
  `generation` bigint unsigned NOT NULL DEFAULT 0,
  `last_change_set_id` bigint unsigned NULL,
  `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`dataset_key`, `authority_scope`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='日级数据集世代；用于预览后并发变更检测';

CREATE TABLE IF NOT EXISTS `business_daily_change_request` (
  `request_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `actor_user_id` bigint NOT NULL,
  `dataset_key` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `operation` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `expected_version` bigint unsigned NULL,
  `payload_json` json NULL,
  `state_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `status` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `result_json` json NULL,
  `expires_at` datetime(6) NOT NULL,
  `change_set_id` bigint unsigned NULL,
  `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `uq_daily_request_actor_key` (`actor_user_id`, `request_key`),
  KEY `idx_daily_request_expiry` (`status`, `expires_at`),
  KEY `idx_daily_request_change_set` (`change_set_id`),
  CONSTRAINT `fk_daily_request_actor` FOREIGN KEY (`actor_user_id`)
    REFERENCES `dim_user` (`user_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='日级数据预览、幂等执行与超时查询';

CREATE TABLE IF NOT EXISTS `business_daily_change_set` (
  `change_set_id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `actor_user_id` bigint NOT NULL,
  `kind` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `reason` varchar(500) NOT NULL,
  `origin_change_set_id` bigint unsigned NULL,
  `row_count` int unsigned NOT NULL,
  `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `undo_expires_at` datetime(6) NOT NULL,
  `reverted_by_change_set_id` bigint unsigned NULL,
  `reverted_at` datetime(6) NULL,
  `superseded_at` datetime(6) NULL,
  `superseded_source` varchar(64) NULL,
  `superseded_by_actor_user_id` bigint NULL,
  `superseded_by_audit_id` bigint NULL,
  `payload_purged_at` datetime(6) NULL,
  `metadata_json` json NULL,
  PRIMARY KEY (`change_set_id`),
  UNIQUE KEY `uq_daily_change_set_request` (`request_id`),
  UNIQUE KEY `uq_daily_change_set_actor_key` (`actor_user_id`, `request_key`),
  KEY `idx_daily_change_set_created` (`created_at`, `change_set_id`),
  KEY `idx_daily_change_set_undo_expiry` (`undo_expires_at`, `payload_purged_at`),
  KEY `idx_daily_change_set_origin` (`origin_change_set_id`),
  CONSTRAINT `fk_daily_change_set_actor` FOREIGN KEY (`actor_user_id`)
    REFERENCES `dim_user` (`user_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_daily_change_set_superseded_actor` FOREIGN KEY (`superseded_by_actor_user_id`)
    REFERENCES `dim_user` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='日级数据整批变更日志；撤销必须整批原子执行';

CREATE TABLE IF NOT EXISTS `business_daily_change_item` (
  `item_id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `change_set_id` bigint unsigned NOT NULL,
  `dataset_key` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `action` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `record_date` date NOT NULL,
  `before_version` bigint unsigned NULL,
  `after_version` bigint unsigned NOT NULL,
  `before_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `after_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `before_json` json NULL,
  `after_json` json NULL,
  `superseded_at` datetime(6) NULL,
  `superseded_source` varchar(64) NULL,
  `superseded_by_actor_user_id` bigint NULL,
  `superseded_by_audit_id` bigint NULL,
  PRIMARY KEY (`item_id`),
  UNIQUE KEY `uq_daily_change_item_record` (`change_set_id`, `dataset_key`, `record_uid`),
  KEY `idx_daily_change_item_dataset_date` (`dataset_key`, `record_date`, `change_set_id`),
  KEY `idx_daily_change_item_pending` (`dataset_key`, `superseded_at`, `change_set_id`),
  CONSTRAINT `fk_daily_change_item_set` FOREIGN KEY (`change_set_id`)
    REFERENCES `business_daily_change_set` (`change_set_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_daily_change_item_superseded_actor` FOREIGN KEY (`superseded_by_actor_user_id`)
    REFERENCES `dim_user` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='日级数据行级前后镜像；镜像仅保留撤销周期';

CREATE TABLE IF NOT EXISTS `business_daily_record_head` (
  `dataset_key` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `record_uid` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `authority_scope` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'business',
  `version` bigint unsigned NOT NULL DEFAULT 1,
  `is_deleted` tinyint(1) NOT NULL DEFAULT 0,
  `current_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `last_change_set_id` bigint unsigned NULL,
  `last_source` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'baseline',
  `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`dataset_key`, `record_uid`),
  KEY `idx_daily_record_head_change_set` (`last_change_set_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='日级数据行版本、哈希与最后来源';

INSERT INTO `business_daily_dataset_state`
  (`dataset_key`, `authority_scope`, `generation`)
VALUES
  ('revenue_daily', 'business', 0),
  ('revenue_order', 'business', 0),
  ('opening_daily', 'business', 0),
  ('version_sales_daily', 'business', 0),
  ('renewal_daily', 'business', 0),
  ('delivery_order', 'business', 0)
ON DUPLICATE KEY UPDATE `dataset_key` = VALUES(`dataset_key`);

INSERT INTO `business_daily_record_head`
  (`dataset_key`, `record_uid`, `authority_scope`, `version`, `is_deleted`, `current_hash`, `last_source`)
SELECT 'revenue_daily', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_revenue_daily` WHERE `order_type` <> 'manual_department'
UNION ALL
SELECT 'revenue_order', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_revenue_order`
WHERE `source_sheet` IS NULL OR `source_sheet` <> '销售回款表明细' OR `import_batch_id` IS NOT NULL
UNION ALL
SELECT 'opening_daily', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_opening_account_daily`
WHERE `opening_metric_type` IS NULL OR `opening_metric_type` <> 'external_compute_new_customer'
UNION ALL
SELECT 'version_sales_daily', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_version_sales_daily`
UNION ALL
SELECT 'renewal_daily', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_renewal_daily`
UNION ALL
SELECT 'delivery_order', `record_uid`, 'business', 1, 0, NULL, 'baseline'
FROM `fact_delivery_order`
ON DUPLICATE KEY UPDATE `record_uid` = VALUES(`record_uid`);

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('20260720_daily_data_correction', '日级真实数据修正、乐观锁、30 天整批撤销与 Excel 覆盖失效')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
