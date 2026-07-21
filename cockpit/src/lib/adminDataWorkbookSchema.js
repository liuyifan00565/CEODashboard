import { EXTERNAL_COMPUTE_OPENING, isProtectedToken } from './businessDataProtection.js';
import { chinaReportingDateKey } from './reportingDate.js';

export const WORKBOOK_TEMPLATE_VERSION = '2026.07.21-v4';

const column = (field, header, type = 'string', options = {}) => ({ field, header, type, ...options });
const INT_MAX = 2147483647;
// fact_compute_usage_daily point columns are BIGINT; live capacity/pool values exceed INT_MAX.
const POINT_MAX = Number.MAX_SAFE_INTEGER;
const CHINA_TIME_ZONE = 'Asia/Shanghai';
// MySQL DECIMAL(18, 2) upper bound. Keep the source as text so static analysis
// does not imply JavaScript can represent every 18-digit decimal exactly.
const MONEY_MAX = Number('9999999999999999.99');
const money = (options = {}) => ({ scale: 2, max: MONEY_MAX, ...options });

export const ADMIN_DATA_WORKBOOK_SCHEMA = Object.freeze([
  {
    name: '00_说明',
    naturalKey: ['field'],
    columns: [
      column('field', '字段', 'string', { required: true, maxLength: 64 }),
      column('value', '值', 'string', { required: true, maxLength: 512 }),
    ],
  },
  {
    name: '01_组织',
    naturalKey: ['department_code'],
    columns: [
      column('department_code', '组织编码', 'string', { required: true, maxLength: 50 }),
      column('department_name', '组织名称', 'string', { required: true, maxLength: 100 }),
      column('parent_department_code', '上级组织编码', 'string', { maxLength: 50 }),
      column('sort_order', '排序', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('is_enabled', '是否启用', 'boolean', { required: true }),
    ],
  },
  {
    name: '02_人员',
    naturalKey: ['staff_code'],
    columns: [
      column('staff_code', '人员编码', 'string', { required: true, maxLength: 50 }),
      column('staff_name', '人员名称', 'string', { required: true, maxLength: 100 }),
      column('department_code', '组织编码', 'string', { maxLength: 50 }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('external_bi_user_id', '外部BI用户ID', 'string', { maxLength: 100 }),
      column('is_sales', '是否销售', 'boolean', { required: true }),
      column('is_delivery', '是否实施', 'boolean', { required: true }),
      column('is_success', '是否客户成功', 'boolean', { required: true }),
      column('is_enabled', '是否启用', 'boolean', { required: true }),
    ],
  },
  {
    name: '03_渠道',
    naturalKey: ['channel_key'],
    columns: [
      column('channel_key', '渠道键', 'string', { required: true, maxLength: 50 }),
      column('channel_name', '渠道名称', 'string', { required: true, maxLength: 100 }),
      column('parent_channel_key', '上级渠道键', 'string', { maxLength: 50 }),
      column('zone_name', '战区名称', 'string', { maxLength: 100 }),
      column('city_list_json', '城市列表JSON', 'json'),
      column('is_enabled', '是否启用', 'boolean', { required: true }),
    ],
  },
  {
    name: '04_渠道来源',
    naturalKey: ['source_code'],
    columns: [
      column('source_code', '来源编码', 'string', { required: true, maxLength: 100 }),
      column('source_name', '来源名称', 'string', { required: true, maxLength: 200 }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('is_excluded', '是否排除', 'boolean', { required: true }),
    ],
  },
  {
    name: '05_产品版本',
    naturalKey: ['version_key'],
    columns: [
      column('version_key', '版本键', 'string', { required: true, maxLength: 50 }),
      column('version_name', '版本名称', 'string', { required: true, maxLength: 100 }),
      column('standard_price_yuan', '标准价格(元)', 'number', money({ required: true, min: 0 })),
      column('version_type', '版本类型', 'string', { maxLength: 50 }),
      column('sort_order', '排序', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('is_trial', '是否试用版', 'boolean', { required: true }),
      column('is_enabled', '是否启用', 'boolean', { required: true }),
    ],
  },
  {
    name: '10_组织目标',
    naturalKey: ['year_month', 'department_code'],
    columns: [
      column('year_month', '目标月份', 'month', { required: true }),
      column('department_code', '组织编码', 'string', { required: true, maxLength: 50 }),
      column('target_amount_yuan', '回款目标(元)', 'number', money({ required: true, min: 0 })),
      column('target_opening_count', '开户目标', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('target_order_count', '订单目标', 'integer', { required: true, min: 0, max: INT_MAX }),
    ],
  },
  {
    name: '11_组织实际',
    naturalKey: ['year_month', 'department_code'],
    columns: [
      column('year_month', '完成月份', 'month', { required: true }),
      column('department_code', '组织编码', 'string', { required: true, maxLength: 50 }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('recovered_amount_yuan', '实际回款(元)', 'number', money({ required: true, min: 0 })),
      column('actual_opening_count', '实际开户数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('order_count', '实际订单数', 'integer', { required: true, min: 0, max: INT_MAX }),
    ],
  },
  {
    name: '12_渠道成本',
    naturalKey: ['year_month', 'channel_key'],
    columns: [
      column('year_month', '成本月份', 'month', { required: true }),
      column('channel_key', '渠道键', 'string', { required: true, maxLength: 50 }),
      column('operations_amount_yuan', '运营成本(元)', 'number', money({ required: true, min: 0 })),
      column('labor_amount_yuan', '人力成本(元)', 'number', money({ min: 0 })),
      column('refund_amount_yuan', '退款金额(元)', 'number', money({ required: true, min: 0 })),
    ],
  },
  {
    name: '13_人力成本',
    naturalKey: ['year_month', 'cost_type'],
    columns: [
      column('year_month', '成本月份', 'month', { required: true }),
      column('cost_type', '成本类型', 'enum', { required: true, values: ['sales', 'marketing', 'delivery'] }),
      column('department_code', '组织编码', 'string', { maxLength: 50 }),
      column('amount_yuan', '成本金额(元)', 'number', money({ required: true, min: 0 })),
    ],
  },
  {
    name: '14_算力用量日报',
    naturalKey: ['stat_date'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('usage_points', '算力用量', 'integer', { min: 0, max: POINT_MAX }),
      column('added_points', '新增算力', 'integer', { min: 0, max: POINT_MAX }),
      column('capacity_points', '容量池', 'integer', { min: 0, max: POINT_MAX }),
      column('deduct_points', '总消耗', 'integer', { min: 0, max: POINT_MAX }),
      column('incr_points', '新增', 'integer', { min: 0, max: POINT_MAX }),
      column('pool_points', '容量池/余额', 'integer', { min: 0, max: POINT_MAX }),
      column('ocr_deduct_points', 'OCR消耗', 'integer', { min: 0, max: POINT_MAX }),
      column('voc_deduct_points', 'VOC消耗', 'integer', { min: 0, max: POINT_MAX }),
      column('video_deduct_points', '视频识别消耗', 'integer', { min: 0, max: POINT_MAX }),
      column('reply_intercept_deduct_points', '回复拦截消耗', 'integer', { min: 0, max: POINT_MAX }),
      column('dialogue_test_deduct_points', '对话测试消耗', 'integer', { min: 0, max: POINT_MAX }),
    ],
  },
  {
    name: '15_算力开户回补',
    naturalKey: ['stat_date'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('opening_count', '开户数', 'integer', { required: true, min: 0, max: INT_MAX }),
    ],
  },
  {
    name: '20_公司月回款',
    naturalKey: ['year_month', 'record_level', 'channel_key'],
    columns: [
      column('year_month', '统计月份', 'month', { required: true }),
      column('record_level', '记录层级', 'enum', { required: true, values: ['total', 'channel', 'structure'] }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('source_name_raw', '原始渠道名称', 'string', { maxLength: 100 }),
      column('gross_amount_yuan', '毛回款(元)', 'number', money({ required: true, min: 0 })),
      column('refund_amount_yuan', '退款金额(元)', 'number', money({ required: true, min: 0 })),
    ],
  },
  {
    name: '21_自营订单',
    naturalKey: ['order_no'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('order_no', '订单号', 'string', { required: true, maxLength: 100 }),
      column('staff_code', '人员编码', 'string', { maxLength: 50 }),
      column('sales_name_raw', '销售姓名原值', 'string', { maxLength: 100 }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('source_code', '来源编码', 'string', { maxLength: 100 }),
      column('channel_name_raw', '渠道来源原值', 'string', { maxLength: 100 }),
      column('version_key', '版本键', 'string', { maxLength: 50 }),
      column('version_name_raw', '版本原值', 'string', { maxLength: 100 }),
      column('customer_name', '客户名称', 'string', { maxLength: 255 }),
      column('wechat_group_name', '企微客户群', 'string', { maxLength: 255 }),
      column('system_owner_name', '系统负责人', 'string', { maxLength: 255 }),
      column('sales_amount_yuan', '销售业绩(元)', 'number', money({ required: true, min: -MONEY_MAX })),
      column('price_amount_yuan', '订单价格(元)', 'number', money({ required: true, min: 0 })),
      column('refund_amount_yuan', '退款金额(元)', 'number', money({ required: true, min: 0 })),
      column('order_type', '订单类型', 'enum', { required: true, values: ['self_operated', 'new', 'renewal', 'refund', 'trial', 'recharge'] }),
      column('remark', '备注', 'string', { maxLength: 16000 }),
      column('other_note', '其他说明', 'string', { maxLength: 16000 }),
    ],
  },
  {
    name: '22_回款日报',
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'department_code', 'version_key', 'order_type'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('staff_code', '人员编码', 'string', { maxLength: 50 }),
      column('department_code', '组织编码', 'string', { maxLength: 50 }),
      column('version_key', '版本键', 'string', { maxLength: 50 }),
      column('order_type', '订单类型', 'string', { required: true, maxLength: 20 }),
      column('recovered_amount_yuan', '回款金额(元)', 'number', money({ required: true, min: -MONEY_MAX })),
      column('actual_opening_count', '实际开户数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('order_count', '订单数', 'integer', { required: true, min: 0, max: INT_MAX }),
    ],
  },
  {
    name: '23_开户日报',
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'opening_metric_type'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('staff_code', '人员编码', 'string', { maxLength: 50 }),
      column('opening_count', '开户数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('opening_metric_type', '开户指标类型', 'string', { required: true, maxLength: 30 }),
    ],
  },
  {
    name: '24_版本销售',
    naturalKey: ['stat_date', 'version_key', 'channel_key'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('version_key', '版本键', 'string', { required: true, maxLength: 50 }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('units', '销售套数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('recovered_amount_yuan', '回款金额(元)', 'number', money({ required: true, min: -MONEY_MAX })),
      column('mom_rate', '环比(%)', 'number', { min: -9999.99, max: 9999.99, scale: 2 }),
    ],
  },
  {
    name: '25_续费日报',
    naturalKey: ['stat_date', 'channel_key', 'version_key'],
    columns: [
      column('stat_date', '统计日期', 'date', { required: true }),
      column('channel_key', '渠道键', 'string', { maxLength: 50 }),
      column('version_key', '版本键', 'string', { maxLength: 50 }),
      column('due_count', '到期客户数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('renewed_count', '已续客户数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('renewal_amount_yuan', '续费金额(元)', 'number', money({ required: true, min: 0 })),
    ],
  },
  {
    name: '26_交付订单',
    naturalKey: ['delivery_order_code'],
    columns: [
      column('delivery_order_code', '交付订单编码', 'string', { required: true, maxLength: 100 }),
      column('delivery_date', '交付日期', 'date', { required: true }),
      column('engineer_staff_code', '实施人员编码', 'string', { required: true, maxLength: 50 }),
      column('customer_name', '客户名称', 'string', { maxLength: 200 }),
      column('order_price_yuan', '订单价值(元)', 'number', money({ required: true, min: 0 })),
      column('knowledge_base_configured', '是否完成知识库配置', 'boolean', { required: true }),
    ],
  },
  {
    name: '30_售前试用',
    naturalKey: ['trial_code'],
    columns: [
      column('trial_code', '试用编码', 'string', { required: true, maxLength: 64 }),
      column('customer_code', '客户编码', 'string', { required: true, maxLength: 64 }),
      column('customer_name', '客户名称', 'string', { required: true, maxLength: 255 }),
      column('channel_key', '渠道键', 'string', { required: true, maxLength: 50 }),
      column('config_owner_staff_code', '当前配置负责人编码', 'string', { maxLength: 50 }),
      column('account_opened_date', '开户日期', 'date'),
      column('expected_version_key', '意向版本键', 'string', { maxLength: 50 }),
      column('purchased_version_key', '购买版本键', 'string', { maxLength: 50 }),
      column('expected_price_yuan', '预计价格(元)', 'number', money({ min: 0 })),
      column('trial_start_date', '试用开始日期', 'date', { required: true }),
      column('base_expiry_date', '原始到期日期', 'date', { required: true }),
      column('current_expiry_date', '当前到期日期', 'date', { required: true }),
      column('total_extension_days', '累计延期天数', 'integer', { required: true, min: 0, max: INT_MAX }),
      column('first_login_at', '首次登录时间', 'datetime'),
      column('initialization_completed_at', '初始化完成时间', 'datetime'),
      column('product_sync_completed_at', '商品同步完成时间', 'datetime'),
      column('script_supplement_completed_at', '话术补充完成时间', 'datetime'),
      column('trial_completed_at', '试用完成时间', 'datetime'),
      column('deal_at', '成交时间', 'datetime'),
      column('cancelled_at', '取消时间', 'datetime'),
      column('lost_at', '流失时间', 'datetime'),
      column('actual_deal_amount_yuan', '实际成交金额(元)', 'number', money({ min: 0 })),
      column('status', '状态', 'enum', { required: true, values: ['active', 'completed', 'won', 'lost', 'cancelled'] }),
      column('data_origin', '数据来源', 'string', { required: true, maxLength: 30 }),
    ],
  },
  {
    name: '31_试用行为',
    naturalKey: ['trial_code', 'behavior_type', 'behavior_at'],
    columns: [
      column('trial_code', '试用编码', 'string', { required: true, maxLength: 64 }),
      column('behavior_type', '行为类型', 'string', { required: true, maxLength: 40 }),
      column('behavior_at', '行为时间', 'datetime', { required: true }),
      column('source', '行为来源', 'string', { maxLength: 50 }),
      column('payload_json', '补充信息JSON', 'json'),
    ],
  },
  {
    name: '32_试用归属',
    naturalKey: ['trial_code', 'staff_code', 'assigned_at'],
    columns: [
      column('trial_code', '试用编码', 'string', { required: true, maxLength: 64 }),
      column('channel_key', '渠道键', 'string', { required: true, maxLength: 50 }),
      column('staff_code', '人员编码', 'string', { required: true, maxLength: 50 }),
      column('assigned_at', '接手时间', 'datetime', { required: true }),
      column('ended_at', '结束时间', 'datetime'),
      column('created_by', '操作人', 'string', { maxLength: 100 }),
    ],
  },
  {
    name: '33_试用延期',
    naturalKey: ['request_key'],
    columns: [
      column('trial_code', '试用编码', 'string', { required: true, maxLength: 64 }),
      column('additional_days', '延期天数', 'integer', { required: true, min: 1, max: 365 }),
      column('previous_expiry_date', '延期前到期日', 'date', { required: true }),
      column('new_expiry_date', '延期后到期日', 'date', { required: true }),
      column('reason', '延期原因', 'string', { maxLength: 500 }),
      column('requested_by', '申请人', 'string', { maxLength: 100 }),
      column('approved_by', '审批人', 'string', { maxLength: 100 }),
      column('created_by', '操作人', 'string', { maxLength: 100 }),
      column('request_key', '幂等键', 'string', { required: true, maxLength: 80 }),
      column('approved_at', '批准时间', 'datetime', { required: true }),
    ],
  },
]);

export const ADMIN_DATA_SHEET_NAMES = Object.freeze(ADMIN_DATA_WORKBOOK_SCHEMA.map((sheet) => sheet.name));
export const ADMIN_DATA_REPLACE_SHEET_NAMES = Object.freeze([
  '10_组织目标',
  '11_组织实际',
  '12_渠道成本',
  '13_人力成本',
  '14_算力用量日报',
  '15_算力开户回补',
  '20_公司月回款',
  '21_自营订单',
  '22_回款日报',
  '23_开户日报',
  '24_版本销售',
  '25_续费日报',
  '26_交付订单',
  '30_售前试用',
  '31_试用行为',
  '32_试用归属',
  '33_试用延期',
]);
export const ADMIN_DATA_WRITABLE_SHEET_NAMES = Object.freeze([
  '02_人员',
  '05_产品版本',
  ...ADMIN_DATA_REPLACE_SHEET_NAMES,
]);
export const EMPTY_FULL_IMPORT_WORKBOOK_CODE = 'EMPTY_FULL_IMPORT_WORKBOOK';
export const EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE = '完整导入工作簿的所有可写 Sheet 不能均为空。组织、渠道等只读引用 Sheet 不计入恢复数据；已阻止将引用清单或空模板等价为清空。如需删除已有业务数据，请使用独立清除入口预览后执行。';

const ACTUAL_MONTH_CUTOFF_FIELDS = Object.freeze([
  Object.freeze({ sheet: '11_组织实际', field: 'year_month' }),
  Object.freeze({ sheet: '20_公司月回款', field: 'year_month' }),
]);

const FACT_DATE_CUTOFF_FIELDS = Object.freeze([
  Object.freeze({ sheet: '21_自营订单', field: 'stat_date' }),
  Object.freeze({ sheet: '22_回款日报', field: 'stat_date' }),
  Object.freeze({ sheet: '23_开户日报', field: 'stat_date' }),
  Object.freeze({ sheet: '24_版本销售', field: 'stat_date' }),
  Object.freeze({ sheet: '25_续费日报', field: 'stat_date' }),
  Object.freeze({ sheet: '26_交付订单', field: 'delivery_date' }),
  Object.freeze({ sheet: '30_售前试用', field: 'account_opened_date' }),
  Object.freeze({ sheet: '30_售前试用', field: 'trial_start_date' }),
]);

const FACT_EVENT_CUTOFF_FIELDS = Object.freeze([
  Object.freeze({ sheet: '30_售前试用', field: 'first_login_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'initialization_completed_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'product_sync_completed_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'script_supplement_completed_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'trial_completed_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'deal_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'cancelled_at' }),
  Object.freeze({ sheet: '30_售前试用', field: 'lost_at' }),
  Object.freeze({ sheet: '31_试用行为', field: 'behavior_at' }),
  Object.freeze({ sheet: '32_试用归属', field: 'assigned_at' }),
  Object.freeze({ sheet: '32_试用归属', field: 'ended_at' }),
  Object.freeze({ sheet: '33_试用延期', field: 'approved_at' }),
]);

export function countAdminDataWritableRows(rowCounts) {
  return ADMIN_DATA_WRITABLE_SHEET_NAMES.reduce((sum, name) => {
    const count = Number(rowCounts?.[name] ?? 0);
    return sum + (Number.isSafeInteger(count) && count > 0 ? count : 0);
  }, 0);
}

function isBlank(value) {
  return value == null || (typeof value === 'string' && value.trim() === '');
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function dateFromParts(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function chinaDateParts(value) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CHINA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(value);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function localDateString(value) {
  const rounded = new Date(Math.round(value.getTime() / 1000) * 1000);
  const parts = chinaDateParts(rounded);
  return dateFromParts(Number(parts.year), Number(parts.month), Number(parts.day));
}

function localDateTimeString(value) {
  const rounded = new Date(Math.round(value.getTime() / 1000) * 1000);
  const parts = chinaDateParts(rounded);
  const date = dateFromParts(Number(parts.year), Number(parts.month), Number(parts.day));
  if (!date) return null;
  return `${date} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function excelDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return localDateString(value);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{4})(?:[-/.](\d{1,2})[-/.](\d{1,2})|年(\d{1,2})月(\d{1,2})日?)$/);
  if (!match) return null;
  return dateFromParts(Number(match[1]), Number(match[2] || match[4]), Number(match[3] || match[5]));
}

function excelMonth(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return localDateString(value)?.slice(0, 7) ?? null;
  if (typeof value === 'number' && Number.isFinite(value)) return excelDate(value)?.slice(0, 7) ?? null;
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{4})(?:[-/.](\d{1,2})|年(\d{1,2})月?)$/);
  if (!match) return null;
  return dateFromParts(Number(match[1]), Number(match[2] || match[3]), 1)?.slice(0, 7) ?? null;
}

function normalizeDateTime(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return localDateTimeString(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400) * 1000).toISOString().slice(0, 19).replace('T', ' ');
  }
  const text = String(value ?? '').trim().replace('T', ' ');
  const match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!match) return null;
  const date = excelDate(`${match[1]}-${match[2]}-${match[3]}`);
  if (!date) return null;
  const hour = Number(match[4] || 0);
  const minute = Number(match[5] || 0);
  const second = Number(match[6] || 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${date} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
}

function normalizeCell(value, spec) {
  if (isBlank(value)) return { value: null };
  if (spec.type === 'string' || spec.type === 'enum') {
    const normalized = String(value).trim();
    if (spec.type === 'enum' && !spec.values.includes(normalized)) return { error: `必须是：${spec.values.join(' / ')}` };
    if (spec.maxLength != null && Array.from(normalized).length > spec.maxLength) return { error: `长度不能超过 ${spec.maxLength} 个字符` };
    return { value: normalized };
  }
  if (spec.type === 'number' || spec.type === 'integer') {
    const normalized = Number(typeof value === 'string' ? value.replace(/,/g, '').trim() : value);
    if (!Number.isFinite(normalized) || (spec.type === 'integer' && !Number.isInteger(normalized))) return { error: spec.type === 'integer' ? '必须是整数' : '必须是数字' };
    if (spec.min != null && normalized < spec.min) return { error: `不能小于 ${spec.min}` };
    if (spec.max != null && normalized > spec.max) return { error: `不能大于 ${spec.max}` };
    if (spec.scale != null) {
      const factor = 10 ** spec.scale;
      const scaled = normalized * factor;
      if (Math.abs(scaled - Math.round(scaled)) > 1e-6) return { error: `最多保留 ${spec.scale} 位小数` };
    }
    return { value: normalized };
  }
  if (spec.type === 'boolean') {
    const normalized = String(value).trim().toLowerCase();
    if (value === true || ['1', 'true', 'yes', '是', '启用'].includes(normalized)) return { value: true };
    if (value === false || ['0', 'false', 'no', '否', '停用'].includes(normalized)) return { value: false };
    return { error: '必须是 是/否 或 1/0' };
  }
  if (spec.type === 'date') {
    const normalized = excelDate(value);
    return normalized ? { value: normalized } : { error: '日期格式必须为 YYYY-MM-DD' };
  }
  if (spec.type === 'month') {
    const normalized = excelMonth(value);
    return normalized ? { value: normalized } : { error: '月份格式必须为 YYYY-MM' };
  }
  if (spec.type === 'datetime') {
    const normalized = normalizeDateTime(value);
    return normalized ? { value: normalized } : { error: '时间格式必须为 YYYY-MM-DD HH:mm:ss' };
  }
  if (spec.type === 'json') {
    try {
      return { value: typeof value === 'string' ? JSON.stringify(JSON.parse(value)) : JSON.stringify(value) };
    } catch {
      return { error: '必须是合法 JSON' };
    }
  }
  return { value };
}

function issue(sheet, row, columnName, code, message) {
  return { sheet, row, column: columnName || null, code, message };
}

function databaseKeyPart(value) {
  if (typeof value !== 'string') return value ?? null;
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en-US');
}

function validateSheetMatrix(spec, matrix, errors) {
  if (!Array.isArray(matrix) || !Array.isArray(matrix[0])) {
    errors.push(issue(spec.name, 1, null, 'MISSING_HEADER', '工作表必须保留表头行'));
    return [];
  }
  const headers = matrix[0].map((value) => String(value ?? '').trim());
  while (headers.length && !headers.at(-1)) headers.pop();
  const expectedHeaders = spec.columns.map((item) => item.header);
  const headerCounts = new Map();
  headers.filter(Boolean).forEach((header) => headerCounts.set(header, (headerCounts.get(header) || 0) + 1));
  for (const [header, count] of headerCounts) {
    if (count > 1) errors.push(issue(spec.name, 1, header, 'DUPLICATE_COLUMN', `表头「${header}」重复`));
  }
  expectedHeaders.filter((header) => !headers.includes(header)).forEach((header) => {
    errors.push(issue(spec.name, 1, header, 'MISSING_COLUMN', `缺少必需列「${header}」`));
  });
  headers.filter((header) => header && !expectedHeaders.includes(header)).forEach((header) => {
    errors.push(issue(spec.name, 1, header, 'UNKNOWN_COLUMN', `存在未知列「${header}」`));
  });

  const indexByHeader = new Map(headers.map((header, index) => [header, index]));
  const rows = [];
  for (let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1) {
    const raw = Array.isArray(matrix[rowIndex]) ? matrix[rowIndex] : [];
    if (raw.every(isBlank)) continue;
    const parsed = { __rowNumber: rowIndex + 1 };
    for (const col of spec.columns) {
      const value = raw[indexByHeader.get(col.header)];
      const normalized = normalizeCell(value, col);
      if (normalized.error) {
        errors.push(issue(spec.name, rowIndex + 1, col.header, 'INVALID_VALUE', `「${col.header}」${normalized.error}`));
        parsed[col.field] = null;
      } else {
        parsed[col.field] = normalized.value;
      }
      if (col.required && parsed[col.field] == null) {
        errors.push(issue(spec.name, rowIndex + 1, col.header, 'REQUIRED_VALUE', `必填列「${col.header}」不能为空`));
      }
    }
    rows.push(parsed);
  }

  const keys = new Map();
  for (const row of rows) {
    const key = JSON.stringify(spec.naturalKey.map((field) => databaseKeyPart(row[field])));
    if (keys.has(key)) {
      errors.push(issue(spec.name, row.__rowNumber, null, 'DUPLICATE_NATURAL_KEY', `自然键与第 ${keys.get(key)} 行重复`));
    } else {
      keys.set(key, row.__rowNumber);
    }
  }
  return rows;
}

function addReferenceErrors(sheets, errors, sheetName, field, targetSheet, targetField) {
  const valid = new Set((sheets[targetSheet] || [])
    .map((row) => databaseKeyPart(row[targetField]))
    .filter((value) => value != null));
  for (const row of sheets[sheetName] || []) {
    if (row[field] != null && !valid.has(databaseKeyPart(row[field]))) {
      errors.push(issue(sheetName, row.__rowNumber, field, 'UNKNOWN_REFERENCE', `${field} 引用的 ${targetSheet}.${targetField} 不存在：${row[field]}`));
    }
  }
}

function addCycleErrors(sheets, errors, sheetName, keyField, parentField) {
  const parentByKey = new Map((sheets[sheetName] || []).map((row) => [
    databaseKeyPart(row[keyField]),
    databaseKeyPart(row[parentField]),
  ]));
  for (const row of sheets[sheetName] || []) {
    const seen = new Set([databaseKeyPart(row[keyField])]);
    let current = databaseKeyPart(row[parentField]);
    while (current != null) {
      if (seen.has(current)) {
        errors.push(issue(sheetName, row.__rowNumber, parentField, 'REFERENCE_CYCLE', `${parentField} 形成循环引用`));
        break;
      }
      seen.add(current);
      current = parentByKey.get(current) ?? null;
    }
  }
}

function utcDateDiff(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return (end - start) / 86400000;
}

function addExtensionChainErrors(sheets, errors) {
  const mainByTrial = new Map();
  for (const row of sheets['30_售前试用'] || []) {
    const key = databaseKeyPart(row.trial_code);
    if (key != null) mainByTrial.set(key, row);
  }

  const extensionsByTrial = new Map();
  const invalidChainKeys = new Set();
  for (const row of sheets['33_试用延期'] || []) {
    const key = databaseKeyPart(row.trial_code);
    if (key == null) continue;
    if (row.previous_expiry_date == null || row.new_expiry_date == null
        || row.additional_days == null || row.approved_at == null || row.request_key == null) {
      invalidChainKeys.add(key);
      continue;
    }
    if (!extensionsByTrial.has(key)) extensionsByTrial.set(key, []);
    extensionsByTrial.get(key).push(row);
  }

  for (const [trialKey, main] of mainByTrial) {
    if (main.base_expiry_date == null || main.current_expiry_date == null
        || main.total_extension_days == null || invalidChainKeys.has(trialKey)) continue;

    const extensions = [...(extensionsByTrial.get(trialKey) || [])].sort((left, right) => (
      left.previous_expiry_date.localeCompare(right.previous_expiry_date)
      || left.approved_at.localeCompare(right.approved_at)
      || left.request_key.localeCompare(right.request_key)
    ));
    let expectedPrevious = main.base_expiry_date;
    let totalDays = 0;

    for (const extension of extensions) {
      const actualDays = utcDateDiff(extension.previous_expiry_date, extension.new_expiry_date);
      if (actualDays !== extension.additional_days) {
        errors.push(issue(
          '33_试用延期',
          extension.__rowNumber,
          'additional_days',
          'INVALID_EXTENSION_DAY_COUNT',
          '延期天数必须等于延期前后日期差',
        ));
      }
      if (extension.previous_expiry_date !== expectedPrevious) {
        errors.push(issue(
          '33_试用延期',
          extension.__rowNumber,
          'previous_expiry_date',
          'BROKEN_EXTENSION_CHAIN',
          '延期流水必须从原始到期日开始并与上一条到期日期连续',
        ));
      }
      expectedPrevious = extension.new_expiry_date;
      totalDays += extension.additional_days;
    }

    if (totalDays !== main.total_extension_days || expectedPrevious !== main.current_expiry_date) {
      errors.push(issue(
        '30_售前试用',
        main.__rowNumber,
        'total_extension_days',
        'EXTENSION_SUMMARY_MISMATCH',
        '累计延期天数或当前到期日期与延期流水不一致',
      ));
    }
  }
}

function workbookColumnHeader(sheetName, field) {
  return ADMIN_DATA_WORKBOOK_SCHEMA
    .find((sheet) => sheet.name === sheetName)
    ?.columns.find((columnSpec) => columnSpec.field === field)
    ?.header || field;
}

function addReportingCutoffErrors(sheets, errors, reportingDate) {
  const reportingMonth = reportingDate.slice(0, 7);
  for (const { sheet, field } of ACTUAL_MONTH_CUTOFF_FIELDS) {
    const header = workbookColumnHeader(sheet, field);
    for (const row of sheets[sheet] || []) {
      if (row[field] != null && row[field] > reportingMonth) {
        errors.push(issue(
          sheet,
          row.__rowNumber,
          header,
          'ACTUAL_MONTH_AFTER_REPORTING_CUTOFF',
          `已发生事实「${header}」为 ${row[field]}，晚于北京时间报告截止日 ${reportingDate}（D-1）所在月份；实际月份最多为 ${reportingMonth}，未来月份只能维护目标或成本计划。`,
        ));
      }
    }
  }

  const addFactErrors = (rules, code) => {
    for (const { sheet, field } of rules) {
      const header = workbookColumnHeader(sheet, field);
      for (const row of sheets[sheet] || []) {
        const factDate = row[field]?.slice(0, 10);
        if (factDate && factDate > reportingDate) {
          errors.push(issue(
            sheet,
            row.__rowNumber,
            header,
            code,
            `已发生事实「${header}」为 ${row[field]}，晚于北京时间报告截止日 ${reportingDate}（D-1）；全量恢复只能导入截至该日已发生的事实。`,
          ));
        }
      }
    }
  };
  addFactErrors(FACT_DATE_CUTOFF_FIELDS, 'FACT_DATE_AFTER_REPORTING_CUTOFF');
  addFactErrors(FACT_EVENT_CUTOFF_FIELDS, 'FACT_EVENT_AFTER_REPORTING_CUTOFF');
}

function addBusinessRuleErrors(sheets, errors, reportingDate) {
  addReportingCutoffErrors(sheets, errors, reportingDate);
  addCycleErrors(sheets, errors, '01_组织', 'department_code', 'parent_department_code');
  addCycleErrors(sheets, errors, '03_渠道', 'channel_key', 'parent_channel_key');

  const refs = [
    ['01_组织', 'parent_department_code', '01_组织', 'department_code'],
    ['02_人员', 'department_code', '01_组织', 'department_code'],
    ['02_人员', 'channel_key', '03_渠道', 'channel_key'],
    ['03_渠道', 'parent_channel_key', '03_渠道', 'channel_key'],
    ['04_渠道来源', 'channel_key', '03_渠道', 'channel_key'],
    ['10_组织目标', 'department_code', '01_组织', 'department_code'],
    ['11_组织实际', 'department_code', '01_组织', 'department_code'],
    ['11_组织实际', 'channel_key', '03_渠道', 'channel_key'],
    ['12_渠道成本', 'channel_key', '03_渠道', 'channel_key'],
    ['13_人力成本', 'department_code', '01_组织', 'department_code'],
    ['20_公司月回款', 'channel_key', '03_渠道', 'channel_key'],
    ['21_自营订单', 'staff_code', '02_人员', 'staff_code'],
    ['21_自营订单', 'channel_key', '03_渠道', 'channel_key'],
    ['21_自营订单', 'source_code', '04_渠道来源', 'source_code'],
    ['21_自营订单', 'version_key', '05_产品版本', 'version_key'],
    ['22_回款日报', 'channel_key', '03_渠道', 'channel_key'],
    ['22_回款日报', 'staff_code', '02_人员', 'staff_code'],
    ['22_回款日报', 'department_code', '01_组织', 'department_code'],
    ['22_回款日报', 'version_key', '05_产品版本', 'version_key'],
    ['23_开户日报', 'channel_key', '03_渠道', 'channel_key'],
    ['23_开户日报', 'staff_code', '02_人员', 'staff_code'],
    ['24_版本销售', 'version_key', '05_产品版本', 'version_key'],
    ['24_版本销售', 'channel_key', '03_渠道', 'channel_key'],
    ['25_续费日报', 'channel_key', '03_渠道', 'channel_key'],
    ['25_续费日报', 'version_key', '05_产品版本', 'version_key'],
    ['26_交付订单', 'engineer_staff_code', '02_人员', 'staff_code'],
    ['30_售前试用', 'channel_key', '03_渠道', 'channel_key'],
    ['30_售前试用', 'config_owner_staff_code', '02_人员', 'staff_code'],
    ['30_售前试用', 'expected_version_key', '05_产品版本', 'version_key'],
    ['30_售前试用', 'purchased_version_key', '05_产品版本', 'version_key'],
    ['31_试用行为', 'trial_code', '30_售前试用', 'trial_code'],
    ['32_试用归属', 'trial_code', '30_售前试用', 'trial_code'],
    ['32_试用归属', 'channel_key', '03_渠道', 'channel_key'],
    ['32_试用归属', 'staff_code', '02_人员', 'staff_code'],
    ['33_试用延期', 'trial_code', '30_售前试用', 'trial_code'],
  ];
  refs.forEach((args) => addReferenceErrors(sheets, errors, ...args));

  for (const row of sheets['20_公司月回款'] || []) {
    const channelRequired = row.record_level === 'channel';
    if (channelRequired !== (row.channel_key != null)) {
      errors.push(issue('20_公司月回款', row.__rowNumber, 'channel_key', 'INVALID_SCOPE', 'channel 层级必须填写渠道键，total/structure 层级必须留空'));
    }
    if (row.refund_amount_yuan > row.gross_amount_yuan) {
      errors.push(issue('20_公司月回款', row.__rowNumber, 'refund_amount_yuan', 'INVALID_AMOUNT', '退款金额不能大于毛回款'));
    }
  }
  const companyMonths = new Map();
  for (const row of sheets['20_公司月回款'] || []) {
    if (!companyMonths.has(row.year_month)) companyMonths.set(row.year_month, []);
    companyMonths.get(row.year_month).push(row);
  }
  for (const [month, rows] of companyMonths) {
    if (rows.filter((row) => row.record_level === 'total').length !== 1) {
      errors.push(issue('20_公司月回款', null, 'record_level', 'MISSING_TOTAL', `${month} 必须且只能有一条 total 记录`));
    }
  }
  for (const row of sheets['25_续费日报'] || []) {
    if (row.renewed_count > row.due_count) {
      errors.push(issue('25_续费日报', row.__rowNumber, 'renewed_count', 'INVALID_COUNT', '已续客户数不能大于到期客户数'));
    }
  }
  for (const row of sheets['23_开户日报'] || []) {
    if (isProtectedToken(row.opening_metric_type, EXTERNAL_COMPUTE_OPENING)) {
      errors.push(issue('23_开户日报', row.__rowNumber, 'opening_metric_type', 'RESERVED_VALUE', '外部算力开户数据由同步任务维护，不能通过工作簿导入'));
    }
  }
  for (const row of sheets['30_售前试用'] || []) {
    if (row.current_expiry_date != null && row.base_expiry_date != null
        && row.current_expiry_date < row.base_expiry_date) {
      errors.push(issue('30_售前试用', row.__rowNumber, 'current_expiry_date', 'INVALID_DATE_RANGE', '当前到期日期不能早于原始到期日期'));
    }
  }
  for (const row of sheets['32_试用归属'] || []) {
    if (row.ended_at != null && row.ended_at < row.assigned_at) {
      errors.push(issue('32_试用归属', row.__rowNumber, 'ended_at', 'INVALID_DATE_RANGE', '结束时间不能早于接手时间'));
    }
  }
  for (const row of sheets['33_试用延期'] || []) {
    if (row.new_expiry_date != null && row.previous_expiry_date != null
        && row.new_expiry_date <= row.previous_expiry_date) {
      errors.push(issue('33_试用延期', row.__rowNumber, 'new_expiry_date', 'INVALID_DATE_RANGE', '延期后到期日必须晚于延期前到期日'));
    }
  }
  addExtensionChainErrors(sheets, errors);
}

export function validateAdminDataWorkbookMatrices(
  sheetNames,
  matrices,
  { reportingDate = chinaReportingDateKey() } = {},
) {
  const normalizedReportingDate = excelDate(reportingDate);
  if (!normalizedReportingDate) {
    throw new TypeError('reportingDate 必须是有效的 YYYY-MM-DD 日期');
  }
  const errors = [];
  const incomingNames = Array.isArray(sheetNames) ? sheetNames : [];
  const nameCounts = new Map();
  incomingNames.forEach((name) => nameCounts.set(name, (nameCounts.get(name) || 0) + 1));
  for (const [name, count] of nameCounts) {
    if (count > 1) errors.push(issue(name, null, null, 'DUPLICATE_SHEET', `工作表「${name}」重复`));
  }
  ADMIN_DATA_SHEET_NAMES.filter((name) => !nameCounts.has(name)).forEach((name) => {
    errors.push(issue(
      name,
      null,
      null,
      'MISSING_SHEET',
      `当前工作簿不是完整的 ${WORKBOOK_TEMPLATE_VERSION} 模板，缺少必需工作表「${name}」；请下载最新版后迁移数据`,
    ));
  });
  incomingNames.filter((name) => !ADMIN_DATA_SHEET_NAMES.includes(name)).forEach((name) => {
    errors.push(issue(name, null, null, 'UNKNOWN_SHEET', `存在未知工作表「${name}」`));
  });

  const sheets = {};
  const rowCounts = {};
  for (const spec of ADMIN_DATA_WORKBOOK_SCHEMA) {
    sheets[spec.name] = validateSheetMatrix(spec, matrices?.[spec.name], errors);
    rowCounts[spec.name] = sheets[spec.name].length;
  }
  const info = new Map((sheets['00_说明'] || []).map((row) => [row.field, row.value]));
  const templateVersion = info.get('template_version') || null;
  if (templateVersion !== WORKBOOK_TEMPLATE_VERSION) {
    errors.push(issue(
      '00_说明',
      null,
      '值',
      'VERSION_MISMATCH',
      `已拒绝旧版模板：完整导入仅支持 ${WORKBOOK_TEMPLATE_VERSION}（含 26_交付订单），当前为 ${templateVersion || '空'}；请下载最新版后迁移数据`,
    ));
  }
  addBusinessRuleErrors(sheets, errors, normalizedReportingDate);
  return { valid: errors.length === 0, templateVersion, sheets, rowCounts, errors };
}
