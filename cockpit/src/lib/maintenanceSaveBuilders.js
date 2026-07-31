const MONTH_KEY_RE = /^m(\d{2})$/;
const TARGET_MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];

/**
 * 全年目标只补空白月份：保留已有月目标，把剩余金额按分平均分配到 0 值月份。
 * @param {Record<string, number|string>} monthTargets
 * @param {number|string} annualTargetWan
 * @returns {Record<string, number>}
 */
export function distributeAnnualTargetAcrossBlankMonths(monthTargets, annualTargetWan) {
  const valuesInCents = Object.fromEntries(TARGET_MONTH_KEYS.map((key) => [
    key,
    Math.max(0, Math.round((Number(monthTargets?.[key]) || 0) * 100)),
  ]));
  const blankKeys = TARGET_MONTH_KEYS.filter((key) => valuesInCents[key] === 0);
  if (!blankKeys.length) {
    return Object.fromEntries(TARGET_MONTH_KEYS.map((key) => [key, valuesInCents[key] / 100]));
  }

  const fixedCents = TARGET_MONTH_KEYS.reduce((sum, key) => (
    blankKeys.includes(key) ? sum : sum + valuesInCents[key]
  ), 0);
  const requestedCents = Math.max(0, Math.round((Number(annualTargetWan) || 0) * 100));
  const remainderCents = Math.max(0, requestedCents - fixedCents);
  const baseCents = Math.floor(remainderCents / blankKeys.length);
  const extraCentCount = remainderCents % blankKeys.length;

  blankKeys.forEach((key, index) => {
    valuesInCents[key] = baseCents + (index < extraCentCount ? 1 : 0);
  });
  return Object.fromEntries(TARGET_MONTH_KEYS.map((key) => [key, valuesInCents[key] / 100]));
}

function monthKeyToMM(monthKey) {
  const m = MONTH_KEY_RE.exec(String(monthKey || ''));
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1 || n > 12) return null;
  return String(n).padStart(2, '0');
}

function splitDraftKey(key) {
  const sep = String(key || '').indexOf('|');
  if (sep < 0) return { rowId: '', field: '' };
  return { rowId: String(key).slice(0, sep), field: String(key).slice(sep + 1) };
}

function splitCostDraftKey(key) {
  const parts = String(key || '').split('|');
  return {
    rowId: parts[0] || '',
    monthKey: parts[1] || '',
    valueField: parts[2] || 'operations',
  };
}

function splitTargetDraftKey(key) {
  const parts = String(key || '').split('|');
  return {
    rowId: parts[0] || '',
    monthKey: parts[1] || '',
    valueField: parts[2] || 'target',
  };
}

/**
 * 目标维护：把 draft（"summary-<deptId>|mXX" -> 万）转成部门级保存行。
 * 只产出 draft 命中且对应部门行(排除 summary-all 合计行)的格；staff_id 由后端置 NULL。
 * @param {Array} rows 快照 rows
 * @param {Record<string, number>} draft
 * @param {string|number} year
 * @returns {Array<{department_id, department_name, year_month, target_amount_wan?, target_opening_count?, target_order_count?, actual_amount_wan?, actual_opening_count?, order_count?}>}
 */
export function buildTargetSaveRows(rows, draft, year) {
  const deptRows = new Map(
    (Array.isArray(rows) ? rows : [])
      .filter((r) => r && r.type === 'department' && typeof r.id === 'string' && r.id.startsWith('summary-') && r.id !== 'summary-all')
      .map((r) => [r.id, r]),
  );
  const outByKey = new Map();
  for (const [key, value] of Object.entries(draft || {})) {
    const { rowId, monthKey, valueField } = splitTargetDraftKey(key);
    const mm = monthKeyToMM(monthKey);
    const row = deptRows.get(rowId);
    if (!mm || !row) continue;
    const yearMonth = `${year}-${mm}`;
    const mapKey = `${rowId}|${yearMonth}`;
    const existing = outByKey.get(mapKey) || {
      department_id: rowId.slice('summary-'.length),
      department_name: row.name,
      year_month: yearMonth,
    };
    const numericValue = Number(value) || 0;
    if (valueField === 'actual') existing.actual_amount_wan = numericValue;
    else if (valueField === 'targetOpenings') existing.target_opening_count = numericValue;
    else if (valueField === 'actualOpenings') existing.actual_opening_count = numericValue;
    else if (valueField === 'targetOrders') existing.target_order_count = numericValue;
    else if (valueField === 'actualOrders') existing.order_count = numericValue;
    else existing.target_amount_wan = numericValue;
    outByKey.set(mapKey, existing);
  }
  return Array.from(outByKey.values());
}

