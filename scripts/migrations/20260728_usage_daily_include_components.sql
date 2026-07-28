-- 更新时间: 2026-07-28 CST
-- 更新内容: 修正 fact_compute_usage_daily.usage_points 的口径。
--          上游 last_30_day_details.deduct 是不含组件的基础消耗，组件（ocr/voc/video/
--          回复拦截/对话测试）在同一行单列列出；窗口接口的 deduct 才是含组件的总量。
--          实测 2026-07 逐日恒等：窗口 deduct = 基础 deduct + 五项组件。
--          此前日趋势曲线用的是基础值，比顶部总量低约 2.8%。
--          这里按已存的原始列重算，usage_points 由 deduct_points 推导而非自增，
--          因此迁移可安全重复执行。

UPDATE fact_compute_usage_daily
SET usage_points = deduct_points
                 + ocr_deduct_points
                 + voc_deduct_points
                 + video_deduct_points
                 + reply_intercept_deduct_points
                 + dialogue_test_deduct_points;
