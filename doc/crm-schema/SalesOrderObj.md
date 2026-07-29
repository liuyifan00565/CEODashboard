<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# SalesOrderObj

字段 65 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `bill_money_to_confirm` | 待确认的开票金额 | currency |  |  |
| `commision_info` | 提成信息 | text |  |  |
| `confirmed_delivery_date` | 发货时间 | date_time |  |  |
| `confirmed_receive_date` | 收货时间 | date_time |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `current_level` | 已审批节积分量 | number |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `delivered_amount_sum` | 已发货金额 | currency |  |  |
| `delivery_comment` | 发货备注 | text |  |  |
| `delivery_date` | 交货日期 | date |  |  |
| `discount` | 整单折扣 | percentile |  |  |
| `dynamic_amount` | 额外调整 | currency |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `invoice_amount` | 已开票金额(元) | count |  |  |
| `invoice_status` | 开票完成状态 | select_one |  | （已脱敏，共 3 项） |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_user_define_work_flow` | 是否是自定义的工作流 | true_or_false |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `logistics_status` | 发货状态 | select_one |  | 待发货 \| 部分发货 \| 已发货 \| 部分收货 \| 已收货 |
| `name` | 销售订单编号 | auto_number |  |  |
| `new_opportunity_id` | 商机 | object_reference |  |  |
| `no_invoice_amount` | 待开票金额 | formula |  |  |
| `order_amount` | 销售订单金额 | currency |  |  |
| `order_by` | order_by | number |  |  |
| `order_time` | 下单日期 | date |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `payment_amount` | 已回款金额 | count |  |  |
| `payment_money_to_confirm` | 待确认的回款金额 | currency |  |  |
| `plan_payment_amount` | 已计划回款金额 | count |  |  |
| `price_book_id` | 价目表 | object_reference |  |  |
| `product_amount` | 产品合计 | count |  |  |
| `promotion_id` | 促销活动 | object_reference |  |  |
| `quote_id` | 报价单 | object_reference |  |  |
| `receipt_type` | 收款类型 | select_one |  | （已脱敏，共 3 项） |
| `receivable_amount` | 待回款金额 | formula |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `refund_amount` | 已退款金额 | count |  |  |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `resource` | 来源 | select_one |  | CRM \| 订货通 \| 快消订货 |
| `returned_goods_amount` | 退货单金额 | count |  |  |
| `sale_contract_id` | 销售合同 | object_reference |  |  |
| `settle_type` | 结算方式 | select_one |  | 预付 \| 现付 \| 赊销 |
| `shipping_warehouse_id` | 订货仓库 | object_reference |  |  |
| `ship_to_add` | 收货地址 | text |  |  |
| `ship_to_add_control` | 控制收货地址可选数据范围字段 | object_reference |  |  |
| `ship_to_id` | 收货人 | object_reference |  |  |
| `ship_to_tel` | 收货人电话 | phone_number |  |  |
| `signature_attachment` | 电子签章附件 | file_attachment |  |  |
| `submit_time` | 提交时间 | date_time |  |  |
| `version` | version | number |  |  |
| `work_flow_id` | 自由流程 | text |  |  |
