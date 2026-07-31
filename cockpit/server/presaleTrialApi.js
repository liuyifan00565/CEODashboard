/*
 更新时间: 2026-07-20 14:20 CST
 更新内容: 售前试用显式查询已完成月份时使用完整自然月；默认当前月仍按北京时间 D-1 与上月同日比较。
*/
/*
 更新时间: 2026-07-16 23:30:00 CST
 更新内容: 试用明细接口补充客户开户日期、实际购买版本与付款金额，并保留空付款值供客户二级页显示为未知。
*/
/*
 更新时间: 2026-07-16 22:32:00 CST
 更新内容: 新增 MySQL 售前试用明细读取与事务延期接口，按可比统计日返回生命周期、行为、人员归属、版本和延期流水，并校验幂等重试参数一致性。
*/
import { createDbConnection, isPostgres, queryRows } from './db.js';
import { readJsonBody, sendJson } from './maintenanceImport.js';
import { withBusinessWriteLock } from './businessWriteLock.js';
import { readCurrentCustomerDelivery } from './currentCustomerStats.js';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const REQUEST_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,80}$/;
const CHINA_TIME_ZONE = 'Asia/Shanghai';
const CHINA_SQL_TIME_ZONE = '+08:00';

async function setChinaSqlTimeZone(connection) {
  // Postgres 的 SET TIME ZONE 不接受占位符；此处为常量，直接内联。
  if (isPostgres()) {
    await connection.query(`SET TIME ZONE '${CHINA_TIME_ZONE}'`);
    return;
  }
  await connection.query('SET time_zone = ?', [CHINA_SQL_TIME_ZONE]);
}

function datePart(value) {
  return value ? String(value).slice(0, 10) : null;
}

function dateTimePart(value) {
  return value ? String(value).slice(0, 19) : null;
}

function addDays(dateString, days) {
  const [year, month, day] = String(dateString).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
}

