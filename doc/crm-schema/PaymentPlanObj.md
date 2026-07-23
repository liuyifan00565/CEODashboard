<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# PaymentPlanObj

字段 37 个，其中自定义字段 2 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `actual_payment_amount` | 实际回款金额（元）-禁用 | count |  |  |
| `approve_employee_id` | 当前审批人 | employee |  |  |
| `attachment` | 附件 | file_attachment |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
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
| `name` | 回款计划编号 | auto_number |  |  |
| `order_amount` | 销售订单金额 | quote |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 销售订单编号 | object_reference |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `plan_payment_amount` | 计划回款金额 | currency |  |  |
| `plan_payment_method` | 计划回款方式 | select_one |  | 支票 \| 现金 \| 邮政汇款 \| 电汇 \| 网上转账 \| 支付宝 \| 微信支付 \| 在线支付 \| 线下支付 \| 预存款 \| 返利 \| 预存款+返利 |
| `plan_payment_status` | 状态 | select_one |  | 未完成 \| 已完成 \| 已逾期 |
| `plan_payment_time` | 计划回款日期 | date |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `remind_time` | 提前几日提醒 | number |  |  |
| `version` | version | number |  |  |
| `contract_number__c` | 合同编号 | object_reference | 是 |  |
| `signing_subject__c` | 签约主体 | quote | 是 |  |
