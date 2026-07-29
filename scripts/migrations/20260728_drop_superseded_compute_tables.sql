-- 更新时间: 2026-07-28 CST
-- 更新内容: 下线三张已被 dim_platform_account / fact_platform_account_daily 取代的积分表。
--          客户明细改读 dim_platform_account；版本消耗与用量区间改为对该表现场聚合，
--          不再预先物化成周期表。逐日历史由 fact_platform_account_daily 承载，
--          粒度比原来的 5 个快照日更细，因此不存在历史丢失。
--          fact_compute_platform_period 与 fact_compute_usage_daily 保留：
--          ocr_deduct / reply_intercept_deduct / dialogue_test_deduct 没有账号级来源，
--          且日表的 incr_points 全为 0，新增积分只存在于周期表，无法由日表推导。
--          迁移可安全重复执行。

DROP TABLE IF EXISTS fact_compute_customer_snapshot;
DROP TABLE IF EXISTS fact_compute_level_deduct_period;
DROP TABLE IF EXISTS fact_compute_usage_range_period;
