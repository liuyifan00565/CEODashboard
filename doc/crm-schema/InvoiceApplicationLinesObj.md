<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# InvoiceApplicationLinesObj

字段 25 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `invoiced_amount` | 开票小计 | currency |  |  |
| `invoice_date` | 开票明细日期 | date |  |  |
| `invoice_id` | 开票申请 | master_detail |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `name` | 开票明细编号 | auto_number |  |  |
| `no_invoice_amount` | 待开票金额 | quote |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 销售订单编号 | object_reference |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `tax_amount` | 税金 | formula |  |  |
| `tax_rate` | 税率 | percentile |  |  |
| `version` | version | number |  |  |
