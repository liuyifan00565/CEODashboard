// 更新时间: 2026-07-23
// 更新内容: 客户快照落库后按客户概览的稳定客户身份解析 customer_id。
// 更新时间: 2026-07-17 11:30:00 CST
// 更新内容: 外部算力 API 落库窗口固定截止到北京时间 D-1 完整日，月初自动回落到上月完整月。
// 更新时间: 2026-07-16 20:21:37 CST
// 更新内容: 移除日表 target_points 的写死 0 写入——该字段无外部数据源且页面不消费，交由表默认值 0 处理。
// 更新时间: 2026-07-16 14:24:00 CST
// 更新内容: 同步脚本新增真实日级开户数拉取，默认写入昨日开户，并支持本月逐日回填。
// 更新时间: 2026-07-16 12:06:00 CST
// 更新内容: 外部算力 API 落库窗口统一为本月自然月至当前时间。
import { withBusinessWriteLock } from './businessWriteLock.js';
import { resolveComputeCustomerIds } from './computeCustomerIdentity.js';
const PLATFORM_BOARD_PATH = '/api/v1/customer-management/getPlatformBoard';
const CUSTOMER_BOARD_PATH = '/api/v1/customer-management/getCustomerBoardList';
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const EXTERNAL_API_TIMEOUT_MS = 8000;

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function intValue(value) {
  return Math.round(num(value));
}

function stringValue(value) {
  return String(value ?? '').trim();
}

function monthStartUnix(date) {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  const utcStart = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return Math.floor((utcStart - BEIJING_OFFSET_MS) / 1000);
}

function dayStartUnix(date) {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  const utcStart = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return Math.floor((utcStart - BEIJING_OFFSET_MS) / 1000);
}

