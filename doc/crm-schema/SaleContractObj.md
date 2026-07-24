<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# SaleContractObj

字段 90 个，其中自定义字段 61 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 签约客户 | object_reference |  |  |
| `amount` | 合同金额-禁用 | count |  |  |
| `contract_time` | 合同签订日期 | date |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `executed_amount` | 已执行订单金额 | count |  |  |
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
| `name` | 销售合同编号 | auto_number |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `quote_id` | 报价单 | object_reference |  |  |
| `record_type` | 业务类型 | record_type |  | 标准合同 \| 非标合同 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `unexecuted_amount` | 未执行订单金额 | formula |  |  |
| `version` | version | number |  |  |
| `account__c` | 账号 | quote | 是 |  |
| `address__c` | 地址 | quote | 是 |  |
| `ai_integral_total_num_ten__c` | AI积分总数（万） | formula | 是 |  |
| `alipay_account__c` | 支付宝账号 | select_one | 是 | （已脱敏，共 3 项） |
| `alipay_name__c` | 支付宝名称 | select_one | 是 | （已脱敏，共 3 项） |
| `amount__c` | 合同金额（含税） | currency | 是 |  |
| `bank_for_receiving_funds__c` | 收款银行 | select_one | 是 | （已脱敏，共 6 项） |
| `bank_name__c` | 开户行 | quote | 是 |  |
| `business_opportunity_name__c` | 商机名称 | object_reference | 是 |  |
| `collection_plan_number__c` | 回款计划数 | count | 是 |  |
| `company_address__c` | 公司地址 | select_one | 是 | （已脱敏，共 6 项） |
| `contact_address__c` | 联系地址 | quote | 是 |  |
| `contact_email__c` | 联系人邮箱 | quote | 是 |  |
| `contact_person__c` | 联系人 | object_reference | 是 |  |
| `contract_amount_uppercase__c` | 合同金额大写 | formula | 是 |  |
| `contract_approval_date__c` | 合同审批日期 | date | 是 |  |
| `contract_archiving_date__c` | 合同归档日期 | date | 是 |  |
| `contract_archiving_respons__c` | 合同归档负责人 | employee | 是 |  |
| `contract_duration1__c` | 合同年限 | formula | 是 |  |
| `contract_duration__c` | 合同时长（月） | formula | 是 |  |
| `contract_end_date__c` | 合同结束日期 | date | 是 |  |
| `contract_is_expired__c` | 合同是否到期 | select_one | 是 | 是 \| 否 \| 其他 |
| `contract_name__c` | 合同名称 | text | 是 |  |
| `contract_start_date__c` | 合同开始日期 | date | 是 |  |
| `contract_status__c` | 合同状态 | select_one | 是 | 未签约 \| 已签约 \| 合同终止 \| 其他 |
| `contract_type__c` | 合同类型 | select_one | 是 | 新签 \| 续费 \| 增购 \| 其他 |
| `customer_name__c` | 客户名称 | object_reference | 是 |  |
| `customer_source__c` | 客户来源 | quote | 是 |  |
| `date__c` | 预计回款日期 | date | 是 |  |
| `delivery_staff__c` | 原交付人员 | employee | 是 |  |
| `double_sign_contract__c` | 双签合同 | file_attachment | 是 |  |
| `end_date__c` | 结束日期 | formula | 是 |  |
| `excluding_tax_amount__c` | 合同不含税金额 | formula | 是 |  |
| `field_1vxdk__c` | 合同附件 | file_attachment | 是 |  |
| `find_association__c` | 开票信息 | object_reference | 是 |  |
| `gift_duration_month__c` | 赠送时长（月） | quote | 是 |  |
| `invoiced_amount__c` | 已开票金额 | count | 是 |  |
| `is_sign_30d_unhappy_refund__c` | 是否签订30天不满意退款 | select_one | 是 | 是 \| 否 \| 其他 |
| `is_there_a_solution_suppor__c` | 是否有解决方案支持 | quote | 是 |  |
| `non_standard__c` | 非标条款说明 | long_text | 是 |  |
| `original_contract_number__c` | 原合同编号 | object_reference | 是 |  |
| `payment_method__c` | 付款方式 | select_one | 是 | 一次性付款 \| 分批付款 \| 其他 |
| `plan_repayment_amount__c` | 计划回款金额 | count | 是 |  |
| `product_options__c` | 产品选项 | formula | 是 |  |
| `product_price_uppercase__c` | 产品价格（大写） | formula | 是 |  |
| `product_version__c` | 产品版本 | object_reference | 是 |  |
| `receive_account__c` | 收款账号 | select_one | 是 | （已脱敏，共 6 项） |
| `received_amount__c` | 已回款金额 | count | 是 |  |
| `red_charge_amount__c` | 红票金额 | count | 是 |  |
| `refund_amount__c` | 退款金额 | count | 是 |  |
| `signing_duration__c` | 签约时长（月） | formula | 是 |  |
| `signing_subject__c` | 签约主体 | select_one | 是 | （已脱敏，共 7 项） |
| `software_set_count__c` | 软件套数 | number | 是 |  |
| `start_date__c` | 开始日期 | formula | 是 |  |
| `store_plugin_refund__c` | 店铺插件返款 | currency | 是 |  |
| `tax_number__c` | 税号 | select_one | 是 | （已脱敏，共 6 项） |
| `tax_rate__c` | 税率 | percentile | 是 |  |
| `telephone__c` | 电话 | quote | 是 |  |
| `trial_application__c` | 试用申请 | object_reference | 是 |  |
| `unbilled_amount__c` | 未开票金额 | formula | 是 |  |
| `uncollected_amount__c` | 未回款金额 | formula | 是 |  |
