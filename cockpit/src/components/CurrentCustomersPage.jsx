import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CURRENT_CUSTOMER_PAGE_SIZE, loadCurrentCustomers, refreshCurrentCustomers } from '../data/currentCustomers';
import {
  isColumnVisible,
  readColumnPreferences,
  toggleColumnPreference,
  visibleColumns,
  writeColumnPreferences,
} from '../lib/tableColumnPreferences';
import './CurrentCustomersPage.css';

const NUMBER_FORMATTER = new Intl.NumberFormat('zh-CN');

const SEARCH_FIELDS = [
  { value: 'nick_name', label: '负责人' },
  { value: 'company_name', label: '企业' },
  { value: 'phone', label: '手机号' },
  { value: 'sales_manager', label: '销售负责人' },
  { value: 'customer_manager', label: '客成负责人' },
  { value: 'industry_category', label: '行业类目' },
];

const LEVEL_OPTIONS = [
  { value: 0, label: '全部版本' },
  { value: 5, label: '免费版' },
  { value: 2, label: '试用版' },
  { value: 3, label: '企业版' },
  { value: 4, label: '旗舰版' },
  { value: 9, label: '启航版' },
  { value: 6, label: '卓越版' },
  { value: 7, label: '创世版' },
  { value: 8, label: '至尊版ultra' },
  { value: 10, label: '定制尊享版' },
  { value: 11, label: '双年版' },
];

// 关联账号是数组列，没有有意义的排序口径，服务端白名单里也没有它。
const UNSORTABLE_COLUMNS = new Set(['assignedAccounts']);

function number(value) {
  return NUMBER_FORMATTER.format(Number(value) || 0);
}

function displayText(value) {
  return String(value || '').trim() || '—';
}

function statusMeta(status) {
  if (Number(status) === 1) return { label: '正常', tone: 'good' };
  if (Number(status) === 3) return { label: '已过期', tone: 'risk' };
  if (Number(status) === 0) return { label: '已停用', tone: 'neutral' };
  return { label: '未知', tone: 'neutral' };
}

// 筛选按钮和表格里的状态徽章共用 statusMeta，颜色与文案不会各说各的。
const STATUS_FILTERS = [1, 0, 3].map((value) => ({ value, ...statusMeta(value) }));

// 两档不付费的版本，默认都在列表里，关掉后整档从查询里排除。
// tone 与表格里的版本徽章（cc-level--trial / cc-level--free）取同一个颜色。
const FREE_LEVEL_FILTERS = [
  { value: 2, label: '试用版', tone: 'trial' },
  { value: 5, label: '免费版', tone: 'free' },
];

// 环比百分比由上游直接给出（day_change）。上游已停供「前日用量」，本地无法再自行计算。
function usageChange(row) {
  const value = row.dayChangePct;
  return value === null || value === undefined ? null : Number(value);
}

function replyRate(value) {
  const rate = Number(value) || 0;
  // 无窗口用量的账号回复率一律回 0，和「真的 0% 回复」无法区分，因此统一显示为空。
  return rate > 0 ? `${rate.toFixed(1)}%` : '—';
}

function accountLevelTone(level) {
  return {
    1: 'personal',
    2: 'trial',
    3: 'enterprise',
    4: 'flagship',
    5: 'free',
    6: 'excellent',
    7: 'genesis',
    8: 'ultra',
    9: 'starter',
    10: 'custom',
    11: 'biennial',
  }[Number(level)] ?? 'unknown';
}

