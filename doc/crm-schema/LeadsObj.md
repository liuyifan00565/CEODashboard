<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# LeadsObj

字段 96 个，其中自定义字段 8 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_id` | 原转换客户名称 | object_reference |  |  |
| `address` | 地址 | text |  |  |
| `assigned_time` | 领取/分配时间 | date_time |  |  |
| `assigner_id` | 分配管理员 | employee |  |  |
| `back_reason` | 销售人员退回原因 | select_one |  | 联系不上客户 \| 客户暂无需求 \| 未满足客户需求 \| 其他 |
| `biz_reg_name` | 工商注册 | true_or_false |  | 否 \| 是 |
| `biz_status` | 状态 | select_one |  | 未分配 \| 待处理 \| 已转换 \| 跟进中 \| 无效 |
| `changed_to_mql_period` | 转MQL周期 | formula |  |  |
| `changed_to_mql_time` | 转MQL时间 | date_time |  |  |
| `close_reason` | 线索无效原因 | select_one |  | 联系不上客户 \| 线索重复 \| 不符合客户要求 \| 其他 |
| `collected_to` | 归集到的线索 | object_reference |  |  |
| `company` | 公司名称 | text |  |  |
| `completed_result` | 处理结果 | long_text |  |  |
| `contact_id` | 原转换联系人名称 | object_reference |  |  |
| `conversion_probability` | 转换概率 | percentile |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `department` | 部门 | text |  |  |
| `email` | 邮件 | email |  |  |
| `enterprise_wechat_user_id` | 企业微信UserId | text |  |  |
| `expire_time` | 预计收回时间 | date_time |  |  |
| `extend_days` | 申请延期天数 | number |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `extend_reason` | 延期原因 | long_text |  |  |
| `_id` | _id | text |  |  |
| `industry_ext` | 工商扩展 | text |  |  |
| `industry_level1` | 1级行业 | select_one |  | 农、林、牧、渔业 \| 采矿业 \| 制造业 \| 电力、热力、燃气及水生产和供应业 \| 建筑业 \| 批发和零售业 \| 交通运输、仓储和邮政业 \| 住宿和餐饮业 \| 信息传输、软件和信息技术服务业 \| 金融业 \| 房地产业 \| 租赁和商务服务业 \| 科学研究和技术服务业 \| 水利、环境和公共设施管理业 \| 居民服务、修理和其他服务业 \| 教育 \| 卫生和社会工作 \| 文化、体育和娱乐业 \| 公共管理、社会保障和社会组织 \| 国际组织 |
| `industry_level2` | 2级行业 | select_one |  | 农业 \| 林业 \| 畜牧业 \| 渔业 \| 农、林、牧、渔专业及辅助性活动 \| 煤炭开采和洗选业 \| 石油和天然气开采业 \| 黑色金属矿采选业 \| 有色金属矿采选业 \| 非金属矿采选业 \| 开采专业及辅助性活动 \| 其他采矿业 \| 农副食品加工业 \| 食品制造业 \| 酒、饮料和精制茶制造业 \| 烟草制品业 \| 纺织业 \| 纺织服装、服饰业 \| 皮革、毛皮、羽毛及其制品和制鞋业 \| 木材加工和木、竹、藤、棕、草制品业 \| 家具制造业 \| 造纸和纸制品业 \| 印刷和记录媒介复制业 \| 文教、工美、体育和娱乐用品制造业 \| 石油、煤炭及其他燃料加工业 \| 化学原料和化学制品制造业 \| 医药制造业 \| 化学纤维制造业 \| 橡胶和塑料制品业 \| 非金属矿物制品业 \| 黑色金属冶炼和压延加工业 \| 有色金属冶炼和压延加工业 \| 金属制品业 \| 通用设备制造业 \| 专用设备制造业 \| 汽车制造业 \| 铁路、船舶、航空航天和其他运输设备制造业 \| 电气机械和器材制造业 \| 计算机、通信和其他电子设备制造业 \| 仪器仪表制造业 \| 其他制造业 \| 废弃资源综合利用业 \| 金属制品、机械和设备修理业 \| 电力、热力生产和供应业 \| 燃气生产和供应业 \| 水的生产和供应业 \| 房屋建筑业 \| 土木工程建筑业 \| 建筑安装业 \| 建筑装饰、装修和其他建筑业 \| 批发业 \| 零售业 \| 铁路运输业 \| 道路运输业 \| 水上运输业 \| 航空运输业 \| 管道运输业 \| 多式联运和运输代理业 \| 装卸搬运和仓储业 \| 邮政业 \| 住宿业 \| 餐饮业 \| 电信、广播电视和卫星传输服务 \| 互联网和相关服务 \| 软件和信息技术服务业 \| 货币金融服务 \| 资本市场服务 \| 保险业 \| 其他金融业 \| 房地产业 \| 租赁业 \| 商务服务业 \| 研究和试验发展 \| 专业技术服务业 \| 科技推广和应用服务业 \| 水利管理业 \| 生态保护和环境治理业 \| 公共设施管理业 \| 土地管理业 \| 居民服务业 \| 机动车、电子产品和日用产品修理业 \| 其他服务业 \| 教育 \| 卫生 \| 社会工作 \| 新闻和出版业 \| 广播、电视、电影和录音制作业 \| 文化艺术业 \| 体育 \| 娱乐业 \| 中国共产党机关 \| 国家机构 \| 人民政协、民主党派 \| 社会保障 \| 群众团体、社会团体和其他成员组织 \| 基层群众自治组织 \| 国际组织 |
| `is_collected` | 是否归集 | true_or_false |  | 未归集 \| 已归集 |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_duplicated` | 是否存在重复数据 | true_or_false |  | 未重复 \| 已重复 |
| `is_overtime` | 是否超时 | true_or_false |  | 未超时 \| 已超时 |
| `is_relevance_wechat` | 是否关联企微 | true_or_false |  | 否 \| 是 |
| `is_remind_recycling` | 是否待回收提醒 | true_or_false |  | 否 \| 是 |
| `job_title` | 职务 | text |  |  |
| `last_follower` | 最后跟进人 | employee |  |  |
| `last_follow_time` | 最后跟进时间 | date_time |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `leads_pool_id` | 线索池 | select_one |  |  |
| `leads_stage` | 线索阶段 | select_one |  | 潜在线索(Lead) \| 市场认可线索(MQL) \| 销售认可线索(SQL) \| 转商机 \| 其他 |
| `leads_stage_changed_time` | 线索阶段变更时间 | date_time |  |  |
| `leads_status` | 状态（原） | select_one |  | 未分配 \| 待处理 \| 已转换 \| 跟进中 \| 无效 \| 已作废 \| 未生效 \| 审核中 \| 变更中 |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `marketing_event_id` | 市场活动名称 | object_reference |  |  |
| `mobile` | 手机 | phone_number |  |  |
| `name` | 线索联系人 | text |  |  |
| `new_opportunity_id` | 原转换商机2.0名称 | object_reference |  |  |
| `next_followed_remark` | 下次跟进要点 | long_text |  |  |
| `next_followed_time` | 下次跟进时间 | date_time |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_change_time` | 负责人变更时间 | date_time |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `phone_number_attribution` | 手机归属地 | group |  |  |
| `phone_number_attribution_address` | 手机归属详细地址 | text |  |  |
| `phone_number_attribution_city` | 手机归属市 | city |  |  |
| `phone_number_attribution_country` | 手机归属国家 | country |  |  |
| `phone_number_attribution_district` | 手机归属区 | district |  |  |
| `phone_number_attribution_location` | 手机归属定位 | location |  |  |
| `phone_number_attribution_province` | 手机归属省 | province |  |  |
| `picture_path` | 名片 | image |  |  |
| `promotion_channel` | 推广渠道 | select_one |  | 广告 \| 官网 \| 微信 \| 短信 \| 邮件 \| 其他 |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `refresh_duplicated_version` | 重复数据刷库版本号 | number |  |  |
| `relevance_wechat_date` | 关联企微日期 | date_time |  |  |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remaining_time` | 剩余保有时间 | number |  |  |
| `remark` | 销售线索详情 | long_text |  |  |
| `remind_days` | 回收提前提醒天数 | number |  |  |
| `resale_count` | 线索数量 | number |  |  |
| `returned_time` | 退回/收回时间 | date_time |  |  |
| `source` | 线索来源 | select_one |  | 京麦 \| 抖音 \| 获客 \| 公众号 \| 小旺神 \| 小红书 \| 视频号 \| 付费社群 \| 代理渠道 \| 微信社群 \| 福客官网 \| 腾讯渠道 \| 老客户推荐 \| 销售自拓 \| 代理商推荐 \| 朋克推荐 \| 其他 |
| `tel` | 手机号 | phone_number |  |  |
| `transform_period` | 转换周期 | formula |  |  |
| `transform_time` | 转换时间 | date_time |  |  |
| `url` | 网址 | text |  |  |
| `version` | version | number |  |  |
| `wechat_id` | 微信号 | text |  |  |
| `wechat_nickname` | 企微昵称 | text |  |  |
| `budget__c` | 预算 | currency | 是 |  |
| `category__c` | 类目 | select_one | 是 | 服饰鞋包 \| 3C数码 \| 美妆个护 \| 食品饮料 \| 母婴亲子 \| 家居家装 \| 家清日用 \| 数码家电 \| 运动户外 \| 宠物用品 \| 珠宝配饰 \| 汽车用品 \| 医疗健康 \| 图书教育 \| 本地生活/虚拟服务 \| 农资绿植 \| 其他 |
| `cover_platform__c` | 涵盖平台 | select_many | 是 | 京东 \| 淘天 \| 抖音 \| 拼多多 \| 快手 \| 微信小店 \| 小红书 \| 其他 |
| `customer_service_staff_cou__c` | 客服人数 | number | 是 |  |
| `daily__c` | 日咨询量 | number | 是 |  |
| `is_kp__c` | 是否KP | select_one | 是 | 是 \| 否 \| 待确认 \| 其他 |
| `market_staff__c` | 销售SDR | employee | 是 |  |
| `position__c` | 职位 | text | 是 |  |
