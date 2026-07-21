-- 更新时间: 2026-07-21
-- 更新内容: 待归属回款支持人工标注：fact_revenue_daily 增加显式归属分级与标注说明，
-- fact_revenue_order 增加标注说明；统一回款视图的日报分支同样优先采用显式归属。
-- 人工标注（personal/dept_public/company_public）永远优先于查询期推导，导入回填不覆盖。

SET NAMES utf8mb4;

DELIMITER $$

CREATE PROCEDURE migrate_revenue_ownership_annotation()
BEGIN
  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND COLUMN_NAME = 'ownership_level'
    ) THEN
      ALTER TABLE fact_revenue_daily ADD COLUMN ownership_level VARCHAR(20) NULL DEFAULT NULL
        COMMENT '业绩归属分级：personal/dept_public/company_public/pending；NULL 表示按部门/人员现状推导'
        AFTER order_type;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND COLUMN_NAME = 'attribution_note'
    ) THEN
      ALTER TABLE fact_revenue_daily ADD COLUMN attribution_note VARCHAR(255) NULL DEFAULT NULL
        COMMENT '人工标注说明（如：领导转介绍）'
        AFTER ownership_level;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_daily' AND INDEX_NAME = 'idx_revenue_daily_ownership'
    ) THEN
      ALTER TABLE fact_revenue_daily ADD KEY idx_revenue_daily_ownership (ownership_level);
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'attribution_note'
    ) THEN
      ALTER TABLE fact_revenue_order ADD COLUMN attribution_note VARCHAR(255) NULL DEFAULT NULL
        COMMENT '人工标注说明（如：领导转介绍）'
        AFTER department_id;
    END IF;
  END IF;
END$$

DELIMITER ;
CALL migrate_revenue_ownership_annotation();
DROP PROCEDURE migrate_revenue_ownership_annotation;

-- 统一回款视图：日报分支同样优先采用显式归属（人工标注 > 部门/人员现状推导）。
CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_revenue_gross_canonical` AS
WITH `reporting_clock` AS (
  SELECT DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR)) AS `today`
),
`reporting_boundary` AS (
  SELECT `today`,
         DATE_FORMAT(DATE_SUB(`today`, INTERVAL 1 DAY), '%Y-%m') AS `report_month`
  FROM `reporting_clock`
),
`monthly_source_years` AS (
  SELECT DISTINCT CAST(LEFT(`monthly_row`.`year_month`, 4) AS UNSIGNED) AS `source_year`
  FROM `v_revenue_company_monthly_allocated` `monthly_row`
  CROSS JOIN `reporting_boundary` `boundary`
  WHERE `monthly_row`.`year_month` <= `boundary`.`report_month`
),
`order_source_years` AS (
  SELECT DISTINCT YEAR(`order_row`.`stat_date`) AS `source_year`
  FROM `fact_revenue_order` `order_row`
  CROSS JOIN `reporting_boundary` `boundary`
  WHERE `order_row`.`stat_date` IS NOT NULL
    AND `order_row`.`stat_date` < `boundary`.`today`
)
SELECT `monthly_row`.`source_id`,
       'company_monthly' AS `source_kind`,
       `monthly_row`.`stat_date`,
       `monthly_row`.`department_id`,
       `monthly_row`.`channel_id`,
       NULL AS `staff_id`,
       NULL AS `version_id`,
       'company_monthly' AS `order_type`,
       `monthly_row`.`gross_amount_yuan` AS `recovered_amount_yuan`,
       0 AS `actual_opening_count`,
       0 AS `order_count`,
       CASE WHEN `monthly_row`.`department_id` IS NULL THEN 'pending' ELSE 'dept_public' END AS `ownership_level`
FROM `v_revenue_company_monthly_allocated` `monthly_row`
CROSS JOIN `reporting_boundary` `boundary`
WHERE `monthly_row`.`year_month` <= `boundary`.`report_month`

UNION ALL

SELECT `order_row`.`order_id` AS `source_id`,
       'order' AS `source_kind`,
       `order_row`.`stat_date`,
       COALESCE(
         `order_row`.`department_id`,
         `channel_department`.`department_id`,
         `channel_department_alias`.`department_id`,
         `staff`.`department_id`
       ) AS `department_id`,
       COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`) AS `channel_id`,
       `order_row`.`staff_id`,
       `order_row`.`version_id`,
       `order_row`.`order_type`,
       `order_row`.`sales_amount_yuan` AS `recovered_amount_yuan`,
       0 AS `actual_opening_count`,
       1 AS `order_count`,
       COALESCE(
         `order_row`.`ownership_level`,
         CASE
           WHEN COALESCE(
             `order_row`.`department_id`,
             `channel_department`.`department_id`,
             `channel_department_alias`.`department_id`,
             `staff`.`department_id`
           ) IS NULL THEN 'pending'
           WHEN `order_row`.`staff_id` IS NOT NULL THEN 'personal'
           ELSE 'dept_public'
         END
       ) AS `ownership_level`
