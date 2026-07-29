-- 更新时间: 2026-07-29
-- 更新内容: 公司月度回款不再把总额按比例摊回各经营渠道；渠道行只保留自己的收入和退款，
--           结构行（玺承、特殊渠道）与无渠道归属的退款进入 channel_id IS NULL 的「未归属」桶。
-- 背景: 旧视图把 total 行视为权威金额，再按渠道行的相对大小把整月总额放大摊回四个渠道，
--       使结构行金额（2026-05 特殊渠道 100 万）和无渠道退款（玺承退款）被计入线上/代理/华南，
--       渠道费比因此包含了并非该渠道产生的收入与退款。
-- 口径: 未归属桶只进入月度/年度合计，不出现在任何经营渠道、渠道费比、ROI 或人员下钻中；
--       公司级合计保持不变——渠道行金额 + 未归属桶金额恒等于 total 行金额。
-- 数据库: PostgreSQL 17。迁移执行器按分号切分语句，因此这里不使用 DO $$ 块。

CREATE OR REPLACE VIEW v_revenue_company_monthly_allocated AS
WITH monthly_totals AS (
  SELECT MIN(monthly_revenue_id) AS source_id,
         year_month,
         SUM(gross_amount_yuan) AS total_gross_amount_yuan,
         SUM(refund_amount_yuan) AS total_refund_amount_yuan,
         MAX(source_workbook::text) AS source_workbook,
         MAX(source_sheet::text) AS source_sheet,
         MIN(source_row_no) AS source_row_no
    FROM fact_revenue_channel_monthly
   WHERE record_level::text = 'total'::text
   GROUP BY year_month
), monthly_channels AS (
  SELECT MIN(monthly_revenue_id) AS source_id,
         year_month,
         channel_id,
         MAX(source_name_raw::text) AS source_name_raw,
         MAX(source_workbook::text) AS source_workbook,
         MAX(source_sheet::text) AS source_sheet,
         MIN(source_row_no) AS source_row_no,
         SUM(gross_amount_yuan) AS gross_amount_yuan,
         SUM(refund_amount_yuan) AS refund_amount_yuan
    FROM fact_revenue_channel_monthly
   WHERE record_level::text = 'channel'::text AND channel_id IS NOT NULL
   GROUP BY year_month, channel_id
), channel_totals AS (
  SELECT year_month,
         SUM(gross_amount_yuan) AS gross_amount_yuan,
         SUM(refund_amount_yuan) AS refund_amount_yuan
    FROM monthly_channels
   GROUP BY year_month
), unassigned_bucket AS (
  -- total 行减去所有渠道行的差额：结构行收入、结构行退款和任何没有渠道归属的退款都落在这里。
  -- 没有任何渠道行的月份，差额自然等于整月总额，与旧视图的「未归属」兜底行为一致。
  SELECT total_row.source_id,
         total_row.year_month,
         NULL::bigint AS channel_id,
         '未归属'::text AS source_name_raw,
         total_row.source_workbook,
         total_row.source_sheet,
         total_row.source_row_no,
         (total_row.total_gross_amount_yuan - COALESCE(channel_total.gross_amount_yuan, 0::numeric)) AS gross_amount_yuan,
         (total_row.total_refund_amount_yuan - COALESCE(channel_total.refund_amount_yuan, 0::numeric)) AS refund_amount_yuan
    FROM monthly_totals total_row
    LEFT JOIN channel_totals channel_total ON channel_total.year_month = total_row.year_month
), combined_rows AS (
  SELECT source_id, year_month, channel_id, source_name_raw, source_workbook, source_sheet, source_row_no,
         gross_amount_yuan, refund_amount_yuan
    FROM monthly_channels
  UNION ALL
  SELECT source_id, year_month, channel_id, source_name_raw, source_workbook, source_sheet, source_row_no,
         gross_amount_yuan, refund_amount_yuan
    FROM unassigned_bucket
   WHERE gross_amount_yuan <> 0::numeric OR refund_amount_yuan <> 0::numeric
)
SELECT combined.source_id,
       combined.year_month,
       to_date(concat(combined.year_month, '-01'), 'YYYY-MM-DD'::text) AS stat_date,
       combined.channel_id,
       COALESCE(channel_department.department_id, channel_department_alias.department_id) AS department_id,
       combined.gross_amount_yuan::numeric(18,2) AS gross_amount_yuan,
       combined.refund_amount_yuan::numeric(18,2) AS refund_amount_yuan,
       (combined.gross_amount_yuan - combined.refund_amount_yuan)::numeric(18,2) AS net_amount_yuan,
       combined.source_name_raw,
       combined.source_workbook,
       combined.source_sheet,
       combined.source_row_no
  FROM combined_rows combined
  LEFT JOIN dim_channel channel_row ON channel_row.channel_id = combined.channel_id
  LEFT JOIN dim_department channel_department ON channel_department.department_code::text =
    CASE channel_row.channel_key
      WHEN 'online'::text THEN 'online-sales'::text
      WHEN 'south'::text THEN 'south-sales'::text
      WHEN 'east'::text THEN 'east-sales'::text
      WHEN 'agent'::text THEN 'agent-sales'::text
      ELSE NULL::text
    END
  LEFT JOIN dim_department channel_department_alias ON channel_department_alias.department_code::text =
    CASE channel_row.channel_key
      WHEN 'south'::text THEN 'south-region'::text
      WHEN 'east'::text THEN 'east-region'::text
      ELSE NULL::text
    END;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260729_revenue_structure_unallocated',
  '公司月度回款停止按比例摊回渠道；结构行与无渠道退款进入未归属桶，只计入公司合计'
)
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description;
