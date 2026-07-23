<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# DepartmentObj

字段 32 个，其中自定义字段 1 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `assistant_id` | 助理 | employee |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `dept_children` | 部门子部门序列 | department |  |  |
| `dept_code` | 部门编码 | text |  |  |
| `dept_id` | 部门ID | text |  |  |
| `dept_parent_path` | 部门ID层级路径 | tree_path |  |  |
| `extend_obj_data_id` | 扩展字段在mt_data中的记录ID | text |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `manager_id` | 部门负责人 | employee |  |  |
| `name` | 部门名称 | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `parent_id` | 上级部门 | department |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `status` | 部门状态 | select_one |  | 启用 \| 停用 \| 删除 |
| `version` | version | number |  |  |
| `is_department_limit__c` | 是否限制部门 | select_one | 是 | 是 \| 否 \| 其他 |
