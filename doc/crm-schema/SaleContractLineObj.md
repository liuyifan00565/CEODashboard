<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# SaleContractLineObj

字段 36 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `discount` | 折扣 | percentile |  |  |
| `executed_order_subtotal` | 已执行订单产品小计 | count |  |  |
| `executed_quantity` | 已执行订单产品数量 | count |  |  |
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
| `name` | 销售合同明细编号 | auto_number |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `product_id` | 产品名称 | object_reference |  |  |
| `product_price` | 价格 | currency |  |  |
| `quantity` | 数量 | number |  |  |
| `quote_line_id` | 报价单明细 | object_reference |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `sale_contract_id` | 销售合同 | master_detail |  |  |
| `sales_price` | 销售单价 | currency |  |  |
| `subtotal` | 小计 | currency |  |  |
| `unexecuted_order_subtotal` | 未执行订单产品小计 | formula |  |  |
| `unexecuted_quantity` | 未执行订单产品数量 | formula |  |  |
| `unit` | 单位 | quote |  |  |
| `version` | version | number |  |  |
