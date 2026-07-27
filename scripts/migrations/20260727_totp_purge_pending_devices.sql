-- 更新时间: 2026-07-27 10:00:00 CST
-- 更新内容: 清理两步验证的历史草稿设备行（confirmed_at 为空）。
--          添加设备已改为票据式：确认通过才落库，不再产生未确认行；此处清理旧数据留下的僵尸记录。
--          迁移可安全重复执行。

DELETE FROM dim_user_totp_device WHERE confirmed_at IS NULL;
