<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# AccountObj

字段 100 个，其中自定义字段 11 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `account_class_category` | 客户分级分类 | select_one |  | （已脱敏，共 8 项） |
| `account_level` | 客户类别 | select_one |  | （已脱敏，共 4 项） |
| `account_no` | 客户编号 | auto_number |  |  |
| `account_path` | 客户层级 | tree_path |  |  |
| `account_source` | 客户来源 | select_one |  | （已脱敏，共 16 项） |
| `account_type` | 客户类型 | select_one |  | （已脱敏，共 2 项） |
| `address` | 详细地址 | text |  |  |
| `area_location` | 地区定位 | group |  |  |
| `back_reason` | 销售人员退回原因 | select_one |  | 联系不上客户 \| 客户暂无需求 \| 未满足客户需求 \| 其他 |
| `biz_reg_name` | 工商注册 | true_or_false |  | 否 \| 是 |
| `biz_status` | 分配状态 | select_one |  | 未分配 \| 已分配 |
| `city` | 市 | city |  |  |
| `claimed_time` | 领取/分配时间 | date_time |  |  |
| `completed_field_quantity` | 完成字段总数 | number |  |  |
| `completion_rate` | 客户资料完善度 | text |  |  |
| `country` | 国家 | country |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `deal_status` | 成交状态 | select_one |  | 未成交 \| 已成交 \| 多次成交 |
| `district` | 区 | district |  |  |
| `email` | 邮件 | email |  |  |
| `enterprise_wechat_user_id` | 企业微信UserId | text |  |  |
| `expire_time` | 预计收回时间 | date_time |  |  |
| `extend_days` | 申请延期天数 | number |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `extend_reason` | 延期原因 | long_text |  |  |
| `fax` | 传真 | phone_number |  |  |
| `filling_checker_id` | 报备审核人 | employee |  |  |
| `high_seas_id` | 所属公海 | object_reference |  |  |
| `high_seas_name` | 所属公海（名称） | quote |  |  |
| `_id` | _id | text |  |  |
| `industry_ext` | 工商扩展 | text |  |  |
| `industry_level1` | 1级行业 | select_one |  | 金融业 \| 房地产/建筑业 \| 交通/运输/物流/仓储 \| 农/林/牧/渔/其他 \| 生产/加工/制造 \| 贸易/批发/零售/租赁业 \| 跨领域经营 \| 政府/非盈利机构 \| 商业服务 \| 服务业 \| IT/通信/电子/互联网 \| 文化/传媒/娱乐/体育 \| 能源/矿产/环保 \| 其他 \| 国际组织 \| 卫生和社会工作 \| 教育 \| 居民服务、修理和其他服务业 \| 水利、环境和公共设施管理业 \| 科学研究和技术服务业 \| 租赁和商务服务业 \| 电力、热力、燃气及水生产和供应业 |
| `industry_level2` | 2级行业 | select_one |  | 银行 \| 保险 \| 其他 \| 基金/证券/期货/投资 \| 信托/担保/拍卖/典当 \| 其他 \| 物业管理/商业中心 \| 家居/室内设计/装饰装潢 \| 房地产/建筑/建筑建材/建材/工程 \| 其他 \| 交通/运输 \| 物流/仓储 \| 其他 \| 渔 \| 林 \| 牧 \| 农 \| 加工制造（原料加工） \| 大型设备/机电设备/重工业 \| 其他 \| 医药/生物工程 \| 加工制造（模具） \| 汽车/摩托车 \| 礼品/玩具/工艺美术/收藏品/奢侈品 \| 医疗设备/器械 \| 航空/航天研究与制造 \| 仪器仪表及工业自动化 \| 贸易/进出口 \| 快速消费品（饮料/烟酒） \| 服饰 \| 食品 \| 皮革 \| 租赁服务 \| 零售/批发 \| 家具 \| 纺织 \| 日化 \| 其他 \| 家电 \| 无 \| 政府/公共事业/非盈利机构 \| 学术/科研 \| 其他 \| 检验/检测/认证 \| 中介服务 \| 专业服务/咨询（财会/法律人力资源等 \| 其他 \| 公关 \| 广告 \| 展会 \| 外包服务 \| 旅游/度假 \| 酒店/餐饮 \| 医疗/医疗服务护理/美容/保健卫生服务 \| 其他 \| 计算机软件 \| IT服务（系统/数据/维护） \| 网络游戏 \| 电子技术/半导体/集成电路 \| 通信/电信/网络设备 \| 电信运营/增值服务 \| 其他 \| 互联网/电子商务 \| 计算机硬件 \| 其他 \| 娱乐/体育/休闲 \| 教育/培训/院校 \| 媒体/出版/影视/文化传播 \| 能源/矿产/采掘/冶炼 \| 石油/石化/化工 \| 其他 \| 环保 \| 电气/电力/水利 \| 国际组织 \| 国家机构 \| 人民政协、民主党派 \| 社会保障 \| 群众团体、社会团体和其他成员组织 \| 广播、电视、电影和录音制作业 \| 卫生 \| 社会工作 \| 教育 \| 居民服务业 \| 机动车、电子产品和日用产品修理业 \| 其他服务业 \| 水利管理业 \| 生态保护和环境治理业 \| 公共设施管理业 \| 土地管理业 \| 研究和试验发展 \| 专业技术服务业 \| 科技推广和应用服务业 \| 租赁业 \| 商务服务业 \| 铁路运输业 \| 道路运输业 \| 水上运输业 \| 航空运输业 \| 管道运输业 \| 邮政业 \| 房屋建筑业 \| 建筑安装业 \| 电力、热力生产和供应业 \| 燃气生产和供应业 \| 水的生产和供应业 \| 食品制造业 \| 酒、饮料和精制茶制造业 \| 烟草制品业 \| 纺织业 \| 纺织服装、服饰业 \| 皮革、毛皮、羽毛及其制品和制鞋业 \| 木材加工和木、竹、藤、棕、草制品业 \| 家具制造业 \| 造纸和纸制品业 \| 印刷和记录媒介复制业 \| 化学原料和化学制品制造业 \| 橡胶和塑料制品业 \| 非金属矿物制品业 \| 黑色金属冶炼和压延加工业 \| 有色金属冶炼和压延加工业 \| 金属制品业 \| 专用设备制造业 \| 电气机械和器材制造业 \| 计算机、通信和其他电子设备制造业 \| 废弃资源综合利用业 \| 金属制品、机械和设备修理业 \| 黑色金属矿采选业 \| 有色金属矿采选业 \| 非金属矿采选业 \| 开采专业及辅助性活动 |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_er_enterprise` | 是否关联对接企业 | true_or_false |  | 否 \| 是 |
| `is_relevance_wechat` | 是否关联企微 | true_or_false |  | 否 \| 是 |
| `is_remind_recycling` | 是否待回收提醒 | true_or_false |  | 否 \| 是 |
| `last_deal_closed_amount` | 最后一次成交金额 | currency |  |  |
| `last_deal_closed_time` | 最后一次成交时间 | date_time |  |  |
| `last_followed_time` | 最后跟进时间 | date_time |  |  |
| `last_follower` | 最后跟进人 | employee |  |  |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `leads_id` | 源线索 | object_reference |  |  |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `location` | 定位 | location |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 客户名称 | text |  |  |
| `next_followed_remark` | 下次跟进要点 | long_text |  |  |
| `next_followed_time` | 下次跟进时间 | date_time |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人主属部门 | text |  |  |
| `owner_modified_time` | 负责人变更时间 | date_time |  |  |
| `parent_account_id` | 上级客户 | object_reference |  |  |
| `phone_number_attribution` | 电话归属地 | group |  |  |
| `phone_number_attribution_address` | 电话归属详细地址 | text |  |  |
| `phone_number_attribution_city` | 电话归属市 | city |  |  |
| `phone_number_attribution_country` | 电话归属国家 | country |  |  |
| `phone_number_attribution_district` | 电话归属区 | district |  |  |
| `phone_number_attribution_location` | 电话归属定位 | location |  |  |
| `phone_number_attribution_province` | 电话归属省 | province |  |  |
| `pin_yin` | 名称拼写 | long_text |  |  |
| `poi_information` | POI信息 | text |  |  |
| `province` | 省 | province |  |  |
| `record_type` | 业务类型 | record_type |  | 企业客户 \| 个人客户 |
| `recycled_reason` | 退回/收回原因 | text |  |  |
| `relevance_wechat_date` | 关联企微日期 | date_time |  |  |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `remaining_time` | 剩余保有时间 | number |  |  |
| `remark` | 备注 | long_text |  |  |
| `remind_days` | 回收提前提醒天数 | number |  |  |
| `returned_time` | 退回/收回时间 | date_time |  |  |
| `tel` | 电话 | phone_number |  |  |
| `total_refund_amount` | 退款总额 | currency |  |  |
| `transfer_count` | 转手次数 | number |  |  |
| `uniform_social_credit_code` | 统一社会信用代码 | text |  |  |
| `url` | 网址 | text |  |  |
| `version` | version | number |  |  |
| `wechat_id` | 微信号 | text |  |  |
| `wechat_nickname` | 企微昵称 | text |  |  |
| `contract_end_date__c` | 合同结束日期 | date | 是 |  |
| `contract_termination_date__c` | 合同终止日期 | date | 是 |  |
| `cooperating_amount_during__c` | 在期合作金额 | count | 是 |  |
| `customer_status__c` | 客户状态 | select_one | 是 | 未成交 \| 已成交 \| 合作中 \| 已断约 \| 已退款 \| 其他 |
| `industry_category__c` | 行业类目 | select_one | 是 | 服饰鞋包 \| 3C数码 \| 美妆个护 \| 食品饮料 \| 母婴亲子 \| 家居家装 \| 家清日用 \| 数码家电 \| 运动户外 \| 宠物用品 \| 珠宝配饰 \| 汽车用品 \| 医疗健康 \| 图书教育 \| 本地生活/虚拟服务 \| 农资绿植 \| 其他 |
| `is_first_extension__c` | 是否首次延期 | select_one | 是 | 是 \| 否 \| 其他 |
| `is_first_follow_up__c` | 是否首次跟进 | select_one | 是 | 是 \| 否 \| 其他 |
| `opportunity_stage__c` | 客户第二次延保阶段 | select_one | 是 | 客户试用 \| 签约回款 \| 其他 |
| `recent_cooperation_date__c` | 最近合作日期 | date | 是 |  |
| `recommended_agent_name__c` | 推荐代理商名称 | text | 是 |  |
| `sales_sdr__c` | 销售SDR | employee | 是 |  |
