-- 更新时间: 2026-07-22
-- 更新内容: CEO 角色对齐超级管理员权限位（账号管理/批量导入/清空数据全开）。
-- CEO 是超管的经营视角变体：系统管理与超管一致，仅数据维护中的
-- 组织与人员/渠道维护/客户数据导入/试用数据导入 在应用层对其隐藏。

SET NAMES utf8mb4;

INSERT INTO dim_role (
  role_key, role_name, can_write_business_data, can_access_maintenance,
  can_manage_accounts, can_bulk_import, can_clear_data
) VALUES ('ceo', 'CEO', 1, 1, 1, 1, 1)
ON DUPLICATE KEY UPDATE
  role_name = VALUES(role_name),
  can_write_business_data = VALUES(can_write_business_data),
  can_access_maintenance = VALUES(can_access_maintenance),
  can_manage_accounts = VALUES(can_manage_accounts),
  can_bulk_import = VALUES(can_bulk_import),
  can_clear_data = VALUES(can_clear_data);

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('20260722_ceo_admin_parity', 'CEO 权限位对齐超级管理员（仅应用层隐藏主数据与导入维护页）')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
