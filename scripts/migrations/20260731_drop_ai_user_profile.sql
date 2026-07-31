-- 更新时间: 2026-07-31 CST
-- 更新内容: 删除孤儿表 ai_user_profile。
--
--   该表 2026-07-27 直接建在运行库里，没有对应迁移脚本，也不在
--   scripts/postgres/baseline.sql 或 docker/db-init-pg/ceo_dashboard_full.sql 中，
--   因此空卷新建的库根本没有这张表——运行库与种子结构长期不一致。
--   全仓库（前端、服务端、脚本、文档）对它零引用，表内只有一行手工写入的数据。
--   迁移可安全重复执行。

DROP TABLE IF EXISTS ai_user_profile;
