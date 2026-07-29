-- 更新时间: 2026-07-23
-- 更新内容: 积分客户快照挂接稳定客户主数据；同一客户名下的多个积分账号/店铺共享客户概览的同一 customer_id。
-- 回填原则: 迁移只建结构，名称解析统一由应用层执行（积分同步与客户工作簿导入后重算），避免出现第二套归一口径。
-- 数据库: PostgreSQL 17。迁移执行器按分号切分语句，因此这里不使用 DO $$ 块，改用 DROP/ADD 保证幂等。

ALTER TABLE fact_compute_customer_snapshot
  ADD COLUMN IF NOT EXISTS customer_id BIGINT NULL;

COMMENT ON COLUMN fact_compute_customer_snapshot.customer_id IS
  '客户主数据ID；同一客户的多个积分账号共享该ID，无法唯一匹配时保持为空';

CREATE INDEX IF NOT EXISTS idx_compute_snapshot_customer
  ON fact_compute_customer_snapshot (customer_id);

-- 重放时先清掉指向已删除客户的悬挂引用，保证外键能够建立。
UPDATE fact_compute_customer_snapshot AS snapshot
SET customer_id = NULL
WHERE snapshot.customer_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM dim_customer AS customer
    WHERE customer.customer_id = snapshot.customer_id
  );

ALTER TABLE fact_compute_customer_snapshot
  DROP CONSTRAINT IF EXISTS fk_compute_snapshot_customer;

ALTER TABLE fact_compute_customer_snapshot
  ADD CONSTRAINT fk_compute_snapshot_customer
  FOREIGN KEY (customer_id) REFERENCES dim_customer (customer_id)
  ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260723_compute_customer_identity',
  '积分客户快照增加客户主数据外键；多个积分账号共享客户概览的同一客户身份，未唯一匹配保持为空'
)
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description;
