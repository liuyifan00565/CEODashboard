<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# PaymentObj

字段 55 个，其中自定义字段 16 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `amount` | 回款金额 | currency |  |  |
| `approved_employee_id` | 已审批人 | employee |  |  |
| `approve_employee_id` | 当前审批人 | employee |  |  |
| `attachment` | 附件 | file_attachment |  |  |
| `available_amount` | 可用金额 | formula |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `finance_confirm_time` | 财务确认时间 | date_time |  |  |
| `finance_employee_id` | 财务确认人 | employee |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 状态 | select_one |  | 未生效 \| 审核中 \| 已回款 \| 变更中 \| 已作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 回款编号 | auto_number |  |  |
| `notification_time` | 提醒日期 | date |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 订单编号 | long_text |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `payment_amount` | 已用金额 | count |  |  |
| `payment_term` | 回款方式 | select_one |  | 支票 \| 现金 \| 电汇 \| 银行转账 \| 支付宝转账 \| 银行收款码支付 \| 支付宝收款码支付 \| 预存款 \| 返利 \| 预存款+返利 |
| `payment_time` | 回款日期 | date |  |  |
| `purpose` | 回款用途 | select_one |  | 销售收款 \| 预存款 \| 定金 \| 收欠款 |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `submit_time` | 回款提交时间 | date_time |  |  |
| `version` | version | number |  |  |
| `alipay_account__c` | 支付宝账号 | select_one | 是 | （已脱敏，共 3 项） |
| `collection_account_number__c` | 收款账号 | select_one | 是 | （已脱敏，共 6 项） |
| `collection_bank__c` | 收款银行 | select_one | 是 | （已脱敏，共 6 项） |
| `collection_plan__c` | 回款计划 | object_reference | 是 |  |
| `collection_subject__c` | 收款主体 | select_one | 是 | （已脱敏，共 7 项） |
| `contract_number__c` | 合同编号 | object_reference | 是 |  |
| `contract_subject__c` | 签约主体 | quote | 是 |  |
| `delivery_leader__c` | 交付组长 | employee | 是 |  |
| `enterprise_alipay_account__c` | 企业支付宝账户名 | select_one | 是 | （已脱敏，共 3 项） |
| `implementation_delivery_or__c` | 实施交付单 | object_reference | 是 |  |
| `material_certificate__c` | 材料证明 | file_attachment | 是 |  |
| `payer_name__c` | 付款方名称 | text | 是 |  |
| `payment_account__c` | 付款账号 | text | 是 |  |
| `payment_bank__c` | 付款银行 | text | 是 |  |
| `payment_method__c` | 付款方式 | quote | 是 |  |
| `refund_amount__c` | 退款金额 | count | 是 |  |
