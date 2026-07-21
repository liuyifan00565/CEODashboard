/**
 * 数据维护 Excel 导入配置注册表
 * ==========================================================================
 * 这是整个导入流水线里【唯一会被业务需求改动】的文件。
 * 导入弹窗、前端解析逻辑、后端空跑校验全部读这份配置，没有任何地方硬编码列名。
 *
 * 下方四个维护页各放了一条【占位】条目，列定义参照
 * doc/archive/design-history/specs/2026-07-02-maintenance-pages-content-design.md 里的 MySQL 字段。
 * 等业务确认真实要导入的表结构后，只需改本文件即可，不必动 excelImport.js / 弹窗 / 后端。
 *
 * 【如何新增一种导入表】
 *   1. 复制一条 pageKey 条目，pageKey 与 MaintenancePage.jsx 的 MAINTENANCE_TITLE_TEXT 键一致。
 *   2. 修改 columns：field 是落库字段名（snake_case），header 是模板表头文案，
 *      aliases 是 Excel 里可能出现的其它表头写法（用于自动匹配），required 是否必填，
 *      type 取 string|number|boolean|month|date，可选 min/max/description。
 *   3. uniqueKey 填去重判定字段组合（同一组键重复视为重复行）。
 *   4. 如某维护页同时要导入两张表（例如成本页的渠道成本 + 人力成本），
 *      可把第二张表加成一个新 pageKey，并在 MaintenanceToolbar 里挂一个独立按钮。
 * ==========================================================================
 */

/**
 * @typedef {Object} ImportColumn
 * @property {string} field        落库字段名（snake_case）
 * @property {string} header       模板表头文案
 * @property {string[]} [aliases]  Excel 中可能出现的其它表头写法
 * @property {boolean} [required]  是否必填
 * @property {'string'|'number'|'boolean'|'month'|'date'|'datetime'} [type] 字段类型
 * @property {number} [min]        number 类型最小值
 * @property {number} [max]        number 类型最大值
 * @property {string} [description]字段说明（写库含义）
 */

/**
 * @typedef {Object} ImportConfig
 * @property {string} pageKey      维护页键，与 MaintenancePage.jsx 一致
 * @property {string} label        导入弹窗标题
 * @property {string|null} sheetName 指定 sheet 名；null = 取第一个 sheet
 * @property {ImportColumn[]} columns 列定义
 * @property {string[]} uniqueKey  去重字段组合
 * @property {string} [notes]      备注（待业务确认事项）
 * @property {string} [fileName]   下载模板文件名（不含 .xlsx）
 */

