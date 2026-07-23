<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# ProductObj

字段 50 个，其中自定义字段 2 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `barcode` | 条形码 | text |  |  |
| `category` | 分类 | select_one |  | 产品 |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `description` | 图文描述 | html_rich_text |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_giveaway` | 是否赠品 | select_one |  | 否 \| 是 |
| `is_package` | 产品组合 | true_or_false |  | 是 \| 否 |
| `is_saleable` | 可独立销售 | true_or_false |  | 是 \| 否 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `maintenance_period` | 保养周期（天） | number |  |  |
| `mnemonic_code` | 助记码 | text |  |  |
| `model` | 型号 | text |  |  |
| `name` | 产品版本 | text |  |  |
| `off_shelves_time` | 下架时间 | date_time |  |  |
| `on_shelves_time` | 上架时间 | date_time |  |  |
| `order_by` | order_by | number |  |  |
| `order_field` | 排序 | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `picture_path` | 产品图片 | image |  |  |
| `price` | 产品价格 | currency |  |  |
| `product_category_id` | 产品分类 | object_reference |  |  |
| `product_code` | 产品编码 | text |  |  |
| `product_line` | 产品线 | select_one |  | 产品线1 \| 产品线2 \| 产品线3 |
| `product_spec` | 规格属性 | text |  |  |
| `product_status` | 上下架 | select_one |  | 已上架 \| 已下架 |
| `product_video` | 视频 | file_attachment |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remark` | 备注 | long_text |  |  |
| `replacement_period` | 更换周期（天） | number |  |  |
| `safety_stock` | 安全库存 | number |  |  |
| `technical_parameter` | 技术参数 | long_text |  |  |
| `unit` | 单位 | select_one |  | 个 \| 块 \| 只 \| 把 \| 枚 \| 条 \| 瓶 \| 盒 \| 套 \| 箱 \| 米 \| 千克 \| 吨 |
| `version` | version | number |  |  |
| `computing_power__c` | AI积分(万) | number | 是 |  |
| `computing_power_floor_pric__c` | 预计接待人次（万） | currency | 是 |  |
