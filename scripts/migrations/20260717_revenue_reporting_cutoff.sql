SET NAMES utf8mb4;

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
       0 AS `order_count`
FROM `v_revenue_company_monthly_allocated` `monthly_row`
CROSS JOIN `reporting_boundary` `boundary`
WHERE `monthly_row`.`year_month` <= `boundary`.`report_month`

UNION ALL

SELECT `order_row`.`order_id` AS `source_id`,
       'order' AS `source_kind`,
       `order_row`.`stat_date`,
       COALESCE(
         `staff`.`department_id`,
         `channel_department`.`department_id`,
         `channel_department_alias`.`department_id`
       ) AS `department_id`,
       COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`) AS `channel_id`,
       `order_row`.`staff_id`,
       `order_row`.`version_id`,
       `order_row`.`order_type`,
       `order_row`.`sales_amount_yuan` AS `recovered_amount_yuan`,
       0 AS `actual_opening_count`,
       1 AS `order_count`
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
       `daily_row`.`order_count`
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
       `override_row`.`order_count`
FROM `v_revenue_monthly_effective_override` `override_row`
CROSS JOIN `reporting_boundary` `boundary`
LEFT JOIN `monthly_source_years` `monthly_year`
  ON `monthly_year`.`source_year` = CAST(LEFT(`override_row`.`year_month`, 4) AS UNSIGNED)
LEFT JOIN `order_source_years` `order_year`
  ON `order_year`.`source_year` = CAST(LEFT(`override_row`.`year_month`, 4) AS UNSIGNED)
WHERE `override_row`.`year_month` <= `boundary`.`report_month`
  AND `monthly_year`.`source_year` IS NULL
  AND `order_year`.`source_year` IS NULL;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_revenue_refund_canonical` AS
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
`selected_source_refunds` AS (
  SELECT `monthly_row`.`year_month`,
         `monthly_row`.`channel_id`,
         `monthly_row`.`refund_amount_yuan`,
         'monthly' AS `source_kind`
  FROM `v_revenue_company_monthly_allocated` `monthly_row`
  CROSS JOIN `reporting_boundary` `boundary`
  WHERE `monthly_row`.`year_month` <= `boundary`.`report_month`

  UNION ALL

  SELECT DATE_FORMAT(`order_row`.`stat_date`, '%Y-%m') AS `year_month`,
         COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`) AS `channel_id`,
         SUM(`order_row`.`refund_amount_yuan`) AS `refund_amount_yuan`,
         'order' AS `source_kind`
  FROM `fact_revenue_order` `order_row`
  CROSS JOIN `reporting_boundary` `boundary`
  LEFT JOIN `dim_staff` `staff` ON `staff`.`staff_id` = `order_row`.`staff_id`
  LEFT JOIN `dim_channel` `staff_channel` ON `staff_channel`.`channel_key` = `staff`.`channel_key`
  LEFT JOIN `monthly_source_years` `monthly_year`
    ON `monthly_year`.`source_year` = YEAR(`order_row`.`stat_date`)
  WHERE `order_row`.`stat_date` IS NOT NULL
    AND `order_row`.`stat_date` < `boundary`.`today`
    AND `monthly_year`.`source_year` IS NULL
  GROUP BY DATE_FORMAT(`order_row`.`stat_date`, '%Y-%m'), COALESCE(`order_row`.`channel_id`, `staff_channel`.`channel_id`)
)
SELECT `cost_row`.`year_month`,
       `cost_row`.`channel_id`,
       `cost_row`.`refund_amount_yuan`,
       'cost' AS `source_kind`
FROM `biz_channel_cost_monthly` `cost_row`
CROSS JOIN `reporting_boundary` `boundary`
WHERE `cost_row`.`refund_amount_yuan` IS NOT NULL
  AND `cost_row`.`year_month` <= `boundary`.`report_month`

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

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('20260717_revenue_reporting_cutoff', '权威收入与退款视图统一北京时间 D-1 截止并排除超前实际')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
