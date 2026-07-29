import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createDailyDataRequestKey,
  defaultDailyDataDate,
  executeDailyDataChanges,
  executeDailyDataUndo,
  loadDailyDataCalendar,
  loadDailyDataChangeByRequestKey,
  loadDailyDataChanges,
  loadDailyDataMeta,
  loadDailyDataRows,
  previewDailyDataChanges,
  previewDailyDataUndo,
  shiftDateKey,
  chinaDateKey,
} from '../data/dailyDataCorrectionApi';
import AccessibleDialog from './AccessibleDialog';
import GlassSelect from './GlassSelect';
import './AdminSystem.css';
import './DailyDataCorrectionPage.css';

const PAGE_SIZE = 100;
const HISTORY_PAGE_SIZE = 50;
const CALENDAR_DATASET_SHORT_LABELS = Object.freeze({
  revenue_daily: '款',
  revenue_order: '单',
  opening_daily: '户',
  version_sales_daily: '版',
  renewal_daily: '续',
  delivery_order: '交',
});

const OWNERSHIP_LEVEL_OPTIONS = [
  { value: 'personal', label: '归个人' },
  { value: 'dept_public', label: '部门公共' },
  { value: 'company_public', label: '公司公共' },
  { value: 'pending', label: '待归属' },
];

const FALLBACK_DATASETS = [
  {
    key: 'revenue_daily',
    label: '回款日报',
    dateField: 'stat_date',
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'department_code', 'version_key', 'order_type'],
    authorityMessage: '仅在本年度没有公司月回款和回款订单时，经营看板才采用本表。',
    fields: [
      { key: 'stat_date', label: '统计日期', type: 'date', required: true },
      { key: 'channel_key', label: '渠道', type: 'dimension', optionsSource: 'channels' },
      { key: 'staff_code', label: '人员', type: 'dimension', optionsSource: 'staff' },
      { key: 'department_code', label: '组织', type: 'dimension', optionsSource: 'departments' },
      { key: 'version_key', label: '版本', type: 'dimension', optionsSource: 'versions' },
      { key: 'order_type', label: '订单类型', type: 'string', required: true, maxLength: 20 },
      { key: 'recovered_amount_yuan', label: '回款金额（元）', type: 'decimal', required: true },
      { key: 'actual_opening_count', label: '实际开户数', type: 'integer', min: 0, required: true, default: 0 },
      { key: 'order_count', label: '订单数', type: 'integer', min: 0, required: true, default: 0 },
      { key: 'ownership_level', label: '业绩归属', type: 'enum', options: OWNERSHIP_LEVEL_OPTIONS },
      { key: 'attribution_note', label: '归属说明', type: 'string', maxLength: 255 },
    ],
  },
  {
    key: 'revenue_order',
    label: '回款订单',
    dateField: 'stat_date',
    naturalKey: ['order_no'],
    authorityMessage: '若本年度已录入公司月回款，经营看板会优先采用公司月回款。',
    fields: [
      { key: 'stat_date', label: '统计日期', type: 'date', required: true },
      { key: 'order_no', label: '订单号', type: 'string', required: true, immutable: true, maxLength: 100 },
      { key: 'customer_name', label: '客户', type: 'string', maxLength: 255 },
      { key: 'staff_code', label: '销售', type: 'dimension', optionsSource: 'staff' },
      { key: 'channel_key', label: '渠道', type: 'dimension', optionsSource: 'channels' },
      { key: 'source_code', label: '渠道来源', type: 'dimension', optionsSource: 'channelSources' },
      { key: 'version_key', label: '版本', type: 'dimension', optionsSource: 'versions' },
      { key: 'sales_amount_yuan', label: '销售金额（元）', type: 'decimal', required: true },
      { key: 'price_amount_yuan', label: '订单价格（元）', type: 'decimal', min: 0, required: true },
      { key: 'refund_amount_yuan', label: '退款（元）', type: 'decimal', min: 0, required: true, default: '0.00' },
      { key: 'order_type', label: '订单类型', type: 'enum', required: true, options: ['self_operated', 'new', 'renewal', 'refund', 'trial', 'recharge'] },
      { key: 'department_code', label: '归属组织', type: 'dimension', optionsSource: 'departments' },
      { key: 'ownership_level', label: '业绩归属', type: 'enum', options: OWNERSHIP_LEVEL_OPTIONS },
      { key: 'attribution_note', label: '归属说明', type: 'string', maxLength: 255 },
      { key: 'remark', label: '备注', type: 'string', maxLength: 16000 },
    ],
  },
  {
    key: 'opening_daily',
    label: '开户日报',
    dateField: 'stat_date',
    naturalKey: ['stat_date', 'channel_key', 'staff_code', 'opening_metric_type'],
    authorityMessage: '这里只维护业务开户；外部积分同步产生的开户数据不在本页显示，也不会被修改。',
    fields: [
      { key: 'stat_date', label: '统计日期', type: 'date', required: true },
      { key: 'channel_key', label: '渠道', type: 'dimension', optionsSource: 'channels' },
      { key: 'staff_code', label: '人员', type: 'dimension', optionsSource: 'staff' },
      { key: 'opening_count', label: '开户数', type: 'integer', min: 0, required: true },
      { key: 'opening_metric_type', label: '开户指标类型', type: 'string', required: true, maxLength: 30 },
    ],
  },
  {
    key: 'version_sales_daily',
    label: '版本销售',
    dateField: 'stat_date',
    naturalKey: ['stat_date', 'version_key', 'channel_key'],
    authorityMessage: '版本套数和回款按所选业务日期写入；环比由看板重新计算。',
    fields: [
      { key: 'stat_date', label: '统计日期', type: 'date', required: true, immutable: true },
      { key: 'version_key', label: '版本', type: 'dimension', optionsSource: 'versions', required: true, immutable: true },
      { key: 'channel_key', label: '渠道', type: 'dimension', optionsSource: 'channels', immutable: true },
      { key: 'units', label: '销售套数', type: 'integer', min: 0, required: true },
      { key: 'recovered_amount_yuan', label: '回款金额（元）', type: 'decimal', required: true },
      { key: 'mom_rate', label: '环比（%）', type: 'decimal' },
    ],
  },
  {
    key: 'renewal_daily',
    label: '续费日报',
    dateField: 'stat_date',
    naturalKey: ['stat_date', 'channel_key', 'version_key'],
    authorityMessage: '续费率由到期数和已续数重新计算；已续数不能大于到期数。',
    fields: [
      { key: 'stat_date', label: '统计日期', type: 'date', required: true },
      { key: 'channel_key', label: '渠道', type: 'dimension', optionsSource: 'channels' },
      { key: 'version_key', label: '版本', type: 'dimension', optionsSource: 'versions' },
      { key: 'due_count', label: '到期数', type: 'integer', min: 0, required: true },
      { key: 'renewed_count', label: '已续数', type: 'integer', min: 0, required: true },
      { key: 'renewal_amount_yuan', label: '续费金额（元）', type: 'decimal', min: 0, required: true },
    ],
  },
  {
    key: 'delivery_order',
    label: '交付订单',
    dateField: 'delivery_date',
    naturalKey: ['delivery_order_code'],
    authorityMessage: '每行代表一笔交付订单，保存后交付人效和订单价值会重新计算。',
    fields: [
      { key: 'delivery_order_code', label: '交付订单编码', type: 'string', required: true, immutable: true, maxLength: 100 },
      { key: 'delivery_date', label: '交付日期', type: 'date', required: true },
      { key: 'engineer_staff_code', label: '实施工程师', type: 'dimension', optionsSource: 'staff', required: true },
      { key: 'customer_name', label: '客户', type: 'string', maxLength: 200 },
      { key: 'order_price_yuan', label: '订单价值（元）', type: 'decimal', min: 0, required: true },
      { key: 'knowledge_base_configured', label: '知识库已配置', type: 'boolean', required: true, default: true },
    ],
  },
];

function formatBusinessDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return String(value || '');
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isBlank(value) {
  return value == null || String(value).trim() === '';
}

function sameValue(left, right) {
  if (left == null && right == null) return true;
  if (typeof left === 'boolean' || typeof right === 'boolean') return Boolean(left) === Boolean(right);
  return String(left ?? '') === String(right ?? '');
}

function valuesEqual(left = {}, right = {}, fields = []) {
  return fields.every((field) => sameValue(left[field.key], right[field.key]));
}

function normalizeOption(item) {
  if (item == null) return null;
  if (typeof item !== 'object') return { value: String(item), label: String(item) };
  const value = item.value ?? item.code ?? item.key ?? item.id
    ?? item.channel_key ?? item.staff_code ?? item.department_code ?? item.version_key ?? item.source_code;
  if (value == null) return null;
  const label = item.label ?? item.name ?? item.title
    ?? item.channel_name ?? item.staff_name ?? item.department_name ?? item.version_name ?? item.source_name
    ?? value;
  return { value: String(value), label: String(label) };
}

function normalizeField(field) {
  return {
    ...field,
    key: String(field.key ?? field.name ?? field.field ?? ''),
    label: String(field.label ?? field.title ?? field.key ?? field.name ?? ''),
    type: String(field.type || 'string'),
    editable: field.editable !== false,
    required: field.required === true,
    options: (field.options || []).map(normalizeOption).filter(Boolean),
  };
}

