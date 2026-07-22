-- 更新时间: 2026-07-22
-- 更新内容: 新增 CEO 登录角色：主看板全量可见，可进入数据维护查看/维护目标与成本，
-- 但不可见 组织与人员/渠道维护/客户数据导入/试用数据导入（页面级限制在应用层实现），
-- 不具备账号管理、批量导入与清空数据权限。

SET NAMES utf8mb4;

INSERT INTO dim_role (
  role_key, role_name, can_write_business_data, can_access_maintenance,
  can_manage_accounts, can_bulk_import, can_clear_data
) VALUES ('ceo', 'CEO', 1, 1, 0, 0, 0)
ON DUPLICATE KEY UPDATE
  role_name = VALUES(role_name),
  can_write_business_data = VALUES(can_write_business_data),
  can_access_maintenance = VALUES(can_access_maintenance),
  can_manage_accounts = VALUES(can_manage_accounts),
  can_bulk_import = VALUES(can_bulk_import),
  can_clear_data = VALUES(can_clear_data);

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('20260722_ceo_role', '新增 CEO 登录角色（经营视角：全看板+目标/成本维护，无主数据与导入页）')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
