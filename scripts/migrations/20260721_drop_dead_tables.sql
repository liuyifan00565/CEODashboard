-- 更新时间: 2026-07-21
-- 更新内容: 删除已废弃且无代码引用的 10 张死表：历史 sys_* 权限体系（已由 dim_user/dim_role/user_session/admin_audit_log 取代）、
--           未接入的 AI 配置与交互表、菜单字典表和导入错误表。按外键依赖顺序删除，可安全重复执行。

DROP TABLE IF EXISTS operation_log;
DROP TABLE IF EXISTS sys_role_permission;
DROP TABLE IF EXISTS sys_account;
DROP TABLE IF EXISTS sys_permission;
DROP TABLE IF EXISTS sys_role;
DROP TABLE IF EXISTS fact_ai_interaction;
DROP TABLE IF EXISTS dim_ai_scene;
DROP TABLE IF EXISTS biz_ai_config;
DROP TABLE IF EXISTS dim_menu;
DROP TABLE IF EXISTS import_error;