/**
 * 成本维护：把同一渠道月份的运营与人力 draft 合并为一条渠道成本行。
 * 退款冲减是只读事实（统一退款统计），成本保存不再产出 refund 字段。
 * @returns {{ rows: Array, laborRows: Array }}
 */
export function buildCostSaveRows(snapshot, draft, year) {
  const rows = Array.isArray(snapshot?.rows) ? snapshot.rows : [];
  const departmentLaborRows = Array.isArray(snapshot?.laborRows) ? snapshot.laborRows : [];
  const channelRows = new Map(
    rows.filter((r) => r && r.type === 'channel' && r.id != null).map((r) => [String(r.id), r]),
  );

  const costRowsByKey = new Map();
  for (const [key, value] of Object.entries(draft || {})) {
    const { rowId, monthKey, valueField } = splitCostDraftKey(key);
    const mm = monthKeyToMM(monthKey);
    if (!mm) continue;
    if (!['operations', 'labor'].includes(valueField)) continue;
    const yearMonth = `${year}-${mm}`;
    const chRow = channelRows.get(rowId);
    if (!chRow) continue;
    const mapKey = `${rowId}|${yearMonth}`;
    const sourcePeriod = chRow.periods?.[monthKey];
    const existing = costRowsByKey.get(mapKey) || {
      channel_id: rowId,
      channel_name: chRow.name,
      year_month: yearMonth,
      operations_amount_wan: Number(sourcePeriod?.operations) || 0,
      labor_amount_wan: sourcePeriod?.laborConfigured === false ? null : Number(sourcePeriod?.labor) || 0,
    };
    if (valueField === 'labor') {
      existing.labor_amount_wan = Number(value) || 0;
    } else {
      existing.operations_amount_wan = Number(value) || 0;
    }
    costRowsByKey.set(mapKey, existing);
  }
  const editableDepartmentRows = new Map(
    departmentLaborRows
      .filter((row) => row?.editable !== false && ['marketing', 'delivery'].includes(row?.costType))
      .map((row) => [String(row.id), row]),
  );
  const laborRowsByKey = new Map();
  for (const [key, value] of Object.entries(draft || {})) {
    const { rowId, monthKey, valueField } = splitCostDraftKey(key);
    const row = editableDepartmentRows.get(rowId);
    const mm = monthKeyToMM(monthKey);
    if (!row || !mm || valueField !== 'cost') continue;
    const yearMonth = `${year}-${mm}`;
    laborRowsByKey.set(`${row.costType}|${yearMonth}`, {
      cost_type: row.costType,
      year_month: yearMonth,
      amount_wan: Number(value) || 0,
    });
  }
  return {
    rows: Array.from(costRowsByKey.values()),
    laborRows: Array.from(laborRowsByKey.values()),
  };
}

/**
 * 组织维护：新增人员发送完整主数据；已有人员只发送实际编辑的字段，避免无关编辑触发归属重算。
 * @returns {Array<object>}
 */
export function buildOrgSaveRows(users, draft) {
  const list = Array.isArray(users) ? users : [];
  const edits = draft || {};
  const byId = new Map(list.filter((u) => u && u.id != null).map((u) => [String(u.id), u]));
  const touched = new Set();
  for (const key of Object.keys(edits)) {
    const { rowId } = splitDraftKey(key);
    if (byId.has(rowId)) touched.add(rowId);
  }
  const out = [];
  for (const id of touched) {
    const user = byId.get(id);
    const staffName = `${id}|name` in edits ? edits[`${id}|name`] : user.name;
    const staffCode = `${id}|staffCode` in edits ? edits[`${id}|staffCode`] : user.staffCode;
    const deptId = `${id}|deptId` in edits ? edits[`${id}|deptId`] : user.deptId;
    const isSales = `${id}|isSales` in edits ? edits[`${id}|isSales`] : user.isSales;
    const isDelivery = `${id}|isDelivery` in edits ? edits[`${id}|isDelivery`] : user.isDelivery;
    const isSuccess = `${id}|isSuccess` in edits ? edits[`${id}|isSuccess`] : user.isSuccess;
    const enabled = `${id}|enabled` in edits ? edits[`${id}|enabled`] : user.enabled;
    const values = {
      staff_code: String(staffCode ?? '').trim(),
      staff_name: String(staffName ?? '').trim(),
      department_id: deptId == null || deptId === '' ? null : String(deptId),
      is_sales: isSales ? 1 : 0,
      is_delivery: isDelivery ? 1 : 0,
      is_success: isSuccess ? 1 : 0,
      is_enabled: enabled == null ? null : (enabled ? 1 : 0),
    };
    const payload = { staff_id: id };
    const isNew = id.startsWith('new-staff-');
    const draftFields = {
      staffCode: 'staff_code',
      name: 'staff_name',
      deptId: 'department_id',
      isSales: 'is_sales',
      isDelivery: 'is_delivery',
      isSuccess: 'is_success',
      enabled: 'is_enabled',
    };
    for (const [draftField, payloadField] of Object.entries(draftFields)) {
      if (isNew || `${id}|${draftField}` in edits) payload[payloadField] = values[payloadField];
    }
    out.push(payload);
  }
  return out;
}

