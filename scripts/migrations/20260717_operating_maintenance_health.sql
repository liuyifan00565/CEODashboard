SET NAMES utf8mb4;

ALTER TABLE `biz_channel_cost_monthly`
  MODIFY COLUMN `refund_amount_yuan` decimal(18,2) NULL DEFAULT NULL
  COMMENT '人工退款覆盖；NULL 表示未维护并回退收入事实，0 表示明确覆盖为零';

-- 旧结构无法区分“默认 0”和“人工明确 0”。首次迁移把历史默认 0 解释为未维护；
-- 版本登记后再次执行迁移时不会清除新语义下人工录入的明确 0。
UPDATE `biz_channel_cost_monthly`
SET `refund_amount_yuan` = NULL
WHERE `refund_amount_yuan` = 0
  AND NOT EXISTS (
    SELECT 1
    FROM `schema_migrations`
    WHERE `version` = '20260717_operating_maintenance_health'
  );

DROP VIEW IF EXISTS `v_revenue_refund_canonical`;

CREATE SQL SECURITY INVOKER VIEW `v_revenue_refund_canonical` AS
WITH `monthly_source_years` AS (
  SELECT DISTINCT CAST(LEFT(`year_month`, 4) AS UNSIGNED) AS `source_year`
  FROM `v_revenue_company_monthly_allocated`
),
`selected_source_refunds` AS (
  SELECT `monthly_row`.`year_month`,
         `monthly_row`.`channel_id`,
         `monthly_row`.`refund_amount_yuan`,
         'monthly' AS `source_kind`
  FROM `v_revenue_company_monthly_allocated` `monthly_row`

  UNION ALL

  SELECT DATE_FORMAT(`order_row`.`stat_date`, '%Y-%m') AS `year_month`,
         COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`) AS `channel_id`,
         SUM(`order_row`.`refund_amount_yuan`) AS `refund_amount_yuan`,
         'order' AS `source_kind`
  FROM `fact_revenue_order` `order_row`
  LEFT JOIN `dim_staff` `staff` ON `staff`.`staff_id` = `order_row`.`staff_id`
  LEFT JOIN `dim_channel` `staff_channel` ON `staff_channel`.`channel_key` = `staff`.`channel_key`
  LEFT JOIN `monthly_source_years` `monthly_year`
    ON `monthly_year`.`source_year` = YEAR(`order_row`.`stat_date`)
  WHERE `order_row`.`stat_date` IS NOT NULL
    AND `monthly_year`.`source_year` IS NULL
  GROUP BY DATE_FORMAT(`order_row`.`stat_date`, '%Y-%m'), COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`)
)
SELECT `cost_row`.`year_month`,
       `cost_row`.`channel_id`,
       `cost_row`.`refund_amount_yuan`,
       'cost' AS `source_kind`
FROM `biz_channel_cost_monthly` `cost_row`
WHERE `cost_row`.`refund_amount_yuan` IS NOT NULL

UNION ALL

SELECT `source_row`.`year_month`,
       `source_row`.`channel_id`,
       `source_row`.`refund_amount_yuan`,
       `source_row`.`source_kind`
FROM `selected_source_refunds` `source_row`
WHERE NOT EXISTS (
  SELECT 1
  FROM `biz_channel_cost_monthly` `cost_row`
  WHERE `cost_row`.`year_month` = `source_row`.`year_month`
    AND `cost_row`.`channel_id` <=> `source_row`.`channel_id`
    AND `cost_row`.`refund_amount_yuan` IS NOT NULL
);

-- 老库可能从未建过该外键（建表脚本是在已应用后才补加约束的），
-- MySQL 没有 DROP FOREIGN KEY IF EXISTS，先查 information_schema 再决定是否 DROP。
SET @fk_exists = (
  SELECT COUNT(*)
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'fact_revenue_order'
    AND CONSTRAINT_NAME = 'fk_fact_revenue_order_channel_source_id'
    AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @drop_fk_sql = IF(@fk_exists > 0,
  'ALTER TABLE `fact_revenue_order` DROP FOREIGN KEY `fk_fact_revenue_order_channel_source_id`',
  'SELECT 1');
PREPARE drop_fk_stmt FROM @drop_fk_sql;
EXECUTE drop_fk_stmt;
DEALLOCATE PREPARE drop_fk_stmt;
ALTER TABLE `fact_revenue_order`
  ADD CONSTRAINT `fk_fact_revenue_order_channel_source_id`
  FOREIGN KEY (`channel_source_id`) REFERENCES `dim_channel_source` (`source_id`)
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('20260717_operating_maintenance_health', '退款 NULL 覆盖语义、收入事实兜底及渠道来源历史归因保护')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
