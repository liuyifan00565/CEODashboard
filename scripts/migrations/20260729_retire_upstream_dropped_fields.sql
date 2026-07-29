-- 更新时间: 2026-07-29 CST
-- 更新内容: 上游 get-list 不再返回 shop_count 与 total_usage_before_yesterday，
--          改为直接给出 day_change（环比百分比，实测 day_change = (昨日-前日)/前日 × 100，
--          10 个账号逐一核对无一例外）。
--
--          shop_count 全系统无人读取（只写不读），直接下线。
--          usage_prev_day_points 此前只用于在 SQL 里现算「较前日」，
--          上游停供后它会永远停在最后一次同步的值，改存上游给的 day_change_pct。
--          迁移可安全重复执行。

ALTER TABLE dim_platform_account
  ADD COLUMN IF NOT EXISTS day_change_pct numeric(12,2) NULL;

ALTER TABLE dim_platform_account
  DROP COLUMN IF EXISTS shop_count,
  DROP COLUMN IF EXISTS usage_prev_day_points;
