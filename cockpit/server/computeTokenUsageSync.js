// 更新时间: 2026-07-28 CST
// 更新内容: 停用算力充值流水（口径不准）；新增近365天与前一年窗口用于账龄判定，并落库异常预警的运营备注。
// 更新时间: 2026-07-27 CST
// 更新内容: 客户明细改单次大页拉取修复分页漂移；新增近7/30天窗口与最后使用日期落库。
// 更新时间: 2026-07-17 11:30:00 CST
// 更新内容: 外部算力 API 落库窗口固定截止到北京时间 D-1 完整日，月初自动回落到上月完整月。
// 更新时间: 2026-07-16 20:21:37 CST
// 更新内容: 移除日表 target_points 的写死 0 写入——该字段无外部数据源且页面不消费，交由表默认值 0 处理。
// 更新时间: 2026-07-16 14:24:00 CST
// 更新内容: 同步脚本新增真实日级开户数拉取，默认写入昨日开户，并支持本月逐日回填。
// 更新时间: 2026-07-16 12:06:00 CST
// 更新内容: 外部算力 API 落库窗口统一为本月自然月至当前时间。
import { withBusinessWriteLock } from './businessWriteLock.js';
const PLATFORM_BOARD_PATH = '/api/v1/customer-management/getPlatformBoard';
const CUSTOMER_BOARD_PATH = '/api/v1/customer-management/getCustomerBoardList';
const UNUSED_CUSTOMERS_PATH = '/api/v1/power/unused-customers';
const RECHARGE_HISTORY_PATH = '/api/v1/recharge/history';
// 客户管理列表：唯一提供开通时间与服务到期日的接口，POST + JSON body。
const CUSTOMER_LIST_PATH = '/api/v1/customer-management/get-list';

/**
 * **积分单位换算。**
 *
 * 接口每个金额字段都有两份：`xxx` 与 `xxx_points`，**后者才是业务口径的积分**。
 * 实测 `xxx / xxx_points` 恒等于 5.000000（平台看板、客户看板、逐日明细、
 * 版本消耗、单客户行，无一例外），即 1 积分 = 5 个底层计费单位。
 *
 * 此前全链路读的是不带后缀的那个，导致页面上每个金额都是后台看板的 5 倍：
 * 后台「积分总容量 612,504,932.8」，我们显示 3,058,771,782。
 *
 * 少数字段没有 `_points` 兄弟（`total`、`incr`、`balance_power`、充值流水金额），
 * 实测它们与带 `_points` 的字段同量级（balance_power 与 pool 在 4,552 个客户上
 * 逐一相等，与 pool_points 零个匹配），所以按同一汇率折算。
 */
const POINTS_PER_UNIT = 5;

// 有 _points 就用它；没有就按汇率折。两者都在时顺手校验汇率没变。
function pointsOf(source, key) {
  if (!source) return 0;
  const raw = source[key];
  const pointsKey = `${key}_points`;
  const hasPoints = Object.prototype.hasOwnProperty.call(source, pointsKey);
  if (!hasPoints) return num(raw) / POINTS_PER_UNIT;

  const points = num(source[pointsKey]);
  const base = num(raw);
  // 汇率变了就是接口口径变了，宁可炸掉也不要静默出一份 5 倍的数。
  if (base !== 0 && points !== 0) {
    const ratio = base / points;
    if (Math.abs(ratio - POINTS_PER_UNIT) > 0.01) {
      throw new Error(`积分汇率异常：${key} 的 base/points = ${ratio}，预期 ${POINTS_PER_UNIT}`);
    }
  }
  return points;
}

// 落库列是整数，四舍五入；积分带一位小数（如 612,504,932.8），取整误差可忽略。
function pointsInt(source, key) {
  return Math.round(pointsOf(source, key));
}
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const EXTERNAL_API_TIMEOUT_MS = 8000;
const DAY_SECONDS = 24 * 60 * 60;
// 主同步窗口的天数；与前端 ComputeUsagePage 的 TRAILING_WINDOW_DAYS 必须是同一个数。
const SYNC_WINDOW_DAYS = 30;
// 客户列表按用量降序返回，零消耗客户全部并列且没有稳定 tiebreaker：
// 翻页会重复取到同一批行并漏掉另一批（实测 5082 条按 500/页翻 11 页，去重后只剩 3744 个客户，丢 26%）。
// 单次大页请求不分页就没有漂移，实测一次返回 5082 条不到 1 秒。
const CUSTOMER_SINGLE_PAGE_SIZE = 20000;
// 未使用客户接口单页上限 100，超过会返回空列表。
const UNUSED_PAGE_SIZE = 100;
// 365 天窗口要扫全年流水，实测约 18 秒，远超默认 8 秒上限。
const YEAR_WINDOW_TIMEOUT_MS = 90000;
// 充值流水单页上限 10 万；只翻到超出 365 天为止，不遍历全部历史。
const RECHARGE_PAGE_SIZE = 100000;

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

