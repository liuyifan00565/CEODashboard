<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# NewOpportunityObj

字段 66 个，其中自定义字段 20 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `amount` | 预计成交金额 | currency |  |  |
| `close_date` | 预计成交日期 | date |  |  |
| `cost_time` | 结单周期 | formula |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `email` | 邮件 | email |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `last_followed_time` | 最后跟进时间 | date_time |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `leads_id` | 源线索 | object_reference |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `lost_reason` | 输单原因 | select_one |  | 客户不想买了 \| 未满足客户需求 \| 被竞争对手抢单 \| 其他 |
| `marketing_event_id` | 主市场活动 | object_reference |  |  |
| `name` | 商机名称 | text |  |  |
| `new_opportunity_path` | 商机层级 | tree_path |  |  |
| `opp_discount` | 整单折扣 | percentile |  |  |
| `opp_lines_sum` | 产品合计 | count |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_resources` | 外部来源 | select_one |  | PRM |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `parent_id` | 上级商机 | object_reference |  |  |
| `partner_id` | 合作伙伴 | object_reference |  |  |
| `price_book_id` | 价目表 | object_reference |  |  |
| `probability` | 赢率 | percentile |  |  |
| `probability_amount` | 预测金额 | formula |  |  |
| `promised_probability` | 员工承诺赢率 | percentile |  |  |
| `record_type` | 业务类型 | record_type |  | 标准销售商机 \| 商务直签商机 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `sales_process_id` | 销售流程 | select_one |  | 标准销售商机 \| 商务直签商机 |
| `sales_stage` | 商机阶段 | select_one |  | 有效建联 \| 确认需求 \| 方案报价 \| 客户试用 \| 合同签约 \| 赢单 \| 输单 \| 无效 |
| `sales_status` | 阶段状态 | select_one |  | 进行中 \| 赢单 \| 输单 \| 无效 |
| `stg_changed_time` | 阶段变更时间 | date_time |  |  |
| `version` | version | number |  |  |
| `business_opportunity_recom__c` | 商机推荐方 | text | 是 |  |
| `closed_deal_product__c` | 成交产品 | object_reference | 是 |  |
| `contact_role__c` | 联系人角色 | select_one | 是 | 关键人 \| 决策人 \| 其他 |
| `cover_platform__c` | 涵盖平台 | select_many | 是 | 京东 \| 淘天 \| 抖音 \| 拼多多 \| 快手 \| 微信小店 \| 小红书 \| 其他 |
| `customer__c` | 客户关系级别 | select_one | 是 | 能电话 \| 能见面 \| 能吃饭 \| 有问必答 \| 有难必当 \| 其他 |
| `customer_requirement__c` | 客户需求 | long_text | 是 |  |
| `field_visit__c` | 现场拜访 | object_reference | 是 |  |
| `is_already_added__c` | 是否已添加联系方式 | select_one | 是 | 是 \| 否 \| 其他 |
| `is_solution_support_applie__c` | 是否已申请解决方案支持 | select_one | 是 | 是 \| 否 \| 其他 |
| `next_step_plan__c` | 下一步计划 | long_text | 是 |  |
| `pain_point__c` | 痛点/业务场景 | long_text | 是 |  |
| `phase_stay_days__c` | 阶段停留天数 | formula | 是 |  |
| `product_version__c` | 意向购买产品版本 | object_reference | 是 |  |
| `required_support__c` | 所需支持 | long_text | 是 |  |
| `sales_record__c` | 线上拜访 | object_reference | 是 |  |
| `sales_sdr__c` | 销售SDR | employee | 是 |  |
| `single_line_text__c` | 已合作竞品 | text | 是 |  |
| `solution_support_staff__c` | 解决方案支持人员 | employee | 是 |  |
| `transaction_amount__c` | 成交金额 | currency | 是 |  |
| `trial__c` | 试用申请 | object_reference | 是 |  |
