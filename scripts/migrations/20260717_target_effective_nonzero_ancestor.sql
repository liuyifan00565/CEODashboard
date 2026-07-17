-- 目标有效视图：只有“有实际目标内容”的父组织行才覆盖后代目标。
-- 背景：目标维护/导入可能产生金额与开户、订单目标全为 0 的公司级行；
-- 旧视图里这类空行会遮蔽所有子组织目标，导致维护页保存渠道目标后回显 0、
-- 经营总览渠道目标恒为 0。空行不再参与覆盖判断。
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_target_monthly_effective AS
SELECT target_row.target_id,
       target_row.`year_month`,
       target_row.department_id,
       target_row.staff_id,
       target_row.channel_id,
       target_row.target_amount_yuan,
       target_row.target_opening_count,
       target_row.target_order_count
FROM biz_target_monthly target_row
WHERE target_row.staff_id IS NULL
  AND target_row.department_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM biz_target_monthly ancestor_target
    JOIN v_department_closure closure
      ON closure.descendant_id = target_row.department_id
     AND closure.ancestor_id = ancestor_target.department_id
     AND closure.depth > 0
    WHERE ancestor_target.`year_month` = target_row.`year_month`
      AND ancestor_target.staff_id IS NULL
      AND (ancestor_target.target_amount_yuan <> 0
        OR ancestor_target.target_opening_count <> 0
        OR ancestor_target.target_order_count <> 0)
  );
