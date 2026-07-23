<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# ProjectObj

字段 51 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `actual_end_date` | 实际结束日期 | date |  |  |
| `actual_start_date` | 实际开始日期 | date |  |  |
| `actual_work_cost` | 实际工时成本 | count |  |  |
| `actual_working_hours` | 实际工时 | count |  |  |
| `actual_working_hours_percentage` | 工时消耗 | percentile |  |  |
| `biz_status` | 项目状态 | select_one |  | 未开始 \| 进行中 \| 已完成 \| 已暂停 \| 已取消 |
| `budget_amount` | 预算金额 | currency |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `is_delay` | 是否超期 | true_or_false |  | 否 \| 是 |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_template` | 是否作为项目模板 | true_or_false |  | 否 \| 是 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 项目名称 | text |  |  |
| `new_opportunity_id` | 商机 | object_reference |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `parent_project_id` | 父项目 | object_reference |  |  |
| `percentage_complete` | 项目完成度 | percentile |  |  |
| `planed_work_cost` | 计划工时成本 | count |  |  |
| `planed_working_hours` | 计划工时 | number |  |  |
| `plan_end_date` | 计划结束日期 | date |  |  |
| `plan_start_date` | 计划开始日期 | date |  |  |
| `project_actual_cost` | 预算执行金额 | currency |  |  |
| `project_application_id` | 项目立项申请 | object_reference |  |  |
| `project_describe` | 项目描述 | long_text |  |  |
| `project_no` | 项目编号 | auto_number |  |  |
| `project_path` | 项目层级 | tree_path |  |  |
| `project_template_id` | 项目模板 | object_reference |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remain_budget_amount` | 剩余预算金额 | currency |  |  |
| `remain_working_hours` | 剩余工时 | formula |  |  |
| `stage_count` | stage_count | number |  |  |
| `task_count` | task_count | number |  |  |
| `version` | version | number |  |  |
