-- 更新时间: 2026-07-28
-- 更新内容: 以销售花名册的精确姓名固化渠道；不推测简称，并由读取侧排除“暂归代理”的未确认代称。

WITH roster(alias_name, channel_key) AS (
  VALUES
    ('黄李莉', 'online'),
    ('吴郁纯', 'online'),
    ('闫文文', 'online'),
    ('黄俊伟', 'online'),
    ('陈妙敏', 'online'),
    ('许辉珊', 'online'),
    ('刘炳钦', 'online'),
    ('林宝庆', 'online'),
    ('陈浩锐', 'online'),
    ('张栩鸿', 'online'),
    ('郑晓敏', 'online'),
    ('林慧敏', 'online'),
    ('林叶雯', 'online'),
    ('马伟秋', 'online'),
    ('官丹虹', 'online'),
    ('吴渝', 'agent'),
    ('南棠', 'agent'),
    ('覃苗苗', 'agent'),
    ('钱亚明', 'agent'),
    ('崔良宇', 'agent'),
    ('ken志华', 'south'),
    ('宋岗洲', 'south'),
    ('陈金旭', 'south'),
    ('孙天一', 'south'),
    ('万鹏', 'south'),
    ('王子豪', 'south'),
    ('杨佳丽', 'south'),
    ('梁杰伟', 'south'),
    ('何智斌', 'south'),
    ('李耀民', 'south'),
    ('张洁昆', 'south'),
    ('黄水武', 'south'),
    ('周颢', 'south'),
    ('潘贤鹏', 'south'),
    ('李晓帅', 'south'),
    ('李方宏', 'south'),
    ('温记蘅', 'south'),
    ('温剑斌', 'south'),
    ('卢伟洋', 'south'),
    ('吴伟杰', 'south'),
    ('张玲婷', 'south'),
    ('刘坤', 'south'),
    ('郭佳兴', 'south'),
    ('覃智华', 'south'),
    ('杨磊', 'east'),
    ('陈景龙', 'east'),
    ('叶彪', 'east'),
    ('万浩男', 'east'),
    ('王梦洁', 'east'),
    ('张杭瑜', 'east'),
    ('舒信宇', 'east'),
    ('刘黄进', 'east'),
    ('陈康宁', 'east'),
    ('琚琰', 'east'),
    ('何佳锦', 'east'),
    ('刘晓阳', 'east'),
    ('张南', 'east'),
    ('何立军', 'east'),
    ('王乾峰', 'east'),
    ('陈海峰', 'east'),
    ('方东宁', 'east'),
    ('徐玉军', 'east'),
    ('李昱霖', 'east'),
    ('岑天龙', 'east'),
    ('苟向红', 'east'),
    ('田力', 'east'),
    ('余含青', 'east'),
    ('李宏博', 'east'),
    ('张昆', 'east'),
    ('徐佳棋', 'east'),
    ('杨涛', 'east')
),
updated_staff AS (
  UPDATE dim_staff AS staff
     SET channel_key = roster.channel_key
    FROM roster
   WHERE staff.staff_name = roster.alias_name
  RETURNING staff.staff_id
)
INSERT INTO dim_sales_alias (alias_name, staff_id, channel_key, note, is_enabled)
SELECT alias_name, NULL, channel_key, '销售花名册 2026-07-28', 1
FROM roster
ON CONFLICT (alias_name) DO UPDATE SET
  staff_id = NULL,
  channel_key = EXCLUDED.channel_key,
  note = EXCLUDED.note,
  is_enabled = 1;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260728_sales_roster_channels',
  '销售花名册精确姓名渠道映射；未确认代称不再暂归代理'
)
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description;
