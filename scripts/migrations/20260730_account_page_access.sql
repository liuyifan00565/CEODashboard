-- 更新时间: 2026-07-30 CST
-- 更新内容: 账号可见页面改为按账号配置，取代原来的「关联人员」字段。
--
--   1) dim_user 新增 visible_pages：逗号分隔的页面键（清单见 cockpit/src/lib/pageAccess.js）。
--      NULL = 未单独配置，按角色预设展开；空串 = 显式不可见任何页面。
--      存字符串而不是关联表：页面键是应用侧常量，数据库无从校验，也没有按页面反查账号的需求，
--      一列文本让会话查询保持单表读取。
--   2) 删除 dim_user.staff_id（含唯一约束与指向 dim_staff 的外键）：该列只服务于账户管理页
--      已下线的「关联人员」下拉，没有任何统计、同步或导入逻辑读取它。

ALTER TABLE dim_user
  ADD COLUMN IF NOT EXISTS visible_pages text DEFAULT NULL;

ALTER TABLE dim_user
  DROP CONSTRAINT IF EXISTS dim_user_uq_dim_user_staff_id;

ALTER TABLE dim_user
  DROP CONSTRAINT IF EXISTS fk_dim_user_staff;

ALTER TABLE dim_user
  DROP COLUMN IF EXISTS staff_id;
