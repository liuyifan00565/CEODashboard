<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# InvoiceApplicationObj

字段 59 个，其中自定义字段 12 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_bank` | 开户行 | text |  |  |
| `account_bank_no` | 开户账号 | text |  |  |
| `account_id` | 客户名称 | object_reference |  |  |
| `attach` | 发票附件 | file_attachment |  |  |
| `biz_status` | 状态 | select_one |  | 未开票 \| 已开票 |
| `contact_add` | 寄送地址 | text |  |  |
| `contact_tel` | 联系方式 | phone_number |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `finance_confirm_time` | 财务确认时间 | date_time |  |  |
| `finance_employee_id` | 财务确认人姓名 | employee |  |  |
| `_id` | _id | text |  |  |
| `invoice_add` | 开票地址 | text |  |  |
| `invoice_applied_amount` | 开票金额（元）-禁用 | count |  |  |
| `invoice_date` | 开票日期 | date |  |  |
| `invoice_no` | 发票号码 | text |  |  |
| `invoice_tel` | 电话 | phone_number |  |  |
| `invoice_title` | 开票抬头 | text |  |  |
| `invoice_type` | 开票类型 | select_one |  | （已脱敏，共 2 项） |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_fixed_flow` | 是否混合审批流 | true_or_false |  | 否 \| 是 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 开票申请编号 | auto_number |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 销售订单编号 | object_reference |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `recipient` | 联系人 | text |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `submit_time` | 提交时间 | date_time |  |  |
| `tax_amount_sum` | 税金 | count |  |  |
| `tax_id` | 纳税识别号 | text |  |  |
| `title_type` | 抬头类型 | select_one |  | 个人 \| 单位 |
| `version` | version | number |  |  |
| `approval_pass_date__c` | 审批通过日期 | date | 是 |  |
| `contract_amount__c` | 合同金额 | quote | 是 |  |
| `contract_number__c` | 合同编号 | object_reference | 是 |  |
| `field_F1lbc__c` | 财务审批人 | employee | 是 |  |
| `invoice_amount__c` | 开票金额 | currency | 是 |  |
| `invoice_content__c` | 开票内容 | text | 是 |  |
| `invoice_receiving_email__c` | 发票接收邮箱 | email | 是 |  |
| `red_charge_amount__c` | 红冲金额 | count | 是 |  |
| `register_addressphone__c` | 注册地址/电话 | text | 是 |  |
| `signing_subject__c` | 签约主体 | quote | 是 |  |
| `taxpayer_identification_nu__c` | 纳税人识别号 | quote | 是 |  |
| `tax_rate__c` | 税率 | percentile | 是 |  |
