<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->

# SupplierObj

字段 45 个，其中自定义字段 0 个。

| 字段 | 名称 | 类型 | 自定义 | 选项 |
| --- | --- | --- | --- | --- |
| `address` | 详细地址 | text |  |  |
| `area` | 地址 | group |  |  |
| `bank` | 开户行 | text |  |  |
| `bank_account` | 银行账号 | text |  |  |
| `city` | 市 | city |  |  |
| `country` | 国家 | country |  |  |
| `created_by` | 创建人 | employee |  |  |
| `create_time` | 创建时间 | date_time |  |  |
| `data_own_department` | 归属部门 | department |  |  |
| `district` | 区 | district |  |  |
| `email` | 邮箱 | email |  |  |
| `extend_obj_data_id` | extend_obj_data_id | text |  |  |
| `_id` | _id | text |  |  |
| `industrial_and_commercial_registration_number` | 工商登记号 | text |  |  |
| `industry_level1` | 1级行业 | select_one |  | IT/通信/电子/互联网 \| 金融业 \| 房地产/建筑业 \| 商业服务 \| 贸易/批发/零售/租赁业 \| 生产/加工/制造 \| 交通/运输/物流/仓储 \| 服务业 \| 文化/传媒/娱乐/体育 \| 能源/矿产/环保 \| 政府/非盈利机构 \| 农/林/牧/渔/其他 \| 跨领域经营 \| 其他 |
| `industry_level2` | 2级行业 | select_one |  | 互联网/电子商务 \| IT服务（系统/数据/维护） \| 计算机硬件 \| 电信运营/增值服务 \| 计算机软件 \| 电子技术/半导体/集成电路 \| 通信/电信/网络设备 \| 网络游戏 \| 基金/证券/期货/投资 \| 保险 \| 银行 \| 信托/担保/拍卖/典当 \| 房地产/建筑/建筑建材/建材/工程 \| 家居/室内设计/装饰装潢 \| 物业管理/商业中心 \| 专业服务/咨询（财会/法律人力资源等 \| 广告 \| 展会 \| 公关 \| 中介服务 \| 检验/检测/认证 \| 外包服务 \| 快速消费品（饮料/烟酒） \| 食品 \| 日化 \| 服饰 \| 纺织 \| 皮革 \| 家具 \| 家电 \| 贸易/进出口 \| 零售/批发 \| 租赁服务 \| 礼品/玩具/工艺美术/收藏品/奢侈品 \| 汽车/摩托车 \| 大型设备/机电设备/重工业 \| 加工制造（原料加工） \| 加工制造（模具） \| 仪器仪表及工业自动化 \| 医药/生物工程 \| 医疗设备/器械 \| 航空/航天研究与制造 \| 交通/运输 \| 物流/仓储 \| 医疗/医疗服务护理/美容/保健卫生服务 \| 酒店/餐饮 \| 旅游/度假 \| 教育/培训/院校 \| 媒体/出版/影视/文化传播 \| 娱乐/体育/休闲 \| 能源/矿产/采掘/冶炼 \| 石油/石化/化工 \| 电气/电力/水利 \| 环保 \| 政府/公共事业/非盈利机构 \| 学术/科研 \| 农 \| 林 \| 牧 \| 渔 \| 无 |
| `is_deleted` | is_deleted | true_or_false |  |  |
| `is_enable` | 启用状态 | select_one |  | 启用 \| 停用 |
| `last_modified_by` | 最后修改人 | employee |  |  |
| `last_modified_time` | 最后修改时间 | date_time |  |  |
| `level` | 级别 | select_one |  | 一级 \| 二级 \| 三级 |
| `life_status` | 生命状态 | select_one |  | 未生效 \| 审核中 \| 正常 \| 变更中 \| 作废 |
| `life_status_before_invalid` | 作废前生命状态 | text |  |  |
| `location` | 定位 | location |  |  |
| `lock_rule` | 锁定规则 | lock_rule |  |  |
| `lock_status` | 锁定状态 | select_one |  | 未锁定 \| 锁定 |
| `lock_user` | 加锁人 | employee |  |  |
| `name` | 供应商名称 | text |  |  |
| `object_describe_id` | object_describe_id | text |  |  |
| `order_by` | order_by | number |  |  |
| `origin_source` | 数据来源(系统内置) | select_one |  | 数据同步 |
| `out_owner` | 外部负责人 | employee |  |  |
| `out_tenant_id` | 外部企业 | text |  |  |
| `owner` | 负责人 | employee |  |  |
| `owner_department` | 负责人所在部门 | text |  |  |
| `province` | 省 | province |  |  |
| `record_type` | 业务类型 | record_type |  | 预设业务类型 |
| `relevant_team` | 相关团队 | embedded_object_list |  |  |
| `supplier_id` | 供应商编号 | text |  |  |
| `tax_identification_number` | 纳税识别号 | text |  |  |
| `tax_rate` | 税率 | percentile |  |  |
| `tel` | 电话 | phone_number |  |  |
| `upper_tenant_id` | 上游供应商 | text |  |  |
| `url` | 网址 | url |  |  |
| `version` | version | number |  |  |
