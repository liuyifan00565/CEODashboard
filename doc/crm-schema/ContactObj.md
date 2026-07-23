<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# ContactObj

字段 73 个，其中自定义字段 2 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 客户名称 | object_reference |  |  |
| `add` | 地址 | text |  |  |
| `card` | 名片 | image |  |  |
| `company` | 公司名称 | text |  |  |
| `contact_competitor_strength` | 联系人与竞争对手关系强度 | select_one |  | 反对 \| 中立 \| 支持 \| 绝对支持 |
| `contact_our_strength` | 联系人与我方关系强度 | select_one |  | 反对 \| 中立 \| 支持 \| 绝对支持 |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `date_of_birth` | 生日 | text |  |  |
| `day_of_birth` | 生日日 | number |  |  |
| `department` | 部门 | text |  |  |
| `email` | 邮箱 | email |  |  |
| `enterprise_wechat_user_id` | 企业微信UserId | text |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `gender` | 性别 | select_one |  | 男 \| 女 \| 其他 |
| `_id` | _id | text |  |  |
| `influence_level` | 影响力层级 | select_one |  | 决策者 \| 使用者 \| 评估者 \| 批准者 \| 影响者 \| 支持者 |
| `introducer` | 介绍人 | object_reference |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_relevance_wechat` | 是否关联企微 | true_or_false |  | 否 \| 是 |
| `job_title` | 职务 | text |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `leads_id` | 源线索 | object_reference |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `mobile` | 手机 | text |  |  |
| `mobile1` | 手机1 | phone_number |  |  |
| `mobile2` | 手机2 | phone_number |  |  |
| `mobile3` | 手机3 | phone_number |  |  |
| `mobile4` | 手机4 | phone_number |  |  |
| `mobile5` | 手机5 | phone_number |  |  |
| `month_of_birth` | 生日月 | number |  |  |
| `name` | 姓名 | text |  |  |
| `name_order` | name_order | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_changed_time` | 联系人负责人变更时间 | date_time |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `parent_id` | 直属上级 | object_reference |  |  |
| `phone_number_attribution` | 手机1归属地 | group |  |  |
| `phone_number_attribution_address` | 手机1归属详细地址 | text |  |  |
| `phone_number_attribution_city` | 手机1归属市 | city |  |  |
| `phone_number_attribution_country` | 手机1归属国家 | country |  |  |
| `phone_number_attribution_district` | 手机1归属区 | district |  |  |
| `phone_number_attribution_location` | 手机1归属定位 | location |  |  |
| `phone_number_attribution_province` | 手机1归属省 | province |  |  |
| `primary_contact` | 关键决策人 | select_one |  | 否 \| 是 |
| `record_type` | 业务类型 | record_type |  | 联系人 |
| `relevance_wechat_date` | 关联企微日期 | date_time |  |  |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `source` | 来源 | select_one |  | 搜索引擎 \| 客户介绍 \| 会议 \| 广告 \| 电话 \| 网站 \| 企业微信 \| 其他 |
| `tel` | 电话 | text |  |  |
| `tel1` | 电话1 | phone_number |  |  |
| `tel2` | 电话2 | phone_number |  |  |
| `tel3` | 电话3 | phone_number |  |  |
| `tel4` | 电话4 | phone_number |  |  |
| `tel5` | 电话5 | phone_number |  |  |
| `treepath` | 联系人层级 | tree_path |  |  |
| `version` | version | number |  |  |
| `wechat_id` | 微信号 | text |  |  |
| `wechat_nickname` | 企微昵称 | text |  |  |
| `year_of_birth` | 生日年 | number |  |  |
| `contact_way__c` | 联系方式 | phone_number | 是 |  |
| `field_Y88Or__c` | QQ | text | 是 |  |