function beijingDateFromUnix(timestamp) {
  return new Date((timestamp * 1000) + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

function beijingDateRangeUnix(ymd) {
  const [year, month, day] = String(ymd).split('-').map((part) => Number.parseInt(part, 10));
  const start = Math.floor((Date.UTC(year, month - 1, day) - BEIJING_OFFSET_MS) / 1000);
  return { start, end: start + (24 * 60 * 60) - 1 };
}

function beijingDateParts(date) {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function formatYmd({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysYmd(ymd, days) {
  const [year, month, day] = String(ymd).split('-').map((part) => Number.parseInt(part, 10));
  const utc = Date.UTC(year, month - 1, day + days);
  return new Date(utc).toISOString().slice(0, 10);
}

function compareYmd(left, right) {
  return String(left).localeCompare(String(right));
}

function yesterdayYmd(now = new Date()) {
  return addDaysYmd(formatYmd(beijingDateParts(now)), -1);
}

function monthStartYmd(now = new Date()) {
  const parts = beijingDateParts(now);
  return formatYmd({ year: parts.year, month: parts.month, day: 1 });
}

function enumerateDays(startDate, endDate) {
  if (!startDate || !endDate || compareYmd(startDate, endDate) > 0) return [];
  const days = [];
  for (let current = startDate; compareYmd(current, endDate) <= 0; current = addDaysYmd(current, 1)) {
    days.push(current);
  }
  return days;
}

function formatExternalDate(value) {
  const text = String(value ?? '');
  const digits = text.replace(/\D/g, '');
  if (digits.length >= 8) return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

function endpointUrl(baseUrl, path) {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedPath = String(path || '').startsWith('/') ? String(path || '') : `/${path || ''}`;
  const basePath = new URL(normalizedBase).pathname.replace(/\/+$/, '');
  const firstPathSegment = normalizedPath.split('/').filter(Boolean)[0];
  if (firstPathSegment && basePath.endsWith(`/${firstPathSegment}`)) {
    return `${normalizedBase}${normalizedPath.slice(firstPathSegment.length + 1)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

function normalizeApiPayload(payload, label) {
  if (payload?.status_code && Number(payload.status_code) !== 200) {
    throw new Error(`${label} 返回异常：${payload.message || payload.status_code}`);
  }
  if (payload?.code && Number(payload.code) !== 200) {
    throw new Error(`${label} 返回异常：${payload.message || payload.code}`);
  }
  return payload?.data ?? payload ?? {};
}

async function getJson({ baseUrl, token, path, params, fetchImpl, timeoutMs = EXTERNAL_API_TIMEOUT_MS }) {
  const url = new URL(endpointUrl(baseUrl, path));
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-token': token,
      },
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(`外部算力接口请求失败：HTTP ${response.status} (${path})`);
    }
    return payload;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`外部算力接口请求超时（${timeoutMs}ms）：${path}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function customerBoardParams(window, { page, pageSize }) {
  return {
    customer_manager: '',
    sales_manager: '',
    start_time: window.start_time,
    end_time: window.end_time,
    level: 0,
    limit_type: 1,
    page,
    page_size: pageSize,
    sort_type: 1,
  };
}

function customerListFromBoard(customerBoard) {
  return customerBoard.customer_list?.list ?? customerBoard.customer_list ?? [];
}

function customerTotalFromBoard(customerBoard) {
  return intValue(customerBoard.customer_list?.total ?? customerListFromBoard(customerBoard).length);
}

function customerSnapshotKey(snapshotDate, row) {
  const level = row.level == null || row.level === '' ? 0 : intValue(row.level);
  return [
    snapshotDate,
    stringValue(row.phone),
    stringValue(row.nick_name ?? row.owner ?? row.customer_name),
    level,
  ].join('\u0001');
}

function dedupeCustomerRows(snapshotDate, rows = []) {
  const byKey = new Map();
  for (const row of rows) {
    byKey.set(customerSnapshotKey(snapshotDate, row), row);
  }
  return [...byKey.values()];
}

export function buildComputeSyncWindow(now = new Date()) {
  const end_time = dayStartUnix(now) - 1;
  const reportingDay = new Date(end_time * 1000);
  return {
    start_time: monthStartUnix(reportingDay),
    end_time,
    snapshot_date: beijingDateFromUnix(end_time),
  };
}

export function buildOpeningBackfillRange(now = new Date()) {
  return {
    startDate: monthStartYmd(now),
    endDate: yesterdayYmd(now),
  };
}

export function buildYesterdayOpeningDate(now = new Date()) {
  return yesterdayYmd(now);
}

async function loadOpeningDailyRow({
  baseUrl,
  token,
  customerBoardPath,
  date,
  fetchImpl,
}) {
  const dayRange = beijingDateRangeUnix(date);
  const payload = await getJson({
    baseUrl,
    token,
    path: customerBoardPath,
    params: customerBoardParams({ start_time: dayRange.start, end_time: dayRange.end }, { page: 1, pageSize: 1 }),
    fetchImpl,
  });
  const customerBoard = normalizeApiPayload(payload, `${date} 开户数`);
  return {
    date,
    openingCount: intValue(customerBoard.new_customer_num),
  };
}

export async function loadExternalOpeningDailyRows({
  baseUrl,
  token,
  customerBoardPath = CUSTOMER_BOARD_PATH,
  startDate,
  endDate,
  now = new Date(),
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!baseUrl || !token) throw new Error('外部算力接口未配置。');
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node 环境不支持 fetch，无法读取外部算力接口。');

  const fallbackRange = buildOpeningBackfillRange(now);
  const dates = enumerateDays(startDate || fallbackRange.startDate, endDate || fallbackRange.endDate);
  const rows = [];
  for (const date of dates) {
    rows.push(await loadOpeningDailyRow({ baseUrl, token, customerBoardPath, date, fetchImpl }));
  }
  return rows;
}

export async function loadExternalComputeTokenUsageSnapshot({
  baseUrl,
  token,
  platformBoardPath = PLATFORM_BOARD_PATH,
  customerBoardPath = CUSTOMER_BOARD_PATH,
  customerPageSize = 200,
  now = new Date(),
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!baseUrl || !token) throw new Error('外部算力接口未配置。');
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node 环境不支持 fetch，无法读取外部算力接口。');

  const window = buildComputeSyncWindow(now);
  const openingDate = buildYesterdayOpeningDate(now);
  const [platformPayload, firstCustomerPayload] = await Promise.all([
    getJson({ baseUrl, token, path: platformBoardPath, params: window, fetchImpl }),
    getJson({ baseUrl, token, path: customerBoardPath, params: customerBoardParams(window, { page: 1, pageSize: customerPageSize }), fetchImpl }),
  ]);
  const platformBoard = normalizeApiPayload(platformPayload, '平台算力概览');
  const customerBoard = normalizeApiPayload(firstCustomerPayload, '客户算力列表');
  const customerRows = [...customerListFromBoard(customerBoard)];
  const total = customerTotalFromBoard(customerBoard);
  const maxPages = Math.max(1, Math.ceil(total / customerPageSize));

  for (let page = 2; page <= maxPages; page += 1) {
    const payload = await getJson({
      baseUrl,
      token,
      path: customerBoardPath,
      params: customerBoardParams(window, { page, pageSize: customerPageSize }),
      fetchImpl,
    });
    customerRows.push(...customerListFromBoard(normalizeApiPayload(payload, `客户算力列表第 ${page} 页`)));
  }

  const openingDailyRows = await loadExternalOpeningDailyRows({
    baseUrl,
    token,
    customerBoardPath,
    startDate: openingDate,
    endDate: openingDate,
    now,
    fetchImpl,
  });

  return { window, platformBoard, customerBoard, customerRows, openingDailyRows };
}

async function upsertPlatformPeriod(connection, window, platformBoard) {
  await connection.execute(`
    INSERT INTO fact_compute_platform_period
      (start_time, end_time, total_points, incr_points, deduct_points, reply_intercept_deduct_points, dialogue_test_deduct_points)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (start_time, end_time) DO UPDATE SET
      total_points = EXCLUDED.total_points,
      incr_points = EXCLUDED.incr_points,
      deduct_points = EXCLUDED.deduct_points,
      reply_intercept_deduct_points = EXCLUDED.reply_intercept_deduct_points,
      dialogue_test_deduct_points = EXCLUDED.dialogue_test_deduct_points,
      synced_at = CURRENT_TIMESTAMP
  `, [
    window.start_time,
    window.end_time,
    intValue(platformBoard.total),
    intValue(platformBoard.incr),
    intValue(platformBoard.deduct),
    intValue(platformBoard.reply_intercept_deduct),
    intValue(platformBoard.dialogue_test_deduct),
  ]);
  return 1;
}

async function upsertUsageDaily(connection, platformBoard) {
  const poolByDate = new Map((platformBoard.last_30_day_pool ?? []).map((row) => [formatExternalDate(row.date), row]));
  let written = 0;
  for (const row of platformBoard.last_30_day_details ?? []) {
    const statDate = formatExternalDate(row.date);
    if (!statDate) continue;
    const pool = poolByDate.get(statDate);
    await connection.execute(`
      INSERT INTO fact_compute_usage_daily
        (stat_date, usage_points, added_points, capacity_points, deduct_points, incr_points, pool_points,
         ocr_deduct_points, voc_deduct_points, video_deduct_points, reply_intercept_deduct_points, dialogue_test_deduct_points)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (stat_date) DO UPDATE SET
        usage_points = EXCLUDED.usage_points,
        added_points = EXCLUDED.added_points,
        capacity_points = EXCLUDED.capacity_points,
        deduct_points = EXCLUDED.deduct_points,
        incr_points = EXCLUDED.incr_points,
        pool_points = EXCLUDED.pool_points,
        ocr_deduct_points = EXCLUDED.ocr_deduct_points,
        voc_deduct_points = EXCLUDED.voc_deduct_points,
        video_deduct_points = EXCLUDED.video_deduct_points,
        reply_intercept_deduct_points = EXCLUDED.reply_intercept_deduct_points,
        dialogue_test_deduct_points = EXCLUDED.dialogue_test_deduct_points,
        synced_at = CURRENT_TIMESTAMP
    `, [
      statDate,
      intValue(row.deduct),
      intValue(row.incr),
      intValue(pool?.pool ?? row.pool),
      intValue(row.deduct),
      intValue(row.incr),
      intValue(pool?.pool ?? row.pool),
      intValue(row.ocr_deduct),
      intValue(row.voc_deduct),
      intValue(row.video_deduct),
      intValue(row.reply_intercept_deduct),
      intValue(row.dialogue_test_deduct),
    ]);
    written += 1;
  }
  return written;
}

async function upsertCustomerSummary(connection, window, customerBoard) {
  await connection.execute(`
    INSERT INTO fact_compute_customer_summary_period
      (start_time, end_time, customer_num, customer_total, deduct_points, pool_points, avg_ai_reply_rate,
       new_customer_num, new_shop_num, video_deduct_points, voc_deduct_points)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (start_time, end_time) DO UPDATE SET
      customer_num = EXCLUDED.customer_num,
      customer_total = EXCLUDED.customer_total,
      deduct_points = EXCLUDED.deduct_points,
      pool_points = EXCLUDED.pool_points,
      avg_ai_reply_rate = EXCLUDED.avg_ai_reply_rate,
      new_customer_num = EXCLUDED.new_customer_num,
      new_shop_num = EXCLUDED.new_shop_num,
      video_deduct_points = EXCLUDED.video_deduct_points,
      voc_deduct_points = EXCLUDED.voc_deduct_points,
      synced_at = CURRENT_TIMESTAMP
  `, [
    window.start_time,
    window.end_time,
    intValue(customerBoard.customer_num),
    customerTotalFromBoard(customerBoard),
    intValue(customerBoard.deduct),
    intValue(customerBoard.pool),
    num(customerBoard.avg_ai_reply_rate ?? customerBoard.average_ai_reply_rate),
    intValue(customerBoard.new_customer_num),
    intValue(customerBoard.new_shop_num),
    intValue(customerBoard.video_deduct),
    intValue(customerBoard.voc_deduct),
  ]);
  return 1;
}

async function upsertCustomerSnapshots(connection, snapshotDate, customerRows) {
  let written = 0;
  for (const row of dedupeCustomerRows(snapshotDate, customerRows)) {
    await connection.execute(`
      INSERT INTO fact_compute_customer_snapshot
        (snapshot_date, phone, nick_name, level, sales_manager, customer_manager, deduct_points, pool_points,
         avg_ai_reply_rate, video_deduct_points, voc_deduct_points)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (snapshot_date, phone, nick_name, level) DO UPDATE SET
        sales_manager = EXCLUDED.sales_manager,
        customer_manager = EXCLUDED.customer_manager,
        deduct_points = EXCLUDED.deduct_points,
        pool_points = EXCLUDED.pool_points,
        avg_ai_reply_rate = EXCLUDED.avg_ai_reply_rate,
        video_deduct_points = EXCLUDED.video_deduct_points,
        voc_deduct_points = EXCLUDED.voc_deduct_points,
        synced_at = CURRENT_TIMESTAMP
    `, [
      snapshotDate,
      stringValue(row.phone),
      stringValue(row.nick_name ?? row.owner ?? row.customer_name),
      row.level == null || row.level === '' ? 0 : intValue(row.level),
      stringValue(row.sales_manager) || null,
      stringValue(row.customer_manager) || null,
      intValue(row.deduct),
      intValue(row.pool),
      num(row.avg_ai_reply_rate ?? row.average_ai_reply_rate),
      intValue(row.video_deduct),
      intValue(row.voc_deduct),
    ]);
    written += 1;
  }
  return written;
}

async function upsertLevelPeriods(connection, window, customerBoard) {
  let written = 0;
  for (const row of customerBoard.level_deduct_details?.details ?? []) {
    await connection.execute(`
      INSERT INTO fact_compute_level_deduct_period
        (start_time, end_time, level, deduct_points)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (start_time, end_time, level) DO UPDATE SET
        deduct_points = EXCLUDED.deduct_points,
        synced_at = CURRENT_TIMESTAMP
    `, [window.start_time, window.end_time, intValue(row.level), intValue(row.deduct)]);
    written += 1;
  }
  return written;
}

async function upsertUsageRanges(connection, window, customerBoard) {
  let written = 0;
  for (const row of customerBoard.range_customer_details?.details ?? []) {
    await connection.execute(`
      INSERT INTO fact_compute_usage_range_period
        (start_time, end_time, usage_range, customer_count)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (start_time, end_time, usage_range) DO UPDATE SET
        customer_count = EXCLUDED.customer_count,
        synced_at = CURRENT_TIMESTAMP
    `, [window.start_time, window.end_time, stringValue(row.range), intValue(row.num)]);
    written += 1;
  }
  return written;
}

async function upsertOpeningDailyRows(connection, rows = []) {
  let written = 0;
  for (const row of rows) {
    if (!row?.date) continue;
    await connection.execute(
      "DELETE FROM fact_opening_account_daily WHERE stat_date = ? AND channel_id IS NULL AND staff_id IS NULL AND opening_metric_type = 'external_compute_new_customer'",
      [row.date],
    );
    await connection.execute(`
      INSERT INTO fact_opening_account_daily
        (stat_date, channel_id, staff_id, opening_count, opening_metric_type)
      VALUES (?, NULL, NULL, ?, 'external_compute_new_customer')
    `, [row.date, intValue(row.openingCount)]);
    written += 1;
  }
  return written;
}

async function pruneSameDayPeriodSnapshots(connection, window) {
  const dayRange = beijingDateRangeUnix(window.snapshot_date);
  const rangeCondition = 'start_time = ? AND end_time BETWEEN ? AND ? AND end_time <> ?';
  const rangeParams = [window.start_time, dayRange.start, dayRange.end, window.end_time];

  await connection.execute(
    `DELETE FROM fact_compute_platform_period WHERE ${rangeCondition}`,
    rangeParams
  );
  await connection.execute(
    `DELETE FROM fact_compute_customer_summary_period WHERE ${rangeCondition}`,
    rangeParams
  );
  await connection.execute(
    `DELETE FROM fact_compute_level_deduct_period WHERE ${rangeCondition}`,
    rangeParams
  );
  await connection.execute(
    `DELETE FROM fact_compute_usage_range_period WHERE ${rangeCondition}`,
    rangeParams
  );
}

async function writeComputeTokenUsage(connection, snapshot) {
  const result = {
    platformPeriods: 0,
    usageDays: 0,
    customerSummaries: 0,
    customerSnapshots: 0,
    levelPeriods: 0,
    usageRanges: 0,
    openingDays: 0,
    linkedCustomers: 0,
  };
  await pruneSameDayPeriodSnapshots(connection, snapshot.window);
  result.platformPeriods = await upsertPlatformPeriod(connection, snapshot.window, snapshot.platformBoard ?? {});
  result.usageDays = await upsertUsageDaily(connection, snapshot.platformBoard ?? {});
  result.customerSummaries = await upsertCustomerSummary(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.customerSnapshots = await upsertCustomerSnapshots(connection, snapshot.window.snapshot_date, snapshot.customerRows ?? []);
  result.levelPeriods = await upsertLevelPeriods(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.usageRanges = await upsertUsageRanges(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.openingDays = await upsertOpeningDailyRows(connection, snapshot.openingDailyRows ?? []);
  // 新快照落库后立即重算客户身份，算力页的客户 ID 始终跟随客户概览的主数据。
  result.linkedCustomers = (await resolveComputeCustomerIds(connection)).linkedCustomers;
  return result;
}

async function inTransaction(connection, work) {
  await connection.beginTransaction();
  try {
    const result = await work();
    await connection.commit();
    return result;
  } catch (err) {
    await connection.rollback();
    throw err;
  }
}

export async function persistComputeTokenUsage(connection, snapshot) {
  return withBusinessWriteLock(connection, () => inTransaction(
    connection,
    () => writeComputeTokenUsage(connection, snapshot),
  ));
}

export async function persistOpeningDailyRows(connection, rows = []) {
  return withBusinessWriteLock(connection, () => inTransaction(connection, async () => ({
    openingDays: await upsertOpeningDailyRows(connection, rows),
  })));
}

export async function persistComputeSync(connection, snapshot, openingRows = null) {
  return withBusinessWriteLock(connection, () => inTransaction(connection, async () => {
    const result = await writeComputeTokenUsage(connection, snapshot);
    const openingBackfill = openingRows == null
      ? null
      : { openingDays: await upsertOpeningDailyRows(connection, openingRows) };
    return { ...result, openingBackfill };
  }));
}
