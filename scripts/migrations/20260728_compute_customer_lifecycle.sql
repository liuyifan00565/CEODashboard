-- 更新时间: 2026-07-28 CST
-- 更新内容: 客户快照增加开通时间与服务到期日，来源 customer-management/get-list。
--
-- 这两个字段解决健康分的两个结构性缺陷：
--
-- 1. **开通时间**：消化维（近365天消耗 ÷ 年度额度）此前只能靠 usagePriorYear>0 判客龄，
--    该代理与真实客龄秩相关仅 0.768，且只覆盖 12% 的客户，导致 89% 的客户
--    消化维被迫弃权、分数实质降为一维。有了真实开通日即可按在册天数折算分母。
--
-- 2. **服务到期日**：过期客户的余额是冻结的（续费后恢复），他们消耗不了，
--    "用得够不够"对他们没有意义。此前无任何接口来源，导致 372 个过期客户
--    散落在沉睡/流失/从未启用里——「已流失」194 人中 187 人（96%）其实是过期，
--    却挂着「余额见底，只做批量策略不投人力」的文案，等于让销售放掉最好的续约线索。

DELIMITER $$

CREATE PROCEDURE migrate_compute_customer_lifecycle()
BEGIN
  IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'fact_compute_customer_snapshot'
  ) THEN

    -- 开通时间：get-list 的 created_at（'YYYY-MM-DD HH:MM:SS'），只取日期部分。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'fact_compute_customer_snapshot'
        AND COLUMN_NAME = 'opened_at'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `opened_at` DATE NULL COMMENT '客户开通日期；NULL 表示接口未返回' AFTER `last_used_date`;
    END IF;

    -- 服务到期日：get-list 的 service_expiration_time（'YYYY-MM-DD'）。
    -- 与当日比较即可判定过期，不需要单独的状态字段。
    IF NOT EXISTS (
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'fact_compute_customer_snapshot'
        AND COLUMN_NAME = 'service_expires_at'
    ) THEN
      ALTER TABLE `fact_compute_customer_snapshot`
        ADD COLUMN `service_expires_at` DATE NULL COMMENT '服务到期日；NULL 表示接口未返回' AFTER `opened_at`;
    END IF;

  END IF;
END$$

DELIMITER ;

CALL migrate_compute_customer_lifecycle();
DROP PROCEDURE migrate_compute_customer_lifecycle;

INSERT INTO schema_migrations (version, description)
VALUES ('20260728_compute_customer_lifecycle', '客户快照增加开通时间与服务到期日')
ON DUPLICATE KEY UPDATE description = VALUES(description);
