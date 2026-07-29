-- 更新时间: 2026-07-29 CST
-- 更新内容: 存量算力数据从底层计费单位折算为积分（÷5），与后台管理系统口径对齐。
--
-- 背景：外部接口每个金额字段都有两份——`xxx` 与 `xxx_points`，**后者才是业务口径的积分**。
-- 实测 `xxx / xxx_points` 恒等于 5.000000（平台看板、客户看板、逐日明细、版本消耗、
-- 单客户行，无一例外）。同步脚本一直读的是不带后缀的那个，于是落库的每个金额
-- 都是后台看板的 5 倍：后台「积分总容量 612,504,932.8」，我们显示 3,058,771,782。
--
-- 少数字段没有 `_points` 兄弟（total / incr / balance_power / 充值流水金额），
-- 实测同量级——balance_power 与 pool 在 4,552 个客户上逐一相等、与 pool_points 零个匹配，
-- 故按同一汇率折算。同步脚本已改为优先读 `_points`，并在两者都存在时校验汇率仍为 5。
--
-- 本迁移把已落库的存量一次性折算，避免历史行与新行混着两套单位。
-- 只动金额列；人数、回复率、日期一律不动。

DELIMITER $$

CREATE PROCEDURE migrate_compute_points_unit()
BEGIN
  DECLARE done_flag INT DEFAULT 0;

  -- 幂等保护：折算过就不再折。没有台账表时按未折算处理。
  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'schema_migrations'
  ) THEN
    SELECT COUNT(*) INTO done_flag FROM schema_migrations
    WHERE version = '20260729_compute_points_unit';
  END IF;

  IF done_flag = 0 THEN

    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_platform_period') THEN
      UPDATE `fact_compute_platform_period` SET
        total_points                  = ROUND(total_points / 5),
        incr_points                   = ROUND(incr_points / 5),
        deduct_points                 = ROUND(deduct_points / 5),
        reply_intercept_deduct_points = ROUND(reply_intercept_deduct_points / 5),
        dialogue_test_deduct_points   = ROUND(dialogue_test_deduct_points / 5);
    END IF;

    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_usage_daily') THEN
      UPDATE `fact_compute_usage_daily` SET
        usage_points                  = ROUND(usage_points / 5),
        added_points                  = ROUND(added_points / 5),
        capacity_points               = ROUND(capacity_points / 5),
        deduct_points                 = ROUND(deduct_points / 5),
        incr_points                   = ROUND(incr_points / 5),
        pool_points                   = ROUND(pool_points / 5),
        ocr_deduct_points             = ROUND(ocr_deduct_points / 5),
        voc_deduct_points             = ROUND(voc_deduct_points / 5),
        video_deduct_points           = ROUND(video_deduct_points / 5),
        reply_intercept_deduct_points = ROUND(reply_intercept_deduct_points / 5),
        dialogue_test_deduct_points   = ROUND(dialogue_test_deduct_points / 5);
    END IF;

    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_summary_period') THEN
      UPDATE `fact_compute_customer_summary_period` SET
        deduct_points       = ROUND(deduct_points / 5),
        pool_points         = ROUND(pool_points / 5),
        video_deduct_points = ROUND(video_deduct_points / 5),
        voc_deduct_points   = ROUND(voc_deduct_points / 5);
    END IF;

    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_customer_snapshot') THEN
      UPDATE `fact_compute_customer_snapshot` SET
        deduct_points            = ROUND(deduct_points / 5),
        deduct_points_7d         = ROUND(deduct_points_7d / 5),
        deduct_points_30d        = ROUND(deduct_points_30d / 5),
        deduct_points_365d       = ROUND(deduct_points_365d / 5),
        deduct_points_prior_year = ROUND(deduct_points_prior_year / 5),
        reset_points_365d        = ROUND(reset_points_365d / 5),
        pool_points              = ROUND(pool_points / 5),
        video_deduct_points      = ROUND(video_deduct_points / 5),
        voc_deduct_points        = ROUND(voc_deduct_points / 5);
    END IF;

    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_compute_level_deduct_period') THEN
      UPDATE `fact_compute_level_deduct_period` SET
        deduct_points = ROUND(deduct_points / 5);
    END IF;

  END IF;
END$$

DELIMITER ;

CALL migrate_compute_points_unit();
DROP PROCEDURE migrate_compute_points_unit;

INSERT INTO schema_migrations (version, description)
VALUES ('20260729_compute_points_unit', '存量算力金额由底层单位折算为积分（÷5），与后台看板对齐')
ON DUPLICATE KEY UPDATE description = VALUES(description);
