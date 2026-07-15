<!-- Update time: 2026-07-15 17:24 CST | Update content: Archived during repository documentation consolidation; behavior and historical decisions are unchanged. -->

# 隐藏组织维护与渠道维护入口设计

更新时间: 2026-07-13 15:56:58 CST
更新内容: 确认仅隐藏数据维护侧边栏中的组织维护与渠道维护入口，保留页面、接口和数据结构以便后续恢复。

## 目标

数据维护侧边栏只显示“目标维护”和“成本维护”，不再显示“组织维护”和“渠道维护”。

## 方案比较

1. 只从维护菜单配置中移除两个入口：改动最小、可快速恢复，并保留现有页面能力。
2. 同时禁用两个页面及直接访问：限制更彻底，但会扩大改动范围并增加恢复成本。
3. 增加运行时可见性开关：更灵活，但当前没有动态切换需求，属于不必要复杂度。

采用方案 1。

## 设计范围

- `MAINTENANCE_MENU` 仅保留 `target-maintenance` 和 `cost-maintenance`。
- `org-maintenance`、`channel-maintenance` 的页面元数据、数据模型、导入导出和保存逻辑全部保留。
- 不修改维护页面的布局、样式、接口或数据库逻辑。
- 不触碰工作区中已有的 `cockpit/server/dashboardData.js` 和 `cockpit/server/dashboardData.test.js` 修改。

## 验证标准

- 回归测试确认侧边栏名称、键和图标只有目标维护与成本维护。
- 回归测试继续确认组织维护与渠道维护的页面元数据仍然可用。
- 运行维护菜单专项测试、代码检查和生产构建。
- 在本地页面中确认数据维护侧栏只显示两个入口，并且目标维护、成本维护仍可正常打开。

## 恢复方式

未来需要恢复时，只需把组织维护与渠道维护的菜单项重新加入 `MAINTENANCE_MENU`，无需重建页面或接口。
