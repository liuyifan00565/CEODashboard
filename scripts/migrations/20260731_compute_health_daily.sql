-- 更新时间: 2026-07-31 CST
-- 更新内容: 新增每日客户健康分事实表，为“较上月同期”提供真实且同算法版本的基线。
--          只存同步当日实际计算结果，不使用当前余额回填历史日期。

CREATE TABLE IF NOT EXISTS fact_compute_health_daily (
  stat_date date NOT NULL,
  power_weighted_score smallint NOT NULL,
  scored_count integer NOT NULL,
  weighted_balance_points bigint NOT NULL,
  score_version integer NOT NULL,
  computed_at timestamp(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fact_compute_health_daily_pkey PRIMARY KEY (stat_date),
  CONSTRAINT fact_compute_health_daily_score_range
    CHECK (power_weighted_score BETWEEN 0 AND 100),
  CONSTRAINT fact_compute_health_daily_scored_count_nonnegative
    CHECK (scored_count >= 0),
  CONSTRAINT fact_compute_health_daily_weight_nonnegative
    CHECK (weighted_balance_points >= 0),
  CONSTRAINT fact_compute_health_daily_version_positive
    CHECK (score_version > 0)
);