function normalizeDatasets(meta) {
  const sourceDatasets = Array.isArray(meta?.datasets)
    ? meta.datasets
    : Object.entries(meta?.datasets || {}).map(([key, value]) => ({ key, ...(value || {}) }));
  const sourceByKey = new Map(sourceDatasets.map((dataset) => [String(dataset.key), dataset]));
  return FALLBACK_DATASETS.map((fallback) => {
    const source = sourceByKey.get(fallback.key) || {};
    const sourceFields = new Map((Array.isArray(source.fields) ? source.fields : [])
      .map((field) => [String(field?.key ?? field?.name ?? ''), field]));
    // The fallback list is the product-level allowlist. Service metadata may describe
    // storage/raw/source columns, but those must never become editable UI fields.
    const fields = fallback.fields.map((fallbackField) => {
      const serviceField = sourceFields.get(fallbackField.key) || {};
      return normalizeField({
        ...fallbackField,
        ...serviceField,
        key: fallbackField.key,
        immutable: fallbackField.immutable === true || serviceField.immutable === true,
        editable: fallbackField.editable !== false && serviceField.editable !== false,
        maxLength: serviceField.maxLength ?? fallbackField.maxLength,
        // 产品白名单可为枚举提供带中文 label 的选项；服务端仅回传合法值列表时不覆盖显示文案。
        options: fallbackField.options?.length ? fallbackField.options : serviceField.options,
      });
    });
    return {
      ...fallback,
      ...source,
      key: fallback.key,
      label: source.label || fallback.label,
      fields,
      naturalKey: Array.isArray(source.naturalKey) && source.naturalKey.length
        ? source.naturalKey.filter((key) => fields.some((field) => field.key === key))
        : fallback.naturalKey,
      editable: source.editable !== false && source.readOnly !== true,
      authorityMessage: source.authorityMessage
        || source.authority?.message
        || source.sourcePolicy?.message
        || source.readOnlyReason
        || fallback.authorityMessage,
    };
  });
}

function optionSource(meta, field) {
  if (field.options?.length) return field.options;
  const key = field.optionsSource;
  if (!key) return [];
  const raw = meta?.options?.[key]
    ?? meta?.references?.[key]
    ?? meta?.[key]
    ?? [];
  return (Array.isArray(raw) ? raw : Object.entries(raw).map(([value, label]) => ({ value, label })))
    .map(normalizeOption)
    .filter(Boolean);
}

function normalizeRow(row, index) {
  const rowId = row?.rowId ?? row?.recordUid ?? row?.record_uid ?? row?.id ?? `row-${index}`;
  const metadataKeys = new Set([
    'rowId', 'recordUid', 'record_uid', 'id', 'etag', 'version', 'source', 'editable',
    'pendingExcelSync', 'changedAt', 'changedBy', 'readOnlyReason', 'authority', 'values',
  ]);
  const fallbackValues = Object.fromEntries(Object.entries(row || {}).filter(([key]) => !metadataKeys.has(key)));
  return {
    rowId: String(rowId),
    etag: String(row?.etag ?? row?.version ?? ''),
    source: row?.source ?? '',
    editable: row?.editable !== false,
    readOnlyReason: row?.readOnlyReason || row?.read_only_reason || '',
    authority: row?.authority ?? null,
    pendingExcelSync: row?.pendingExcelSync === true,
    changedAt: row?.changedAt ?? null,
    changedBy: row?.changedBy ?? null,
    values: { ...(row?.values || fallbackValues) },
  };
}

function normalizeRowsPayload(payload) {
  const rows = Array.isArray(payload?.rows) ? payload.rows : (Array.isArray(payload?.items) ? payload.items : []);
  return {
    rows: rows.map(normalizeRow),
    generation: String(payload?.generation ?? payload?.etag ?? ''),
    nextCursor: String(payload?.nextCursor ?? payload?.next_cursor ?? ''),
    total: Number(payload?.total ?? payload?.rowCount ?? payload?.count),
    editable: payload?.editable !== false && payload?.readOnly !== true,
    readOnlyReason: payload?.readOnlyReason || payload?.read_only_reason || payload?.reason || '',
    authority: payload?.authority ?? null,
  };
}

function authorityGuidance(authority, reason, fallback) {
  if (authority === 'company_monthly') {
    return `${reason || '本年度由公司月回款作为权威来源'}。请到“全量数据管理”下载最新版模板，在“20_公司月回款”中修正后重新导入；本页不会保存。`;
  }
  if (authority === 'order') return `${reason || '本年度由回款订单作为权威来源'}。请切换到“回款订单”标签修正。`;
  if (authority === 'daily') return `${reason || '本年度由回款日报作为权威来源'}。请切换到“回款日报”标签修正。`;
  return reason || fallback;
}

function createLocalId() {
  return `new-${createDailyDataRequestKey()}`;
}

function defaultValues(fields) {
  return Object.fromEntries(fields.filter((field) => field.editable !== false).map((field) => {
    if (field.defaultValue != null) return [field.key, field.defaultValue];
    if (field.default != null) return [field.key, field.default];
    if (field.type === 'boolean') return [field.key, false];
    return [field.key, ''];
  }));
}

function projectDraftValues(dataset, values = {}) {
  return Object.fromEntries(dataset.fields
    .filter((field) => field.editable !== false)
    .map((field) => [field.key, values[field.key] ?? '']));
}

function draftList(drafts) {
  return Object.values(drafts).flatMap((items) => items || []);
}

function normalizeSummary(summary = {}, changes = []) {
  const actionCounts = { insert: 0, update: 0, delete: 0 };
  (Array.isArray(changes) ? changes : []).forEach((change) => {
    const action = change?.action || change?.operation;
    if (action in actionCounts) actionCounts[action] += 1;
  });
  return {
    insert: Number(summary.insert ?? summary.inserted ?? summary.added ?? summary.create ?? actionCounts.insert),
    update: Number(summary.update ?? summary.updated ?? summary.modified ?? actionCounts.update),
    delete: Number(summary.delete ?? summary.deleted ?? summary.removed ?? actionCounts.delete),
    amountImpactYuan: String(summary.amountImpactYuan ?? summary.amount_impact_yuan ?? summary.amountImpact?.total ?? '0.00'),
  };
}

function formatSignedYuan(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? '0.00').trim());
  if (!match) return String(value ?? '—');
  const integer = match[2].replace(/^0+(?=\d)/, '');
  const fraction = (match[3] || '').padEnd(2, '0');
  const nonZero = !/^0+$/.test(integer) || !/^0+$/.test(fraction);
  const sign = match[1] === '-' ? '−' : (nonZero ? '+' : '');
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}

function summaryTotal(summary) {
  return Number(summary?.insert || 0) + Number(summary?.update || 0) + Number(summary?.delete || 0);
}

function isConfirmedMutation(payload) {
  const item = payload?.item || payload;
  const status = String(item?.status || '').toLowerCase();
  const committed = ['committed', 'completed', 'success', 'executed', 'undone', 'reverted'].includes(status);
  const hasChangeRecord = Boolean(item?.changeId || item?.changeSetId || item?.change_set_id);
  return committed || (hasChangeRecord && (payload?.found === true || payload?.ok === true));
}

function diffRows(preview) {
  const raw = Array.isArray(preview?.diffs)
    ? preview.diffs
    : (Array.isArray(preview?.changes) ? preview.changes : []);
  return raw.flatMap((diff, index) => {
    const fields = Array.isArray(diff?.fields)
      ? diff.fields
      : (Array.isArray(diff?.diff) ? diff.diff : []);
    if (fields.length) {
      return fields.map((field, fieldIndex) => ({
        key: `${diff.dataset || index}-${diff.rowId || diff.recordUid || index}-${field.key || field.field || fieldIndex}`,
        dataset: diff.dataset,
        action: diff.action || diff.operation,
        record: diff.recordLabel || diff.rowId || diff.recordUid || '记录',
        field: field.label || field.fieldLabel || field.key || field.field || '字段',
        before: field.before,
        after: field.after,
      }));
    }
    return [{
      key: `${diff.dataset || index}-${diff.rowId || diff.recordUid || index}-${diff.field || index}`,
      dataset: diff.dataset,
      action: diff.action || diff.operation,
      record: diff.recordLabel || diff.rowId || diff.recordUid || '记录',
      field: diff.fieldLabel || diff.field || '整行',
      before: diff.before,
      after: diff.after,
    }];
  });
}

function warningText(warning) {
  if (typeof warning === 'string') return warning;
  if (warning?.message || warning?.reason) return warning.message || warning.reason;
  if (warning?.authority) {
    const labels = { company_monthly: '公司月回款', order: '回款订单', daily: '回款日报' };
    return `${warning.year ? `${warning.year}年` : '当前年度'}权威来源：${labels[warning.authority] || warning.authority}`;
  }
  return '服务端提示本次修改需要额外核对。';
}

function previewWarnings(preview) {
  const direct = Array.isArray(preview?.warnings) ? preview.warnings : [];
  const nested = (Array.isArray(preview?.changes) ? preview.changes : [])
    .flatMap((change) => (Array.isArray(change?.warnings) ? change.warnings : []));
  return [...direct, ...nested];
}

function displayDiffValue(value) {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') return value.label || value.name || JSON.stringify(value);
  return String(value);
}

function csvCell(value) {
  const text = String(value ?? '').replaceAll('\0', '').replaceAll('"', '""');
  const hardened = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${hardened}"`;
}

function downloadCsv(rows, filename) {
  const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function isValidBusinessDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function decimalToScaledInteger(value, scale) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) return null;
  const fraction = (match[3] || '').padEnd(scale, '0');
  if (fraction.length > scale) return null;
  const magnitude = BigInt(`${match[2]}${fraction || ''}`);
  return match[1] ? -magnitude : magnitude;
}

function fieldValidationMessage(field, value, { today, minimumDate }) {
  if (field.required && isBlank(value)) return `${field.label}不能为空`;
  if (isBlank(value)) return '';
  const text = String(value).trim();
  if (field.maxLength != null && Array.from(text).length > Number(field.maxLength)) {
    return `${field.label}不能超过 ${field.maxLength} 个字符`;
  }
  if (field.type === 'date') {
    if (!isValidBusinessDate(text)) return `${field.label}必须是有效日期`;
    if (minimumDate && text < minimumDate) return `${field.label}不能早于 ${minimumDate}`;
    if (today && text > today) return `${field.label}不能晚于北京时间今天`;
  }
  if (field.type === 'integer') {
    if (!/^-?\d+$/.test(text)) return `${field.label}必须是整数`;
    const integer = BigInt(text);
    if (field.min != null && integer < BigInt(String(field.min))) return `${field.label}不能小于 ${field.min}`;
    if (field.max != null && integer > BigInt(String(field.max))) return `${field.label}不能大于 ${field.max}`;
  }
  if (field.type === 'decimal') {
    const scale = Number(field.scale ?? 2);
    const decimal = decimalToScaledInteger(text, scale);
    if (decimal == null) return `${field.label}必须是最多 ${scale} 位小数的十进制数`;
    const minimum = field.min == null ? null : decimalToScaledInteger(field.min, scale);
    const maximum = field.max == null ? null : decimalToScaledInteger(field.max, scale);
    if (minimum != null && decimal < minimum) return `${field.label}不能小于 ${field.min}`;
    if (maximum != null && decimal > maximum) return `${field.label}不能大于 ${field.max}`;
  }
  if (field.type === 'boolean' && ![true, false, 'true', 'false'].includes(value)) {
    return `${field.label}必须选择是或否`;
  }
  if (field.type === 'enum' && field.options?.length
    && !field.options.some((option) => option.value === text)) {
    return `${field.label}不在允许选项中`;
  }
  return '';
}

