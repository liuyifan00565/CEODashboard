<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# CasesObj

字段 36 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户 | object_reference |  |  |
| `cases_status` | 状态 | select_one |  | 开启 \| 解决中 \| 暂停解决 \| 已关闭 |
| `catalog` | 分类 | select_one |  | 故障 \| 咨询 \| 其他 |
| `contact_id` | 联系人 | object_reference |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `description` | 问题描述 | long_text |  |  |
| `due_to_time` | 到期时间 | date_time |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 工单编码 | auto_number |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `priority` | 优先级 | select_one |  | 紧急 \| 高 \| 中 \| 低 |
| `record_type` | 业务类型 | record_type |  | 咨询（示例） |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `resources` | 来源 | select_one |  | 电话 \| 微信 \| Email \| 网页 \| 论坛 \| 其他 |
| `satification_comment` | 用户评语 | long_text |  |  |
| `satification_scores` | 用户打分 | select_one |  | 1 \| 2 \| 3 \| 4 \| 5 |
| `subject` | 主题 | text |  |  |
| `tel` | 电话 | phone_number |  |  |
| `version` | version | number |  |  |
