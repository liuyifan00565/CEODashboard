// 更新时间: 2026-07-21
// 更新内容: 回款订单归属回填：导入后把未标注行的 department_id/ownership_level 按
// 事实渠道优先、人员部门兜底的规则冻结落库，与 20260721_revenue_ownership 迁移的
// 回填 SQL 和 v_revenue_gross_canonical 的查询期推导保持同一优先级。

export const OWNERSHIP_LEVELS = Object.freeze(['personal', 'dept_public', 'company_public', 'pending']);

// 渠道 → 销售部门编码映射与 v_revenue_gross_canonical 视图一致；改这里必须同步迁移与视图。
export const OWNERSHIP_BACKFILL_SQL = `
  UPDATE fact_revenue_order o
     SET department_id = src.department_id,
         ownership_level = src.ownership_level
    FROM (
      SELECT o.order_id,
             COALESCE(
               channel_department.department_id,
               channel_department_alias.department_id,
               staff.department_id
             ) AS department_id,
             CASE
               WHEN COALESCE(
                 channel_department.department_id,
                 channel_department_alias.department_id,
                 staff.department_id
               ) IS NULL THEN 'pending'
               WHEN o.staff_id IS NOT NULL THEN 'personal'
               ELSE 'dept_public'
             END AS ownership_level
        FROM fact_revenue_order o
        LEFT JOIN dim_staff staff ON staff.staff_id = o.staff_id
        LEFT JOIN dim_channel staff_channel ON staff_channel.channel_key = staff.channel_key
        LEFT JOIN dim_channel channel_row ON channel_row.channel_id = o.channel_id
        LEFT JOIN dim_department channel_department
          ON channel_department.department_code = CASE COALESCE(channel_row.channel_key, staff_channel.channel_key)
            WHEN 'online' THEN 'online-sales'
            WHEN 'south' THEN 'south-sales'
            WHEN 'east' THEN 'east-sales'
            WHEN 'agent' THEN 'agent-sales'
            ELSE NULL
          END
        LEFT JOIN dim_department channel_department_alias
          ON channel_department_alias.department_code = CASE COALESCE(channel_row.channel_key, staff_channel.channel_key)
            WHEN 'south' THEN 'south-region'
            WHEN 'east' THEN 'east-region'
            ELSE NULL
          END
       WHERE o.ownership_level IS NULL
    ) src
   WHERE src.order_id = o.order_id
`;

/**
 * 把 fact_revenue_order 中尚未标注归属的行（ownership_level IS NULL）按统一规则冻结归属。
 * 幂等：已标注（含人工标注）的行不会被覆盖。导入器在写入订单行后调用。
 */
export async function backfillRevenueOrderOwnership(connection) {
  const [result] = await connection.execute(OWNERSHIP_BACKFILL_SQL);
  return result?.affectedRows ?? 0;
}