FROM `fact_revenue_order` `order_row`
CROSS JOIN `reporting_boundary` `boundary`
LEFT JOIN `dim_staff` `staff` ON `staff`.`staff_id` = `order_row`.`staff_id`
LEFT JOIN `dim_channel` `staff_channel` ON `staff_channel`.`channel_key` = `staff`.`channel_key`
LEFT JOIN `dim_channel` `channel_row` ON `channel_row`.`channel_id` = `order_row`.`channel_id`
LEFT JOIN `dim_department` `channel_department`
  ON `channel_department`.`department_code` = CASE COALESCE(`channel_row`.`channel_key`, `staff_channel`.`channel_key`)
    WHEN 'online' THEN 'online-sales'
    WHEN 'south' THEN 'south-sales'
    WHEN 'east' THEN 'east-sales'
    WHEN 'agent' THEN 'agent-sales'
    ELSE NULL
  END
LEFT JOIN `dim_department` `channel_department_alias`
  ON `channel_department_alias`.`department_code` = CASE COALESCE(`channel_row`.`channel_key`, `staff_channel`.`channel_key`)
    WHEN 'south' THEN 'south-region'
    WHEN 'east' THEN 'east-region'
    ELSE NULL
  END
LEFT JOIN `monthly_source_years` `monthly_year`
  ON `monthly_year`.`source_year` = YEAR(`order_row`.`stat_date`)
WHERE `order_row`.`stat_date` IS NOT NULL
  AND `order_row`.`stat_date` < `boundary`.`today`
  AND `monthly_year`.`source_year` IS NULL

UNION ALL

SELECT `daily_row`.`id` AS `source_id`,
       'daily' AS `source_kind`,
       `daily_row`.`stat_date`,
       COALESCE(`daily_row`.`department_id`, `staff`.`department_id`) AS `department_id`,
       `daily_row`.`channel_id`,
       `daily_row`.`staff_id`,
       `daily_row`.`version_id`,
       `daily_row`.`order_type`,
       `daily_row`.`recovered_amount_yuan`,
       `daily_row`.`actual_opening_count`,
       `daily_row`.`order_count`,
       COALESCE(
         `daily_row`.`ownership_level`,
         CASE
           WHEN COALESCE(`daily_row`.`department_id`, `staff`.`department_id`) IS NULL THEN 'pending'
           WHEN `daily_row`.`staff_id` IS NOT NULL THEN 'personal'
           ELSE 'dept_public'
         END
       ) AS `ownership_level`
FROM `fact_revenue_daily` `daily_row`
CROSS JOIN `reporting_boundary` `boundary`
LEFT JOIN `dim_staff` `staff` ON `staff`.`staff_id` = `daily_row`.`staff_id`
LEFT JOIN `monthly_source_years` `monthly_year`
  ON `monthly_year`.`source_year` = YEAR(`daily_row`.`stat_date`)
LEFT JOIN `order_source_years` `order_year`
  ON `order_year`.`source_year` = YEAR(`daily_row`.`stat_date`)
WHERE `daily_row`.`stat_date` IS NOT NULL
  AND `daily_row`.`stat_date` < `boundary`.`today`
  AND `daily_row`.`order_type` <> 'manual_department'
  AND `monthly_year`.`source_year` IS NULL
  AND `order_year`.`source_year` IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM `v_revenue_monthly_effective_override` `override_row`
    JOIN `v_department_closure` `closure`
      ON `closure`.`descendant_id` = COALESCE(`daily_row`.`department_id`, `staff`.`department_id`)
     AND `closure`.`ancestor_id` = `override_row`.`department_id`
    WHERE `override_row`.`year_month` = DATE_FORMAT(`daily_row`.`stat_date`, '%Y-%m')
      AND `override_row`.`year_month` <= `boundary`.`report_month`
  )

UNION ALL

SELECT `override_row`.`override_id` AS `source_id`,
       'monthly_override' AS `source_kind`,
       STR_TO_DATE(CONCAT(`override_row`.`year_month`, '-01'), '%Y-%m-%d') AS `stat_date`,
       `override_row`.`department_id`,
       `override_row`.`channel_id`,
       NULL AS `staff_id`,
       NULL AS `version_id`,
       'manual_department' AS `order_type`,
       `override_row`.`recovered_amount_yuan`,
       `override_row`.`actual_opening_count`,
       `override_row`.`order_count`,
       CASE WHEN `override_row`.`department_id` IS NULL THEN 'pending' ELSE 'dept_public' END AS `ownership_level`
FROM `v_revenue_monthly_effective_override` `override_row`
CROSS JOIN `reporting_boundary` `boundary`
LEFT JOIN `monthly_source_years` `monthly_year`
  ON `monthly_year`.`source_year` = CAST(LEFT(`override_row`.`year_month`, 4) AS UNSIGNED)
LEFT JOIN `order_source_years` `order_year`
  ON `order_year`.`source_year` = CAST(LEFT(`override_row`.`year_month`, 4) AS UNSIGNED)
WHERE `override_row`.`year_month` <= `boundary`.`report_month`
  AND `monthly_year`.`source_year` IS NULL
  AND `order_year`.`source_year` IS NULL;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES (
  '20260721_revenue_ownership_annotation',
  '待归属回款人工标注：日报事实增加显式归属与标注说明，视图日报分支显式归属优先'
)
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