function previousMonthKey(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

function daysInMonth(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function chinaTodayYMD(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHINA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

export function chinaReportingDateYMD(now = new Date()) {
  return addDays(chinaTodayYMD(now), -1);
}

export function resolvePresaleCutoffs(monthKey, reportingDate = chinaReportingDateYMD()) {
  const normalizedReportingDate = String(reportingDate || '');
  const reportingMonthKey = normalizedReportingDate.slice(0, 7);
  if (!DATE_PATTERN.test(normalizedReportingDate)
      || !MONTH_PATTERN.test(reportingMonthKey)
      || Number(normalizedReportingDate.slice(8, 10)) > daysInMonth(reportingMonthKey)) {
    const error = new Error('报告日期格式必须为有效的 YYYY-MM-DD。');
    error.statusCode = 400;
    throw error;
  }
  const resolvedMonthKey = String(monthKey || reportingMonthKey);
  if (!MONTH_PATTERN.test(resolvedMonthKey)) {
    const error = new Error('月份格式必须为 YYYY-MM。');
    error.statusCode = 400;
    throw error;
  }
  if (resolvedMonthKey > reportingMonthKey) {
    const error = new Error('暂不支持查询未来月份。');
    error.statusCode = 400;
    throw error;
  }
  const comparableDay = Number(normalizedReportingDate.slice(8, 10));
  const comparableCutoffFor = (key) => `${key}-${String(Math.min(comparableDay, daysInMonth(key))).padStart(2, '0')}`;
  const monthEndFor = (key) => `${key}-${String(daysInMonth(key)).padStart(2, '0')}`;
  const usesComparableCutoff = resolvedMonthKey === reportingMonthKey;
  const previousKey = previousMonthKey(resolvedMonthKey);
  return {
    reportingDate: normalizedReportingDate,
    comparableDay,
    currentMonthKey: reportingMonthKey,
    monthKey: resolvedMonthKey,
    asOfDate: usesComparableCutoff ? comparableCutoffFor(resolvedMonthKey) : monthEndFor(resolvedMonthKey),
    previousMonthKey: previousKey,
    previousAsOfDate: usesComparableCutoff ? comparableCutoffFor(previousKey) : monthEndFor(previousKey),
  };
}

function toMonthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}年${month}月`;
}

// 队列转化率要等整批试用走完观察期才出最终数，3 个月的试用期意味着 5 月队列到 8 月才成熟；
// 只给「本月/上月」两个选项会让任何一个成熟队列都选不到，因此回溯到最近 4 个月。
const MONTH_OPTION_COUNT = 4;

function buildMonthOptions(currentMonthKey) {
  const options = [];
  let key = currentMonthKey;
  for (let index = 0; index < MONTH_OPTION_COUNT; index += 1) {
    const label = index === 0 ? '本月' : index === 1 ? '上月' : toMonthLabel(key);
    options.push({ value: key, label });
    key = previousMonthKey(key);
  }
  return options;
}

function groupRowsByTrial(rows, mapper) {
  const grouped = new Map();
  rows.forEach((row) => {
    const key = String(row.trial_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(mapper(row));
  });
  return grouped;
}

export function mapPresaleTrialRows({ trialRows, behaviorRows, extensionRows, assignmentRows }) {
  const behaviorsByTrial = groupRowsByTrial(behaviorRows, (row) => ({
    id: String(row.behavior_id),
    type: row.behavior_type,
    at: dateTimePart(row.behavior_at),
    source: row.source || '',
  }));
  const extensionsByTrial = groupRowsByTrial(extensionRows, (row) => ({
    id: String(row.extension_id),
    additionalDays: Number(row.additional_days || 0),
    previousExpiryDate: datePart(row.previous_expiry_date),
    newExpiryDate: datePart(row.new_expiry_date),
    reason: row.reason || '',
    approvedAt: dateTimePart(row.approved_at),
    requestKey: row.request_key,
  }));
  const assignmentsByTrial = groupRowsByTrial(assignmentRows, (row) => ({
    id: String(row.assignment_id),
    staffId: String(row.staff_id),
    staffName: row.staff_name,
    channelKey: row.channel_key,
    channelName: row.channel_name,
    assignedAt: dateTimePart(row.assigned_at),
    endedAt: dateTimePart(row.ended_at),
  }));

  return trialRows.map((row) => ({
    id: String(row.trial_id),
    trialCode: row.trial_code,
    customerId: row.customer_code,
    customerName: row.customer_name,
    channelKey: row.channel_key,
    channelName: row.channel_name,
    configOwnerId: row.config_owner_id == null ? null : String(row.config_owner_id),
    configOwnerName: row.config_owner_name || null,
    expectedVersionKey: row.version_key || null,
    expectedVersionName: row.version_name || null,
    expectedPriceWan: Number(row.expected_price_yuan ?? row.standard_price_yuan ?? 0) / 10000,
    accountOpenedDate: datePart(row.resolved_opened_date || row.account_opened_date),
    purchasedVersionKey: row.purchased_version_key || null,
    purchasedVersionName: row.purchased_version_name || null,
    trialStartDate: datePart(row.trial_start_date),
    baseExpiryDate: datePart(row.base_expiry_date),
    currentExpiryDate: datePart(row.current_expiry_date),
    totalExtensionDays: Number(row.total_extension_days || 0),
    firstLoginAt: dateTimePart(row.first_login_at),
    initializationCompletedAt: dateTimePart(row.initialization_completed_at),
    productSyncCompletedAt: dateTimePart(row.product_sync_completed_at),
    scriptSupplementCompletedAt: dateTimePart(row.script_supplement_completed_at),
    trialCompletedAt: dateTimePart(row.trial_completed_at),
    dealAt: dateTimePart(row.deal_at),
    cancelledAt: dateTimePart(row.cancelled_at),
    lostAt: dateTimePart(row.lost_at),
    actualDealAmountWan: row.actual_deal_amount_yuan == null ? null : Number(row.actual_deal_amount_yuan) / 10000,
    status: row.status,
    dataOrigin: row.data_origin,
    behaviors: behaviorsByTrial.get(String(row.trial_id)) || [],
    extensions: extensionsByTrial.get(String(row.trial_id)) || [],
    assignments: assignmentsByTrial.get(String(row.trial_id)) || [],
  }));
}

export async function readPresaleTrialPayload(connection, { monthKey, reportingDate = chinaReportingDateYMD() } = {}) {
  const cutoffs = resolvePresaleCutoffs(monthKey, reportingDate);
  const [trialRows, behaviorRows, extensionRows, assignmentRows, channelRows, staffRows, versionRows, updateRows] = await Promise.all([
    queryRows(connection, `
      SELECT t.*, c.channel_key, c.channel_name,
             owner.staff_name AS config_owner_name,
             version.version_key, version.version_name, version.standard_price_yuan,
             purchased_version.version_key AS purchased_version_key,
             purchased_version.version_name AS purchased_version_name,
             COALESCE(api.api_opened_at::date, t.account_opened_date) AS resolved_opened_date
      FROM fact_presale_trial t
      JOIN dim_channel c ON c.channel_id = t.channel_id
      LEFT JOIN dim_staff owner ON owner.staff_id = t.config_owner_id
      LEFT JOIN dim_product_version version ON version.version_id = t.expected_version_id
      LEFT JOIN dim_product_version purchased_version ON purchased_version.version_id = t.purchased_version_id
      LEFT JOIN (
        SELECT nick_name, MIN(opened_at) AS api_opened_at
        FROM dim_platform_account
        GROUP BY nick_name
      ) api ON api.nick_name = t.customer_name
      WHERE t.trial_start_date <= ?
      ORDER BY t.trial_start_date, t.trial_id
    `, [cutoffs.asOfDate]),
    queryRows(connection, `
      SELECT behavior.behavior_id, behavior.trial_id, behavior.behavior_type,
             behavior.behavior_at, behavior.source
      FROM fact_presale_trial_behavior behavior
      JOIN fact_presale_trial trial ON trial.trial_id = behavior.trial_id
      WHERE trial.trial_start_date <= ?
      ORDER BY behavior.behavior_at, behavior.behavior_id
    `, [cutoffs.asOfDate]),
    queryRows(connection, `
      SELECT extension.extension_id, extension.trial_id, extension.additional_days,
             extension.previous_expiry_date, extension.new_expiry_date, extension.reason,
             extension.approved_at, extension.request_key
      FROM fact_presale_trial_extension extension
      JOIN fact_presale_trial trial ON trial.trial_id = extension.trial_id
      WHERE trial.trial_start_date <= ?
      ORDER BY extension.approved_at, extension.extension_id
    `, [cutoffs.asOfDate]),
    queryRows(connection, `
      SELECT assignment.assignment_id, assignment.trial_id, assignment.staff_id,
             assignment.assigned_at, assignment.ended_at,
             staff.staff_name, channel.channel_key, channel.channel_name
      FROM fact_presale_trial_assignment assignment
      JOIN fact_presale_trial trial ON trial.trial_id = assignment.trial_id
      JOIN dim_staff staff ON staff.staff_id = assignment.staff_id
      JOIN dim_channel channel ON channel.channel_id = assignment.channel_id
      WHERE trial.trial_start_date <= ?
      ORDER BY assignment.assigned_at, assignment.assignment_id
    `, [cutoffs.asOfDate]),
    queryRows(connection, `
      SELECT channel_id, channel_key, channel_name
      FROM dim_channel
      WHERE is_enabled = 1
      ORDER BY channel_id
    `),
    queryRows(connection, `
      SELECT staff_id, staff_code, staff_name, channel_key
      FROM dim_staff
      WHERE is_enabled = 1 AND is_delivery = 1
      ORDER BY staff_name, staff_id
    `),
    queryRows(connection, `
      SELECT version_id, version_key, version_name, standard_price_yuan, sort_order
      FROM dim_product_version
      WHERE is_enabled = 1 AND is_trial = 0 AND version_type = 'main'
      ORDER BY sort_order, version_id
    `),
    queryRows(connection, `
      -- 这些列源自 MySQL TIMESTAMP（存 UTC、按会话时区渲染）；迁移后为
      -- timestamp without time zone，不随会话时区转换，故显式按北京时间呈现。
      SELECT (GREATEST(
        COALESCE((SELECT MAX(updated_at) FROM fact_presale_trial), '1970-01-01 00:00:00'),
        COALESCE((SELECT MAX(created_at) FROM fact_presale_trial_behavior), '1970-01-01 00:00:00'),
        COALESCE((SELECT MAX(created_at) FROM fact_presale_trial_assignment), '1970-01-01 00:00:00'),
        COALESCE((SELECT MAX(created_at) FROM fact_presale_trial_extension), '1970-01-01 00:00:00')
      ) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Shanghai') AS updated_at
    `),
  ]);
  const trials = mapPresaleTrialRows({ trialRows, behaviorRows, extensionRows, assignmentRows });
  // 当前客户口径（每日快照）与售前手工导入口径并存：数量走快照，预计金额仍走意向版本×标准价。
  const currentCustomer = await readCurrentCustomerDelivery(connection, {
    monthStart: `${cutoffs.monthKey}-01`,
    asOfDate: cutoffs.asOfDate,
  });
  return {
    source: 'mysql',
    currentCustomer,
    containsSeedData: trials.some((trial) => trial.dataOrigin === 'local_seed'),
    ...cutoffs,
    monthLabel: toMonthLabel(cutoffs.monthKey),
    previousMonthLabel: toMonthLabel(cutoffs.previousMonthKey),
    updatedAt: dateTimePart(updateRows[0]?.updated_at) || `${cutoffs.asOfDate} 23:59:59`,
    monthOptions: buildMonthOptions(cutoffs.currentMonthKey),
    channels: channelRows.map((row, index) => ({
      id: String(row.channel_id),
      key: row.channel_key,
      name: row.channel_name,
      sortOrder: index,
    })),
    staff: staffRows.map((row) => ({
      id: String(row.staff_id),
      code: row.staff_code,
      name: row.staff_name,
      channelKey: row.channel_key || null,
    })),
    versions: versionRows.map((row) => ({
      id: String(row.version_id),
      key: row.version_key,
      name: row.version_name,
      standardPriceWan: Number(row.standard_price_yuan || 0) / 10000,
      sortOrder: Number(row.sort_order || 0),
    })),
    trials,
    canExtend: cutoffs.monthKey === cutoffs.currentMonthKey,
  };
}

function inputError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

export function validateExtensionPayload(body) {
  const trialId = Number(body?.trialId);
  const additionalDays = Number(body?.additionalDays);
  const requestKey = String(body?.requestKey || '').trim();
  const reason = String(body?.reason || '').trim();
  if (!Number.isSafeInteger(trialId) || trialId <= 0) throw inputError('试用 ID 不合法。');
  if (!Number.isInteger(additionalDays) || additionalDays < 1 || additionalDays > 365) {
    throw inputError('延期天数必须是 1–365 的整数。');
  }
  if (!REQUEST_KEY_PATTERN.test(requestKey)) throw inputError('延期请求幂等键不合法。');
  if (reason.length > 500) throw inputError('延期原因不能超过 500 个字符。');
  return { trialId, additionalDays, requestKey, reason };
}

export function resolveAuthenticatedActor(user) {
  const actor = (String(user?.displayName || '').trim() || String(user?.username || '').trim()).slice(0, 100);
  if (!actor) {
    const error = new Error('缺少已登录操作人。');
    error.statusCode = 401;
    throw error;
  }
  return actor;
}

function mapExtensionResult(row, idempotent = false) {
  return {
    trialId: String(row.trial_id),
    additionalDays: Number(row.additional_days),
    totalExtensionDays: Number(row.total_extension_days),
    previousExpiryDate: datePart(row.previous_expiry_date),
    expiryDate: datePart(row.new_expiry_date),
    requestKey: row.request_key,
    idempotent,
  };
}

export async function applyTrialExtension(connection, rawBody, actor) {
  const input = validateExtensionPayload(rawBody);
  const authenticatedActor = String(actor || '').trim().slice(0, 100);
  if (!authenticatedActor) throw inputError('延期操作缺少认证身份。');
  return withBusinessWriteLock(connection, async () => {
    await connection.beginTransaction();
    try {
    const trials = await queryRows(connection, `
      SELECT trial_id, status, current_expiry_date, total_extension_days
      FROM fact_presale_trial
      WHERE trial_id = ?
      FOR UPDATE
    `, [input.trialId]);
    const trial = trials[0];
    if (!trial) {
      const error = new Error('未找到需要延期的试用用户。');
      error.statusCode = 404;
      throw error;
    }

    const existing = await queryRows(connection, `
      SELECT extension.trial_id, extension.additional_days,
             extension.previous_expiry_date, extension.new_expiry_date,
             extension.request_key, COALESCE(extension.reason, '') AS reason,
             trial.total_extension_days
      FROM fact_presale_trial_extension extension
      JOIN fact_presale_trial trial ON trial.trial_id = extension.trial_id
      WHERE extension.request_key = ?
      LIMIT 1
    `, [input.requestKey]);
    if (existing[0]) {
      const sameRequest = Number(existing[0].trial_id) === input.trialId
        && Number(existing[0].additional_days) === input.additionalDays
        && String(existing[0].reason || '') === input.reason;
      if (!sameRequest) {
        const error = new Error('延期请求幂等键已绑定其他参数，请刷新后重试。');
        error.statusCode = 409;
        throw error;
      }
      await connection.commit();
      return mapExtensionResult(existing[0], true);
    }
    if (trial.status !== 'active') {
      const error = new Error('仅支持为当前仍在进行的试用叠加延期。');
      error.statusCode = 409;
      throw error;
    }

    const previousExpiryDate = datePart(trial.current_expiry_date);
    const expiryDate = addDays(previousExpiryDate, input.additionalDays);
    await connection.execute(`
      INSERT INTO fact_presale_trial_extension (
        trial_id, additional_days, previous_expiry_date, new_expiry_date,
        reason, requested_by, approved_by, created_by, request_key, approved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [
      input.trialId,
      input.additionalDays,
      previousExpiryDate,
      expiryDate,
      input.reason || null,
      authenticatedActor,
      authenticatedActor,
      authenticatedActor,
      input.requestKey,
    ]);
    await connection.execute(`
      UPDATE fact_presale_trial
      SET current_expiry_date = ?,
          total_extension_days = total_extension_days + ?
      WHERE trial_id = ?
    `, [expiryDate, input.additionalDays, input.trialId]);
    await connection.commit();
    return {
      trialId: String(input.trialId),
      additionalDays: input.additionalDays,
      totalExtensionDays: Number(trial.total_extension_days || 0) + input.additionalDays,
      previousExpiryDate,
      expiryDate,
      requestKey: input.requestKey,
      idempotent: false,
    };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}

/** GET /api/presale-trials?month=YYYY-MM */
export async function handlePresaleTrialDataRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const reportingDate = chinaReportingDateYMD();
  const monthKey = url.searchParams.get('month') || undefined;
  let connection;
  try {
    connection = await createDbConnection();
    await setChinaSqlTimeZone(connection);
    const payload = await readPresaleTrialPayload(connection, { monthKey, reportingDate });
    sendJson(res, 200, payload);
  } catch (error) {
    if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: `售前试用数据接口异常：${error.message}` });
  } finally {
    await connection?.end();
  }
}

/** POST /api/presale-trial-extensions */
export async function handlePresaleTrialExtensionRequest(req, res) {
  let connection;
  try {
    const body = await readJsonBody(req, 64 * 1024);
    connection = await createDbConnection();
    await setChinaSqlTimeZone(connection);
    const result = await applyTrialExtension(connection, body, resolveAuthenticatedActor(req.user));
    sendJson(res, 200, { ok: true, extension: result });
  } catch (error) {
    if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: `试用延期接口异常：${error.message}` });
  } finally {
    await connection?.end();
  }
}