/** @type {Record<string, ImportConfig>} */
export const MAINTENANCE_IMPORT_CONFIG = {
  'target-maintenance': {
    pageKey: 'target-maintenance',
    label: '组织目标导入',
    fileName: '目标维护-组织目标模板',
    sheetName: '组织目标',
    columns: [
      { field: 'department_name', header: '组织名称', aliases: ['所属组织', '组织', '部门', 'BI组织'], required: true, type: 'string', description: '对应 dim_department.department_name' },
      { field: 'target_month', header: '目标月份', aliases: ['月份'], required: true, type: 'month', description: 'YYYY-MM，对应 biz_target_monthly.target_month' },
      { field: 'target_amount_yuan', header: '回款目标(万)', aliases: ['回款目标', '目标金额', '回款目标万', '回款目标(元)'], required: true, type: 'number', min: 0, description: '维护页以万为单位录入，写库时×10000转元，对应 biz_target_monthly.target_amount_yuan' },
      { field: 'target_opening_count', header: '开户目标(个)', aliases: ['开户目标', '开户目标个'], required: false, type: 'number', min: 0, description: '对应 biz_target_monthly.target_opening_count' },
      { field: 'target_order_count', header: '订单目标(单)', aliases: ['订单目标', '订单目标单'], required: false, type: 'number', min: 0, description: '对应 biz_target_monthly.target_order_count' },
    ],
    uniqueKey: ['department_name', 'target_month'],
    notes: '口径：这是“目标与预期”页面专用的计划模板，可显式导入未来目标；普通客户、订单、回款等存量事实导入不会生成这些目标。导入写入 biz_target_monthly 的 department_id 口径；金额按“万”填写，写库时自动转元。',
  },

  'target-actual-import': {
    pageKey: 'target-actual-import',
    label: '组织实际完成导入',
    fileName: '目标维护-组织实际完成模板',
    sheetName: '组织实际完成',
    columns: [
      { field: 'department_name', header: '组织名称', aliases: ['所属组织', '组织', '部门', 'BI组织'], required: true, type: 'string', description: '对应 dim_department.department_name' },
      { field: 'actual_month', header: '完成月份', aliases: ['月份', '实际月份', '统计月份'], required: true, type: 'month', description: 'YYYY-MM，对应 fact_revenue_daily.stat_date 所在月份' },
      { field: 'recovered_amount_yuan', header: '实际回款(万)', aliases: ['实际回款', '完成金额', '完成总量', '实际完成', '实际回款万'], required: true, type: 'number', min: 0, description: '维护页以万为单位录入，写库时×10000转元，对应 fact_revenue_daily.recovered_amount_yuan' },
      { field: 'actual_opening_count', header: '实际开户数', aliases: ['实际开户', '开户数', '开户完成数'], required: false, type: 'number', min: 0, description: '对应 fact_revenue_daily.actual_opening_count' },
      { field: 'order_count', header: '实际订单数', aliases: ['订单数', '成交单数', '成交数', '实际订单'], required: false, type: 'number', min: 0, description: '对应 fact_revenue_daily.order_count' },
    ],
    uniqueKey: ['department_name', 'actual_month'],
    notes: '口径：这是目标维护页面的组织实际完成模板。导入写入 fact_revenue_daily 的 department_id 口径；金额按“万”填写，写库时自动转元。',
  },

  'cost-maintenance': {
    pageKey: 'cost-maintenance',
    label: '成本维护导入',
    sheetName: null,
    columns: [
      { field: 'channel_name', header: '渠道名称', aliases: ['渠道'], required: true, type: 'string', description: '对应 dim_channel.channel_name' },
      { field: 'cost_month', header: '成本月份', aliases: ['月份'], required: true, type: 'month', description: 'YYYY-MM，对应 biz_channel_cost_monthly.year_month' },
      { field: 'operations_amount_wan', header: '运营成本(万)', aliases: ['运营成本', '运维成本', '投入成本', '成本', '投放成本', '投入成本(万)'], required: true, type: 'number', min: 0, description: '按渠道以万为单位录入，写库时×10000转元，对应 biz_channel_cost_monthly.operations_amount_yuan' },
      { field: 'labor_amount_wan', header: '人力成本(万)', aliases: ['人力成本', '人工成本', '人员成本'], required: true, type: 'number', min: 0, description: '按渠道以万为单位录入，写库时×10000转元，对应 biz_channel_cost_monthly.labor_amount_yuan' },
      { field: 'refund_amount_yuan', header: '收入调整(万)', aliases: ['收入调整', '退款金额', '退款', '退款金额(元)'], required: false, type: 'number', min: 0, description: '用于维护净收入扣减调整；页面以万为单位录入，写库时×10000转元，对应 biz_channel_cost_monthly.refund_amount_yuan' },
    ],
    uniqueKey: ['channel_name', 'cost_month'],
    notes: '运营成本与人力成本都按渠道和月份导入，对应同一条渠道月成本记录。',
  },

  'org-maintenance': {
    pageKey: 'org-maintenance',
    label: '组织维护导入',
    sheetName: null,
    columns: [
      { field: 'staff_name', header: '人员名称', aliases: ['人员', '姓名'], required: true, type: 'string', description: '对应 dim_staff.staff_name' },
      { field: 'department_name', header: '所属组织', aliases: ['组织', '部门', 'BI组织'], required: true, type: 'string', description: '对应 dim_department.department_name' },
      { field: 'is_sales', header: '是否销售', aliases: ['销售'], required: false, type: 'boolean', description: '对应 dim_staff.is_sales' },
      { field: 'is_enabled', header: '是否启用', aliases: ['启用'], required: false, type: 'boolean', description: '对应 dim_staff.is_enabled' },
      { field: 'external_bi_user_id', header: '外部BI ID', aliases: ['卫瓴ID', 'BI ID', '外部ID'], required: false, type: 'string', description: '对应 dim_staff.external_bi_user_id' },
    ],
    uniqueKey: ['staff_name'],
    notes: '待业务确认：组织树 dim_department 是否需要单独导入（可新增 department-maintenance 条目）。',
  },

  'channel-maintenance': {
    pageKey: 'channel-maintenance',
    label: '渠道维护导入',
    sheetName: null,
    columns: [
      { field: 'source_code', header: '来源编码', aliases: ['编码'], required: true, type: 'string', description: '对应 dim_channel_source.source_code' },
      { field: 'source_name', header: '来源名称', aliases: ['来源'], required: true, type: 'string', description: '对应 dim_channel_source.source_name' },
      { field: 'channel_name', header: '归属渠道大类', aliases: ['渠道', '渠道大类', '归属渠道'], required: true, type: 'string', description: '对应 dim_channel.channel_name' },
      { field: 'is_excluded', header: '是否排除', aliases: ['排除'], required: false, type: 'boolean', description: '对应 dim_channel_source.is_excluded' },
    ],
    uniqueKey: ['source_code'],
    notes: '待业务确认：dim_channel_source 当前无 is_enabled 字段，是否参与统计以"是否排除"为准。',
  },

  'presale-trial-maintenance': {
    pageKey: 'presale-trial-maintenance',
    label: '售前试用主记录导入',
    fileName: '售前试用-主记录模板',
    sheetName: '试用主记录',
    columns: [
      { field: 'trial_code', header: '试用编码', aliases: ['试用ID', '业务试用编码'], required: true, type: 'string', description: '稳定业务编码，对应 fact_presale_trial.trial_code' },
      { field: 'customer_code', header: '客户编码', aliases: ['客户ID'], required: true, type: 'string', description: '稳定客户编码' },
      { field: 'customer_name', header: '客户名称', aliases: ['客户名'], required: true, type: 'string' },
      { field: 'channel_key', header: '渠道编码', aliases: ['渠道Key'], required: true, type: 'string', description: '必须存在于 dim_channel.channel_key' },
      { field: 'config_owner_staff_code', header: '当前配置人员编码', aliases: ['配置人员编码', '负责人编码'], required: false, type: 'string', description: '必须存在于 dim_staff.staff_code 且为交付人员' },
      { field: 'account_opened_date', header: '开户日期', aliases: ['客户开户日期'], required: false, type: 'date' },
      { field: 'expected_version_key', header: '意向版本编码', aliases: ['意向版本Key'], required: false, type: 'string', description: '必须存在于 dim_product_version.version_key' },
      { field: 'purchased_version_key', header: '购买版本编码', aliases: ['实际购买版本编码'], required: false, type: 'string', description: '必须存在于 dim_product_version.version_key' },
      { field: 'expected_price_wan', header: '预计金额(万)', aliases: ['意向金额', '预计成交金额'], required: false, type: 'number', min: 0 },
      { field: 'trial_start_date', header: '试用开始日期', aliases: ['开始日期'], required: true, type: 'date' },
      { field: 'base_expiry_date', header: '原始到期日期', aliases: ['到期日期'], required: true, type: 'date' },
      { field: 'first_login_at', header: '首次登录时间', required: false, type: 'datetime' },
      { field: 'initialization_completed_at', header: '初始化完成时间', required: false, type: 'datetime' },
      { field: 'product_sync_completed_at', header: '商品同步完成时间', required: false, type: 'datetime' },
      { field: 'script_supplement_completed_at', header: '话术补充完成时间', required: false, type: 'datetime' },
      { field: 'trial_completed_at', header: '试用完成时间', required: false, type: 'datetime' },
      { field: 'deal_at', header: '成交时间', required: false, type: 'datetime' },
      { field: 'cancelled_at', header: '取消时间', required: false, type: 'datetime' },
      { field: 'lost_at', header: '流失时间', required: false, type: 'datetime' },
      { field: 'actual_deal_amount_wan', header: '实际付款金额(万)', aliases: ['付款金额', '成交金额'], required: false, type: 'number', min: 0 },
      { field: 'status', header: '状态', aliases: ['试用状态'], required: true, type: 'string', description: 'active/completed/won/lost/cancelled' },
    ],
    uniqueKey: ['trial_code'],
    notes: '按 trial_code 幂等更新；data_origin 固定写 maintenance_import，禁止覆盖 local_seed。当前到期日始终按原始到期日加既有延期流水重算。',
  },

  'presale-trial-behavior-import': {
    pageKey: 'presale-trial-behavior-import',
    label: '售前试用行为导入',
    fileName: '售前试用-行为模板',
    sheetName: '试用行为',
    columns: [
      { field: 'trial_code', header: '试用编码', aliases: ['试用ID'], required: true, type: 'string' },
      { field: 'behavior_type', header: '行为类型', aliases: ['事件类型'], required: true, type: 'string', description: '转化分母使用 trial_usage' },
      { field: 'behavior_at', header: '行为时间', aliases: ['事件时间'], required: true, type: 'datetime' },
      { field: 'source', header: '来源系统', aliases: ['行为来源'], required: false, type: 'string' },
    ],
    uniqueKey: ['trial_code', 'behavior_type', 'behavior_at'],
    notes: '按试用编码、行为类型、行为时间幂等写入；试用必须已存在且不能是 local_seed。',
  },

  'presale-trial-assignment-import': {
    pageKey: 'presale-trial-assignment-import',
    label: '售前人员归属导入',
    fileName: '售前试用-人员归属模板',
    sheetName: '人员归属',
    columns: [
      { field: 'trial_code', header: '试用编码', aliases: ['试用ID'], required: true, type: 'string' },
      { field: 'channel_key', header: '渠道编码', aliases: ['渠道Key'], required: true, type: 'string' },
      { field: 'staff_code', header: '交付人员编码', aliases: ['人员编码', '配置人员编码'], required: true, type: 'string' },
      { field: 'assigned_at', header: '接手时间', aliases: ['开始负责时间'], required: true, type: 'datetime' },
      { field: 'ended_at', header: '结束时间', aliases: ['结束负责时间'], required: false, type: 'datetime' },
    ],
    uniqueKey: ['trial_code', 'staff_code', 'assigned_at'],
    notes: '按试用、人员、接手时间幂等写入；拒绝重叠归属，created_by 只取已登录维护账号。',
  },
};

/** 按 pageKey 取导入配置；未配置时返回 null。 */
export function getImportConfig(pageKey) {
  return MAINTENANCE_IMPORT_CONFIG[pageKey] ?? null;
}
