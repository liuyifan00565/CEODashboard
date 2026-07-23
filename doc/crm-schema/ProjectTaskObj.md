<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# ProjectTaskObj

字段 50 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `actual_end_date` | 实际结束日期 | date |  |  |
| `actual_start_date` | 实际开始日期 | date |  |  |
| `actual_work_cost` | 实际工时成本 | currency |  |  |
| `actual_working_hours` | 实际工时 | count |  |  |
| `biz_status` | 任务状态 | select_one |  | 未开始 \| 进行中 \| 已完成 \| 已暂停 \| 已取消 |
| `budget_overdue_cost` | 预估超期成本 | currency |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_from_template` | 是否通过模板创建 | true_or_false |  | 否 \| 是 |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `index` | 序号 | number |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_milestone` | 里程碑任务 | true_or_false |  | 是 \| 否 |
| `is_overdue` | 是否超期 | select_one |  | 是 \| 否 |
| `is_payment_task` | 是否回款节点 | true_or_false |  | 是 \| 否 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 任务名称 | text |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `overdue_days` | 超期天数 | number |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `parent_task_id` | 父任务 | object_reference |  |  |
| `payment_plan_id` | 关联回款计划 | object_reference |  |  |
| `percentage_complete` | 任务完成度 | percentile |  |  |
| `planed_work_cost` | 计划工时成本 | currency |  |  |
| `plan_end_date` | 计划结束日期 | date |  |  |
| `plan_start_date` | 计划开始日期 | date |  |  |
| `priority` | 优先级 | select_one |  | 高 \| 中 \| 低 |
| `project_id` | 所属项目名称 | object_reference |  |  |
| `project_role_id` | 资源角色 | object_reference |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `stage_id` | 所属阶段名称 | object_reference |  |  |
| `task_describe` | 任务描述 | long_text |  |  |
| `task_no` | 任务编号 | auto_number |  |  |
| `task_path` | 任务层级 | tree_path |  |  |
| `version` | version | number |  |  |
| `working_hours_sum` | 计划工作总时长（小时） | number |  |  |
