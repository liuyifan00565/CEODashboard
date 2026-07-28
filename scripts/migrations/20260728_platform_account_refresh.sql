-- 更新时间: 2026-07-28 CST
-- 更新内容: 为「当前客户」页的增量刷新拆分两个时间戳。
--          synced_at 从此只表示「上一次整表全量同步写入本行」，因此必须允许为空：
--          增量刷新插入的新账号从未被全量同步覆盖过，写任何时间都是谎报。
--          refreshed_at 表示「上一次增量刷新触碰本行」，只有增量路径会写。
--          页面据此分别展示 数据截至（MAX(synced_at)）与 新客户已更新至（MAX(refreshed_at)），
--          不让一次只覆盖 100 行的刷新把整表说成是新的。
--          迁移可安全重复执行。

ALTER TABLE dim_platform_account
  ADD COLUMN IF NOT EXISTS refreshed_at timestamp(0) NULL;

ALTER TABLE dim_platform_account
  ALTER COLUMN synced_at DROP NOT NULL;
