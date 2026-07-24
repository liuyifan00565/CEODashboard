import { createHash } from 'node:crypto';

import { queryRows } from './db.js';
import { normalizeCustomerName } from '../src/lib/customerWorkbookSchema.js';
import { chinaToday } from './reportingCutoff.js';

// 去编码原则：模板只填业务名称，试用/客户编码由系统按稳定哈希自动生成并维护。
function stableCode(prefix, value, length = 24) {
  return `${prefix}-${createHash('sha256').update(String(value)).digest('hex').slice(0, length)}`;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const VALID_STATUSES = new Set(['active', 'completed', 'won', 'lost', 'cancelled']);

function text(value, maxLength = Infinity) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function nullableText(value, maxLength = Infinity) {
  const normalized = text(value, maxLength);
  return normalized || null;
}

function normalizeDate(value, field) {
  const normalized = text(value, 10);
  if (!DATE_PATTERN.test(normalized)) throw new Error(`${field} 必须为 YYYY-MM-DD`);
  return normalized;
}

function normalizeDateTime(value, field, required = false) {
  const normalized = text(value, 19).replace('T', ' ');
  if (!normalized) {
    if (required) throw new Error(`${field} 不能为空`);
    return null;
  }
  if (!DATETIME_PATTERN.test(normalized)) throw new Error(`${field} 必须为 YYYY-MM-DD HH:mm:ss`);
  return normalized;
}

function moneyWanToYuan(value, field) {
  if (value == null || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`${field} 必须是非负数字`);
  return Math.round((amount * 10000 + Number.EPSILON) * 100) / 100;
}

function rowError(errors, index, field, message) {
  errors.push({ row: index + 2, field, message });
}

const OPERATIONAL_FACT_CUTOFF_CODE = 'FACT_DATE_AFTER_OPERATIONAL_CUTOFF';
const OPERATIONAL_FACT_FIELDS = Object.freeze({
  'presale-trial-maintenance': Object.freeze([
    ['account_opened_date', '开户日期'],
    ['trial_start_date', '试用开始日期'],
    ['first_login_at', '首次登录时间'],
    ['initialization_completed_at', '初始化完成时间'],
    ['product_sync_completed_at', '商品同步完成时间'],
    ['script_supplement_completed_at', '话术补充完成时间'],
    ['trial_completed_at', '试用完成时间'],
    ['deal_at', '成交时间'],
    ['cancelled_at', '取消时间'],
    ['lost_at', '流失时间'],
  ]),
  'presale-trial-behavior-import': Object.freeze([
    ['behavior_at', '行为时间'],
  ]),
  'presale-trial-assignment-import': Object.freeze([
    ['assigned_at', '接手时间'],
    ['ended_at', '结束时间'],
  ]),
});

function validDateKey(value) {
  const textValue = String(value || '');
  if (!DATE_PATTERN.test(textValue)) return false;
  const date = new Date(`${textValue}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === textValue;
}

export function validatePresaleOperationalCutoff(
  pageKey,
  rows,
  operationalCutoff = chinaToday(),
) {
  if (!validDateKey(operationalCutoff)) throw new TypeError('operationalCutoff 必须是有效的 YYYY-MM-DD 日期');
  const fields = OPERATIONAL_FACT_FIELDS[pageKey];
  if (!fields) return [];
  const errors = [];
  for (let index = 0; index < rows.length; index += 1) {
    for (const [field, label] of fields) {
      const value = rows[index]?.[field];
      const factDate = value == null || value === '' ? '' : String(value).slice(0, 10);
      if (factDate && validDateKey(factDate) && factDate > operationalCutoff) {
        errors.push({
          code: OPERATIONAL_FACT_CUTOFF_CODE,
          row: index + 2,
          field,
          message: `已发生事实「${label}」为 ${value}，晚于北京时间今天 ${operationalCutoff}；日常存量导入不能写入明天及未来事实。`,
        });
      }
    }
  }
  return errors;
}

function operationalCutoffFailure(pageKey, rows, operationalCutoff) {
  const errors = validatePresaleOperationalCutoff(pageKey, rows, operationalCutoff);
  return errors.length ? { written: 0, skipped: rows.length, errors } : null;
}

function rethrowDatabaseError(error) {
  if (error?.code || error?.errno || error?.sqlState) throw error;
}

function pushNameEntry(map, name, row) {
  const key = String(name || '').trim();
  if (!key) return;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(row);
}

async function loadDimensionMaps(connection) {
  const [channels, staff, versions] = await Promise.all([
    queryRows(connection, 'SELECT channel_id, channel_key, channel_name, is_enabled FROM dim_channel'),
    queryRows(connection, 'SELECT staff_id, staff_code, staff_name, is_delivery, is_enabled FROM dim_staff'),
    queryRows(connection, 'SELECT version_id, version_key, version_name, is_enabled FROM dim_product_version'),
  ]);
  const channelsByName = new Map();
  const staffByName = new Map();
  const versionsByName = new Map();
  channels.forEach((row) => pushNameEntry(channelsByName, row.channel_name, row));
  staff.forEach((row) => pushNameEntry(staffByName, row.staff_name, row));
  versions.forEach((row) => pushNameEntry(versionsByName, row.version_name, row));
  return { channelsByName, staffByName, versionsByName };
}

// 按业务名称唯一解析维度；名称不存在/停用/重名都给出明确指引，不再要求用户填编码。
function resolveByName(map, name, { label, filter = () => true } = {}) {
  const candidates = (map.get(String(name || '').trim()) ?? [])
    .filter((row) => Number(row.is_enabled) === 1)
    .filter(filter);
  if (!candidates.length) throw new Error(`${label}不存在或已停用：${name}`);
  if (candidates.length > 1) throw new Error(`存在多个同名${label}，请先在主数据中区分名称：${name}`);
  return candidates[0];
}

// 行为/归属表按客户名称定位试用；同客户多条试用时用试用开始日期消歧。
async function resolveTrialByCustomer(connection, customerName, trialStartDate) {
  const normalizedName = normalizeCustomerName(customerName);
  const rows = await queryRows(connection, `
    SELECT t.trial_id, t.trial_code, t.trial_start_date, t.data_origin, t.channel_id
    FROM fact_presale_trial t
    JOIN dim_customer c ON c.customer_id = t.customer_id
    WHERE c.normalized_name = ?
       OR EXISTS (
         SELECT 1 FROM dim_customer_alias a
         WHERE a.customer_id = c.customer_id AND a.normalized_name = ?
       )
    FOR UPDATE OF t
  `, [normalizedName, normalizedName]);
  if (!rows.length) throw new Error(`客户没有试用记录：${customerName}`);
  if (trialStartDate) {
    const matches = rows.filter((row) => String(row.trial_start_date).slice(0, 10) === trialStartDate);
    if (!matches.length) throw new Error(`客户在 ${trialStartDate} 没有试用记录：${customerName}`);
    if (matches.length > 1) throw new Error(`客户同日存在多条试用，无法定位：${customerName}`);
    return matches[0];
  }
  if (rows.length > 1) throw new Error(`客户存在多条试用记录，请填写试用开始日期定位：${customerName}`);
  return rows[0];
}

// 主记录幂等锚点：同一客户 + 同一试用开始日期视为同一条试用；不存在则生成稳定试用编码。
async function resolveOrCreateTrialAnchor(connection, customerId, trialStartDate, customerName) {
  const rows = await queryRows(connection, `
    SELECT trial_id, trial_code, data_origin
    FROM fact_presale_trial
    WHERE customer_id = ? AND trial_start_date = ?
    LIMIT 2
    FOR UPDATE
  `, [customerId, trialStartDate]);
  if (rows.length > 1) throw new Error(`客户同日存在多条试用，无法幂等更新：${customerName}`);
  if (rows[0]) return rows[0];
  return { trial_id: null, trial_code: stableCode('trial', `${customerId}|${trialStartDate}`), data_origin: null };
}

async function ensureCustomerIdentity(connection, customerCode, customerName) {
  const normalizedName = normalizeCustomerName(customerName);
  const codeRows = await queryRows(connection, `
    SELECT customer_id, customer_code, normalized_name
    FROM dim_customer
    WHERE customer_code = ?
    LIMIT 1
    FOR UPDATE
  `, [customerCode]);
  const matchedCode = codeRows[0]?.customer_code;
  const [canonicalNameRows, aliasNameRows] = await Promise.all([
    queryRows(connection, `
      SELECT customer_id, customer_code, normalized_name
      FROM dim_customer
      WHERE normalized_name = ?
      FOR UPDATE
    `, [normalizedName]),
    queryRows(connection, `
      SELECT customer.customer_id, customer.customer_code, alias.normalized_name
      FROM dim_customer_alias alias
      JOIN dim_customer customer ON customer.customer_id = alias.customer_id
      WHERE alias.normalized_name = ?
      FOR UPDATE
    `, [normalizedName]),
  ]);
  const nameMatches = [...canonicalNameRows, ...aliasNameRows];
  const nameCustomerIds = new Set(nameMatches.map((row) => String(row.customer_id)));
  let customerId = codeRows[0]?.customer_id;
  let resolvedCode = matchedCode;
  if (customerId == null) {
    if (nameCustomerIds.size > 1) throw new Error(`客户名称对应多个主档，无法唯一精确匹配：${customerName}`);
    customerId = nameMatches[0]?.customer_id;
    resolvedCode = nameMatches[0]?.customer_code ?? customerCode;
  }
  if (customerId == null) {
    const [result] = await connection.execute(`
      INSERT INTO dim_customer (customer_code, canonical_name, normalized_name, is_enabled)
      VALUES (?, ?, ?, 1)
      ON CONFLICT (customer_code) DO UPDATE SET
        is_enabled = 1
    `, [customerCode, customerName, normalizedName]);
    customerId = result?.insertId;
  }
  if (!/^[1-9]\d*$/.test(String(customerId ?? ''))) throw new Error(`客户主档未返回有效主键：${customerName}`);
  if (nameCustomerIds.size === 0 || (nameCustomerIds.size === 1 && nameCustomerIds.has(String(customerId)))) {
    await connection.execute(`
      INSERT INTO dim_customer_alias (customer_id, alias_name, normalized_name)
      VALUES (?, ?, ?)
      ON CONFLICT (normalized_name) DO UPDATE SET alias_name = EXCLUDED.alias_name
    `, [customerId, customerName, normalizedName]);
  }
  return { customerId, customerCode: resolvedCode ?? customerCode };
}

function validateLifecycle(row) {
  const customerName = text(row.customer_name, 255);
  const channelName = text(row.channel_name, 100);
  const ownerStaffName = nullableText(row.config_owner_name, 100);
  const expectedVersionName = nullableText(row.expected_version_name, 100);
  const purchasedVersionName = nullableText(row.purchased_version_name, 100);
  if (!customerName || !channelName) throw new Error('客户名称和渠道名称不能为空');

  const trialStartDate = normalizeDate(row.trial_start_date, '试用开始日期');
  const baseExpiryDate = normalizeDate(row.base_expiry_date, '原始到期日期');
  if (baseExpiryDate < trialStartDate) throw new Error('原始到期日期不能早于试用开始日期');

  const events = {
    firstLoginAt: normalizeDateTime(row.first_login_at, '首次登录时间'),
    initializationCompletedAt: normalizeDateTime(row.initialization_completed_at, '初始化完成时间'),
    productSyncCompletedAt: normalizeDateTime(row.product_sync_completed_at, '商品同步完成时间'),
    scriptSupplementCompletedAt: normalizeDateTime(row.script_supplement_completed_at, '话术补充完成时间'),
    trialCompletedAt: normalizeDateTime(row.trial_completed_at, '试用完成时间'),
    dealAt: normalizeDateTime(row.deal_at, '成交时间'),
    cancelledAt: normalizeDateTime(row.cancelled_at, '取消时间'),
    lostAt: normalizeDateTime(row.lost_at, '流失时间'),
  };
  for (const [name, value] of Object.entries(events)) {
    if (value && value.slice(0, 10) < trialStartDate) throw new Error(`${name} 不能早于试用开始日期`);
  }

  const status = text(row.status, 20);
  if (!VALID_STATUSES.has(status)) throw new Error(`状态不合法：${status || '空'}`);
  const terminalCount = Number(Boolean(events.dealAt)) + Number(Boolean(events.cancelledAt)) + Number(Boolean(events.lostAt));
  if (terminalCount > 1) throw new Error('成交、取消、流失事件只能存在一种');
  if (status === 'active' && (events.trialCompletedAt || terminalCount)) throw new Error('active 状态不能包含完成或终止事件');
  if (status === 'completed' && (!events.trialCompletedAt || terminalCount)) throw new Error('completed 状态必须有试用完成时间且不能有终止事件');
  if (status === 'won' && (!events.trialCompletedAt || !events.dealAt)) throw new Error('won 状态必须同时有试用完成和成交时间');
  if (status === 'lost' && !events.lostAt) throw new Error('lost 状态必须有流失时间');
  if (status === 'cancelled' && !events.cancelledAt) throw new Error('cancelled 状态必须有取消时间');
  if (events.dealAt && events.trialCompletedAt && events.dealAt < events.trialCompletedAt) throw new Error('成交时间不能早于试用完成时间');

  const expectedPriceYuan = moneyWanToYuan(row.expected_price_wan, '预计金额');
  const actualDealAmountYuan = moneyWanToYuan(row.actual_deal_amount_wan, '实际付款金额');
  if (status !== 'won' && (purchasedVersionName || actualDealAmountYuan != null)) throw new Error('仅 won 状态可以填写购买版本或实际付款金额');

  return {
    customerName,
    channelName,
    ownerStaffName,
    expectedVersionName,
    purchasedVersionName,
    accountOpenedDate: row.account_opened_date ? normalizeDate(row.account_opened_date, '开户日期') : null,
    expectedPriceYuan,
    actualDealAmountYuan,
    trialStartDate,
    baseExpiryDate,
    status,
    ...events,
  };
}

export async function persistPresaleTrials(connection, rows, { operationalCutoff = chinaToday() } = {}) {
  const cutoffFailure = operationalCutoffFailure('presale-trial-maintenance', rows, operationalCutoff);
  if (cutoffFailure) return cutoffFailure;
  const dimensions = await loadDimensionMaps(connection);
  let written = 0;
  let skipped = 0;
  const errors = [];

  for (let index = 0; index < rows.length; index += 1) {
    try {
      const input = validateLifecycle(rows[index]);
      const channel = resolveByName(dimensions.channelsByName, input.channelName, { label: '渠道' });
      const owner = input.ownerStaffName
        ? resolveByName(dimensions.staffByName, input.ownerStaffName, {
          label: '交付人员',
          filter: (row) => Number(row.is_delivery) === 1,
        })
        : null;
      const expectedVersion = input.expectedVersionName
        ? resolveByName(dimensions.versionsByName, input.expectedVersionName, { label: '意向版本' })
        : null;
      const purchasedVersion = input.purchasedVersionName
        ? resolveByName(dimensions.versionsByName, input.purchasedVersionName, { label: '购买版本' })
        : null;

      const { customerId, customerCode } = await ensureCustomerIdentity(
        connection,
        stableCode('customer', normalizeCustomerName(input.customerName)),
        input.customerName,
      );
      const anchor = await resolveOrCreateTrialAnchor(connection, customerId, input.trialStartDate, input.customerName);
      if (anchor.data_origin === 'local_seed') throw new Error(`禁止通过维护导入覆盖本地种子：${input.customerName}`);
      input.trialCode = anchor.trial_code;
      input.customerCode = customerCode;

      await connection.execute(`
        INSERT INTO fact_presale_trial (
          trial_code, customer_code, customer_name, customer_id, channel_id, config_owner_id,
          account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan,
          trial_start_date, base_expiry_date, current_expiry_date, total_extension_days,
          first_login_at, initialization_completed_at, product_sync_completed_at,
          script_supplement_completed_at, trial_completed_at, deal_at, cancelled_at, lost_at,
          actual_deal_amount_yuan, status, data_origin
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'maintenance_import')
        ON CONFLICT (trial_code) DO UPDATE SET
          customer_code = EXCLUDED.customer_code, customer_name = EXCLUDED.customer_name, customer_id = EXCLUDED.customer_id,
          channel_id = EXCLUDED.channel_id, config_owner_id = EXCLUDED.config_owner_id,
          account_opened_date = EXCLUDED.account_opened_date, expected_version_id = EXCLUDED.expected_version_id,
          purchased_version_id = EXCLUDED.purchased_version_id, expected_price_yuan = EXCLUDED.expected_price_yuan,
          trial_start_date = EXCLUDED.trial_start_date, base_expiry_date = EXCLUDED.base_expiry_date,
          current_expiry_date = EXCLUDED.base_expiry_date + (fact_presale_trial.total_extension_days * INTERVAL '1 day'),
          first_login_at = EXCLUDED.first_login_at, initialization_completed_at = EXCLUDED.initialization_completed_at,
          product_sync_completed_at = EXCLUDED.product_sync_completed_at,
          script_supplement_completed_at = EXCLUDED.script_supplement_completed_at,
          trial_completed_at = EXCLUDED.trial_completed_at, deal_at = EXCLUDED.deal_at,
          cancelled_at = EXCLUDED.cancelled_at, lost_at = EXCLUDED.lost_at,
          actual_deal_amount_yuan = EXCLUDED.actual_deal_amount_yuan, status = EXCLUDED.status,
          data_origin = 'maintenance_import'
      `, [
        input.trialCode, input.customerCode, input.customerName, customerId, channel.channel_id, owner?.staff_id ?? null,
        input.accountOpenedDate, expectedVersion?.version_id ?? null, purchasedVersion?.version_id ?? null,
        input.expectedPriceYuan, input.trialStartDate, input.baseExpiryDate, input.baseExpiryDate,
        input.firstLoginAt, input.initializationCompletedAt, input.productSyncCompletedAt,
        input.scriptSupplementCompletedAt, input.trialCompletedAt, input.dealAt, input.cancelledAt,
        input.lostAt, input.actualDealAmountYuan, input.status,
      ]);
      written += 1;
    } catch (error) {
      rethrowDatabaseError(error);
      skipped += 1;
      rowError(errors, index, 'customer_name', error.message);
    }
  }
  return { written, skipped, errors };
}

export async function persistPresaleBehaviors(connection, rows, { operationalCutoff = chinaToday() } = {}) {
  const cutoffFailure = operationalCutoffFailure('presale-trial-behavior-import', rows, operationalCutoff);
  if (cutoffFailure) return cutoffFailure;
  let written = 0;
  let skipped = 0;
  const errors = [];
  for (let index = 0; index < rows.length; index += 1) {
    try {
      const customerName = text(rows[index].customer_name, 255);
      const trialStartDate = rows[index].trial_start_date ? normalizeDate(rows[index].trial_start_date, '试用开始日期') : null;
      const behaviorType = text(rows[index].behavior_type, 40);
      const behaviorAt = normalizeDateTime(rows[index].behavior_at, '行为时间', true);
      const source = nullableText(rows[index].source, 50) || 'maintenance_import';
      if (!customerName || !behaviorType) throw new Error('客户名称和行为类型不能为空');
      if (source === 'local_seed') throw new Error('行为来源不能写为 local_seed');
      const trial = await resolveTrialByCustomer(connection, customerName, trialStartDate);
      if (trial.data_origin === 'local_seed') throw new Error(`禁止给本地种子追加真实行为：${customerName}`);
      if (behaviorAt.slice(0, 10) < String(trial.trial_start_date).slice(0, 10)) throw new Error('行为时间不能早于试用开始日期');
      await connection.execute(`
        INSERT INTO fact_presale_trial_behavior (trial_id, behavior_type, behavior_at, source)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (trial_id, behavior_type, behavior_at) DO UPDATE SET source = EXCLUDED.source
      `, [trial.trial_id, behaviorType, behaviorAt, source]);
      written += 1;
    } catch (error) {
      rethrowDatabaseError(error);
      skipped += 1;
      rowError(errors, index, 'behavior_at', error.message);
    }
  }
  return { written, skipped, errors };
}

export async function persistPresaleAssignments(connection, rows, {
  actor,
  operationalCutoff = chinaToday(),
} = {}) {
  const cutoffFailure = operationalCutoffFailure('presale-trial-assignment-import', rows, operationalCutoff);
  if (cutoffFailure) return cutoffFailure;
  const dimensions = await loadDimensionMaps(connection);
  const authenticatedActor = text(actor, 100);
  if (!authenticatedActor) throw new Error('人员归属导入缺少认证操作人');
  let written = 0;
  let skipped = 0;
  const errors = [];
  const touchedTrialIds = new Set();

  const orderedRows = rows
    .map((row, sourceIndex) => ({ row, sourceIndex }))
    .sort((left, right) => `${left.row.customer_name}|${left.row.assigned_at}`.localeCompare(`${right.row.customer_name}|${right.row.assigned_at}`));
  for (let index = 0; index < orderedRows.length; index += 1) {
    const { row, sourceIndex } = orderedRows[index];
    try {
      const customerName = text(row.customer_name, 255);
      const trialStartDate = row.trial_start_date ? normalizeDate(row.trial_start_date, '试用开始日期') : null;
      const staffName = text(row.staff_name, 100);
      const assignedAt = normalizeDateTime(row.assigned_at, '接手时间', true);
      const endedAt = normalizeDateTime(row.ended_at, '结束时间');
      if (!customerName || !staffName) throw new Error('客户名称和交付人员姓名不能为空');
      if (endedAt && endedAt < assignedAt) throw new Error('结束时间不能早于接手时间');
      const trial = await resolveTrialByCustomer(connection, customerName, trialStartDate);
      if (trial.data_origin === 'local_seed') throw new Error(`禁止给本地种子追加真实人员归属：${customerName}`);
      if (assignedAt.slice(0, 10) < String(trial.trial_start_date).slice(0, 10)) throw new Error('接手时间不能早于试用开始日期');
      const staff = resolveByName(dimensions.staffByName, staffName, {
        label: '交付人员',
        filter: (candidate) => Number(candidate.is_delivery) === 1,
      });

      const overlap = await queryRows(connection, `
        SELECT assignment_id
        FROM fact_presale_trial_assignment
        WHERE trial_id = ?
          AND NOT (staff_id = ? AND assigned_at = ?)
          AND assigned_at < COALESCE(?, '9999-12-31 23:59:59')
          AND COALESCE(ended_at, '9999-12-31 23:59:59') > ?
        LIMIT 1
      `, [trial.trial_id, staff.staff_id, assignedAt, endedAt, assignedAt]);
      if (overlap[0]) throw new Error(`人员归属时间与已有记录重叠：${customerName}`);

      // 归属渠道跟随试用主记录，不再要求模板单独填渠道。
      await connection.execute(`
        INSERT INTO fact_presale_trial_assignment
          (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (trial_id, staff_id, assigned_at) DO UPDATE SET
          channel_id = EXCLUDED.channel_id, ended_at = EXCLUDED.ended_at, created_by = EXCLUDED.created_by
      `, [trial.trial_id, trial.channel_id, staff.staff_id, assignedAt, endedAt, authenticatedActor]);
      touchedTrialIds.add(trial.trial_id);
      written += 1;
    } catch (error) {
      rethrowDatabaseError(error);
      skipped += 1;
      rowError(errors, sourceIndex, 'assigned_at', error.message);
    }
  }

  for (const trialId of touchedTrialIds) {
    await connection.execute(`
      UPDATE fact_presale_trial
      SET config_owner_id = (
        SELECT assignment.staff_id
        FROM fact_presale_trial_assignment assignment
        WHERE assignment.trial_id = ? AND assignment.ended_at IS NULL
        ORDER BY assignment.assigned_at DESC, assignment.assignment_id DESC
        LIMIT 1
      )
      WHERE trial_id = ?
    `, [trialId, trialId]);
  }
  return { written, skipped, errors };
}
