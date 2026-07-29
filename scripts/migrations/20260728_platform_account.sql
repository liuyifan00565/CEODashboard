-- 更新时间: 2026-07-28 CST
-- 更新内容: 新增 dim_platform_account 平台账号主表，把「当前客户」列表与积分看板的账号级指标合并成一行。
--          账号唯一键使用上游主键 account_id（= get-list / getCustomerBoardList 的 id），
--          两个接口的 id 与 user_id 一一对应，因此不再依赖脱敏手机号 + 昵称的模糊匹配。
--          用量口径由 usage_window_start / usage_window_end 自描述：窗口内消耗写入 usage_window_points，
--          换窗口只是换查询区间，不是换字段。
--          迁移可安全重复执行。

CREATE TABLE IF NOT EXISTS dim_platform_account (
  account_id bigint NOT NULL,
  user_id bigint NOT NULL DEFAULT 0,
  nick_name varchar(200) NOT NULL DEFAULT '',
  phone varchar(50) NOT NULL DEFAULT '',
  company_name varchar(255) NOT NULL DEFAULT '',
  industry_category varchar(120) NOT NULL DEFAULT '',
  level smallint NOT NULL DEFAULT 0,
  sales_manager varchar(80) NOT NULL DEFAULT '',
  customer_manager varchar(80) NOT NULL DEFAULT '',
  shop_count integer NOT NULL DEFAULT 0,
  status smallint NOT NULL DEFAULT 0,
  opened_at timestamp(0) NULL,
  expires_at date NULL,
  balance_points bigint NOT NULL DEFAULT 0,
  usage_yesterday_points bigint NOT NULL DEFAULT 0,
  usage_prev_day_points bigint NOT NULL DEFAULT 0,
  usage_7d_points bigint NOT NULL DEFAULT 0,
  usage_window_points bigint NOT NULL DEFAULT 0,
  video_window_points bigint NOT NULL DEFAULT 0,
  voc_window_points bigint NOT NULL DEFAULT 0,
  avg_ai_reply_rate numeric(5,2) NOT NULL DEFAULT 0,
  -- 开户至今累计用量：上游没有累计字段，用 2020-01-01 起的超宽窗口取得。
  usage_total_points bigint NOT NULL DEFAULT 0,
  usage_window_start date NULL,
  usage_window_end date NULL,
  remark text NOT NULL DEFAULT '',
  assigned_accounts jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 与积分快照同源的稳定客户身份；整表重建后由 resolveComputeCustomerIds 重新解析。
  customer_id bigint NULL REFERENCES dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL,
  synced_at timestamp(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT dim_platform_account_pkey PRIMARY KEY (account_id)
);

CREATE INDEX IF NOT EXISTS dim_platform_account_idx_level
  ON dim_platform_account (level);
CREATE INDEX IF NOT EXISTS dim_platform_account_idx_usage_window
  ON dim_platform_account (usage_window_points DESC);
CREATE INDEX IF NOT EXISTS dim_platform_account_idx_sales_manager
  ON dim_platform_account (sales_manager);
CREATE INDEX IF NOT EXISTS dim_platform_account_idx_customer_manager
  ON dim_platform_account (customer_manager);
CREATE INDEX IF NOT EXISTS dim_platform_account_idx_user_id
  ON dim_platform_account (user_id);

CREATE INDEX IF NOT EXISTS dim_platform_account_idx_customer_id
  ON dim_platform_account (customer_id);

-- 账号级逐日消耗事实表。
-- 只放「当天真正消耗了多少」这类可加的量：日粒度可以再聚合成任意窗口，
-- 而滚动窗口值（近 30 日、累计）无法反向拆开。
-- 不放余额：上游 pool 永远返回当前余额，历史窗口查出来也是今天的数，回填会全是错的。
-- 不建到 dim_platform_account 的外键：维表每晚整表重建，上游删号会连带删掉历史。
CREATE TABLE IF NOT EXISTS fact_platform_account_daily (
  stat_date date NOT NULL,
  account_id bigint NOT NULL,
  deduct_points bigint NOT NULL DEFAULT 0,
  video_deduct_points bigint NOT NULL DEFAULT 0,
  voc_deduct_points bigint NOT NULL DEFAULT 0,
  avg_ai_reply_rate numeric(5,2) NOT NULL DEFAULT 0,
  synced_at timestamp(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fact_platform_account_daily_pkey PRIMARY KEY (stat_date, account_id)
);

CREATE INDEX IF NOT EXISTS fact_platform_account_daily_idx_account
  ON fact_platform_account_daily (account_id, stat_date);
CREATE INDEX IF NOT EXISTS fact_platform_account_daily_idx_date_deduct
  ON fact_platform_account_daily (stat_date, deduct_points DESC);
