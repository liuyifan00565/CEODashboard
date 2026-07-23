<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# SalesOrderProductObj

字段 41 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `delivered_count` | 已发货数 | number |  |  |
| `discount` | 折扣 | percentile |  |  |
| `dynamic_amount` | 额外调整 | currency |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_giveaway` | 是否赠品 | select_one |  | 否 \| 是 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 订单产品编号 | auto_number |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `order_by` | order_by | number |  |  |
| `order_id` | 订单 | master_detail |  |  |
| `order_product_amount` | 折后金额 | formula |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `product_id` | 产品名称 | object_reference |  |  |
| `product_image` | 产品图片 | quote |  |  |
| `product_price` | 价格 | currency |  |  |
| `promotion_id` | 促销活动 | object_reference |  |  |
| `quantity` | 数量 | number |  |  |
| `quantity_returned` | 已退货数 | number |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `sale_contract_line_id` | 销售合同产品 | object_reference |  |  |
| `sales_price` | 销售单价 | currency |  |  |
| `subtotal` | 小计 | currency |  |  |
| `unit` | 单位 | quote |  |  |
| `version` | version | number |  |  |