/**
 * 客户管理列表用 POST + JSON body（与看板的 GET query 不是一套控制器）。
 * `sort_type` 是必填项，缺了会返回 status_code 400。
 */
async function postJson({ baseUrl, token, path, body, fetchImpl, timeoutMs = EXTERNAL_API_TIMEOUT_MS }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpointUrl(baseUrl, path), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-token': token,
      },
      body: JSON.stringify(body),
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

/**
 * 拉取客户管理列表，只为取两个字段：`created_at`（开通时间）与
 * `service_expiration_time`（服务到期日）——算力看板与另外两个接口都不提供。
 *
 * 这两个字段各自修掉一个结构性缺陷：开通时间让消化维能按真实在册天数折算
 * （此前的 usagePriorYear 代理与真实客龄秩相关仅 0.768、只覆盖 12% 客户）；
 * 到期日让过期客户能被识别出来——实测「已流失」194 人里有 187 人（96%）
 * 其实是合同到期，而过期余额是冻结可恢复的，动作是销售谈续约而不是放弃。
 *
 * 按 `user_id` 关联，实测匹配率 100%（1509/1509）。
 * 单页无上限，一次取全避免分页漂移（与客户明细同一处理）。
 */
export async function loadExternalCustomerLifecycle({
  baseUrl,
  token,
  customerListPath = CUSTOMER_LIST_PATH,
  pageSize = CUSTOMER_SINGLE_PAGE_SIZE,
  fetchImpl = globalThis.fetch,
} = {}) {
  const payload = await postJson({
    baseUrl,
    token,
    path: customerListPath,
    body: { page: 1, page_size: pageSize, sort_type: 1 },
    fetchImpl,
  });
  const data = normalizeApiPayload(payload, '客户管理列表');
  const list = data.list ?? [];
  const total = intValue(data.total);
  if (total && list.length < total) {
    throw new Error(`客户管理列表只返回 ${list.length}/${total} 条，单页容量不足。`);
  }

  const byUser = new Map();
  list.forEach((row) => {
    const userId = intValue(row.user_id);
    if (!userId) return;
    byUser.set(userId, {
      // created_at 带时分秒，落库只留日期——客龄按天算，时分秒没有意义。
      openedAt: row.created_at ? String(row.created_at).slice(0, 10) : null,
      serviceExpiresAt: row.service_expiration_time
        ? String(row.service_expiration_time).slice(0, 10)
        : null,
    });
  });
  return byUser;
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

/**
 * 主同步窗口 = **近 30 个完整日**（昨天往前数 30 天）。
 *
 * 与后台管理系统 /lmr/hmanager/#/computingDashboard 的「近 30 日」同口径，
 * 也与接口自己的 last_30_day_pool / last_30_day_details 对齐；
 * 只读路径 buildExternalComputeRequestWindow 本来就是这个窗口，这次让落库路径跟上。
 *
 * 原先取「本月 1 日至昨天」，两个毛病：每月 1 号窗口只剩 1 天，任何按速度外推的
 * 数都会失真；同一份快照里 deduct_7d/deduct_30d 又是滚动窗口，两套口径并存无法对账。
 */
export function buildComputeSyncWindow(now = new Date()) {
  const { start_time, end_time } = buildTrailingWindow(SYNC_WINDOW_DAYS, now);
  return {
    start_time,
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

// 近 N 个完整日窗口，终点与主窗口一致（北京时间 D-1 23:59:59）。
// offsetDays 用于往前平移整个窗口，取历史同期。
export function buildTrailingWindow(days, now = new Date(), offsetDays = 0) {
  const end_time = dayStartUnix(now) - 1 - (offsetDays * DAY_SECONDS);
  return { start_time: end_time - (days * DAY_SECONDS) + 1, end_time };
}

// 单次大页拉取客户明细，避免分页漂移；返回的 total 用于校验是否取全。
async function loadCustomerRowsForWindow({ baseUrl, token, customerBoardPath, window, pageSize = CUSTOMER_SINGLE_PAGE_SIZE, fetchImpl, label, timeoutMs }) {
  const payload = await getJson({
    baseUrl,
    token,
    path: customerBoardPath,
    params: customerBoardParams(window, { page: 1, pageSize }),
    fetchImpl,
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  const board = normalizeApiPayload(payload, label);
  const rows = customerListFromBoard(board);
  const total = customerTotalFromBoard(board);
  if (total > 0 && rows.length < total) {
    throw new Error(`${label} 只返回 ${rows.length}/${total} 条，单页容量不足以取全客户明细。`);
  }
  return { board, rows, total };
}

/**
 * 拉取窗口内未消耗算力的客户，只为取 last_used_date——算力看板不提供这个字段。
 * 该接口单页上限 100，只能翻页；按 user_id 去重容忍轻微漂移。
 */
export async function loadExternalUnusedCustomers({
  baseUrl,
  token,
  unusedCustomersPath = UNUSED_CUSTOMERS_PATH,
  startDate,
  endDate,
  fetchImpl = globalThis.fetch,
} = {}) {
  const byUser = new Map();
  let total = 0;

  for (let page = 1; ; page += 1) {
    const payload = await getJson({
      baseUrl,
      token,
      path: unusedCustomersPath,
      params: {
        page,
        page_size: UNUSED_PAGE_SIZE,
        account_level: 0,
        start_date: startDate,
        end_date: endDate,
        nick_name: '',
        phone: '',
        shop_name: '',
        sales_manager: '',
        customer_manager: '',
      },
      fetchImpl,
    });
    const data = normalizeApiPayload(payload, `未使用算力客户第 ${page} 页`);
    const list = data.list ?? [];
    total = intValue(data.total) || total;
    list.forEach((row) => byUser.set(intValue(row.user_id), row));
    if (!list.length || byUser.size >= total) break;
    // 漂移时页数会超过理论值，用页数上限兜底避免死循环。
    if (page > Math.ceil(total / UNUSED_PAGE_SIZE) + 5) break;
  }

  return byUser;
}

/**
 * 检测套餐重置：两笔充值之间余额「不降反升」的部分，是充值以外补进来的点数。
 *
 * **只读 before/after_recharge_amount 两个余额字段**——充值金额与类型的口径不准，
 * 一律不取；这里要的只是「余额有没有凭空上涨」这一个事实。
 *
 * 逐客户推导额度时必须减掉它：客户用掉 850 万后套餐被重置回 1300 万，
 * 「当前余额 + 近365天消耗」会把这 850 万算两遍，期望虚高 65%。
 * 实测 260 个客户（占有充值记录客户 12.4%）存在该现象，合计 3.64 亿点。
 */
export async function loadExternalQuotaResets({
  baseUrl,
  token,
  rechargeHistoryPath = RECHARGE_HISTORY_PATH,
  now = new Date(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const cutoff = now.getTime() - (365 * DAY_SECONDS * 1000);
  const byUser = new Map();

  for (let page = 1; ; page += 1) {
    const payload = await getJson({
      baseUrl,
      token,
      path: rechargeHistoryPath,
      params: { page, page_size: RECHARGE_PAGE_SIZE },
      fetchImpl,
      timeoutMs: YEAR_WINDOW_TIMEOUT_MS,
    });
    const list = normalizeApiPayload(payload, `充值流水第 ${page} 页`).list ?? [];
    if (!list.length) break;

    let reachedCutoff = false;
    for (const row of list) {
      const at = new Date(row.created_at);
      if (Number.isNaN(at.getTime())) continue;
      if (at.getTime() < cutoff) { reachedCutoff = true; continue; }
      const userId = intValue(row.user_id);
      if (!byUser.has(userId)) byUser.set(userId, []);
      byUser.get(userId).push({
        at,
        before: pointsInt(row, 'before_recharge_amount'),
        after: pointsInt(row, 'after_recharge_amount'),
      });
    }
    if (reachedCutoff || list.length < RECHARGE_PAGE_SIZE) break;
  }

  const resets = new Map();
  byUser.forEach((events, userId) => {
    events.sort((left, right) => left.at - right.at);
    let total = 0;
    for (let index = 1; index < events.length; index += 1) {
      const jump = events[index].before - events[index - 1].after;
      // 小额波动可能是并发扣减的时序噪音，只认显著上涨。
      if (jump > 1000) total += jump;
    }
    if (total > 0) resets.set(userId, total);
  });
  return resets;
}

// 接口返回带时区的 ISO 时间；零值日期（0001-01-01）表示从未使用。
function toDateOnly(value) {
  const text = stringValue(value);
  if (!text || text.startsWith('0001')) return null;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getTime() + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

// 把各窗口用量、最后使用日期、运营备注与生命周期日期并回主窗口的客户行，键统一用 user_id。
export function mergeCustomerHealthInputs({ customerRows, rows7d = [], rows30d = [], rows365d = [], rowsPriorYear = [], unusedByUser = new Map(), resetsByUser = new Map(), lifecycleByUser = new Map() }) {
  const indexOf = (rows) => new Map(rows.map((row) => [intValue(row.user_id), pointsInt(row, 'deduct')]));
  const usage7d = indexOf(rows7d);
  const usage30d = indexOf(rows30d);
  const usage365d = indexOf(rows365d);
  const usagePriorYear = indexOf(rowsPriorYear);

  return customerRows.map((row) => {
    const userId = intValue(row.user_id);
    const unused = unusedByUser.get(userId);
    const lifecycle = lifecycleByUser.get(userId);
    return {
      ...row,
      deduct_7d: usage7d.get(userId) ?? 0,
      deduct_30d: usage30d.get(userId) ?? 0,
      deduct_365d: usage365d.get(userId) ?? 0,
      deduct_prior_year: usagePriorYear.get(userId) ?? 0,
      reset_365d: resetsByUser.get(userId) ?? 0,
      // 开通时间与服务到期日只有客户管理列表提供，取不到时留空，
      // 健康分会退回按 usagePriorYear 判客龄的旧口径，不阻断落库。
      opened_at: lifecycle?.openedAt ?? null,
      service_expires_at: lifecycle?.serviceExpiresAt ?? null,
      last_used_date: unused ? toDateOnly(unused.last_used_date) : null,
      // 运营在异常预警页写的人工跟进记录，比任何算法推断都准。
      ops_remark: unused
        ? [stringValue(unused.remark), stringValue(unused.web_remark)].filter(Boolean).join(' / ').slice(0, 500) || null
        : null,
    };
  });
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
  const window7d = buildTrailingWindow(7, now);
  const window365d = buildTrailingWindow(365, now);
  // 前一年窗口只用来判账龄：该区间有消耗即视为已满一年。
  const windowPriorYear = buildTrailingWindow(365, now, 365);
  // 单页容量取配置值与安全下限的较大者，确保永远是一次请求取全，不走翻页。
  const singlePageSize = Math.max(intValue(customerPageSize), CUSTOMER_SINGLE_PAGE_SIZE);
  const fetchWindow = (target, label, timeoutMs) => loadCustomerRowsForWindow({
    baseUrl,
    token,
    customerBoardPath,
    window: target,
    pageSize: singlePageSize,
    fetchImpl,
    label,
    timeoutMs,
  });

  // 365 天窗口数据量大、耗时约 18 秒，超时上限单独放宽。
  const [platformPayload, mainWindow, board7d, board365d, boardPriorYear] = await Promise.all([
    getJson({ baseUrl, token, path: platformBoardPath, params: window, fetchImpl }),
    fetchWindow(window, '客户算力列表（近30天 · 主窗口）'),
    fetchWindow(window7d, '客户算力列表（近7天）'),
    fetchWindow(window365d, '客户算力列表（近365天）', YEAR_WINDOW_TIMEOUT_MS),
    fetchWindow(windowPriorYear, '客户算力列表（前一年）', YEAR_WINDOW_TIMEOUT_MS),
  ]);
  const platformBoard = normalizeApiPayload(platformPayload, '平台算力概览');
  const customerBoard = mainWindow.board;
  // 主窗口本身就是近 30 天（buildComputeSyncWindow → buildTrailingWindow(30)），
  // 直接复用，不再为同一个窗口多发一次两万行的大页请求。
  // **主窗口口径若再变，这里必须改回独立请求**：rows30d 必须是滚动 30 天，
  // 健康分、主因、到期冻结全部建在它上面，跟着主窗口漂会静默算错分。
  const board30d = mainWindow;

  // 最后使用日期、运营备注、套餐重置与生命周期日期分别来自三个辅助接口，
  // 任一失败都不阻断主流程落库——对应字段留空，健康分自动退到次级口径。
  const [unusedByUser, resetsByUser, lifecycleByUser] = await Promise.all([
    loadExternalUnusedCustomers({
      baseUrl,
      token,
      startDate: beijingDateFromUnix(window7d.start_time),
      endDate: beijingDateFromUnix(window7d.end_time),
      fetchImpl,
    }).catch(() => new Map()),
    loadExternalQuotaResets({ baseUrl, token, now, fetchImpl }).catch(() => new Map()),
    loadExternalCustomerLifecycle({ baseUrl, token, fetchImpl }).catch(() => new Map()),
  ]);

  const customerRows = mergeCustomerHealthInputs({
    customerRows: mainWindow.rows,
    rows7d: board7d.rows,
    rows30d: board30d.rows,
    rows365d: board365d.rows,
    rowsPriorYear: boardPriorYear.rows,
    unusedByUser,
    resetsByUser,
    lifecycleByUser,
  });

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
    ON DUPLICATE KEY UPDATE
      total_points = VALUES(total_points),
      incr_points = VALUES(incr_points),
      deduct_points = VALUES(deduct_points),
      reply_intercept_deduct_points = VALUES(reply_intercept_deduct_points),
      dialogue_test_deduct_points = VALUES(dialogue_test_deduct_points),
      synced_at = CURRENT_TIMESTAMP
  `, [
    window.start_time,
    window.end_time,
    pointsInt(platformBoard, 'total'),
    pointsInt(platformBoard, 'incr'),
    pointsInt(platformBoard, 'deduct'),
    pointsInt(platformBoard, 'reply_intercept_deduct'),
    pointsInt(platformBoard, 'dialogue_test_deduct'),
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
      ON DUPLICATE KEY UPDATE
        usage_points = VALUES(usage_points),
        added_points = VALUES(added_points),
        capacity_points = VALUES(capacity_points),
        deduct_points = VALUES(deduct_points),
        incr_points = VALUES(incr_points),
        pool_points = VALUES(pool_points),
        ocr_deduct_points = VALUES(ocr_deduct_points),
        voc_deduct_points = VALUES(voc_deduct_points),
        video_deduct_points = VALUES(video_deduct_points),
        reply_intercept_deduct_points = VALUES(reply_intercept_deduct_points),
        dialogue_test_deduct_points = VALUES(dialogue_test_deduct_points),
        synced_at = CURRENT_TIMESTAMP
    `, [
      statDate,
      pointsInt(row, 'deduct'),
      pointsInt(row, 'incr'),
      pointsInt(pool ?? row, 'pool'),
      pointsInt(row, 'deduct'),
      pointsInt(row, 'incr'),
      pointsInt(pool ?? row, 'pool'),
      pointsInt(row, 'ocr_deduct'),
      pointsInt(row, 'voc_deduct'),
      pointsInt(row, 'video_deduct'),
      pointsInt(row, 'reply_intercept_deduct'),
      pointsInt(row, 'dialogue_test_deduct'),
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
    ON DUPLICATE KEY UPDATE
      customer_num = VALUES(customer_num),
      customer_total = VALUES(customer_total),
      deduct_points = VALUES(deduct_points),
      pool_points = VALUES(pool_points),
      avg_ai_reply_rate = VALUES(avg_ai_reply_rate),
      new_customer_num = VALUES(new_customer_num),
      new_shop_num = VALUES(new_shop_num),
      video_deduct_points = VALUES(video_deduct_points),
      voc_deduct_points = VALUES(voc_deduct_points),
      synced_at = CURRENT_TIMESTAMP
  `, [
    window.start_time,
    window.end_time,
    intValue(customerBoard.customer_num),
    customerTotalFromBoard(customerBoard),
    pointsInt(customerBoard, 'deduct'),
    pointsInt(customerBoard, 'pool'),
    num(customerBoard.avg_ai_reply_rate ?? customerBoard.average_ai_reply_rate),
    intValue(customerBoard.new_customer_num),
    intValue(customerBoard.new_shop_num),
    pointsInt(customerBoard, 'video_deduct'),
    pointsInt(customerBoard, 'voc_deduct'),
  ]);
  return 1;
}

async function upsertCustomerSnapshots(connection, snapshotDate, customerRows) {
  let written = 0;
  for (const row of dedupeCustomerRows(snapshotDate, customerRows)) {
    await connection.execute(`
      INSERT INTO fact_compute_customer_snapshot
        (snapshot_date, user_id, phone, nick_name, level, sales_manager, customer_manager,
         deduct_points, deduct_points_7d, deduct_points_30d, deduct_points_365d,
         deduct_points_prior_year, reset_points_365d, last_used_date, opened_at,
         service_expires_at, ops_remark, pool_points,
         avg_ai_reply_rate, video_deduct_points, voc_deduct_points)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        user_id = VALUES(user_id),
        sales_manager = VALUES(sales_manager),
        customer_manager = VALUES(customer_manager),
        deduct_points = VALUES(deduct_points),
        deduct_points_7d = VALUES(deduct_points_7d),
        deduct_points_30d = VALUES(deduct_points_30d),
        deduct_points_365d = VALUES(deduct_points_365d),
        deduct_points_prior_year = VALUES(deduct_points_prior_year),
        reset_points_365d = VALUES(reset_points_365d),
        last_used_date = VALUES(last_used_date),
        opened_at = VALUES(opened_at),
        service_expires_at = VALUES(service_expires_at),
        ops_remark = VALUES(ops_remark),
        pool_points = VALUES(pool_points),
        avg_ai_reply_rate = VALUES(avg_ai_reply_rate),
        video_deduct_points = VALUES(video_deduct_points),
        voc_deduct_points = VALUES(voc_deduct_points),
        synced_at = CURRENT_TIMESTAMP
    `, [
      snapshotDate,
      intValue(row.user_id),
      stringValue(row.phone),
      stringValue(row.nick_name ?? row.owner ?? row.customer_name),
      row.level == null || row.level === '' ? 0 : intValue(row.level),
      stringValue(row.sales_manager) || null,
      stringValue(row.customer_manager) || null,
      pointsInt(row, 'deduct'),
      // deduct_7d/30d/365d/prior_year 与 reset_365d 在 mergeCustomerHealthInputs
      // 里已经过 pointsInt 折算，**不能再折一次**。
      intValue(row.deduct_7d),
      intValue(row.deduct_30d),
      intValue(row.deduct_365d),
      intValue(row.deduct_prior_year),
      intValue(row.reset_365d),
      row.last_used_date ?? null,
      row.opened_at ?? null,
      row.service_expires_at ?? null,
      row.ops_remark ?? null,
      pointsInt(row, 'pool'),
      num(row.avg_ai_reply_rate ?? row.average_ai_reply_rate),
      pointsInt(row, 'video_deduct'),
      pointsInt(row, 'voc_deduct'),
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
      ON DUPLICATE KEY UPDATE
        deduct_points = VALUES(deduct_points),
        synced_at = CURRENT_TIMESTAMP
    `, [window.start_time, window.end_time, intValue(row.level), pointsInt(row, 'deduct')]);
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
      ON DUPLICATE KEY UPDATE
        customer_count = VALUES(customer_count),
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

/**
 * 同一个报告日只保留本次要写的那一行，其余全删。
 *
 * 周期表主键是 (start_time, end_time)，**start_time 变了就是新的一行**——
 * 窗口口径从「本月至今」改成「近 30 天」时，同一天会同时存在两行 end_time 相同、
 * start_time 不同的记录，而读取侧是 `ORDER BY end_time DESC LIMIT 1`，
 * 取到哪一行不确定：页面会在两套口径之间随机跳。
 * 所以条件不能再锁 start_time，按报告日整天清、排除本次这一行即可。
 */
async function pruneSameDayPeriodSnapshots(connection, window) {
  const dayRange = beijingDateRangeUnix(window.snapshot_date);
  const rangeCondition = 'end_time BETWEEN ? AND ? AND NOT (start_time = ? AND end_time = ?)';
  const rangeParams = [dayRange.start, dayRange.end, window.start_time, window.end_time];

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
  };
  await pruneSameDayPeriodSnapshots(connection, snapshot.window);
  result.platformPeriods = await upsertPlatformPeriod(connection, snapshot.window, snapshot.platformBoard ?? {});
  result.usageDays = await upsertUsageDaily(connection, snapshot.platformBoard ?? {});
  result.customerSummaries = await upsertCustomerSummary(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.customerSnapshots = await upsertCustomerSnapshots(connection, snapshot.window.snapshot_date, snapshot.customerRows ?? []);
  result.levelPeriods = await upsertLevelPeriods(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.usageRanges = await upsertUsageRanges(connection, snapshot.window, snapshot.customerBoard ?? {});
  result.openingDays = await upsertOpeningDailyRows(connection, snapshot.openingDailyRows ?? []);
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
