SET NAMES utf8mb4;

DROP PROCEDURE IF EXISTS `ensure_compute_year_window_columns`;

DELIMITER //

CREATE PROCEDURE `ensure_compute_year_window_columns`()
BEGIN
  IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN
    -- 近 365 天消耗：满一年客户的期望基准（上一年用掉多少）。
    -- 前一年（365-730 天前）消耗：只用来判账龄——有消耗即视为已满一年。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'deduct_points_365d'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `deduct_points_365d` bigint NOT NULL DEFAULT 0 COMMENT '近 365 个完整日消耗' AFTER `deduct_points_30d`,
        ADD COLUMN `deduct_points_prior_year` bigint NOT NULL DEFAULT 0 COMMENT '前一年（365-730 天前）消耗；>0 即视为已满一年' AFTER `deduct_points_365d`;
    END IF;

    -- 运营在异常预警页写的人工跟进记录，比任何算法推断都准，展示在客户明细里。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot' AND COLUMN_NAME = 'ops_remark'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `ops_remark` varchar(500) DEFAULT NULL COMMENT '异常预警页的运营备注（remark / web_remark 合并）' AFTER `last_used_date`;
    END IF;
  END IF;
END//

DELIMITER ;

CALL `ensure_compute_year_window_columns`();

DROP PROCEDURE IF EXISTS `ensure_compute_year_window_columns`;

INSERT INTO schema_migrations (version, description)
VALUES ('20260728_compute_year_windows', 'compute customer 365d / prior-year usage windows and ops remark')
ON DUPLICATE KEY UPDATE description = VALUES(description);
