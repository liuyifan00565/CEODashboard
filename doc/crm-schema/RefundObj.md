<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# RefundObj

字段 48 个，其中自定义字段 13 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `attach` | 附件 | file_attachment |  |  |
| `biz_status` | 状态 | select_one |  | 未退款 \| 已退款 |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `finance_confirm_time` | 财务确认时间 | date_time |  |  |
| `finance_employee_id` | 财务确认人姓名 | employee |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_fixed_flow` | 是否混合审批流 | true_or_false |  | 否 \| 是 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 退款编号 | auto_number |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 销售订单编号 | object_reference |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `refunded_amount` | 退款金额(元) | currency |  |  |
| `refunded_method` | 退款方式 | select_one |  | 支票 \| 现金 \| 邮政汇款 \| 电汇 \| 网上转账 \| 支付宝 \| 微信支付 \| 其他 \| 在线支付 \| 线下支付 |
| `refunded_time` | 退款日期 | date |  |  |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `submit_time` | 提交时间 | date_time |  |  |
| `version` | version | number |  |  |
| `collection_number__c` | 回款编号 | object_reference | 是 |  |
| `contract_amount__c` | 合同金额 | quote | 是 |  |
| `contract_number__c` | 合同编号 | object_reference | 是 |  |
| `customer__c` | 客户收款银行 | text | 是 |  |
| `customer_collection_accoun__c` | 客户收款账号 | text | 是 |  |
| `is_or_not__c` | 是否已开红字发票 | select_one | 是 | （已脱敏，共 3 项） |
| `original_repayment_amount__c` | 原回款金额 | quote | 是 |  |
| `original_repayment_date__c` | 原回款日期 | quote | 是 |  |
| `refund_evidence__c` | 退款凭证 | file_attachment | 是 |  |
| `refund_reason__c` | 退款原因 | text | 是 |  |
| `remaining_ai_points_in_ten__c` | 剩余AI积分（万） | number | 是 |  |
| `signing_subject__c` | 签约主体 | quote | 是 |  |
| `unopened_red_ticket_reason__c` | 未开红票原因 | text | 是 |  |