/**
 * 组织维护：把本地新增组织和已编辑组织转成后端可落库行。
 * @returns {Array<{department_id, department_code, department_name, parent_id, is_enabled}>}
 */
export function buildDepartmentSaveRows(departments, touchedDepartmentIds = []) {
  const touched = new Set((Array.isArray(touchedDepartmentIds) ? touchedDepartmentIds : []).map(String));
  return (Array.isArray(departments) ? departments : [])
    .filter((dept) => dept && (String(dept.id || '').startsWith('new-dept-') || touched.has(String(dept.id))))
    .map((dept) => ({
      department_id: String(dept.id),
      department_code: String(dept.code ?? '').trim(),
      department_name: String(dept.name ?? ''),
      parent_id: dept.parentId == null || dept.parentId === '' ? null : String(dept.parentId),
      is_enabled: dept.enabled == null ? 1 : (dept.enabled ? 1 : 0),
    }));
}

/**
 * 正式交付维护：只保留 fact_delivery_order / biz_delivery_target_monthly
 * 已存在的业务字段，避免把展示态或客户端行标识写入接口。
 * @returns {{orders: Array, targets: Array}}
 */
export function buildDeliverySaveData(orders, targets) {
  return {
    orders: (Array.isArray(orders) ? orders : []).map((row) => ({
      deliveryId: row.deliveryId == null || row.deliveryId === '' ? null : row.deliveryId,
      deliveryCode: String(row.deliveryCode ?? '').trim(),
      deliveryDate: String(row.deliveryDate ?? '').trim(),
      engineerId: row.engineerId == null || row.engineerId === '' ? null : row.engineerId,
      engineerName: String(row.engineerName ?? '').trim(),
      customerName: String(row.customerName ?? '').trim(),
      orderValueWan: Number(row.orderValueWan) || 0,
      knowledgebaseConfig: Boolean(row.knowledgebaseConfig),
    })),
    targets: (Array.isArray(targets) ? targets : []).map((row) => ({
      deliveryTargetId: row.deliveryTargetId == null || row.deliveryTargetId === '' ? null : row.deliveryTargetId,
      yearMonth: String(row.yearMonth ?? '').trim(),
      engineerId: row.engineerId == null || row.engineerId === '' ? null : row.engineerId,
      engineerName: String(row.engineerName ?? '').trim(),
      targetOrders: Math.max(0, Math.trunc(Number(row.targetOrders) || 0)),
    })),
  };
}

/**
 * 渠道维护：把本地新增渠道大类（new-channel-*）转成后端可落库行。
 * @returns {Array<{channel_id, channel_name, parent_id, is_enabled}>}
 */
export function buildChannelGroupSaveRows(groups) {
  return (Array.isArray(groups) ? groups : [])
    .filter((group) => group && String(group.id || '').startsWith('new-channel-'))
    .map((group) => ({
      channel_id: String(group.id),
      channel_name: String(group.name ?? ''),
      parent_id: group.parentId == null || group.parentId === '' ? null : String(group.parentId),
      is_enabled: group.enabled == null ? 1 : (group.enabled ? 1 : 0),
    }));
}

/**
 * 渠道维护：从受控 sources state 映射成保存行 + 删除列表。
 * @param {Array} sources 当前 sources 本地 state（含新增/编辑后的最新值）
 * @param {string[]} deletedCodes 待删除的 source_code 列表
 * @returns {{ rows: Array<{source_code, source_name, channel_id, is_excluded}>, deletions: string[] }}
 */
export function buildChannelSaveRows(sources, deletedCodes) {
  const rows = (Array.isArray(sources) ? sources : []).map((s) => ({
    source_code: String(s.code ?? ''),
    source_name: String(s.name ?? ''),
    channel_id: s.groupId == null || s.groupId === '' ? null : String(s.groupId),
    is_excluded: s.excluded || s.enabled === false ? 1 : 0,
  }));
  return { rows, deletions: Array.isArray(deletedCodes) ? deletedCodes.filter(Boolean) : [] };
}
