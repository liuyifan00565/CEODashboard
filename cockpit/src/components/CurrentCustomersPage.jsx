import { useCallback, useEffect, useMemo, useState } from 'react';

import { CURRENT_CUSTOMER_PAGE_SIZE, loadCurrentCustomers } from '../data/currentCustomers';
import './CurrentCustomersPage.css';

const NUMBER_FORMATTER = new Intl.NumberFormat('zh-CN');

const SEARCH_FIELDS = [
  { value: 'nick_name', label: '负责人' },
  { value: 'company_name', label: '企业' },
  { value: 'phone', label: '手机号' },
  { value: 'search_shop_name', label: '店铺名称' },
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

const SORT_OPTIONS = [
  { value: 1, label: '按开通时间降序' },
  { value: 2, label: '按开通时间升序' },
  { value: 3, label: '按店铺量降序' },
  { value: 4, label: '按店铺量升序' },
  { value: 5, label: '近 7 日用量降序' },
  { value: 6, label: '近 7 日用量升序' },
  { value: 7, label: '昨日用量降序' },
  { value: 8, label: '昨日用量升序' },
  { value: 9, label: '算力余额降序' },
  { value: 10, label: '算力余额升序' },
];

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

function usageChange(row) {
  const current = Number(row.yesterdayUsage) || 0;
  const previous = Number(row.previousDayUsage) || 0;
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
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
    sortType: 1,
  });
  const [draftQuery, setDraftQuery] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [state, setState] = useState({
    status: 'loading',
    rows: [],
    total: 0,
    fetchedAt: '',
    error: '',
  });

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
          error: '',
        });
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setState((current) => ({
          ...current,
          status: 'error',
          error: error.message || '当前客户加载失败',
        }));
      });

    return () => controller.abort();
  }, [filters, page, refreshKey]);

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

  return (
    <section className="cc-page" aria-label="当前客户看板">
      <div className="cc-toolbar">
        <div className="cc-toolbar__copy">
          <strong>当前客户</strong>
          <span>实时读取客户管理系统 · 最近刷新 {formatFetchedAt(state.fetchedAt)}</span>
        </div>
        <button type="button" className="cc-refresh" onClick={() => setRefreshKey((value) => value + 1)}>
          刷新数据
        </button>
      </div>

      <div className="cc-kpi-grid">
        <SummaryCard label="符合条件客户" value={number(state.total)} note="上游接口总数" />
        <SummaryCard label="本页正常客户" value={number(pageMetrics.active)} note={`本页 ${state.rows.length} 条`} />
        <SummaryCard label="本页待关注" value={number(pageMetrics.attention)} note="已停用、已过期或未知" />
        <SummaryCard label="本页算力余额" value={number(pageMetrics.balance)} note={`近 7 日用量 ${number(pageMetrics.usage)}`} />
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
          <span>排序</span>
          <select value={filters.sortType} onChange={(event) => updateSelect('sortType', event.target.value)}>
            {SORT_OPTIONS.map((option) => (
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
      </form>

      {state.status === 'error' ? (
        <div className="cc-state cc-state--error" role="alert">
          <strong>当前客户加载失败</strong>
          <span>{state.error}</span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>重试</button>
        </div>
      ) : (
        <div className="cc-table-panel" aria-busy={state.status === 'loading'}>
          {state.status === 'loading' && <div className="cc-loading">正在读取当前客户…</div>}
          <div className="cc-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>负责人</th>
                  <th>企业</th>
                  <th>行业类目</th>
                  <th>账号类型</th>
                  <th>销售负责人</th>
                  <th>客成负责人</th>
                  <th>关联账号</th>
                  <th className="cc-number">算力余额</th>
                  <th className="cc-number">昨日用量</th>
                  <th className="cc-number">近 7 日用量</th>
                  <th className="cc-number">较前日</th>
                  <th>开通时间</th>
                  <th>手机号</th>
                  <th>状态</th>
                  <th>备注</th>
                  <th>服务到期日期</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row) => {
                  const status = statusMeta(row.status);
                  const change = usageChange(row);
                  return (
                    <tr key={row.id}>
                      <td className="cc-sticky">{displayText(row.owner)}</td>
                      <td>{displayText(row.company)}</td>
                      <td>{displayText(row.industry)}</td>
                      <td>
                        <span className={`cc-level cc-level--${accountLevelTone(row.accountLevel)}`}>
                          {displayText(row.accountType)}
                        </span>
                      </td>
                      <td>{displayText(row.salesOwner)}</td>
                      <td>{displayText(row.successOwner)}</td>
                      <td>
                        <span className="cc-accounts" title={row.assignedAccounts.join('、')}>
                          {row.assignedAccounts.length ? row.assignedAccounts.slice(0, 2).join('、') : '—'}
                          {row.assignedAccounts.length > 2 ? ` +${row.assignedAccounts.length - 2}` : ''}
                        </span>
                      </td>
                      <td className="cc-number">{number(row.balance)}</td>
                      <td className="cc-number">{number(row.yesterdayUsage)}</td>
                      <td className="cc-number">{number(row.last7DaysUsage)}</td>
                      <td className={`cc-number ${
                        change === null || change === 0
                          ? ''
                          : change > 0
                            ? 'cc-change--up'
                            : 'cc-change--down'
                      }`}>
                        {change === null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(1)}%`}
                      </td>
                      <td>{displayText(row.openedAt)}</td>
                      <td>{displayText(row.phone)}</td>
                      <td><span className={`cc-status cc-status--${status.tone}`}>{status.label}</span></td>
                      <td><span className="cc-remark" title={row.remark}>{displayText(row.remark)}</span></td>
                      <td>{displayText(row.expiresAt)}</td>
                    </tr>
                  );
                })}
                {state.status === 'ready' && !state.rows.length && (
                  <tr>
                    <td colSpan="16" className="cc-empty">没有符合当前条件的客户。</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="cc-pagination">
            <span>第 {page} / {pageCount} 页 · 共 {number(state.total)} 条</span>
            <div>
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>上一页</button>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>下一页</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