function validateReason(value) {
  const length = Array.from(String(value || '').trim()).length;
  if (length < 5) return '修改原因至少填写 5 个字';
  if (length > 500) return '修改原因不能超过 500 个字';
  return '';
}

function validateDrafts(datasets, drafts, pages, { today, minimumDate }) {
  const errors = {};
  datasets.forEach((dataset) => {
    const changes = drafts[dataset.key] || [];
    changes.forEach((change) => {
      if (change.action === 'delete') return;
      const rowErrors = {};
      dataset.fields.forEach((field) => {
        const value = change.values?.[field.key];
        const message = fieldValidationMessage(field, value, { today, minimumDate });
        if (message) rowErrors[field.key] = message;
      });
      if (dataset.key === 'renewal_daily') {
        const due = Number(change.values?.due_count);
        const renewed = Number(change.values?.renewed_count);
        if (Number.isFinite(due) && Number.isFinite(renewed) && renewed > due) {
          rowErrors.renewed_count = '已续数不能大于到期数';
        }
      }
      if (Object.keys(rowErrors).length) errors[change.clientId || change.rowId] = rowErrors;
    });

    const changeByRowId = new Map(changes.filter((change) => change.rowId).map((change) => [change.rowId, change]));
    const finalRows = (pages[dataset.key]?.rows || []).flatMap((row) => {
      const change = changeByRowId.get(row.rowId);
      if (change?.action === 'delete') return [];
      return [{
        id: row.rowId,
        touched: Boolean(change),
        values: change?.action === 'update' ? { ...row.values, ...change.values } : row.values,
      }];
    });
    changes.filter((change) => change.action === 'insert').forEach((change) => {
      finalRows.push({ id: change.clientId, touched: true, values: change.values || {} });
    });
    const naturalKey = (dataset.naturalKey || []).filter((key) => dataset.fields.some((field) => field.key === key));
    const seen = new Map();
    finalRows.forEach((row) => {
      if (!naturalKey.length) return;
      const signature = naturalKey.map((key) => {
        const value = row.values?.[key];
        return value == null || value === '' ? '<NULL>' : String(value).trim().toLocaleLowerCase('en-US');
      }).join('\u001f');
      const previous = seen.get(signature);
      if (!previous) {
        seen.set(signature, row);
        return;
      }
      [previous, row].filter((item) => item.touched).forEach((item) => {
        const rowErrors = { ...(errors[item.id] || {}) };
        naturalKey.forEach((key) => {
          rowErrors[key] = '与当前日期的另一行稳定业务键重复';
        });
        errors[item.id] = rowErrors;
      });
    });
  });
  return errors;
}

