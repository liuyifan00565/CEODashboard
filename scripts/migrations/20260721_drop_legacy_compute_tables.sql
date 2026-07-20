-- 更新时间: 2026-07-21
-- 更新内容: 删除旧版算力日表体系（已由外部算力看板同步的 *_period/*_snapshot 家族取代，线上均为 0 行）：
--           4 张旧事实表和 2 张旧维度表。共享表 fact_compute_usage_daily 保留。按外键依赖顺序删除，可安全重复执行。

DROP TABLE IF EXISTS fact_compute_customer_daily;
DROP TABLE IF EXISTS fact_compute_version_consumption_daily;
DROP TABLE IF EXISTS fact_compute_usage_distribution_daily;
DROP TABLE IF EXISTS fact_compute_resource_health_daily;
DROP TABLE IF EXISTS dim_compute_usage_bucket;
DROP TABLE IF EXISTS dim_compute_resource;