function formatFetchedAt(value) {
  if (!value) return '尚未刷新';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚刷新';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}


/**
 * 生成固定 7 个位置的页码序列：首页、末页固定占两端，中间 5 个位置按当前页滑动，
 * 不足处用省略号补位。**长度恒为 7** 是关键——一旦条目数随页码变化，
 * 整行宽度就会跟着变，翻页时上一页/下一页按钮会左右跳动。
 * 总页数不超过 7 时直接全部铺开。
 */
export function paginationItems(page, pageCount, slots = 7) {
  if (pageCount <= slots) return Array.from({ length: pageCount }, (unused, i) => i + 1);
  const run = slots - 2;
  if (page <= run - 1) {
    return [...Array.from({ length: run }, (unused, i) => i + 1), 'gap-right', pageCount];
  }
  if (page >= pageCount - run + 2) {
    return [1, 'gap-left', ...Array.from({ length: run }, (unused, i) => pageCount - run + 1 + i)];
  }
  return [1, 'gap-left', page - 1, page, page + 1, 'gap-right', pageCount];
}

// 加载提示的显示门槛：低于这个时长的加载不提示，避免翻页时一闪而过。
const LOADING_HINT_DELAY_MS = 400;

const COLUMN_STORAGE_KEY = 'ceo-cockpit.currentCustomers.columns.v1';

const COLUMNS = [
  // 负责人是每行的身份列，隐藏后整张表无法辨认，因此锁定为始终显示。
  { key: 'owner', label: '负责人', locked: true, className: 'cc-sticky', render: (row) => displayText(row.owner) },
  { key: 'company', label: '企业', render: (row) => displayText(row.company) },
  { key: 'industry', label: '行业类目', render: (row) => displayText(row.industry) },
  {
    key: 'accountType',
    label: '账号类型',
    render: (row) => (
      <span className={`cc-level cc-level--${accountLevelTone(row.accountLevel)}`}>
        {displayText(row.accountType)}
      </span>
    ),
  },
  { key: 'salesOwner', label: '销售负责人', render: (row) => displayText(row.salesOwner) },
  { key: 'successOwner', label: '客成负责人', render: (row) => displayText(row.successOwner) },
  {
    key: 'assignedAccounts',
    label: '关联账号',
    render: (row) => (
      <span className="cc-accounts" title={row.assignedAccounts.join('、')}>
        {row.assignedAccounts.length ? row.assignedAccounts.slice(0, 2).join('、') : '—'}
        {row.assignedAccounts.length > 2 ? ` +${row.assignedAccounts.length - 2}` : ''}
      </span>
    ),
  },
  { key: 'balance', label: '积分余额', className: 'cc-number', render: (row) => number(row.balance) },
  { key: 'yesterdayUsage', label: '昨日用量', className: 'cc-number', render: (row) => number(row.yesterdayUsage) },
  { key: 'last7DaysUsage', label: '近 7 日用量', className: 'cc-number', render: (row) => number(row.last7DaysUsage) },
  {
    key: 'usage30Days',
    label: '本月用量',
    title: '本月 1 日至昨日的累计消耗，与积分用量页口径一致',
    className: 'cc-number',
    render: (row) => number(row.usage30Days),
  },
  {
    key: 'usageTotal',
    label: '累计用量',
    title: '开户至今累计消耗积分',
    className: 'cc-number',
    render: (row) => number(row.usageTotal),
  },
  {
    key: 'averageReplyRate',
    label: '平均回复率',
    title: '近 30 日平均 AI 回复率，无用量时为空',
    className: 'cc-number',
    render: (row) => replyRate(row.averageReplyRate),
  },
  {
    key: 'usageChange',
    label: '较前日',
    className: 'cc-number',
    render: (row) => {
      const change = usageChange(row);
      if (change === null) return '—';
      return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
    },
    cellClassName: (row) => {
      const change = usageChange(row);
      if (change === null || change === 0) return '';
      return change > 0 ? 'cc-change--up' : 'cc-change--down';
    },
  },
  { key: 'openedAt', label: '开通时间', render: (row) => displayText(row.openedAt) },
  { key: 'phone', label: '手机号', render: (row) => displayText(row.phone) },
  {
    key: 'status',
    label: '状态',
    render: (row) => {
      const status = statusMeta(row.status);
      return <span className={`cc-status cc-status--${status.tone}`}>{status.label}</span>;
    },
  },
  {
    key: 'remark',
    label: '备注',
    render: (row) => <span className="cc-remark" title={row.remark}>{displayText(row.remark)}</span>,
  },
  { key: 'expiresAt', label: '服务到期日期', render: (row) => displayText(row.expiresAt) },
];

// 锁定列不出现在选择列表里：它永远显示，列出来只会是一个点不动的勾选框。
const SELECTABLE_COLUMNS = COLUMNS.filter((column) => !column.locked);

function ColumnPicker({ preferences, onToggle, onReset }) {
  const shown = visibleColumns(SELECTABLE_COLUMNS, preferences).length;
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);

  // 原生 <details> 不会因为点击外部而收起，这里补上和其他下拉一致的关闭行为。
  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (rootRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    function handleKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <details
      className="cc-columns"
      ref={rootRef}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>已选 {shown}/{SELECTABLE_COLUMNS.length}</summary>
      <div className="cc-columns__panel">
        <ul>
          {SELECTABLE_COLUMNS.map((column) => (
            <li key={column.key}>
              <label>
                <input
                  type="checkbox"
                  checked={isColumnVisible(column, preferences)}
                  onChange={() => onToggle(column.key)}
                />
                <span>{column.label}</span>
              </label>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onReset}>恢复默认</button>
      </div>
    </details>
  );
}

function SummaryCard({ label, value, note }) {
  return (
    <article className="cc-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

export default function CurrentCustomersPage() {
  const [filters, setFilters] = useState({
    searchField: 'nick_name',
    query: '',
    level: 0,
    sortField: 'openedAt',
    sortDir: 'desc',
    statuses: STATUS_FILTERS.map((option) => option.value),
    excludedLevels: [],
  });
  const [draftQuery, setDraftQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('');
  // 本地查询通常几十毫秒就返回，立刻渲染加载提示只会闪一下。
  // 超过这个时长才显示，翻页时用户完全看不到它。
  const [showLoading, setShowLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [columnPreferences, setColumnPreferences] = useState(() => (
    typeof window === 'undefined' ? {} : readColumnPreferences(window.localStorage, COLUMN_STORAGE_KEY)
  ));
  const [state, setState] = useState({
    status: 'loading',
    rows: [],
    total: 0,
    fetchedAt: '',
    refreshedAt: '',
    error: '',
  });
  const [refreshState, setRefreshState] = useState({ status: 'idle', message: '' });

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, status: 'loading', error: '' }));

    loadCurrentCustomers({
      ...filters,
      page,
      pageSize: CURRENT_CUSTOMER_PAGE_SIZE,
      signal: controller.signal,
    })
      .then((payload) => {
        setState({
          status: 'ready',
          rows: payload.rows,
          total: payload.total,
          fetchedAt: payload.fetchedAt,
          refreshedAt: payload.refreshedAt,
          error: '',
        });
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setState((current) => ({
          ...current,
          status: 'error',
          error: error.message || '客户概览加载失败',
        }));
      });

    return () => controller.abort();
  }, [filters, page, refreshKey]);

  const runRefresh = useCallback(() => {
    setRefreshState({ status: 'running', message: '' });
    refreshCurrentCustomers()
      .then((result) => {
        setRefreshState({
          status: 'done',
          message: result.inserted ? `新增 ${result.inserted} 个新开户账号` : '没有新开户账号',
        });
        setRefreshKey((value) => value + 1);
      })
      .catch((error) => {
        setRefreshState({ status: 'error', message: error.message || '新客户刷新失败' });
      });
  }, []);

  useEffect(() => {
    if (state.status !== 'loading') {
      setShowLoading(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowLoading(true), LOADING_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.status]);

  const pageCount = Math.max(1, Math.ceil(state.total / CURRENT_CUSTOMER_PAGE_SIZE));
  const pageMetrics = useMemo(() => {
    const active = state.rows.filter((row) => Number(row.status) === 1).length;
    const attention = state.rows.filter((row) => Number(row.status) !== 1).length;
    const balance = state.rows.reduce((sum, row) => sum + (Number(row.balance) || 0), 0);
    const usage = state.rows.reduce((sum, row) => sum + (Number(row.last7DaysUsage) || 0), 0);
    return { active, attention, balance, usage };
  }, [state.rows]);

  const applySearch = useCallback((event) => {
    event.preventDefault();
    setPage(1);
    setFilters((current) => ({ ...current, query: draftQuery.trim() }));
  }, [draftQuery]);

  const updateSelect = useCallback((key, value) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: Number(value) }));
  }, []);

  // 首次点某一列按降序（最大/最新在前，多数场景要看的就是这一头），
  // 之后在该列上反复点就在降序和升序之间来回切。
  const toggleSort = useCallback((key) => {
    setPage(1);
    setFilters((current) => ({
      ...current,
      sortField: key,
      sortDir: current.sortField === key && current.sortDir === 'desc' ? 'asc' : 'desc',
    }));
  }, []);

  const toggleStatus = useCallback((value) => {
    setPage(1);
    setFilters((current) => ({
      ...current,
      // 保持按钮的固定顺序，取消再勾选不会让请求参数换一个排列。
      statuses: STATUS_FILTERS
        .map((option) => option.value)
        .filter((option) => (option === value
          ? !current.statuses.includes(value)
          : current.statuses.includes(option))),
    }));
  }, []);

  // 关掉一档就把它加入排除名单；顺序固定，来回切换不会换一个请求参数排列。
  const toggleFreeLevel = useCallback((value) => {
    setPage(1);
    setFilters((current) => ({
      ...current,
      excludedLevels: FREE_LEVEL_FILTERS
        .map((option) => option.value)
        .filter((option) => (option === value
          ? !current.excludedLevels.includes(value)
          : current.excludedLevels.includes(option))),
    }));
  }, []);

  const persistColumns = useCallback((next) => {
    setColumnPreferences(next);
    if (typeof window !== 'undefined') {
      writeColumnPreferences(window.localStorage, COLUMN_STORAGE_KEY, next);
    }
  }, []);

  const toggleColumn = useCallback((key) => {
    setColumnPreferences((current) => {
      const next = toggleColumnPreference(COLUMNS, current, key);
      if (typeof window !== 'undefined') {
        writeColumnPreferences(window.localStorage, COLUMN_STORAGE_KEY, next);
      }
      return next;
    });
  }, []);

  const shownColumns = useMemo(() => visibleColumns(COLUMNS, columnPreferences), [columnPreferences]);

  return (
    <section className="cc-page" aria-label="客户概览看板">
      <div className="cc-kpi-grid">
        <SummaryCard label="符合条件客户" value={number(state.total)} note="上游接口总数" />
        <SummaryCard label="本页正常客户" value={number(pageMetrics.active)} note={`本页 ${state.rows.length} 条`} />
        <SummaryCard label="本页待关注" value={number(pageMetrics.attention)} note="已停用、已过期或未知" />
        <SummaryCard label="本页积分余额" value={number(pageMetrics.balance)} note={`近 7 日用量 ${number(pageMetrics.usage)}`} />
      </div>

      <form className="cc-filters" onSubmit={applySearch}>
        <label>
          <span>版本</span>
          <select value={filters.level} onChange={(event) => updateSelect('level', event.target.value)}>
            {LEVEL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>搜索字段</span>
          <select
            value={filters.searchField}
            onChange={(event) => {
              setPage(1);
              setFilters((current) => ({ ...current, searchField: event.target.value }));
            }}
          >
            {SEARCH_FIELDS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <div className="cc-filters__columns">
          <span>显示列</span>
          <ColumnPicker
            preferences={columnPreferences}
            onToggle={toggleColumn}
            onReset={() => persistColumns({})}
          />
        </div>
        <div className="cc-versions">
          <span title="关掉后列表与上方统计都不再包含该版本客户">免费版本</span>
          <div>
            {FREE_LEVEL_FILTERS.map((option) => {
              const on = !filters.excludedLevels.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`cc-level-filter cc-level-filter--${option.tone}${on ? ' cc-level-filter--on' : ''}`}
                  onClick={() => toggleFreeLevel(option.value)}
                  aria-pressed={on}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="cc-statuses">
          <span>状态</span>
          <div>
            {STATUS_FILTERS.map((option) => {
              const on = filters.statuses.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`cc-status-filter cc-status-filter--${option.tone}${on ? ' cc-status-filter--on' : ''}`}
                  onClick={() => toggleStatus(option.value)}
                  aria-pressed={on}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
        <label className="cc-search">
          <span>关键词</span>
          <div>
            <input
              value={draftQuery}
              onChange={(event) => setDraftQuery(event.target.value)}
              placeholder="输入关键词"
            />
            <button type="submit">查询</button>
          </div>
        </label>
        <div className="cc-filters__refresh">
          <button
            type="button"
            className="cc-refresh"
            onClick={runRefresh}
            disabled={refreshState.status === 'running'}
          >
            {refreshState.status === 'running' ? '刷新中…' : '刷新新客户'}
          </button>
        </div>
        <div className="cc-filters__status">
          <span>
            每日同步客户管理系统 · 数据截至 {formatFetchedAt(state.fetchedAt)}
            {state.refreshedAt ? ` · 新客户已更新至 ${formatFetchedAt(state.refreshedAt)}` : ''}
          </span>
          {refreshState.message ? (
            <small className={refreshState.status === 'error' ? 'cc-refresh-note cc-refresh-note--error' : 'cc-refresh-note'}>
              {refreshState.message}
            </small>
          ) : null}
        </div>
      </form>

      {state.status === 'error' ? (
        <div className="cc-state cc-state--error" role="alert">
          <strong>客户概览加载失败</strong>
          <span>{state.error}</span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>重试</button>
        </div>
      ) : (
        <div className="cc-table-panel" aria-busy={state.status === 'loading'}>
          {showLoading && <div className="cc-loading">正在读取客户概览…</div>}
          <div className="cc-table-scroll">
            <table>
              <thead>
                <tr>
                  {shownColumns.map((column) => {
                    const sortable = !UNSORTABLE_COLUMNS.has(column.key);
                    const active = sortable && filters.sortField === column.key;
                    return (
                      <th
                        key={column.key}
                        className={column.className}
                        title={column.title}
                        aria-sort={active ? (filters.sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {sortable ? (
                          <button
                            type="button"
                            className={`cc-sort${active ? ' cc-sort--active' : ''}`}
                            onClick={() => toggleSort(column.key)}
                          >
                            {column.label}
                            <span className="cc-sort__mark" aria-hidden="true">
                              {active ? (filters.sortDir === 'asc' ? '↑' : '↓') : ''}
                            </span>
                          </button>
                        ) : column.label}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.id}>
                    {shownColumns.map((column) => (
                      <td
                        key={column.key}
                        className={[column.className, column.cellClassName?.(row)].filter(Boolean).join(' ') || undefined}
                      >
                        {column.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
                {state.status === 'ready' && !state.rows.length && (
                  <tr>
                    <td colSpan={shownColumns.length} className="cc-empty">没有符合当前条件的客户。</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="cc-pagination">
            <span>第 {page} / {pageCount} 页 · 共 {number(state.total)} 条</span>
            <div className="cc-pagination__controls">
              <button type="button" className="cc-page-step" aria-label="首页" title="首页" disabled={page <= 1} onClick={() => setPage(1)}>«</button>
              <button type="button" className="cc-page-step" aria-label="上一页" title="上一页" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>‹</button>
              {paginationItems(page, pageCount).map((item) => (
                typeof item === 'number' ? (
                  <button
                    key={item}
                    type="button"
                    className={item === page ? 'cc-page-no cc-page-no--current' : 'cc-page-no'}
                    aria-current={item === page ? 'page' : undefined}
                    onClick={() => setPage(item)}
                  >
                    {item}
                  </button>
                ) : <span key={item} className="cc-page-gap">…</span>
              ))}
              <button type="button" className="cc-page-step" aria-label="下一页" title="下一页" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>›</button>
              <button type="button" className="cc-page-step" aria-label="末页" title="末页" disabled={page >= pageCount} onClick={() => setPage(pageCount)}>»</button>
              <label className="cc-page-jump">
                跳至
                <input
                  type="number"
                  min="1"
                  max={pageCount}
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const target = Number.parseInt(pageInput, 10);
                    if (Number.isFinite(target)) setPage(Math.min(pageCount, Math.max(1, target)));
                  }}
                />
                页
              </label>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
