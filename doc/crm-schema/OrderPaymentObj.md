<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# OrderPaymentObj

字段 40 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `approve_employee_id` | 当前审批人 | employee |  |  |
| `attachment` | 附件 | file_attachment |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `finance_confirm_time` | 财务确认时间 | quote |  |  |
| `finance_employee_id` | 财务确认人 | quote |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 状态 | select_one |  | 未生效 \| 审核中 \| 已回款 \| 变更中 \| 已作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 回款明细编号 | auto_number |  |  |
| `notification_time` | 提醒日期 | quote |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `object_source_abstract` | 对象来源 | text |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 销售订单编号 | object_reference |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `payment_amount` | 回款金额 | currency |  |  |
| `payment_id` | 回款编号 | master_detail |  |  |
| `payment_plan_id` | 回款计划编号 | object_reference |  |  |
| `payment_term` | 回款方式 | quote |  |  |
| `payment_time` | 回款日期 | quote |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `submit_time` | 审批提交时间 | quote |  |  |
| `used_date` | 使用日期 | date |  |  |
| `version` | version | number |  |  |
