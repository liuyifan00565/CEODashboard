-- 更新时间: 2026-07-31 CST
-- 更新内容: 下线售前试用延期功能，删除延期流水表与主表上的累计延期天数。
--
--   延期链路（交付看板「确认延期」按钮 → POST /api/presale-trial-extensions →
--   fact_presale_trial_extension）从未被使用：表内 0 行，主表 total_extension_days
--   289 行全为 0，current_expiry_date 与 base_expiry_date 完全一致，说明没有任何
--   一条试用被延期过。功能整体下线，到期日改由试用导入的原始到期日单一维护。
--
--   total_extension_days 只为汇总延期流水而存在，随功能一并删除。
--   current_expiry_date 暂时保留：它现在恒等于 base_expiry_date，两列合一
--   涉及 Excel 模板契约，留作后续单独决定。
--   迁移可安全重复执行。

DROP TABLE IF EXISTS fact_presale_trial_extension;

ALTER TABLE fact_presale_trial DROP COLUMN IF EXISTS total_extension_days;
