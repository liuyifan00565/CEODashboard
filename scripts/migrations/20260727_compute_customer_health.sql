SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_health_columns`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_health_columns`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN
    -- user_id：外部接口的稳定主键，比「手机号+客户名+版本」复合键可靠，且是关联充值流水的唯一途径。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'user_id'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `user_id` bigint NOT NULL DEFAULT 0 COMMENT '外部平台客户ID；0 表示接口未返回' AFTER `snapshot_date`,
        ADD KEY `idx_snapshot_user` (`snapshot_date`, `user_id`);
    END IF;

    -- 近 7 天窗口消耗：健康分的用量达成率基于这个口径，与整月累计 deduct_points 并存。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'deduct_points_7d'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `deduct_points_7d` bigint NOT NULL DEFAULT 0 COMMENT '近 7 个完整日消耗' AFTER `deduct_points`,
        ADD COLUMN `deduct_points_30d` bigint NOT NULL DEFAULT 0 COMMENT '近 30 个完整日消耗；用于断崖下滑判定' AFTER `deduct_points_7d`;
    END IF;

    -- 最后使用日期来自 /api/v1/power/unused-customers，算力看板本身不提供。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'last_used_date'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `last_used_date` date DEFAULT NULL COMMENT '最后一次消耗算力的日期；NULL 表示开户后从未使用' AFTER `deduct_points_30d`;
    END IF;

    -- 充值聚合来自 /api/v1/recharge/history，只统计 recharge_type = 充值点数 且金额为正的流水。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'recharge_points_365d'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `recharge_points_365d` bigint NOT NULL DEFAULT 0 COMMENT '近 365 天算力充值总额；健康分的客户自付基准' AFTER `pool_points`,
        ADD COLUMN `recharge_count` int NOT NULL DEFAULT 0 COMMENT '近 365 天算力充值笔数' AFTER `recharge_points_365d`,
        ADD COLUMN `last_recharged_at` datetime DEFAULT NULL COMMENT '最近一次算力充值时间' AFTER `recharge_count`;
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_health_columns`();

DROP PROCEDURE IF EXISTS `ensure_compute_health_columns`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260727_compute_customer_health', 'compute customer health inputs: user_id, 7d/30d usage, last used date, recharge aggregates')
ON DUPLICATE KEY UPDATE description = VALUES(description);
