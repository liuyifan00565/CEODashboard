/*
 更新时间: 2026-07-31 CST
 更新内容: 手工开户（Excel `23_开户日报`）下线，fact_opening_account_daily 现在只存外部同步行。
 说明: EXTERNAL_OPENING_METRIC_TYPES 仍用于每晚重建前删除自己写过的行，
       以及回滚时区分外部行；不再需要「排除外部行」这一侧的查询。
*/

export const OPENING_TRIAL_TYPE = 'platform_opening_trial';
export const OPENING_OFFICIAL_TYPE = 'platform_opening_official';
export const OPENING_OTHER_TYPE = 'platform_opening_other';

/**
 * 旧的算力看板口径。已不再写入，但 `15_算力开户回补` Sheet 仍会产生这种行，
 * 且清空/回滚要继续把它当外部行处理，因此保留在集合里。
 * 该 Sheet 原本用于补同步接口覆盖不到的历史窗口；账号列表口径不存在这个缺口，
 * 每晚重建会连同这些行一起替换。
 */
export const LEGACY_OPENING_TYPE = 'external_compute_new_customer';

/** 试用版等级；正式版为除个人版(1)、试用版(2)、免费版(5)之外的付费档。 */
export const TRIAL_LEVEL = 2;
export const OFFICIAL_LEVELS = Object.freeze([3, 4, 6, 7, 8, 9, 10, 11]);

/** 每晚由 dim_platform_account 重建的类型。 */
export const DERIVED_OPENING_METRIC_TYPES = Object.freeze([
  OPENING_TRIAL_TYPE,
  OPENING_OFFICIAL_TYPE,
  OPENING_OTHER_TYPE,
]);

export const EXTERNAL_OPENING_METRIC_TYPES = Object.freeze([
  ...DERIVED_OPENING_METRIC_TYPES,
  LEGACY_OPENING_TYPE,
]);

/**
 * 按等级分组的 SQL 片段，迁移与同步共用同一套判定。
 * levelExpr 由调用方拼死列名或表达式，不接受外部输入。
 */
export function openingMetricTypeSql(levelExpr = 'level') {
  return `
    CASE
      WHEN ${levelExpr} = ${TRIAL_LEVEL} THEN '${OPENING_TRIAL_TYPE}'
      WHEN ${levelExpr} IN (${OFFICIAL_LEVELS.join(', ')}) THEN '${OPENING_OFFICIAL_TYPE}'
      ELSE '${OPENING_OTHER_TYPE}'
    END`;
}
