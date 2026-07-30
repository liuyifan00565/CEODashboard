-- 更新时间: 2026-07-30 CST
-- 更新内容: CEO 不再是角色，而是一个用自定义角色配置出来的普通账号。
--
--   1) 新增 `custom` 角色。它在 dim_role 里的权限位全部为 0 且不被读取：自定义账号的权限
--      由 dim_user.visible_pages 推导（见 cockpit/src/lib/pageAccess.js 的 derivePermissions）。
--      仍然建行是因为 dim_user.role 有指向 dim_role.role_key 的外键。
--   2) 原 `ceo` 角色的账号（含历史遗留）转为 custom，并显式写入原 CEO 预设的可见页面：
--      四个经营看板 + 数据更新看板/目标与预期/成本维护 + 全量数据管理/账户管理。
--   3) 名为 `ceo` 的登录账号同样转为 custom 并套用同一套页面——它此前是 admin，
--      拿不到系统管理页；转换后行为与旧 CEO 角色一致。
--   4) 删除 `ceo` 角色（迁移 20260722_ceo_role 建的行）。必须排在 2)、3) 之后，
--      否则 dim_user.role 的外键（ON DELETE RESTRICT）会挡下删除。

INSERT INTO dim_role (
  role_key, role_name, can_write_business_data, can_access_maintenance,
  can_manage_accounts, can_bulk_import, can_clear_data
) VALUES ('custom', '自定义', 0, 0, 0, 0, 0)
ON CONFLICT (role_key) DO UPDATE SET role_name = EXCLUDED.role_name;

UPDATE dim_user
   SET role = 'custom',
       visible_pages = 'overview,compute,delivery,current-customers,'
                    || 'update-monitor-maintenance,target-maintenance,cost-maintenance,'
                    || 'admin-data,admin-accounts',
       updated_at = NOW()
 WHERE role = 'ceo' OR username = 'ceo';

DELETE FROM dim_role WHERE role_key = 'ceo';