function monthGrid(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return [];
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

function shiftMonth(monthKey, offset) {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return monthKey;
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

function shiftCalendarDateByMonth(dateKey, offset) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const targetMonth = new Date(Date.UTC(year, month - 1 + offset, 1));
  const targetYear = targetMonth.getUTCFullYear();
  const targetMonthNumber = targetMonth.getUTCMonth() + 1;
  const finalDay = Math.min(day, new Date(Date.UTC(targetYear, targetMonthNumber, 0)).getUTCDate());
  return `${targetYear}-${String(targetMonthNumber).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

function normalizeCalendar(payload) {
  const source = payload?.days ?? payload?.items ?? payload?.dates ?? payload ?? [];
  if (Array.isArray(source)) {
    return new Map(source.map((day) => {
      if (typeof day === 'string') return [day, { date: day, count: 0 }];
      const date = day.date || day.day || day.businessDate;
      return [date, { ...day, date, count: Number(day.count ?? day.rowCount ?? day.total ?? 0) }];
    }).filter(([date]) => date));
  }
  return new Map(Object.entries(source || {}).map(([date, value]) => [
    date,
    typeof value === 'object' ? { date, ...value } : { date, count: Number(value || 0) },
  ]));
}

function calendarDatasetStatus(dayData, datasetKey) {
  const raw = dayData?.byDataset?.[datasetKey] ?? dayData?.datasets?.[datasetKey] ?? null;
  if (raw && typeof raw === 'object') {
    return {
      count: Number(raw.count ?? raw.rowCount ?? raw.total ?? 0),
      explicitZeroCount: Number(raw.explicitZeroCount ?? raw.zeroCount ?? 0),
      pendingCorrectionCount: Number(raw.pendingCorrectionCount ?? raw.pending_count ?? 0),
    };
  }
  return { count: Number(raw ?? 0), explicitZeroCount: 0, pendingCorrectionCount: 0 };
}

function CalendarPopover({
  open,
  month,
  selectedDate,
  today,
  minimumDate,
  datasets,
  calendarDays,
  loading,
  error,
  pendingDate,
  anchorRef,
  onMonthChange,
  onSelect,
  onClose,
  onRetry,
}) {
  const ref = useRef(null);
  const pendingFocusRef = useRef('');
  const [focusDate, setFocusDate] = useState(selectedDate);
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    function handlePointerDown(event) {
      if (!ref.current?.contains(event.target) && !anchorRef?.current?.contains(event.target)) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [anchorRef, open, onClose]);

  useEffect(() => {
    if (!open) return;
    const enabledDates = monthGrid(month).filter((date) => (
      date && date <= today && (!minimumDate || date >= minimumDate)
    ));
    const requested = pendingFocusRef.current;
    const preferred = enabledDates.includes(requested)
      ? requested
      : enabledDates.includes(selectedDate) ? selectedDate : enabledDates.at(-1);
    pendingFocusRef.current = '';
    if (!preferred) return;
    setFocusDate(preferred);
    requestAnimationFrame(() => {
      ref.current?.querySelector(`[data-calendar-date="${preferred}"]`)?.focus();
    });
  }, [minimumDate, month, open, selectedDate, today]);

  function focusCalendarDate(nextDate) {
    if (nextDate > today || (minimumDate && nextDate < minimumDate)) return;
    if (nextDate.slice(0, 7) !== month) {
      pendingFocusRef.current = nextDate;
      onMonthChange(nextDate.slice(0, 7));
      return;
    }
    setFocusDate(nextDate);
    requestAnimationFrame(() => {
      ref.current?.querySelector(`[data-calendar-date="${nextDate}"]`)?.focus();
    });
  }

  function handleDayKeyDown(event, date) {
    const weekday = (new Date(`${date}T00:00:00.000Z`).getUTCDay() + 6) % 7;
    const nextByKey = {
      ArrowLeft: shiftDateKey(date, -1),
      ArrowRight: shiftDateKey(date, 1),
      ArrowUp: shiftDateKey(date, -7),
      ArrowDown: shiftDateKey(date, 7),
      Home: shiftDateKey(date, -weekday),
      End: shiftDateKey(date, 6 - weekday),
      PageUp: shiftCalendarDateByMonth(date, -1),
      PageDown: shiftCalendarDateByMonth(date, 1),
    };
    const nextDate = nextByKey[event.key];
    if (!nextDate) return;
    event.preventDefault();
    focusCalendarDate(nextDate);
  }

  if (!open) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  const nextMonth = shiftMonth(month, 1);
  const nextDisabled = nextMonth > today.slice(0, 7);
  return (
    <div className="ddc-calendar" role="dialog" aria-label="选择业务日期" ref={ref}>
      <header className="ddc-calendar__head">
        <button type="button" className="ddc-icon-btn" aria-label="上一个月" onClick={() => onMonthChange(shiftMonth(month, -1))}>‹</button>
        <strong>{year}年{monthNumber}月</strong>
        <button type="button" className="ddc-icon-btn" aria-label="下一个月" onClick={() => onMonthChange(nextMonth)} disabled={nextDisabled}>›</button>
      </header>
      <div className="ddc-calendar__week" aria-hidden="true">
        {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="ddc-calendar__grid" role="grid" aria-busy={loading} aria-label={`${year}年${monthNumber}月业务数据日历`}>
        {monthGrid(month).map((date, index) => {
          if (!date) return <span className="ddc-calendar__blank" key={`blank-${index}`} />;
          const disabled = date > today || (minimumDate && date < minimumDate);
          const dayData = calendarDays.get(date);
          const hasPendingChange = date === pendingDate;
          const statuses = datasets.map((dataset) => ({
            key: dataset.key,
            label: dataset.label,
            shortLabel: CALENDAR_DATASET_SHORT_LABELS[dataset.key] || dataset.label.slice(0, 1),
            ...calendarDatasetStatus(dayData, dataset.key),
          }));
          const hasSavedCorrection = dayData?.hasPendingCorrection === true
            || statuses.some((status) => status.pendingCorrectionCount > 0);
          const statusLabel = statuses.map((status) => (
            `${status.label}${status.count ? `${status.count}行${status.explicitZeroCount ? `，其中${status.explicitZeroCount}行明确为0` : ''}` : '无记录'}${status.pendingCorrectionCount ? `，${status.pendingCorrectionCount}项页面修正待同步` : ''}`
          )).join('；')
            + (hasSavedCorrection ? '；有已保存页面修正待同步到 Excel' : '')
            + (hasPendingChange ? '；有当前未保存修改' : '');
          return (
            <button
              type="button"
              role="gridcell"
              className={`ddc-calendar__day${date === selectedDate ? ' is-selected' : ''}${date === today ? ' is-today' : ''}${hasSavedCorrection ? ' has-saved-correction' : ''}${hasPendingChange ? ' has-pending-change' : ''}`}
              key={date}
              data-calendar-date={date}
              disabled={disabled}
              aria-label={`${formatBusinessDate(date)}；${statusLabel}`}
              aria-selected={date === selectedDate}
              aria-current={date === today ? 'date' : undefined}
              tabIndex={!disabled && date === focusDate ? 0 : -1}
              onKeyDown={(event) => handleDayKeyDown(event, date)}
              onClick={() => onSelect(date)}
            >
              <span className="ddc-calendar__date-number">{Number(date.slice(8, 10))}</span>
              <span className="ddc-calendar__metrics" aria-hidden="true">
                {statuses.map((status) => (
                  <small
                    className={`${status.count ? '' : 'is-empty'}${status.explicitZeroCount ? ' has-explicit-zero' : ''}`}
                    key={status.key}
                    title={`${status.label}：${status.count ? `${status.count} 行${status.explicitZeroCount ? `（${status.explicitZeroCount} 行明确为 0）` : ''}` : '无记录'}${status.pendingCorrectionCount ? `；${status.pendingCorrectionCount} 项页面修正待同步` : ''}`}
                  >
                    <span>{status.shortLabel}</span>
                    <b>{status.count || '—'}</b>
                  </small>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <footer className="ddc-calendar__legend">
        <span><i aria-hidden="true">—</i> 无记录</span>
        <span><i className="has-explicit-zero" aria-hidden="true">0</i> 含明确 0 值记录</span>
        <span><i className="has-saved-correction" aria-hidden="true">▁</i> 已保存待同步</span>
        <span><i className="has-pending-change" aria-hidden="true">•</i> 当前待保存</span>
      </footer>
      {loading && <span className="ddc-calendar__loading" role="status">正在读取到数日期…</span>}
      {error && (
        <div className="ddc-calendar__error" role="alert">
          <span>{error}，当前空白不代表没有记录。</span>
          <button className="ddc-text-btn" type="button" onClick={onRetry}>重试</button>
        </div>
      )}
    </div>
  );
}

function FieldControl({ field, value, options, disabled, error, errorId, onChange }) {
  const common = {
    className: `ddc-cell-control${error ? ' is-invalid' : ''}`,
    disabled,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': error ? errorId : undefined,
    'aria-required': field.required ? 'true' : undefined,
    required: field.required && !disabled,
    title: error || field.label,
    value: value ?? '',
    onChange: (event) => onChange(field.type === 'boolean' ? event.target.value === 'true' : event.target.value),
  };
  if (field.type === 'dimension' || field.type === 'enum' || options.length) {
    const selectOptions = [
      { value: '', label: field.required ? `请选择${field.label}` : '—' },
      ...options.map((option) => ({ ...option, value: String(option.value) })),
    ];
    return (
      <GlassSelect
        className={common.className}
        value={String(value ?? '')}
        onChange={onChange}
        options={selectOptions}
        disabled={disabled}
        aria-label={field.label}
        aria-invalid={common['aria-invalid']}
        aria-describedby={common['aria-describedby']}
        aria-required={common['aria-required']}
        title={common.title}
      />
    );
  }
  if (field.type === 'boolean') {
    return (
      <GlassSelect
        className={common.className}
        value={String(value ?? false)}
        onChange={(nextValue) => onChange(nextValue === 'true')}
        options={[
          { value: 'true', label: '是' },
          { value: 'false', label: '否' },
        ]}
        disabled={disabled}
        aria-label={field.label}
        aria-invalid={common['aria-invalid']}
        aria-describedby={common['aria-describedby']}
        aria-required={common['aria-required']}
        title={common.title}
      />
    );
  }
  const inputType = ['decimal', 'integer'].includes(field.type) ? 'number' : (field.type === 'date' ? 'date' : 'text');
  return (
    <input
      {...common}
      type={inputType}
      min={field.min}
      max={field.max}
      step={field.type === 'integer' ? '1' : field.type === 'decimal' ? '0.01' : undefined}
      aria-label={field.label}
    />
  );
}

function DatasetGrid({
  dataset,
  panelId,
  tabId,
  meta,
  page,
  rows,
  errors,
  onAdd,
  onFieldChange,
  onDelete,
  onRestore,
  onNextPage,
  onPreviousPage,
}) {
  const fields = dataset.fields.filter((field) => field.hidden !== true && field.key !== dataset.dateField && field.key !== dataset.primaryKey);
  const loading = page?.status === 'loading';
  if (page?.status === 'error') {
    return (
      <section className="ddc-workspace" id={panelId} role="tabpanel" aria-labelledby={tabId}>
        <div className="ddc-grid-state" role="alert">{page.error || '日数据加载失败'}</div>
      </section>
    );
  }

  return (
    <section className="ddc-workspace" id={panelId} role="tabpanel" aria-labelledby={tabId} aria-label={`${dataset.label}编辑表格`} aria-busy={loading}>
      <div className="ddc-table-toolbar">
        <span>{loading ? '正在加载…' : `当前页 ${rows.length} 行`}</span>
        <button className="ddc-btn" type="button" onClick={onAdd} disabled={!dataset.editable || loading}>新增一行</button>
      </div>
      <div className="ddc-table-shell">
        <table className="ddc-table">
          <thead>
            <tr>
              <th className="ddc-col-state">状态</th>
              {fields.map((field) => (
                <th key={field.key} title={field.immutable ? '稳定业务键，已有行不可修改' : undefined}>
                  {field.label}{field.required ? <span className="ddc-required" aria-label="必填">*</span> : null}
                  {field.immutable ? <small className="ddc-immutable">锁定</small> : null}
                </th>
              ))}
              <th className="ddc-col-action">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rowErrors = errors[row.clientId || row.rowId] || {};
              const disabled = !dataset.editable || !row.editable || row.changeAction === 'delete';
              return (
                <tr className={`ddc-row${row.changeAction ? ` ddc-row--${row.changeAction}` : ''}${!row.editable ? ' is-readonly' : ''}`} key={row.clientId || row.rowId}>
                  <td className="ddc-col-state" data-label="状态">
                    <div
                      className="ddc-row-status"
                      title={[
                        row.pendingExcelSync ? '待同步到权威 Excel；后续完整导入可能覆盖本次修正' : '',
                        !row.editable ? row.readOnlyReason || '当前记录只读' : '',
                      ].filter(Boolean).join('；') || undefined}
                    >
                      {row.changeAction === 'insert' && <span className="ddc-row-state">新增</span>}
                      {row.changeAction === 'update' && <span className="ddc-row-state">已修改</span>}
                      {row.changeAction === 'delete' && <span className="ddc-row-state ddc-row-state--delete">待删除</span>}
                      {!row.changeAction && <span className="ddc-row-state ddc-row-state--saved">已保存</span>}
                      {row.pendingExcelSync && <span className="ddc-row-state ddc-row-state--pending">待同步</span>}
                      {!row.editable && <span className="ddc-row-state ddc-row-state--readonly">只读</span>}
                    </div>
                    {!row.editable && row.readOnlyReason && (
                      <small className="ddc-row-readonly" title={row.readOnlyReason}>{row.readOnlyReason}</small>
                    )}
                  </td>
                  {fields.map((field) => {
                    const options = optionSource(meta, field);
                    const errorId = rowErrors[field.key]
                      ? `ddc-error-${String(row.clientId || row.rowId).replace(/[^a-zA-Z0-9_-]/g, '_')}-${field.key}`
                      : undefined;
                    return (
                      <td key={field.key} data-label={field.label}>
                        <FieldControl
                          field={field}
                          value={row.values?.[field.key]}
                          options={options}
                          disabled={disabled || field.editable === false || (field.immutable === true && row.changeAction !== 'insert')}
                          error={rowErrors[field.key]}
                          errorId={errorId}
                          onChange={(value) => onFieldChange(row, field, value)}
                        />
                        {rowErrors[field.key] && <span className="ddc-field-error" id={errorId} role="alert">{rowErrors[field.key]}</span>}
                      </td>
                    );
                  })}
                  <td className="ddc-col-action" data-label="操作">
                    {row.changeAction === 'delete' ? (
                      <button className="ddc-text-btn" type="button" onClick={() => onRestore(row)}>恢复此行</button>
                    ) : (
                      <button className="ddc-text-btn ddc-text-btn--danger" type="button" onClick={() => onDelete(row)} disabled={!dataset.editable || !row.editable}>标记删除</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <div className="ddc-grid-state">该业务日期暂无{dataset.label}{dataset.editable ? '，可新增一行。' : '，当前来源策略不允许新增。'}</div>
        )}
      </div>
      <footer className="ddc-pagination" aria-label="表格分页">
        <button className="ddc-btn" type="button" onClick={onPreviousPage} disabled={loading || !(page?.cursorStack?.length)}>上一页</button>
        <span>第 {(page?.cursorStack?.length || 0) + 1} 页</span>
        <button className="ddc-btn" type="button" onClick={onNextPage} disabled={loading || !page?.nextCursor}>下一页</button>
      </footer>
    </section>
  );
}

function PreviewBody({ preview, datasets }) {
  const summary = normalizeSummary(preview?.summary, preview?.changes);
  const rows = diffRows(preview);
  const labels = new Map(datasets.map((dataset) => [dataset.key, dataset.label]));
  const warnings = previewWarnings(preview);
  return (
    <>
      <div className="ddc-preview-summary" aria-label="变更汇总">
        <span>新增 <strong>{summary.insert}</strong></span>
        <span>修改 <strong>{summary.update}</strong></span>
        <span>删除 <strong>{summary.delete}</strong></span>
        <span className="ddc-preview-summary__amount">金额影响 <strong>{formatSignedYuan(summary.amountImpactYuan)} 元</strong></span>
      </div>
      {warnings.length > 0 && (
        <ul className="ddc-warning-list" role="alert">
          {warnings.map((warning, index) => <li key={warning?.code || index}>{warningText(warning)}</li>)}
        </ul>
      )}
      <div className="ddc-diff-shell">
        <table className="ddc-diff-table">
          <thead><tr><th>数据类型</th><th>记录</th><th>字段</th><th>修改前</th><th>修改后</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.action === 'delete' ? 'is-delete' : ''}>
                <td>{labels.get(row.dataset) || row.dataset || '—'}</td>
                <td>{row.record}</td>
                <td>{row.field}</td>
                <td>{displayDiffValue(row.before)}</td>
                <td>{displayDiffValue(row.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="ddc-grid-state">服务端未返回字段级差异，请以变更汇总为准。</div>}
      </div>
    </>
  );
}

function historyId(item) {
  return String(item?.changeId ?? item?.changeSetId ?? item?.id ?? '');
}

function historySummary(item) {
  if (item?.summary) return normalizeSummary(item.summary);
  const summary = { insert: 0, update: 0, delete: 0 };
  const diffs = Array.isArray(item?.diff) ? item.diff : (Array.isArray(item?.diffs) ? item.diffs : []);
  diffs.forEach((diff) => {
    const action = diff.action || diff.operation || diff.kind;
    if (action in summary) summary[action] += 1;
  });
  return summary;
}

function undoTimeLabel(item, now = Date.now()) {
  if (item?.supersededAt || item?.status === 'superseded') return '已被 Excel 或专项操作覆盖';
  if (item?.status === 'undone' || item?.status === 'reverted') return '已撤销';
  const expires = Date.parse(item?.undoExpiresAt || item?.undo_expires_at || '');
  if (Number.isFinite(expires) && expires <= now) return '已超过30天';
  if (item?.undoable === false) return '当前账号不可撤销';
  if (!Number.isFinite(expires)) return '30天内可撤销';
  const remainingMs = expires - now;
  const days = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  return `还可撤销 ${days} 天`;
}

function historyDatasetLabel(item, labels) {
  const keys = [...new Set((item?.diffs || item?.diff || [])
    .map((diff) => diff?.dataset)
    .filter(Boolean))];
  if (!keys.length && item?.dataset) keys.push(item.dataset);
  if (!keys.length) return '多类数据';
  return keys.map((key) => labels.get(key) || key).join('、');
}

function historyDateLabel(item) {
  const dates = [...new Set((item?.diffs || item?.diff || [])
    .map((diff) => diff?.businessDate || diff?.recordDate || diff?.date)
    .filter(Boolean))];
  return dates.length ? dates.map(formatBusinessDate).join('、') : '业务日期未记录';
}

function HistoryDrawer({
  open,
  selectedDate,
  datasets,
  state,
  scope,
  onScopeChange,
  onClose,
  onLoadMore,
  onPreviewUndo,
  onExport,
  exportState,
}) {
  const labels = new Map(datasets.map((dataset) => [dataset.key, dataset.label]));
  return (
    <AccessibleDialog
      open={open}
      title="近30天修改记录"
      description={scope === 'date' ? `${formatBusinessDate(selectedDate)} 的已保存修改` : '全部业务日期的已保存修改'}
      onClose={onClose}
      className="ddc-history-panel"
    >
      <div className="ddc-history-tools">
        <div className="ddc-history-scope" role="group" aria-label="历史记录范围">
          <button type="button" className={scope === 'date' ? 'is-active' : ''} aria-pressed={scope === 'date'} onClick={() => onScopeChange('date')}>当前日期</button>
          <button type="button" className={scope === 'all' ? 'is-active' : ''} aria-pressed={scope === 'all'} onClick={() => onScopeChange('all')}>近30天全部</button>
        </div>
        <button className="ddc-btn" type="button" onClick={onExport} disabled={exportState === 'loading'}>{exportState === 'loading' ? '正在导出…' : '导出待同步修正清单'}</button>
      </div>
      <div className="ddc-history-list" aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'error' && <p className="ddc-message ddc-message--error" role="alert">{state.error}</p>}
        {(state.items || []).map((item) => {
          const id = historyId(item);
          const summary = historySummary(item);
          const actor = item.actor?.name || item.actorName || item.changedBy || '未知操作者';
          const datasetLabel = historyDatasetLabel(item, labels);
          const undoable = item.undoable !== false
            && !['undone', 'reverted', 'superseded'].includes(item.status)
            && !item.supersededAt;
          return (
            <article className="ddc-history-item" key={id || `${item.createdAt}-${datasetLabel}`}>
              <header>
                <div>
                  <strong>{datasetLabel}</strong>
                  <span>{historyDateLabel(item)} · {formatDateTime(item.createdAt)} · {actor}</span>
                </div>
                <span className={`ddc-history-expiry${undoable ? '' : ' is-disabled'}`}>{undoTimeLabel(item)}</span>
              </header>
              <p>{item.reason || item.description || '未填写修改原因'}</p>
              <footer>
                <span>
                  新增 {summary.insert} · 修改 {summary.update} · 删除 {summary.delete}
                  {item.pendingExcelSync ? ' · 待同步至 Excel' : ''}
                </span>
                <button className="ddc-text-btn" type="button" onClick={() => onPreviewUndo(item)} disabled={!undoable || !id}>预览撤销</button>
              </footer>
            </article>
          );
        })}
        {state.status !== 'loading' && !(state.items || []).length && <div className="ddc-grid-state">当前范围内没有可显示的修改记录。</div>}
      </div>
      {exportState === 'success' && <p className="ddc-history-export" role="status">待同步修正清单已导出。</p>}
      {exportState === 'error' && <p className="ddc-history-export ddc-message--error" role="alert">导出失败，请稍后重试。</p>}
      {state.nextCursor && <button className="ddc-btn ddc-history-more" type="button" onClick={onLoadMore} disabled={state.status === 'loading'}>加载更多</button>}
    </AccessibleDialog>
  );
}

function datasetTabId(datasetKey) {
  return `ddc-tab-${datasetKey}`;
}

function datasetPanelId(datasetKey) {
  return `ddc-panel-${datasetKey}`;
}

export default function DailyDataCorrectionPage({ onDataChanged }) {
  const rootRef = useRef(null);
  const calendarButtonRef = useRef(null);
  const calendarRequestRef = useRef(0);
  const browserToday = chinaDateKey();
  const [selectedDate, setSelectedDate] = useState(() => defaultDailyDataDate());
  const [activeDatasetKey, setActiveDatasetKey] = useState(FALLBACK_DATASETS[0].key);
  const [metaState, setMetaState] = useState({ status: 'loading', data: null, error: '' });
  const today = isValidBusinessDate(metaState.data?.today) ? metaState.data.today : browserToday;
  const [pages, setPages] = useState({});
  const [rowCounts, setRowCounts] = useState({});
  const [drafts, setDrafts] = useState({});
  const [validationErrors, setValidationErrors] = useState({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => defaultDailyDataDate().slice(0, 7));
  const [calendarState, setCalendarState] = useState({ status: 'idle', days: new Map(), error: '' });
  const [pendingDate, setPendingDate] = useState('');
  const [unsavedOpen, setUnsavedOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewState, setPreviewState] = useState('idle');
  const [preview, setPreview] = useState(null);
  const [previewMessage, setPreviewMessage] = useState('');
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [operationUnresolved, setOperationUnresolved] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyScope, setHistoryScope] = useState('date');
  const [historyState, setHistoryState] = useState({ status: 'idle', items: [], nextCursor: '', error: '' });
  const [exportState, setExportState] = useState('idle');
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoTarget, setUndoTarget] = useState(null);
  const [undoState, setUndoState] = useState('idle');
  const [undoPreview, setUndoPreview] = useState(null);
  const [undoPassword, setUndoPassword] = useState('');
  const [undoMessage, setUndoMessage] = useState('');
  const [afterSaveDate, setAfterSaveDate] = useState('');

  const datasets = useMemo(() => normalizeDatasets(metaState.data), [metaState.data]);
  const activeDatasetDefinition = datasets.find((dataset) => dataset.key === activeDatasetKey) || datasets[0];
  const dirtyChanges = useMemo(() => draftList(drafts), [drafts]);
  const dirtyCount = dirtyChanges.length;
  const dirtyRef = useRef(dirtyCount);
  dirtyRef.current = dirtyCount;

  const minimumDate = useMemo(() => {
    const dates = datasets.map((dataset) => dataset.minDate).filter(Boolean).sort();
    return metaState.data?.minDate || dates[0] || '2000-01-01';
  }, [datasets, metaState.data]);

  const loadPage = useCallback(async (datasetKey, cursor = '', cursorStack = []) => {
    setPages((current) => ({
      ...current,
      [datasetKey]: { ...(current[datasetKey] || {}), status: 'loading', error: '', cursor, cursorStack },
    }));
    try {
      const payload = await loadDailyDataRows({ dataset: datasetKey, date: selectedDate, cursor, limit: PAGE_SIZE });
      const page = normalizeRowsPayload(payload);
      setPages((current) => ({
        ...current,
        [datasetKey]: { ...page, status: 'ready', error: '', cursor, cursorStack },
      }));
      if (Number.isFinite(page.total)) setRowCounts((current) => ({ ...current, [datasetKey]: page.total }));
    } catch (error) {
      setPages((current) => ({
        ...current,
        [datasetKey]: {
          ...(current[datasetKey] || {}),
          status: 'error',
          error: error.message || '日数据加载失败',
          cursor,
          cursorStack,
        },
      }));
    }
  }, [selectedDate]);

  const loadCalendar = useCallback(async () => {
    const requestId = calendarRequestRef.current + 1;
    calendarRequestRef.current = requestId;
    setCalendarState((current) => ({ ...current, status: 'loading', error: '' }));
    try {
      const payload = await loadDailyDataCalendar(calendarMonth);
      if (calendarRequestRef.current !== requestId) return;
      setCalendarState({ status: 'ready', days: normalizeCalendar(payload), error: '' });
    } catch (error) {
      if (calendarRequestRef.current !== requestId) return;
      setCalendarState({
        status: 'error',
        days: new Map(),
        error: error.message || '日历记录数加载失败',
      });
    }
  }, [calendarMonth]);

  useEffect(() => {
    let active = true;
    loadDailyDataMeta()
      .then((data) => {
        if (active) setMetaState({ status: 'ready', data, error: '' });
      })
      .catch((error) => {
        if (active) setMetaState({ status: 'error', data: null, error: error.message || '日数据配置加载失败' });
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (metaState.status !== 'ready' || !activeDatasetKey) return;
    loadPage(activeDatasetKey, '', []);
  }, [activeDatasetKey, loadPage, metaState.status, selectedDate]);

  useEffect(() => {
    if (metaState.status !== 'ready') return;
    if (selectedDate > today) setSelectedDate(today);
    else if (selectedDate < minimumDate) setSelectedDate(minimumDate);
  }, [metaState.status, minimumDate, selectedDate, today]);

  useEffect(() => {
    setPages({});
    setRowCounts({});
    setValidationErrors({});
  }, [selectedDate]);

  useEffect(() => {
    if (!calendarOpen) return undefined;
    loadCalendar();
    return () => { calendarRequestRef.current += 1; };
  }, [calendarOpen, loadCalendar]);

  useEffect(() => {
    function beforeUnload(event) {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    }
    function guardExternalNavigation(event) {
      if (!dirtyRef.current || !rootRef.current) return;
      const target = event.target?.closest?.('a,button');
      if (!target || rootRef.current.contains(target)) return;
      if (window.confirm('当前日期有未保存修改，离开后将丢失。确定离开吗？')) {
        dirtyRef.current = 0;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    }
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', guardExternalNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', guardExternalNavigation, true);
    };
  }, []);

  const activePage = useMemo(() => (
    pages[activeDatasetKey]
    || { status: metaState.status === 'error' ? 'error' : 'loading', rows: [], cursorStack: [] }
  ), [activeDatasetKey, metaState.status, pages]);
  const activeDataset = useMemo(() => {
    if (!activeDatasetDefinition) return null;
    const authorityReadOnlyRow = (activePage.rows || []).find((row) => (
      row.editable === false && row.readOnlyReason && row.authority
    ));
    const pageReadOnly = activePage.editable === false;
    const readOnlyReason = activePage.readOnlyReason
      || authorityReadOnlyRow?.readOnlyReason
      || activeDatasetDefinition.authorityMessage;
    const authority = activePage.authority || authorityReadOnlyRow?.authority || null;
    return {
      ...activeDatasetDefinition,
      editable: activeDatasetDefinition.editable && !pageReadOnly && !authorityReadOnlyRow,
      authority,
      authorityMessage: authorityGuidance(authority, readOnlyReason, activeDatasetDefinition.authorityMessage),
    };
  }, [activeDatasetDefinition, activePage]);
  const effectiveRows = useMemo(() => {
    const changes = drafts[activeDatasetKey] || [];
    const byRowId = new Map(changes.filter((change) => change.rowId).map((change) => [change.rowId, change]));
    const baseRows = (activePage.rows || []).map((row) => {
      const change = byRowId.get(row.rowId);
      if (!change) return row;
      return {
        ...row,
        values: change.action === 'update' ? { ...row.values, ...change.values } : row.values,
        changeAction: change.action,
        clientId: change.clientId,
      };
    });
    const inserts = changes.filter((change) => change.action === 'insert').map((change) => ({
      rowId: change.clientId,
      clientId: change.clientId,
      etag: '',
      source: 'manual',
      editable: true,
      values: { ...change.values },
      changeAction: 'insert',
    }));
    return [...inserts, ...baseRows];
  }, [activeDatasetKey, activePage.rows, drafts]);

  function updateDatasetDraft(datasetKey, updater) {
    setDrafts((current) => {
      const nextItems = updater(current[datasetKey] || []);
      const next = { ...current };
      if (nextItems.length) next[datasetKey] = nextItems;
      else delete next[datasetKey];
      return next;
    });
    setValidationErrors({});
    setPreview(null);
    setPreviewState('idle');
    setPreviewMessage('');
  }

  function addRow() {
    if (!activeDataset?.editable) return;
    const clientId = createLocalId();
    const values = defaultValues(activeDataset.fields);
    const dateField = activeDataset.fields.find((field) => field.key === activeDataset.dateField);
    if (dateField?.editable !== false) values[activeDataset.dateField] = selectedDate;
    updateDatasetDraft(activeDataset.key, (items) => [
      { dataset: activeDataset.key, action: 'insert', clientId, values },
      ...items,
    ]);
  }

  function fieldChange(row, field, value) {
    const dataset = activeDataset;
    updateDatasetDraft(dataset.key, (items) => {
      if (row.changeAction === 'insert') {
        return items.map((change) => change.clientId === row.clientId
          ? { ...change, values: { ...change.values, [field.key]: value } }
          : change);
      }
      const base = (activePage.rows || []).find((item) => item.rowId === row.rowId) || row;
      const existing = items.find((change) => change.rowId === row.rowId);
      const values = { ...projectDraftValues(dataset, existing?.values || base.values), [field.key]: value };
      const without = items.filter((change) => change.rowId !== row.rowId);
      if (valuesEqual(values, base.values, dataset.fields)) return without;
      return [
        ...without,
        {
          dataset: dataset.key,
          action: 'update',
          rowId: row.rowId,
          expectedEtag: base.etag,
          clientId: row.rowId,
          values,
        },
      ];
    });
  }

  function deleteRow(row) {
    updateDatasetDraft(activeDataset.key, (items) => {
      if (row.changeAction === 'insert') return items.filter((change) => change.clientId !== row.clientId);
      const base = (activePage.rows || []).find((item) => item.rowId === row.rowId) || row;
      const without = items.filter((change) => change.rowId !== row.rowId);
      return [...without, {
        dataset: activeDataset.key,
        action: 'delete',
        rowId: row.rowId,
        expectedEtag: base.etag,
        clientId: row.rowId,
      }];
    });
  }

  function restoreRow(row) {
    updateDatasetDraft(activeDataset.key, (items) => items.filter((change) => (change.rowId || change.clientId) !== (row.rowId || row.clientId)));
  }

  function requestDateChange(nextDate) {
    if (!nextDate || nextDate === selectedDate || nextDate > today || nextDate < minimumDate) return;
    setCalendarOpen(false);
    if (dirtyCount) {
      setPendingDate(nextDate);
      setUnsavedOpen(true);
      return;
    }
    setSelectedDate(nextDate);
    setCalendarMonth(nextDate.slice(0, 7));
  }

  function discardAndSwitch() {
    setDrafts({});
    setValidationErrors({});
    setUnsavedOpen(false);
    setSelectedDate(pendingDate);
    setCalendarMonth(pendingDate.slice(0, 7));
    setPendingDate('');
  }

  function openPreview(nextDate = '') {
    if (!dirtyCount || operationUnresolved) return;
    setCalendarOpen(false);
    setAfterSaveDate(nextDate);
    setUnsavedOpen(false);
    setPreviewOpen(true);
    setPreview(null);
    setPreviewState('reason');
    setPreviewMessage('');
    setPassword('');
    setConfirmation('');
  }

  async function generatePreview(event) {
    event?.preventDefault?.();
    const errors = validateDrafts(datasets, drafts, pages, { today, minimumDate });
    if (Object.keys(errors).length) {
      setValidationErrors(errors);
      setPreviewState('error');
      setPreviewMessage('表格中仍有必填或格式问题，请关闭预览并修正标记字段。');
      return;
    }
    const reasonError = validateReason(reason);
    if (reasonError) {
      setPreviewState('error');
      setPreviewMessage(reasonError);
      return;
    }
    setPreviewState('loading');
    setPreviewMessage('正在由服务端复核变更…');
    try {
      const payload = await previewDailyDataChanges({
        date: selectedDate,
        reason: reason.trim(),
        changes: dirtyChanges.map((change) => ({
          dataset: change.dataset,
          action: change.action,
          ...(change.rowId ? { rowId: change.rowId } : {}),
          ...(change.expectedEtag ? { expectedEtag: change.expectedEtag } : {}),
          ...(change.action !== 'delete' ? { values: change.values } : {}),
        })),
      });
      if (!payload?.previewId) throw new Error('服务端未返回有效预览标识，已阻止保存。');
      setPreview(payload);
      setPreviewState('ready');
      setPreviewMessage('预览已生成，请核对后保存。');
    } catch (error) {
      setPreviewState('error');
      setPreviewMessage(error.message || '变更预览失败');
    }
  }

  async function confirmExecute(event) {
    event.preventDefault();
    if (!preview?.previewId || previewState === 'saving' || operationUnresolved) return;
    const requiredConfirmation = preview?.confirmation || (preview?.requiresDeleteConfirmation ? '确认删除' : '');
    if (requiredConfirmation && confirmation !== requiredConfirmation) {
      setPreviewMessage(`请完整输入“${requiredConfirmation}”`);
      return;
    }
    const nextRequestKey = requestKey || createDailyDataRequestKey();
    setRequestKey(nextRequestKey);
    setPreviewState('saving');
    setPreviewMessage('正在原子保存日数据修改…');
    try {
      const result = await executeDailyDataChanges({
        previewId: preview.previewId,
        requestKey: nextRequestKey,
        ...(password ? { password } : {}),
        ...(requiredConfirmation ? { confirmation } : {}),
      });
      if (result?.ok === false) throw new Error(result?.message || '保存未完成');
      setPreviewState('success');
      setPreviewMessage('修改已保存，看板将基于最新原始数据重新计算。');
      setDrafts({});
      setValidationErrors({});
      setRequestKey('');
      onDataChanged?.();
      if (afterSaveDate) {
        setSelectedDate(afterSaveDate);
        setCalendarMonth(afterSaveDate.slice(0, 7));
        setAfterSaveDate('');
        setPendingDate('');
      } else {
        await loadPage(activeDatasetKey, '', []);
      }
    } catch (error) {
      if (error?.ambiguous) {
        try {
          const known = await loadDailyDataChangeByRequestKey(nextRequestKey);
          const found = isConfirmedMutation(known);
          if (found) {
            setPreviewState('success');
            setPreviewMessage('修改已保存，并已通过变更记录确认。');
            setDrafts({});
            setRequestKey('');
            onDataChanged?.();
            await loadPage(activeDatasetKey, '', []);
            return;
          }
        } catch {
          // Fall through to the unresolved state; retrying the mutation is intentionally blocked.
        }
        setOperationUnresolved(true);
        setPreviewState('unknown');
        setPreviewMessage('保存结果待确认。为避免重复写入，已暂停再次保存；请刷新并核对变更记录。');
        return;
      }
      setPreviewState('error');
      setPreviewMessage(error.message || '日数据保存失败');
    }
  }

  function closePreview() {
    if (previewState === 'saving') return;
    setPreviewOpen(false);
    setPreview(null);
    if (previewState !== 'unknown') {
      setPreviewState('idle');
      setPreviewMessage('');
      setRequestKey('');
      setAfterSaveDate('');
    }
  }

  const loadHistory = useCallback(async ({ cursor = '', append = false, scope = historyScope } = {}) => {
    setHistoryState((current) => ({ ...current, status: 'loading', error: '' }));
    try {
      const payload = await loadDailyDataChanges({
        date: scope === 'date' ? selectedDate : '',
        cursor,
        limit: HISTORY_PAGE_SIZE,
      });
      const items = Array.isArray(payload?.items) ? payload.items : (Array.isArray(payload?.rows) ? payload.rows : []);
      setHistoryState((current) => ({
        status: 'ready',
        items: append ? [...current.items, ...items] : items,
        nextCursor: String(payload?.nextCursor ?? payload?.next_cursor ?? ''),
        error: '',
      }));
    } catch (error) {
      setHistoryState((current) => ({ ...current, status: 'error', error: error.message || '修改记录加载失败' }));
    }
  }, [historyScope, selectedDate]);

  function openHistory() {
    setCalendarOpen(false);
    setHistoryOpen(true);
    loadHistory({ scope: historyScope });
  }

  function changeHistoryScope(scope) {
    setHistoryScope(scope);
    loadHistory({ scope, cursor: '', append: false });
  }

  function handleDatasetTabKeyDown(event, index) {
    let nextIndex = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % datasets.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + datasets.length) % datasets.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = datasets.length - 1;
    if (nextIndex == null) return;
    event.preventDefault();
    const nextKey = datasets[nextIndex]?.key;
    if (!nextKey) return;
    setActiveDatasetKey(nextKey);
    requestAnimationFrame(() => document.getElementById(datasetTabId(nextKey))?.focus());
  }

  async function openUndo(item) {
    const id = historyId(item);
    if (!id) return;
    setHistoryOpen(false);
    setUndoTarget(item);
    setUndoOpen(true);
    setUndoState('loading');
    setUndoPreview(null);
    setUndoPassword('');
    setUndoMessage('正在生成反向变更预览…');
    try {
      const payload = await previewDailyDataUndo(id);
      if (!payload?.previewId) throw new Error('服务端未返回有效撤销预览，已阻止执行。');
      setUndoPreview(payload);
      setUndoState('ready');
      setUndoMessage('请核对反向变更后再撤销。');
    } catch (error) {
      setUndoState('error');
      setUndoMessage(error.message || '撤销预览失败');
    }
  }

  async function exportPendingCorrections() {
    if (exportState === 'loading') return;
    setExportState('loading');
    try {
      const items = [];
      let cursor = '';
      for (let page = 0; page < 50; page += 1) {
        const payload = await loadDailyDataChanges({ cursor, limit: 200 });
        const pageItems = Array.isArray(payload?.items) ? payload.items : (Array.isArray(payload?.rows) ? payload.rows : []);
        items.push(...pageItems);
        cursor = String(payload?.nextCursor ?? payload?.next_cursor ?? '');
        if (!cursor) break;
      }
      const labels = new Map(datasets.map((dataset) => [dataset.key, dataset.label]));
      const pending = items.filter((item) => (
        item?.pendingExcelSync !== false
        && !item?.supersededAt
        && item?.status !== 'undone'
        && item?.status !== 'reverted'
      ));
      const fieldLabels = new Map(datasets.flatMap((dataset) => dataset.fields
        .map((field) => [`${dataset.key}:${field.key}`, field.label])));
      const rows = [[
        '批次ID', '业务日期', '数据类型', '操作', '业务键/行标识',
        '字段', '修改前', '修改后', '批次原因', '保存时间', '操作者',
      ]];
      pending.forEach((item) => {
        const changes = Array.isArray(item?.diffs) ? item.diffs : (Array.isArray(item?.diff) ? item.diff : [item]);
        const normalizedChanges = (changes.length ? changes : [item])
          .filter((change) => change?.superseded !== true);
        normalizedChanges.forEach((change) => {
          const datasetKey = change.dataset || item.dataset || '';
          const changedFields = Array.isArray(change.fields)
            ? change.fields
            : (Array.isArray(change.diff) ? change.diff : []);
          const fieldRows = changedFields.length ? changedFields : [{
            field: change.field || '',
            before: change.before,
            after: change.after,
          }];
          fieldRows.forEach((field) => rows.push([
            historyId(item),
            change.businessDate || change.recordDate || change.date || item.businessDate || item.recordDate || item.date || '',
            labels.get(datasetKey) || change.datasetLabel || item.datasetLabel || datasetKey,
            change.action || change.operation || change.kind || item.action || item.operation || item.kind || '',
            change.rowId || change.recordUid || item.rowId || item.recordUid || historyId(item),
            field.label || field.fieldLabel || fieldLabels.get(`${datasetKey}:${field.field || field.key}`) || field.field || field.key || '整行',
            displayDiffValue(field.before),
            displayDiffValue(field.after),
            item.reason || item.description || '',
            item.createdAt || '',
            item.actor?.name || item.actorName || item.changedBy || '',
          ]));
        });
      });
      downloadCsv(rows, `日数据待同步修正清单-${chinaDateKey()}.csv`);
      setExportState('success');
    } catch {
      setExportState('error');
    }
  }

  async function confirmUndo(event) {
    event.preventDefault();
    const id = historyId(undoTarget);
    if (!id || !undoPreview?.previewId || !undoPassword || undoState === 'saving') return;
    const nextRequestKey = createDailyDataRequestKey();
    setUndoState('saving');
    setUndoMessage('正在原子撤销这次修改…');
    try {
      const result = await executeDailyDataUndo(id, {
        previewId: undoPreview.previewId,
        requestKey: nextRequestKey,
        password: undoPassword,
      });
      if (result?.ok === false) throw new Error(result?.message || '撤销未完成');
      setUndoState('success');
      setUndoMessage('这次修改已撤销，看板将重新计算。');
      onDataChanged?.();
      await Promise.all([
        loadPage(activeDatasetKey, '', []),
        loadHistory({ scope: historyScope }),
      ]);
    } catch (error) {
      if (error?.ambiguous) {
        try {
          const known = await loadDailyDataChangeByRequestKey(nextRequestKey);
          const found = isConfirmedMutation(known);
          if (found) {
            setUndoState('success');
            setUndoMessage('撤销已完成，并已通过变更记录确认。');
            onDataChanged?.();
            await loadHistory({ scope: historyScope });
            return;
          }
        } catch {
          // Keep the unresolved operation blocked.
        }
        setOperationUnresolved(true);
        setUndoState('unknown');
        setUndoMessage('撤销结果待确认。请勿重复执行，并刷新核对变更记录。');
        return;
      }
      setUndoState('error');
      setUndoMessage(error.message || '撤销失败');
    }
  }

  const previewSummary = normalizeSummary(preview?.summary, preview?.changes);
  const requiredConfirmation = preview?.confirmation || (preview?.requiresDeleteConfirmation ? '确认删除' : '');
  const reasonError = validateReason(reason);
  const reasonLength = Array.from(reason.trim()).length;
  const canExecute = previewState === 'ready'
    && Boolean(preview?.previewId)
    && (!preview?.requiresPassword || Boolean(password))
    && (!requiredConfirmation || confirmation === requiredConfirmation)
    && !operationUnresolved;

  return (
    <div className="ddc-page" ref={rootRef}>
      <header className="ddc-toolbar">
        <div className="ddc-title">
          <h2>日数据修正</h2>
          <span>仅超级管理员 · 修正已发生的原始日数据</span>
        </div>
        <div className="ddc-toolbar__actions">
          <button className="ddc-icon-btn" type="button" aria-label="前一天" onClick={() => requestDateChange(shiftDateKey(selectedDate, -1))} disabled={selectedDate <= minimumDate}>‹</button>
          <div className="ddc-date-wrap">
            <button
              className="ddc-date-button"
              type="button"
              ref={calendarButtonRef}
              aria-haspopup="dialog"
              aria-expanded={calendarOpen}
              onClick={() => {
                setCalendarMonth(selectedDate.slice(0, 7));
                setCalendarOpen((open) => !open);
              }}
            >
              <span>业务日期</span>
              <strong>{formatBusinessDate(selectedDate)}</strong>
            </button>
            <CalendarPopover
              open={calendarOpen}
              month={calendarMonth}
              selectedDate={selectedDate}
              today={today}
              minimumDate={minimumDate}
              datasets={datasets}
              calendarDays={calendarState.days}
              loading={calendarState.status === 'loading'}
              error={calendarState.status === 'error' ? calendarState.error : ''}
              pendingDate={dirtyCount ? selectedDate : ''}
              anchorRef={calendarButtonRef}
              onMonthChange={setCalendarMonth}
              onSelect={requestDateChange}
              onClose={() => {
                setCalendarOpen(false);
                requestAnimationFrame(() => calendarButtonRef.current?.focus());
              }}
              onRetry={loadCalendar}
            />
          </div>
          <button className="ddc-icon-btn" type="button" aria-label="后一天" onClick={() => requestDateChange(shiftDateKey(selectedDate, 1))} disabled={selectedDate >= today}>›</button>
          <button className="ddc-btn" type="button" onClick={openHistory}>变更记录</button>
          <span className={`ddc-dirty-badge${dirtyCount ? ' is-dirty' : ''}`} role="status">{dirtyCount ? `${dirtyCount} 项待保存` : '无待保存修改'}</span>
          <button className="ddc-btn ddc-btn--primary" type="button" onClick={() => openPreview()} disabled={!dirtyCount || operationUnresolved}>预览并保存{dirtyCount ? `（${dirtyCount}）` : ''}</button>
        </div>
      </header>

      <div className="ddc-responsibility-note" role="note">
        <strong>事实修正边界</strong>
        <span>这里只修正六类已发生日级事实，不维护未来目标。完整工作簿覆盖导入会以 Excel 内容覆盖相关修正；永久清空会删除这些事实并使对应撤销失效。</span>
      </div>

      {operationUnresolved && (
        <p className="ddc-message ddc-message--error" role="alert">上次写入结果待确认，已暂停新的保存与撤销。请刷新页面并核对变更记录。</p>
      )}
      {metaState.status === 'error' && <p className="ddc-message ddc-message--error" role="alert">{metaState.error}</p>}
      {selectedDate === today && (
        <p className="ddc-message ddc-today-note" role="note">今天的数据明日才进入正式看板口径。</p>
      )}

      <nav className="ddc-tabs" role="tablist" aria-label="日数据类型">
        {datasets.map((dataset, index) => {
          const datasetDirty = (drafts[dataset.key] || []).length;
          const count = rowCounts[dataset.key];
          return (
            <button
              type="button"
              role="tab"
              id={datasetTabId(dataset.key)}
              aria-controls={datasetPanelId(dataset.key)}
              aria-selected={dataset.key === activeDatasetKey}
              tabIndex={dataset.key === activeDatasetKey ? 0 : -1}
              className={dataset.key === activeDatasetKey ? 'is-active' : ''}
              key={dataset.key}
              onClick={() => setActiveDatasetKey(dataset.key)}
              onKeyDown={(event) => handleDatasetTabKeyDown(event, index)}
            >
              <span>{dataset.label}</span>
              {Number.isFinite(count) && <small>{count}</small>}
              {datasetDirty > 0 && <i aria-label={`${datasetDirty}项待保存`}>{datasetDirty}</i>}
            </button>
          );
        })}
      </nav>

      {activeDataset && (
        <div className={`ddc-authority${activeDataset.editable ? '' : ' is-readonly'}`} role="note">
          <strong>{activeDataset.editable ? '数据口径' : '当前来源只读'}</strong>
          <span>{activeDataset.authorityMessage}</span>
        </div>
      )}

      {activeDataset && (
        <DatasetGrid
          dataset={activeDataset}
          tabId={datasetTabId(activeDataset.key)}
          panelId={datasetPanelId(activeDataset.key)}
          meta={metaState.data}
          page={activePage}
          rows={effectiveRows}
          errors={validationErrors}
          onAdd={addRow}
          onFieldChange={fieldChange}
          onDelete={deleteRow}
          onRestore={restoreRow}
          onNextPage={() => loadPage(activeDatasetKey, activePage.nextCursor, [...(activePage.cursorStack || []), activePage.cursor || ''])}
          onPreviousPage={() => {
            const stack = [...(activePage.cursorStack || [])];
            const cursor = stack.pop() || '';
            loadPage(activeDatasetKey, cursor, stack);
          }}
        />
      )}

      <AccessibleDialog
        open={unsavedOpen}
        title="有未保存修改"
        description={`${formatBusinessDate(selectedDate)} 还有 ${dirtyCount} 项修改。切换日期前请选择如何处理。`}
        onClose={() => setUnsavedOpen(false)}
        className="ddc-dialog--narrow"
      >
        <footer className="ddc-dialog-actions">
          <button className="ddc-btn" type="button" onClick={() => setUnsavedOpen(false)}>继续编辑</button>
          <button className="ddc-btn ddc-btn--danger" type="button" onClick={discardAndSwitch}>放弃并切换</button>
          <button className="ddc-btn ddc-btn--primary" type="button" onClick={() => openPreview(pendingDate)} data-autofocus>保存后切换</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={previewOpen}
        title={`预览 ${formatBusinessDate(selectedDate)} 日数据修改`}
        description={preview ? `本次共 ${summaryTotal(previewSummary)} 项变更；保存后看板将基于最新原始数据重新计算。` : '先填写修改原因，再由服务端生成准确的增改删差异。'}
        onClose={closePreview}
        lockClose={previewState === 'saving'}
        className="ddc-preview-panel"
      >
        <form className="ddc-preview-form" onSubmit={preview ? confirmExecute : generatePreview}>
          {!preview && (
            <label className="ddc-field">
              <span>修改原因 <b>必填</b></span>
              <textarea
                id="ddc-change-reason"
                data-autofocus
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="例如：7月19日财务回款金额录入有误"
                minLength={5}
                maxLength={500}
                disabled={previewState === 'loading'}
                aria-invalid={reasonLength > 0 && reasonError ? 'true' : undefined}
                aria-describedby="ddc-change-reason-help"
                required
              />
              <small id="ddc-change-reason-help" className={reasonLength > 0 && reasonError ? 'ddc-field-error' : 'ddc-field-help'}>
                {reasonLength > 0 && reasonError ? reasonError : `请填写 5–500 个字，已输入 ${reasonLength} 个字。`}
              </small>
            </label>
          )}
          {preview && <PreviewBody preview={preview} datasets={datasets} />}
          {preview?.requiresPassword && (
            <label className="ddc-field" htmlFor="ddc-delete-password">
              <span>当前密码</span>
              <input id="ddc-delete-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={previewState === 'saving'} aria-describedby="ddc-delete-password-help" required />
              <small id="ddc-delete-password-help" className="ddc-field-help">本批次包含删除，必须验证当前账号密码。</small>
            </label>
          )}
          {preview && requiredConfirmation && (
            <label className="ddc-field" htmlFor="ddc-delete-confirmation">
              <span>输入确认短语“{requiredConfirmation}”</span>
              <input id="ddc-delete-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={previewState === 'saving'} autoComplete="off" aria-describedby="ddc-delete-confirmation-help" required />
              <small id="ddc-delete-confirmation-help" className="ddc-field-help">请逐字输入上方短语，避免误删其他日期的数据。</small>
            </label>
          )}
          {previewMessage && <p className={`ddc-message${['error', 'unknown'].includes(previewState) ? ' ddc-message--error' : ''}`} role={['error', 'unknown'].includes(previewState) ? 'alert' : 'status'}>{previewMessage}</p>}
          <footer className="ddc-dialog-actions">
            {previewState !== 'success' && <button className="ddc-btn" type="button" onClick={closePreview} disabled={previewState === 'saving'}>取消</button>}
            {!preview && (
              <button className="ddc-btn ddc-btn--primary" type="submit" disabled={Boolean(reasonError) || previewState === 'loading'}>{previewState === 'loading' ? '正在生成预览…' : '生成变更预览'}</button>
            )}
            {preview && previewState !== 'success' && previewState !== 'unknown' && (
              <button className="ddc-btn ddc-btn--primary" type="submit" disabled={!canExecute}>{previewState === 'saving' ? '保存中…' : `确认保存 ${summaryTotal(previewSummary)} 项修改`}</button>
            )}
            {previewState === 'success' && <button className="ddc-btn ddc-btn--primary" type="button" onClick={closePreview}>完成</button>}
          </footer>
        </form>
      </AccessibleDialog>

      <HistoryDrawer
        open={historyOpen}
        selectedDate={selectedDate}
        datasets={datasets}
        state={historyState}
        scope={historyScope}
        onScopeChange={changeHistoryScope}
        onClose={() => setHistoryOpen(false)}
        onLoadMore={() => loadHistory({ cursor: historyState.nextCursor, append: true, scope: historyScope })}
        onPreviewUndo={openUndo}
        onExport={exportPendingCorrections}
        exportState={exportState}
      />

      <AccessibleDialog
        open={undoOpen}
        title="预览撤销这次修改"
        description={`将生成一笔反向修改，不影响其他保存批次。原操作时间：${formatDateTime(undoTarget?.createdAt)}`}
        onClose={() => { if (undoState !== 'saving') setUndoOpen(false); }}
        lockClose={undoState === 'saving'}
        className="ddc-preview-panel"
      >
        <form className="ddc-preview-form" onSubmit={confirmUndo}>
          {undoPreview && <PreviewBody preview={undoPreview} datasets={datasets} />}
          {undoPreview && undoState !== 'success' && (
            <label className="ddc-field" htmlFor="ddc-undo-password">
              <span>当前密码</span>
              <input id="ddc-undo-password" data-autofocus type="password" autoComplete="current-password" value={undoPassword} onChange={(event) => setUndoPassword(event.target.value)} disabled={undoState === 'saving'} aria-describedby="ddc-undo-password-help" required />
              <small id="ddc-undo-password-help" className="ddc-field-help">撤销会生成新的反向事务，并再次校验当前数据状态。</small>
            </label>
          )}
          {undoMessage && <p className={`ddc-message${['error', 'unknown'].includes(undoState) ? ' ddc-message--error' : ''}`} role={['error', 'unknown'].includes(undoState) ? 'alert' : 'status'}>{undoMessage}</p>}
          <footer className="ddc-dialog-actions">
            {undoState !== 'success' && <button className="ddc-btn" type="button" onClick={() => setUndoOpen(false)} disabled={undoState === 'saving'}>取消</button>}
            {undoPreview && !['success', 'unknown'].includes(undoState) && <button className="ddc-btn ddc-btn--danger" type="submit" disabled={!undoPassword || undoState === 'saving'}>{undoState === 'saving' ? '撤销中…' : '确认撤销这次修改'}</button>}
            {undoState === 'success' && <button className="ddc-btn ddc-btn--primary" type="button" onClick={() => setUndoOpen(false)}>完成</button>}
          </footer>
        </form>
      </AccessibleDialog>
    </div>
  );
}
