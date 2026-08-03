<!-- Update time: 2026-08-03 CST | Update content: Recorded the measured amount/close-date coverage and the online-only lead coverage boundary from the live API check. -->
<!-- Update time: 2026-08-03 CST | Update content: Initial CRM leads and opportunities sales-pipeline dashboard, field mappings, metric definitions, filters, and data-quality boundaries. -->

# CRM 销售管道看板

## 页面与接口

- 页面入口：经营看板 → 销售管道（页面键 `crm-pipeline`）。
- 本地接口：`GET /api/crm-pipeline`，必须登录且账号的可见页面包含 `crm-pipeline`。
- 数据源：纷享销客 CRM 原始镜像 `crm_object_record`。线索取 `LeadsObj`，商机取 `NewOpportunityObj`，客户名称用 `AccountObj` 关联解析。
- 只读取 `source_absent_at IS NULL` 的当前上游记录；默认 KPI 与图表仅统计 `life_status = normal`。明细默认显示正常记录，可切换查看全部或作废记录。

## 指标定义

| 指标 | 口径 |
| --- | --- |
| 在跟线索 | 正常线索中 `biz_status` 为未分配、待处理或跟进中 |
| 待处理线索 | 在跟线索中 `biz_status` 为未分配或待处理 |
| 进行中商机 | 正常商机中 `sales_status = 1` |
| 已赢单商机 | 正常商机中 `sales_status = 2` |
| 已知管道金额 | 进行中商机里已填写 `amount` 的金额之和；缺失金额保留为未知，不按 0 元计算 |

金额卡同时展示 `已填写金额商机数 / 进行中商机数`。这个完整度是金额是否可用于经营判断的必要提示，不允许隐藏。

## 图表与字段映射

- 商机阶段：`sales_stage`，按有效建联、确认需求、方案报价、客户试用、合同签约、赢单、输单、无效排序，展示正常记录数量。
- 线索来源：`source`，使用对象描述的选项集还原中文，展示正常线索的前 8 个来源。
- 负责人工作量：负责人取 `owner__r.name`；工作量为在跟线索与进行中商机的并列堆叠，展示总量前 8 位。
- 部门取 `data_own_department__r.deptName`；商机客户用 `account_id` 关联当前 `AccountObj.record_id`。
- 明细不返回手机号、邮箱或 CRM 凭据，只返回驾驶舱所需的名称、状态、阶段、来源、金额、赢率与时间字段。

## 数据质量边界

2026-08-03 的现有快照中，线索创建时间从 2026-07-13 开始，商机从 2026-07-07 开始。这个日期是当前记录的最早创建时间，不代表 CRM 系统的永久历史起点；页面每次按实时快照重新显示覆盖范围。

线索和商机虽然都存在，但没有已验证的逐条转换关联可证明某条线索生成了某条商机。因此看板不计算“线索 → 商机转化率”，也不把两个对象数量直接相除。等 CRM 的转换关联字段被验证完整后，才能增加队列转化指标。

当前快照中阶段、负责人、部门、赢率和线索来源可用于结构与工作量分析。2026-08-03 直连 API 实测：商机 55 条里只有 15 条填了 `amount`，而 `close_date` 与 `expected_close_date` **全部为空**，因此看板不做加权预测、预计成交时间线或按预计成交日的阶段停留分析。看板以数量、阶段和责任人为主，金额只作为带完整度说明的辅助指标。

另需注意线索的覆盖边界：131 条线索中 122 条归属线上销售部，线下团队基本不在 CRM 里录线索。线索来源分布反映的是线上获客结构，不能当作全公司获客结构解读。
