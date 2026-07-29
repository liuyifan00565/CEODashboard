-- 更新时间: 2026-07-29 CST
-- 更新内容: 开户日报的外部口径由「算力看板 new_customer_num」改为「账号列表 opened_at」，
--          并按版本拆成 试用版 / 正式版 / 其他（个人版·免费版）三组。
--
-- 为什么换口径: 实测 23 个历史日，getCustomerBoardList.new_customer_num 恒等于
--          「当日开通且查询时仍未到期的账号数」，不是「当日开通的账号数」。
--          同一天越晚查数字越小: 2026-07-13 入库时是 12，今天再查只剩 4，
--          而当日实际开通 14 户。试用版占开户约三分之二且 7~14 天到期，
--          衰减集中在试用版上——正是本次要单独统计的那一档。
--          原同步每晚只重写当月，因此每个月在月底被冻结在当时的衰减值:
--          2026-06 入库 129，实际开通 258。
--
-- 口径: dim_platform_account 是账号列表的当前全量镜像（每晚重建），opened_at 为上游开通时间。
--       等级枚举见 currentCustomersApi.ACCOUNT_LEVEL_NAMES。
--       该维表只保留当前仍存在的账号，上游删号会从历史里消失；这是可接受的，
--       因为本地从未留存过已删账号的开户记录。
--
-- 幂等: 先删除全部外部口径行再按维表重建，可安全重复执行。

DELETE FROM fact_opening_account_daily
WHERE opening_metric_type IN (
  'external_compute_new_customer',
  'platform_opening_trial',
  'platform_opening_official',
  'platform_opening_other'
);

INSERT INTO fact_opening_account_daily
  (stat_date, channel_id, staff_id, opening_count, opening_metric_type)
SELECT
  opened_at::date,
  NULL,
  NULL,
  COUNT(*),
  CASE
    WHEN level = 2 THEN 'platform_opening_trial'
    WHEN level IN (3, 4, 6, 7, 8, 9, 10, 11) THEN 'platform_opening_official'
    ELSE 'platform_opening_other'
  END
FROM dim_platform_account
-- 只写到北京时间 D-1：事实表统一只存已完成日，当天还在增长。
WHERE opened_at IS NOT NULL
  AND opened_at::date <= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date - 1)
GROUP BY
  opened_at::date,
  CASE
    WHEN level = 2 THEN 'platform_opening_trial'
    WHEN level IN (3, 4, 6, 7, 8, 9, 10, 11) THEN 'platform_opening_official'
    ELSE 'platform_opening_other'
  END;
