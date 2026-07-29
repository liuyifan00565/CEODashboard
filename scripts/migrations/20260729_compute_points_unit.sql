-- 更新时间: 2026-07-29 CST
-- 更新内容: 上游积分口径由「token 用量」改为「积分」，points = 原值 / 5。
--          实测 2026-07 逐日与逐客户比值恒为 5，无一例外；积分为小数（最多一位），
--          因此列类型由 bigint 改为 numeric(20,1)，否则会被截断。
--
--          注意：这些列此前就叫 *_points，但存的是旧口径（积分的 5 倍）。
--          本次换算之后列名才与上游定义一致。
--
--          换算与改类型在同一条 ALTER 里完成，避免中间态出现「已改类型但未换算」的行。
--          幂等性：本迁移不可重复执行（会再除一次 5），由 schema_migrations 保证只跑一次。

ALTER TABLE dim_platform_account
    ALTER COLUMN balance_points TYPE numeric(20,1) USING ((balance_points)::numeric / 5),
    ALTER COLUMN balance_points SET DEFAULT 0,
    ALTER COLUMN usage_yesterday_points TYPE numeric(20,1) USING ((usage_yesterday_points)::numeric / 5),
    ALTER COLUMN usage_yesterday_points SET DEFAULT 0,
    ALTER COLUMN usage_prev_day_points TYPE numeric(20,1) USING ((usage_prev_day_points)::numeric / 5),
    ALTER COLUMN usage_prev_day_points SET DEFAULT 0,
    ALTER COLUMN usage_7d_points TYPE numeric(20,1) USING ((usage_7d_points)::numeric / 5),
    ALTER COLUMN usage_7d_points SET DEFAULT 0,
    ALTER COLUMN usage_window_points TYPE numeric(20,1) USING ((usage_window_points)::numeric / 5),
    ALTER COLUMN usage_window_points SET DEFAULT 0,
    ALTER COLUMN video_window_points TYPE numeric(20,1) USING ((video_window_points)::numeric / 5),
    ALTER COLUMN video_window_points SET DEFAULT 0,
    ALTER COLUMN voc_window_points TYPE numeric(20,1) USING ((voc_window_points)::numeric / 5),
    ALTER COLUMN voc_window_points SET DEFAULT 0,
    ALTER COLUMN usage_total_points TYPE numeric(20,1) USING ((usage_total_points)::numeric / 5),
    ALTER COLUMN usage_total_points SET DEFAULT 0;

ALTER TABLE fact_compute_customer_summary_period
    ALTER COLUMN deduct_points TYPE numeric(20,1) USING ((deduct_points)::numeric / 5),
    ALTER COLUMN deduct_points SET DEFAULT 0,
    ALTER COLUMN pool_points TYPE numeric(20,1) USING ((pool_points)::numeric / 5),
    ALTER COLUMN pool_points SET DEFAULT 0,
    ALTER COLUMN video_deduct_points TYPE numeric(20,1) USING ((video_deduct_points)::numeric / 5),
    ALTER COLUMN video_deduct_points SET DEFAULT 0,
    ALTER COLUMN voc_deduct_points TYPE numeric(20,1) USING ((voc_deduct_points)::numeric / 5),
    ALTER COLUMN voc_deduct_points SET DEFAULT 0;

ALTER TABLE fact_compute_platform_period
    ALTER COLUMN total_points TYPE numeric(20,1) USING ((total_points)::numeric / 5),
    ALTER COLUMN total_points SET DEFAULT 0,
    ALTER COLUMN incr_points TYPE numeric(20,1) USING ((incr_points)::numeric / 5),
    ALTER COLUMN incr_points SET DEFAULT 0,
    ALTER COLUMN deduct_points TYPE numeric(20,1) USING ((deduct_points)::numeric / 5),
    ALTER COLUMN deduct_points SET DEFAULT 0,
    ALTER COLUMN reply_intercept_deduct_points TYPE numeric(20,1) USING ((reply_intercept_deduct_points)::numeric / 5),
    ALTER COLUMN reply_intercept_deduct_points SET DEFAULT 0,
    ALTER COLUMN dialogue_test_deduct_points TYPE numeric(20,1) USING ((dialogue_test_deduct_points)::numeric / 5),
    ALTER COLUMN dialogue_test_deduct_points SET DEFAULT 0;

ALTER TABLE fact_compute_usage_daily
    ALTER COLUMN usage_points TYPE numeric(20,1) USING ((usage_points)::numeric / 5),
    ALTER COLUMN usage_points SET DEFAULT 0,
    ALTER COLUMN added_points TYPE numeric(20,1) USING ((added_points)::numeric / 5),
    ALTER COLUMN added_points SET DEFAULT 0,
    ALTER COLUMN capacity_points TYPE numeric(20,1) USING ((capacity_points)::numeric / 5),
    ALTER COLUMN capacity_points SET DEFAULT 0,
    ALTER COLUMN target_points TYPE numeric(20,1) USING ((target_points)::numeric / 5),
    ALTER COLUMN target_points SET DEFAULT 0,
    ALTER COLUMN deduct_points TYPE numeric(20,1) USING ((deduct_points)::numeric / 5),
    ALTER COLUMN deduct_points SET DEFAULT 0,
    ALTER COLUMN incr_points TYPE numeric(20,1) USING ((incr_points)::numeric / 5),
    ALTER COLUMN incr_points SET DEFAULT 0,
    ALTER COLUMN pool_points TYPE numeric(20,1) USING ((pool_points)::numeric / 5),
    ALTER COLUMN pool_points SET DEFAULT 0,
    ALTER COLUMN ocr_deduct_points TYPE numeric(20,1) USING ((ocr_deduct_points)::numeric / 5),
    ALTER COLUMN ocr_deduct_points SET DEFAULT 0,
    ALTER COLUMN voc_deduct_points TYPE numeric(20,1) USING ((voc_deduct_points)::numeric / 5),
    ALTER COLUMN voc_deduct_points SET DEFAULT 0,
    ALTER COLUMN video_deduct_points TYPE numeric(20,1) USING ((video_deduct_points)::numeric / 5),
    ALTER COLUMN video_deduct_points SET DEFAULT 0,
    ALTER COLUMN reply_intercept_deduct_points TYPE numeric(20,1) USING ((reply_intercept_deduct_points)::numeric / 5),
    ALTER COLUMN reply_intercept_deduct_points SET DEFAULT 0,
    ALTER COLUMN dialogue_test_deduct_points TYPE numeric(20,1) USING ((dialogue_test_deduct_points)::numeric / 5),
    ALTER COLUMN dialogue_test_deduct_points SET DEFAULT 0;

ALTER TABLE fact_platform_account_daily
    ALTER COLUMN deduct_points TYPE numeric(20,1) USING ((deduct_points)::numeric / 5),
    ALTER COLUMN deduct_points SET DEFAULT 0,
    ALTER COLUMN video_deduct_points TYPE numeric(20,1) USING ((video_deduct_points)::numeric / 5),
    ALTER COLUMN video_deduct_points SET DEFAULT 0,
    ALTER COLUMN voc_deduct_points TYPE numeric(20,1) USING ((voc_deduct_points)::numeric / 5),
    ALTER COLUMN voc_deduct_points SET DEFAULT 0;
