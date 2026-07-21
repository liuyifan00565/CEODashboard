import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  MAINTENANCE_PERIOD_COLUMNS,
  getMaintenancePageMeta,
} from '../data/mock';
import { fetchMaintenanceData } from '../data/maintenanceLiveData.js';
import { authAwareFetch } from '../lib/auth.js';
import './MaintenancePage.css';
import { getImportConfig } from '../lib/maintenanceImportConfig.js';
import { downloadTemplate } from '../lib/excelImport.js';
import { chinaReportingDateKey } from '../lib/reportingDate.js';
import { buildTargetPlanningColumns, describeFuturePlanningWindow } from '../lib/targetPlanningPeriod.js';
import {
  buildTargetSaveRows,
  buildCostSaveRows,
  buildOrgSaveRows,
  buildDepartmentSaveRows,
  buildChannelSaveRows,
  buildChannelGroupSaveRows,
} from '../lib/maintenanceSaveBuilders.js';
import MaintenanceImportDialog from './MaintenanceImportDialog.jsx';
import GlassSelect from './GlassSelect.jsx';

const DEFAULT_MAINTENANCE_YEAR = chinaReportingDateKey().slice(0, 4);
const REPORTING_YEAR = Number(DEFAULT_MAINTENANCE_YEAR);
const YEARS = [REPORTING_YEAR - 2, REPORTING_YEAR - 1, REPORTING_YEAR, REPORTING_YEAR + 1];
const YEAR_OPTIONS = YEARS.map((item) => ({ value: String(item), label: String(item) }));

const EMPTY_ARRAY = [];
const COST_MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];
const COST_QUARTER_MONTHS = {
  q1: ['m01', 'm02', 'm03'],
  q2: ['m04', 'm05', 'm06'],
  q3: ['m07', 'm08', 'm09'],
  q4: ['m10', 'm11', 'm12'],
};

function buildDepartmentLaborPeriods(monthCosts) {
  const periods = {};
  COST_MONTH_KEYS.forEach((key) => {
    periods[key] = { cost: Number(monthCosts?.[key]) || 0 };
  });
  Object.entries(COST_QUARTER_MONTHS).forEach(([quarter, months]) => {
    periods[quarter] = { cost: months.reduce((sum, key) => sum + periods[key].cost, 0) };
  });
  periods.year = { cost: COST_MONTH_KEYS.reduce((sum, key) => sum + periods[key].cost, 0) };
  return periods;
}

function makeSelectOptions(items, emptyLabel = '') {
  const choices = (items ?? []).map((item) => ({
    value: String(item.id ?? ''),
    label: item.name ?? String(item.id ?? ''),
  }));
  return emptyLabel ? [{ value: '', label: emptyLabel }, ...choices] : choices;
}

const MAINTENANCE_TITLE_TEXT = {
  'update-monitor-maintenance': '数据更新看板',
  'target-maintenance': '目标与预期',
  'cost-maintenance': '成本维护',
  'org-maintenance': '组织维护',
  'channel-maintenance': '渠道维护',
  'presale-trial-maintenance': '售前试用导入',
};
const READONLY_MAINTENANCE_PAGES = new Set(['update-monitor-maintenance']);
const UPDATE_MONITOR_REFRESH_MS = 60 * 60 * 1000;
const TARGET_REPORTING_DATE_REFRESH_MS = 60 * 1000;

// PAGE_RENDERERS 在文件底部（四个 forwardRef 子页定义之后）声明，避免 const 的 TDZ。

function formatWan(value) {
  return `${Number(value || 0).toLocaleString('zh-CN')} 万`;
}

function formatWanCompact(value) {
  return formatWan(value).replace(/\s+/g, '');
}

function formatPct(value) {
  return `${Number(value || 0).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}%`;
}

function formatRoi(value) {
  return Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function nowLabel() {
  return new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function handleSelectableRowKeyDown(event, rowKey, onSelect) {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  onSelect(rowKey);
}

function getSelectableRowProps(rowKey, selectedRowKey, onSelect, className = '') {
  const selected = selectedRowKey === rowKey;
  return {
    className: `${className}${selected ? ' mnt-row--selected' : ''}`.trim(),
    'data-maintenance-row-selected': selected ? 'true' : undefined,
    tabIndex: 0,
    onClick: () => onSelect(rowKey),
    onKeyDown: (event) => handleSelectableRowKeyDown(event, rowKey, onSelect),
  };
}

function getMaintenanceNavMeta(item, countText) {
  if (item.meta) return item.meta;
  if (item.kind) return item.kind;
  if (typeof item.userCount === 'number') return `${item.userCount} 人`;
  if (typeof item.count === 'number') return `${item.count} ${item.countText ?? countText}`;
  return '';
}

function buildMaintenanceNavTree(items, { rootId = 'all', countText = '项' } = {}) {
  const nodes = items.map((item) => ({
    id: item.id,
    name: item.name,
    parentId: item.parentId || '',
    meta: getMaintenanceNavMeta(item, countText),
    disabled: item.enabled === false,
    children: [],
  }));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const roots = [];

  nodes.forEach((node) => {
    if (node.parentId && nodeById.has(node.parentId)) {
      nodeById.get(node.parentId).children.push(node);
      return;
    }
    roots.push(node);
  });

  const root = nodeById.get(rootId);
  return root ? [root] : roots;
}

function getDescendantIds(items, selectedId) {
  const ids = new Set([selectedId]);
  let changed = true;

  while (changed) {
    changed = false;
    items.forEach((item) => {
      if (!ids.has(item.id) && ids.has(item.parentId)) {
        ids.add(item.id);
        changed = true;
      }
    });
  }

  return ids;
}

function collectNestedNodeIds(node, ids) {
  if (!node) return;
  ids.add(String(node.id));
  node.children?.forEach((child) => collectNestedNodeIds(child, ids));
}

function findNestedNodeById(node, selectedId) {
  if (!node) return null;
  if (String(node.id) === String(selectedId)) return node;

  for (const child of node.children ?? []) {
    const found = findNestedNodeById(child, selectedId);
    if (found) return found;
  }

  return null;
}

function collectDeptIdsWithChildren(node, ids) {
  if (!node) return ids;
  if ((node.children?.length || 0) > 0) ids.add(String(node.id));
  node.children?.forEach((child) => collectDeptIdsWithChildren(child, ids));
  return ids;
}

function getNestedDescendantIds(rootNode, selectedId) {
  const selectedNode = findNestedNodeById(rootNode, selectedId);
  const ids = new Set();
  collectNestedNodeIds(selectedNode, ids);
  return ids;
}

function targetRowBelongsToOrg(row, selectedOrgIds) {
  if (row.type === 'department') {
    const rowId = String(row.id ?? '');
    const summaryPrefix = 'summary-';
    return selectedOrgIds.has(rowId)
      || (rowId.startsWith(summaryPrefix) && selectedOrgIds.has(rowId.slice(summaryPrefix.length)));
  }

  return selectedOrgIds.has(String(row.deptId ?? ''));
}

function MaintenanceToolbarSurface({ className = '', children }) {
  return (
    <div className={`mnt-toolbar-surface ${className}`.trim()}>{children}</div>
  );
}

function MaintenanceSurface({ className = '', children }) {
  return (
    <div className={`mnt-surface-shell ${className}`.trim()}>
      <div className="mnt-surface">{children}</div>
    </div>
  );
}

function SaveBadge({ status }) {
  const dirty = status === '有未保存修改';
  return <span className={`mnt-save-badge${dirty ? ' mnt-save-badge--dirty' : ''}`}>{status}</span>;
}

function MaintenanceToolbar({ activePage, status, year, saving, canSave, showWriteActions = true, onYearChange, onSave, onImport, onDownloadTemplate, onPageAction, onOpenTemplateDialog }) {
  const meta = getMaintenancePageMeta(activePage);
  const title = MAINTENANCE_TITLE_TEXT[activePage] ?? meta.title;
  const importOnly = activePage === 'presale-trial-maintenance';

  function handleYearChange(nextYear) {
    onYearChange?.(nextYear);
  }

  const actions = {
    'target-maintenance': (
      <>
        <GlassSelect className="mnt-control mnt-year-control" value={year} onChange={handleYearChange} aria-label="目标年份" disabled={saving} options={YEAR_OPTIONS} />
        <button className="mnt-btn" type="button" onClick={onOpenTemplateDialog} disabled={saving}>下载模板</button>
        <button className="mnt-btn" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存目标与预期'}</button>
      </>
    ),
    'cost-maintenance': (
      <>
        <GlassSelect className="mnt-control mnt-year-control" value={year} onChange={handleYearChange} aria-label="成本维护年份" disabled={saving} options={YEAR_OPTIONS} />
        <button className="mnt-btn" type="button" onClick={onDownloadTemplate} disabled={saving}>下载模板</button>
        <button className="mnt-btn" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addCostChannel')} disabled={saving}>新增渠道</button>
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存成本'}</button>
      </>
    ),
    'org-maintenance': (
      <>
        <button className="mnt-btn" type="button" onClick={onDownloadTemplate} disabled={saving}>下载模板</button>
        <button className="mnt-btn" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addDepartment')} disabled={saving}>新增组织</button>
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存组织'}</button>
      </>
    ),
    'channel-maintenance': (
      <>
        <button className="mnt-btn" type="button" onClick={onDownloadTemplate} disabled={saving}>下载模板</button>
        <button className="mnt-btn" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addChannelGroup')} disabled={saving}>新增大类</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addSource')} disabled={saving}>新增来源</button>
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存渠道'}</button>
      </>
    ),
    'presale-trial-maintenance': (
      <>
        <button className="mnt-btn" type="button" onClick={onOpenTemplateDialog} disabled={saving}>下载模板</button>
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
      </>
    ),
  };
  const readonlyActions = (
    <>
      <GlassSelect className="mnt-control mnt-year-control" value={year} onChange={handleYearChange} aria-label="看板年份" disabled={saving} options={YEAR_OPTIONS} />
      <span className="mnt-readonly-note">按业务日期自动检查</span>
    </>
  );

  return (
    <MaintenanceToolbarSurface className="mnt-toolbar-glass">
      <section className="mnt-toolbar" aria-label={`${title}工具栏`}>
        <div className="mnt-title-block">
          <h2>{title}<span className="mnt-title-scope"> · {meta.scope}</span></h2>
        </div>
        <div className="mnt-actions">
          {showWriteActions ? (actions[activePage] ?? actions['target-maintenance']) : readonlyActions}
          {showWriteActions
            ? (importOnly ? <span className="mnt-save-badge">事务导入</span> : <SaveBadge status={status} />)
            : <span className="mnt-save-badge">只读</span>}
          {showWriteActions
            ? (saving
                ? <span className="mnt-saving-hint">正在写入数据库…</span>
                : (importOnly
                    ? <span className="mnt-save-hint">按试用编码幂等写入</span>
                    : <span className="mnt-save-hint" title="页内编辑保存后写入数据库；新增组织/大类仅本会话有效">页内可保存</span>))
            : <span className="mnt-save-hint">不写入数据库</span>}
        </div>
      </section>
    </MaintenanceToolbarSurface>
  );
}

function TemplateDownloadDialog({ configs, onClose, onDownloadTemplate }) {
  return (
    <div className="mnt-template-dialog" role="dialog" aria-label="选择下载模板">
      <button className="mnt-template-dialog__mask" type="button" aria-label="关闭模板选择" onClick={onClose} />
      <div className="mnt-template-dialog__card">
        <header>
          <h3>选择下载模板</h3>
          <div className="mnt-template-dialog__head-actions">
            <button className="mnt-btn" type="button" onClick={onClose}>关闭</button>
          </div>
        </header>
        <div className="mnt-template-dialog__options">
          {configs.map((config) => (
            <section className="mnt-template-option-card" key={config.pageKey}>
              <div className="mnt-template-option-card__head">
                <div>
                  <strong>{config.label}</strong>
                  <span>{config.label}</span>
                </div>
                <button className="mnt-btn mnt-btn--primary" type="button" onClick={() => onDownloadTemplate(config.pageKey)}>下载此模板</button>
              </div>
              <table className="mnt-template-preview">
                <thead>
                  <tr>{config.columns.map((column) => <th key={column.field}>{column.header}</th>)}</tr>
                </thead>
                <tbody>
                  <tr>{config.columns.map((column) => <td key={column.field}>{column.required ? '必填' : '可选'}</td>)}</tr>
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function Panel({ title, meta, className = '', children }) {
  return (
    <MaintenanceSurface className={`mnt-panel-glass ${className}`.trim()}>
      <section className="mnt-panel">
        <div className="mnt-panel__head">
          <h3>{title}</h3>
          {meta && <span>{meta}</span>}
        </div>
        {children}
      </section>
    </MaintenanceSurface>
  );
}

function MatrixShell({ className = '', children }) {
  return <div className={`mnt-matrix-wrap ${className}`.trim()}>{children}</div>;
}

function formatMonitorCheckedAt(value) {
  if (!value) return '未检查';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatLagDays(value) {
  if (value == null) return '—';
  const days = Number(value);
  if (!Number.isFinite(days)) return '—';
  if (days <= 0) return '0 天';
  return `${days} 天`;
}

const UPDATE_MONITOR_SUMMARY = [
  { key: 'increase', label: '已到数' },
  { key: 'stale', label: '更新延迟' },
  { key: 'empty', label: '暂无数据' },
  { key: 'error', label: '检查异常' },
];
const UPDATE_MONITOR_STATUS_CLASS = {
  updated: 'mnt-update-status--updated',
  current_month: 'mnt-update-status--current_month',
  stale: 'mnt-update-status--stale',
  empty: 'mnt-update-status--empty',
  error: 'mnt-update-status--error',
  ahead: 'mnt-update-status--error',
  not_due: 'mnt-update-status--empty',
};

function getUpdateMonitorSummaryValue(summary, key) {
  if (key === 'increase') {
    return Number(summary.updated || 0) + Number(summary.currentMonth || 0);
  }
  if (key === 'error') return Number(summary.error || 0) + Number(summary.ahead || 0);
  if (key === 'empty') return Number(summary.empty || 0) + Number(summary.notDue || 0);
  return Number(summary[key] || 0);
}

function isUpdateMonitorGroupInFilter(group, key) {
  if (key === 'increase') return group.status === 'updated' || group.status === 'current_month';
  if (key === 'error') return group.status === 'error' || group.status === 'ahead';
  if (key === 'empty') return group.status === 'empty' || group.status === 'not_due';
  return group.status === key;
}

function formatUpdateMonitorAge(value, nowMs = Date.now()) {
  if (!value) return '未拉取';
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '未知';
  const diffMs = Math.max(0, nowMs - time);
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

const UpdateMonitorMaintenancePage = forwardRef(function UpdateMonitorMaintenancePage({ monitor, lastLoadedAt }, ref) {
  const groups = monitor?.groups ?? EMPTY_ARRAY;
  const summary = monitor?.summary ?? {};
  const [selectedFilters, setSelectedFilters] = useState([]);
  const [relativeNow, setRelativeNow] = useState(() => Date.now());
  const visibleGroups = useMemo(() => groups.filter((group) => {
    if (!selectedFilters.length) return true;
    return selectedFilters.some((key) => isUpdateMonitorGroupInFilter(group, key));
  }), [groups, selectedFilters]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setRelativeNow(Date.now()), 60000);
    return () => window.clearInterval(intervalId);
  }, []);

  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: [], laborRows: [], departments: [], groups: [], deletions: [] }),
  }), []);

  function toggleStatusFilter(key) {
    setSelectedFilters((current) => (
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    ));
  }

  return (
    <section className="mnt-update-monitor">
      <Panel
        title="数据组更新状态"
        meta={`检查时间 ${formatMonitorCheckedAt(monitor?.checkedAt)} · 当前日期 ${monitor?.today ?? '—'} · 日级要求 ${monitor?.expectedDailyDate ?? '—'} · 数据拉取 ${formatUpdateMonitorAge(lastLoadedAt || monitor?.checkedAt, relativeNow)}`}
        className="mnt-main-panel"
      >
        <div className="mnt-update-summary" aria-label="数据更新汇总">
          {UPDATE_MONITOR_SUMMARY.map((item) => {
            const selected = selectedFilters.includes(item.key);
            return (
              <label
                className={`mnt-update-summary-card mnt-update-summary-card--${item.key}${selected ? ' mnt-update-summary-card--selected' : ''}`}
                key={item.key}
              >
                <span className="mnt-update-summary-card-head">
                  <span>{item.label}</span>
                  <span className="mnt-update-summary-filter" aria-hidden="true">
                    {selected ? '✓ 已筛选' : '＋ 筛选'}
                  </span>
                  <input
                    className="mnt-update-summary-check"
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleStatusFilter(item.key)}
                    aria-label={`筛选${item.label}数据组`}
                  />
                </span>
                <span className="mnt-update-summary-value">
                  <strong>{getUpdateMonitorSummaryValue(summary, item.key)}</strong>
                  <span className="mnt-update-summary-unit">个数据组</span>
                </span>
              </label>
            );
          })}
        </div>
        <MatrixShell className="mnt-update-table-wrap">
          <table className="mnt-user-table mnt-update-table">
            <thead>
              <tr>
                <th>数据组</th>
                <th>状态</th>
                <th>最新日期/月</th>
                <th>记录数</th>
                <th>落后</th>
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map((group) => (
                <tr key={group.key} className={group.status === 'error' || group.status === 'ahead' ? 'mnt-row--muted' : ''}>
                  <td className="mnt-name-cell mnt-update-name-cell">
                    <strong>{group.name}</strong>
                    <span className="mnt-update-name-meta">
                      {group.structureLabel || (group.type === 'monthly' ? '月度数据' : '日级数据')}
                      {!group.structureLabel && group.type === 'freshness' ? ' · 同步新鲜度' : ''}
                      {group.sourceKind ? ` · 权威来源 ${group.sourceKind}` : ''}
                      {group.aheadCount ? ` · 超前 ${group.aheadCount} 条` : ''}
                    </span>
                  </td>
                  <td>
                    <span className={`mnt-update-status ${UPDATE_MONITOR_STATUS_CLASS[group.status] ?? UPDATE_MONITOR_STATUS_CLASS.empty}`}>
                      {group.statusLabel}
                    </span>
                  </td>
                  <td>{group.latestValue || '—'}</td>
                  <td>{Number(group.rowCount || 0).toLocaleString('zh-CN')}</td>
                  <td>{formatLagDays(group.lagDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
    </section>
  );
});

const PresaleTrialMaintenancePage = forwardRef(function PresaleTrialMaintenancePage({ summary }, ref) {
  const counts = summary?.counts ?? EMPTY_ARRAY;
  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: [], laborRows: [], departments: [], groups: [], deletions: [] }),
  }), []);
  return (
    <section className="mnt-update-monitor">
      <Panel
        title="真实售前数据导入"
        meta={`真实主记录 ${Number(summary?.businessTrials || 0).toLocaleString('zh-CN')} 条 · 本地种子 ${Number(summary?.seedTrials || 0).toLocaleString('zh-CN')} 条`}
        className="mnt-main-panel"
      >
        <p className="mnt-readonly-note">按稳定业务编码导入已经发生的主记录、试用行为和人员归属；不会创建未来目标或经营预期。系统校验渠道、版本、交付人员与时间范围，且不会覆盖 local_seed。</p>
        <MatrixShell className="mnt-update-table-wrap">
          <table className="mnt-user-table mnt-update-table">
            <thead><tr><th>数据组</th><th>真实记录数</th><th>最近写入</th><th>数据表</th></tr></thead>
            <tbody>
              {counts.map((row) => (
                <tr key={row.key}>
                  <td className="mnt-name-cell"><strong>{row.name}</strong></td>
                  <td>{Number(row.rowCount || 0).toLocaleString('zh-CN')}</td>
                  <td>{row.latestValue || '—'}</td>
                  <td><code>{row.table}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
    </section>
  );
});

function MaintenanceSideNav({ nodes, activeId, onSelect, renderAction }) {
  return (
    <nav className="mnt-side-nav" aria-label="维护侧栏导航">
      <ul>
        {nodes.map((node) => (
          <MaintenanceSideNavNode key={node.id} node={node} activeId={activeId} onSelect={onSelect} renderAction={renderAction} />
        ))}
      </ul>
    </nav>
  );
}

function MaintenanceSideNavNode({ node, activeId, onSelect, renderAction }) {
  const active = node.id === activeId;
  const action = renderAction?.(node);
  return (
    <li>
      <div className="mnt-side-nav-row">
        <button
          type="button"
          className={`mnt-side-nav__button${active ? ' mnt-side-nav__button--active' : ''}${node.disabled ? ' mnt-side-nav__button--muted' : ''}`}
          onClick={() => onSelect(node.id)}
        >
          <span>{node.name}</span>
          {node.meta && <small>{node.meta}</small>}
        </button>
        {action}
      </div>
      {node.children?.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <MaintenanceSideNavNode key={child.id} node={child} activeId={activeId} onSelect={onSelect} renderAction={renderAction} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ConfirmDeleteAction({ id, pendingId, setPendingId, onConfirm, title }) {
  if (pendingId === id) {
    return (
      <span className="mnt-delete-confirm">
        <button className="mnt-btn mnt-btn--danger mnt-btn--tiny" type="button" onClick={onConfirm}>确认删除</button>
        <button className="mnt-btn mnt-btn--tiny" type="button" onClick={() => setPendingId('')}>取消</button>
      </span>
    );
  }
  return (
    <button className="mnt-btn mnt-btn--danger mnt-btn--tiny mnt-nav-delete" type="button" onClick={() => setPendingId(id)} title={title}>
      删除
    </button>
  );
}

function ProgressLine({ period }) {
  const width = Math.max(0, Math.min(100, Number(period?.pct || 0)));
  const progressText = period?.target ? formatPct(period.pct) : '未设目标';
  return (
    <>
      <div className="mnt-mini-line">完成{formatWanCompact(period?.actual)} · {progressText}</div>
      <div className={`mnt-progress mnt-progress--${period?.status || 'unset'}`}>
        <span style={{ width: `${width}%` }} />
      </div>
    </>
  );
}

function useTargetCurrentMonthAlignment(alignmentKey) {
  const scrollPaneRef = useRef(null);

  useLayoutEffect(() => {
    const scrollPane = scrollPaneRef.current;
    if (!scrollPane) return;

    const currentMonthHeader = scrollPane.querySelector('[data-target-current-month="true"]');
    if (!currentMonthHeader) return;

    const maxScrollLeft = Math.max(0, scrollPane.scrollWidth - scrollPane.clientWidth);
    const periodWidth = currentMonthHeader.offsetWidth || 172;
    const targetScrollLeft = currentMonthHeader.offsetLeft + currentMonthHeader.offsetWidth - scrollPane.clientWidth;
    const snappedScrollLeft = Math.ceil(targetScrollLeft / periodWidth) * periodWidth;
    scrollPane.scrollLeft = Math.max(0, Math.min(snappedScrollLeft, maxScrollLeft));
  }, [alignmentKey]);

  return scrollPaneRef;
}

function scrollTargetPeriods(scrollPaneRef, direction) {
  const scrollPane = scrollPaneRef.current;
  if (!scrollPane) return;

  const scrollDistance = Math.max(172, Math.round(scrollPane.clientWidth * 0.72));
  scrollPane.scrollBy({
    left: direction === 'left' ? -scrollDistance : scrollDistance,
    behavior: 'smooth',
  });
}

function TargetRowScrollButton({ direction, scrollPaneRef }) {
  const isLeft = direction === 'left';
  const label = isLeft ? '向左移动目标月份表格' : '向右移动目标月份表格';

  function handleClick(event) {
    event.stopPropagation();
    scrollTargetPeriods(scrollPaneRef, direction);
  }

  return (
    <button
      className={`mnt-row-scroll-btn mnt-row-scroll-btn--${direction}`}
      type="button"
      aria-label={label}
      title={label}
      onClick={handleClick}
    >
      <span aria-hidden="true">{isLeft ? '‹' : '›'}</span>
    </button>
  );
}

function TargetPeriodHeader({ column }) {
  const phaseLabel = column.targetPhase === 'future'
    ? '预期'
    : column.targetPhase === 'current'
      ? '当前'
      : '';
  return (
    <th
      className={`mnt-target-period-head mnt-target-period-head--${column.targetPhase || 'summary'}`}
      data-target-current-month={column.targetCurrentMonth ? 'true' : undefined}
      data-target-phase={column.targetPhase || undefined}
    >
      <span>{column.label}</span>
      {phaseLabel && <small>{phaseLabel}</small>}
    </th>
  );
}

function TargetAmountInput({ label, value, onChange, ariaLabel, disabled = false, title, unit = '万' }) {
  return (
    <label className="mnt-target-edit-row">
      <span className="mnt-target-edit-label">{label}</span>
      <span className="mnt-target-input-wrap">
        <input
          className="mnt-number-input mnt-target-input"
          type="number"
          min="0"
          defaultValue={value}
          onChange={(e) => onChange?.(e.target.value)}
          aria-label={ariaLabel}
          disabled={disabled}
          title={title}
        />
        <span className="mnt-target-input-unit">{unit}</span>
      </span>
    </label>
  );
}

function actualFieldPolicy(policy, field) {
  return policy?.fields?.[field] ?? policy ?? { writable: true, sourceLabel: '手工维护', message: '' };
}

function TargetCountPair({ label, targetValue, actualValue, onTargetChange, onActualChange, targetAriaLabel, actualAriaLabel, unit, actualDisabled, actualTitle }) {
  return (
    <label className="mnt-target-edit-row mnt-target-count-row">
      <span className="mnt-target-edit-label">{label}</span>
      <span className="mnt-target-count-wrap" title={`${label}：目标 / 完成`}>
        <input type="number" min="0" defaultValue={targetValue} onChange={(e) => onTargetChange?.(e.target.value)} aria-label={targetAriaLabel} />
        <span aria-hidden="true">/</span>
        <input type="number" min="0" defaultValue={actualValue} onChange={(e) => onActualChange?.(e.target.value)} aria-label={actualAriaLabel} disabled={actualDisabled} title={actualTitle} />
        <span>{unit}</span>
      </span>
    </label>
  );
}

function TargetPeriodCell({ row, column, onEdit, actualWritePolicy, deptIdsWithChildren }) {
  const period = row.periods[column.key];
  const future = column.targetPhase === 'future';
  const deptId = typeof row.id === 'string' && row.id.startsWith('summary-') ? row.id.slice('summary-'.length) : null;
  // 有下级部门/战区的部门（如"成都福客人工智能"、"线下销售部"）目标/完成改为自动汇总
  // 子部门数据，不再是可手工填写的独立行——避免手填覆盖后按 v_target_monthly_effective
  // 的覆盖语义把子部门的真实数据整体遮掉。
  const editable = row.type === 'department' && column.month && row.id !== 'summary-all'
    && !(deptId && deptIdsWithChildren?.has(deptId));
  const amountPolicy = actualFieldPolicy(actualWritePolicy, 'amount');
  const openingPolicy = actualFieldPolicy(actualWritePolicy, 'openings');
  const orderPolicy = actualFieldPolicy(actualWritePolicy, 'orders');

  return (
    <td
      className={`mnt-period-cell ${editable ? 'mnt-period-cell--editable' : 'mnt-period-cell--readonly'}${future ? ' mnt-period-cell--future' : ''}`}
      data-target-editable={editable ? 'true' : 'false'}
      data-target-phase={column.targetPhase || undefined}
      title={future
        ? (editable ? '未来月份只维护目标预期；实际数据在业务发生后由事实数据形成' : '未来目标汇总，不可直接填写')
        : (editable ? '可填写目标和实际完成' : '汇总数据，不可直接填写')}
    >
      <div className="mnt-target-cell-main">
        {editable ? (
          future ? (
            <div key="future-targets" className="mnt-target-edit-stack mnt-target-edit-stack--future">
              <TargetAmountInput label="回款" value={period.target} onChange={(value) => onEdit?.(row.id, column.key, 'target', value)} ariaLabel={`${row.name}${column.label}回款预期`} />
              <TargetAmountInput label="开户" value={period.targetOpenings} onChange={(value) => onEdit?.(row.id, column.key, 'targetOpenings', value)} ariaLabel={`${row.name}${column.label}开户预期`} unit="户" />
              <TargetAmountInput label="订单" value={period.targetOrders} onChange={(value) => onEdit?.(row.id, column.key, 'targetOrders', value)} ariaLabel={`${row.name}${column.label}订单预期`} unit="单" />
            </div>
          ) : (
            <div key="occurred-targets" className="mnt-target-edit-stack">
              <TargetAmountInput
                label="目标"
                value={period.target}
                onChange={(value) => onEdit?.(row.id, column.key, 'target', value)}
                ariaLabel={`${row.name}${column.label}目标`}
              />
              <TargetAmountInput
                label="完成"
                value={period.actual}
                onChange={(value) => onEdit?.(row.id, column.key, 'actual', value)}
                ariaLabel={`${row.name}${column.label}完成`}
                disabled={amountPolicy.writable === false}
                title={amountPolicy.writable === false ? amountPolicy.message : undefined}
              />
              <TargetCountPair
                label="开户"
                targetValue={period.targetOpenings}
                actualValue={period.actualOpenings}
                onTargetChange={(value) => onEdit?.(row.id, column.key, 'targetOpenings', value)}
                onActualChange={(value) => onEdit?.(row.id, column.key, 'actualOpenings', value)}
                targetAriaLabel={`${row.name}${column.label}开户目标`}
                actualAriaLabel={`${row.name}${column.label}实际开户`}
                unit="户"
                actualDisabled={openingPolicy.writable === false}
                actualTitle={openingPolicy.writable === false ? openingPolicy.message : undefined}
              />
              <TargetCountPair
                label="订单"
                targetValue={period.targetOrders}
                actualValue={period.actualOrders}
                onTargetChange={(value) => onEdit?.(row.id, column.key, 'targetOrders', value)}
                onActualChange={(value) => onEdit?.(row.id, column.key, 'actualOrders', value)}
                targetAriaLabel={`${row.name}${column.label}订单目标`}
                actualAriaLabel={`${row.name}${column.label}实际订单`}
                unit="单"
                actualDisabled={orderPolicy.writable === false}
                actualTitle={orderPolicy.writable === false ? orderPolicy.message : undefined}
              />
            </div>
          )
        ) : (
          future ? (
            <div className="mnt-target-readonly-value mnt-target-readonly-value--future">
              <span>回款预期 <strong>{formatWanCompact(period.target)}</strong></span>
              <span>开户预期 <strong>{period.targetOpenings || 0} 户</strong></span>
              <span>订单预期 <strong>{period.targetOrders || 0} 单</strong></span>
            </div>
          ) : (
            <div className="mnt-target-readonly-value">
              <span>目标 <strong>{formatWanCompact(period.target)}</strong></span>
              <span>完成 <strong>{formatWanCompact(period.actual)}</strong></span>
              <span>开户 <strong>{period.actualOpenings || 0}/{period.targetOpenings || 0} 户</strong></span>
              <span>订单 <strong>{period.actualOrders || 0}/{period.targetOrders || 0} 单</strong></span>
            </div>
          )
        )}
      </div>
      <div className="mnt-target-progress-slot">
        {future ? <span className="mnt-future-cell-note">未来预期</span> : <ProgressLine period={period} />}
      </div>
    </td>
  );
}

const TargetMaintenancePage = forwardRef(function TargetMaintenancePage({ markDirty, status, rows, orgTree, year, actualWritePolicy, reportingDate }, ref) {
  const [selectedOrg, setSelectedOrg] = useState('all');
  const [selectedTargetRow, setSelectedTargetRow] = useState(null);
  const effectiveReportingDate = reportingDate || chinaReportingDateKey();
  const targetScrollPaneRef = useTargetCurrentMonthAlignment(`${year}:${effectiveReportingDate}`);
  const draftRef = useRef({});
  const targetPeriodColumns = useMemo(() => buildTargetPlanningColumns(
    MAINTENANCE_PERIOD_COLUMNS,
    { selectedYear: year, reportingDate: effectiveReportingDate },
  ), [effectiveReportingDate, year]);
  const futurePlanningWindow = useMemo(
    () => describeFuturePlanningWindow(targetPeriodColumns, year),
    [targetPeriodColumns, year],
  );
  const rowList = useMemo(() => rows ?? EMPTY_ARRAY, [rows]);
  const deptIdsWithChildren = useMemo(() => collectDeptIdsWithChildren(orgTree, new Set()), [orgTree]);
  const selectedOrgIds = useMemo(
    () => getNestedDescendantIds(orgTree, selectedOrg),
    [orgTree, selectedOrg]
  );
  const visibleTargetRows = useMemo(() => {
    // 目标维护改为部门级：只保留部门行，不再显示人员明细行
    const deptRows = rowList.filter((row) => row.type === 'department');
    if (!orgTree || selectedOrg === orgTree.id || selectedOrgIds.size === 0) return deptRows;
    return deptRows.filter((row) => targetRowBelongsToOrg(row, selectedOrgIds));
  }, [orgTree, rowList, selectedOrg, selectedOrgIds]);
  const visibleDeptCount = visibleTargetRows.filter((row) => row.type === 'department' && row.id !== 'summary-all').length;
  const selectedTargetRowIndex = visibleTargetRows.findIndex((row) => `target:${row.id}` === selectedTargetRow);
  const actualSourceSummary = actualWritePolicy?.fields
    ? `实际来源：回款 ${actualWritePolicy.fields.amount.sourceLabel} · 开户 ${actualWritePolicy.fields.openings.sourceLabel} · 订单 ${actualWritePolicy.fields.orders.sourceLabel}`
    : actualWritePolicy?.writable === false
      ? `实际完成来源：${actualWritePolicy.sourceLabel}（只读）`
      : '实际完成可手工维护';

  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: buildTargetSaveRows(rowList, draftRef.current, year), laborRows: [], deletions: [] }),
  }), [rowList, year]);

  function handleEdit(rowId, monthKey, field, value) {
    draftRef.current[`${rowId}|${monthKey}|${field}`] = Number(value) || 0;
    markDirty();
  }

  return (
    <section className="mnt-layout mnt-layout--target">
      <Panel title="组织架构" meta={`${visibleDeptCount} 个部门`} className="mnt-side-panel">
        <MaintenanceSideNav nodes={orgTree ? [orgTree] : []} activeId={selectedOrg} onSelect={setSelectedOrg} />
      </Panel>
      <Panel
        title="年度目标与未来预期"
        meta={<><span>{actualSourceSummary}</span> <SaveBadge status={status} /></>}
        className="mnt-main-panel"
      >
        <div className="mnt-planning-context" role="note">
          <div className="mnt-planning-context__period">
            <span>业务管理员规划范围</span>
            <strong>{futurePlanningWindow}</strong>
          </div>
          <p><strong>未来目标不会由存量业务数据导入自动生成。</strong>请在这里维护回款、开户和订单预期；未来月份只维护目标预期；实际数据在业务发生后由事实数据形成。</p>
        </div>
        <MatrixShell className="mnt-matrix-wrap--target">
          <div className="mnt-target-matrix">
            <div className="mnt-target-name-pane">
              <table className="mnt-matrix mnt-matrix--target-name">
                <thead>
                  <tr>
                    <th>部门</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTargetRows.map((row) => (
                    <tr key={row.id} {...getSelectableRowProps(`target:${row.id}`, selectedTargetRow, setSelectedTargetRow, row.type === 'department' ? 'mnt-row--summary' : '')}>
                      <td className="mnt-name-cell">
                        <strong>{row.name}</strong>
                        <span>{row.role}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedTargetRowIndex >= 0 && (
              <div className="mnt-row-scroll-controls" style={{ '--mnt-selected-row-index': selectedTargetRowIndex }}>
                <TargetRowScrollButton direction="left" scrollPaneRef={targetScrollPaneRef} />
                <TargetRowScrollButton direction="right" scrollPaneRef={targetScrollPaneRef} />
              </div>
            )}
            <div className="mnt-target-scroll-pane" ref={targetScrollPaneRef}>
              <table className="mnt-matrix mnt-matrix--target">
                <thead>
                  <tr>
                    {targetPeriodColumns.map((column) => <TargetPeriodHeader key={column.key} column={column} />)}
                  </tr>
                </thead>
                <tbody>
                  {visibleTargetRows.map((row) => (
                    <tr key={row.id} {...getSelectableRowProps(`target:${row.id}`, selectedTargetRow, setSelectedTargetRow, row.type === 'department' ? 'mnt-row--summary' : '')}>
                      {targetPeriodColumns.map((column) => (
                        <TargetPeriodCell key={column.key} row={row} column={column} onEdit={handleEdit} actualWritePolicy={actualWritePolicy} deptIdsWithChildren={deptIdsWithChildren} />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </MatrixShell>
      </Panel>
    </section>
  );
});

const CostMaintenancePage = forwardRef(function CostMaintenancePage({ markDirty, status, costChannels, costRows, laborRows, year }, ref) {
  const [channels, setChannels] = useState(costChannels ?? EMPTY_ARRAY);
  const [allRows, setAllRows] = useState(costRows ?? EMPTY_ARRAY);
  const [departmentLaborRows, setDepartmentLaborRows] = useState(laborRows ?? EMPTY_ARRAY);
  const [selectedChannel, setSelectedChannel] = useState('all');
  const [selectedCostRow, setSelectedCostRow] = useState(null);
  const [pendingDeleteId, setPendingDeleteId] = useState('');
  const draftRef = useRef({});
  const deletedChannelIdsRef = useRef([]);
  useEffect(() => {
    setChannels(costChannels ?? EMPTY_ARRAY);
    setAllRows(costRows ?? EMPTY_ARRAY);
    setDepartmentLaborRows(laborRows ?? EMPTY_ARRAY);
    setPendingDeleteId('');
    draftRef.current = {};
    deletedChannelIdsRef.current = [];
  }, [costChannels, costRows, laborRows]);
  const costNavNodes = useMemo(() => buildMaintenanceNavTree(
    channels.map((channel) => ({
      ...channel,
      parentId: channel.id === 'all' ? '' : channel.parentId || 'all',
      meta: channel.kind,
    })),
    { rootId: 'all', countText: '项' }
  ), [channels]);
  const selectedIds = useMemo(() => {
    if (selectedChannel === 'all') return new Set(allRows.map((row) => row.id));
    return new Set([
      selectedChannel,
      ...channels.filter((item) => item.parentId === selectedChannel).map((item) => item.id),
    ]);
  }, [selectedChannel, channels, allRows]);
  const visibleRows = allRows.filter((row) => selectedIds.has(row.id) || selectedChannel === 'all');
  const selectedNewChannel = channels.find((channel) => (
    String(channel.id) === String(selectedChannel) && String(channel.id).startsWith('new-channel-')
  ));
  const displayedDepartmentLaborRows = useMemo(() => departmentLaborRows.map((row) => {
    if (row.costType !== 'sales') return row;
    const monthCosts = Object.fromEntries(COST_MONTH_KEYS.map((monthKey) => [
      monthKey,
      allRows
        .filter((costRow) => costRow.type === 'channel')
        .reduce((sum, costRow) => sum + (Number(costRow.periods?.[monthKey]?.labor) || 0), 0),
    ]));
    return { ...row, periods: buildDepartmentLaborPeriods(monthCosts) };
  }), [allRows, departmentLaborRows]);

  useImperativeHandle(ref, () => ({
    collect: () => {
      const r = buildCostSaveRows({ rows: allRows, laborRows: departmentLaborRows }, draftRef.current, year);
      return { rows: r.rows, laborRows: r.laborRows, groups: buildChannelGroupSaveRows(channels), deletions: deletedChannelIdsRef.current };
    },
    addCostChannel,
  }));

  function handleCostFieldEdit(rowId, monthKey, field, value) {
    const key = `${rowId}|${monthKey}|${field}`;
    const amount = Number(value) || 0;
    draftRef.current[key] = amount;
    if (field === 'labor') {
      setAllRows((current) => current.map((row) => {
        if (String(row.id) !== String(rowId)) return row;
        const period = row.periods?.[monthKey] || {};
        return {
          ...row,
          periods: {
            ...row.periods,
            [monthKey]: {
              ...period,
              labor: amount,
              laborConfigured: true,
              totalCost: (Number(period.operations) || 0) + amount,
            },
          },
        };
      }));
    }
    markDirty();
  }

  function handleDepartmentLaborEdit(rowId, monthKey, value) {
    const amount = Number(value) || 0;
    draftRef.current[`${rowId}|${monthKey}|cost`] = amount;
    setDepartmentLaborRows((current) => current.map((row) => {
      if (String(row.id) !== String(rowId) || row.editable === false) return row;
      const monthCosts = Object.fromEntries(COST_MONTH_KEYS.map((key) => [
        key,
        key === monthKey ? amount : Number(row.periods?.[key]?.cost) || 0,
      ]));
      return { ...row, periods: buildDepartmentLaborPeriods(monthCosts) };
    }));
    markDirty();
  }

  function buildEmptyCostPeriods() {
    return MAINTENANCE_PERIOD_COLUMNS.reduce((periods, column) => ({
      ...periods,
      [column.key]: { operations: 0, labor: 0, laborConfigured: false, totalCost: 0, actual: 0, deals: 0, refund: 0, roi: 0 },
    }), {});
  }

  function addCostChannel() {
    const index = channels.filter((channel) => channel.id !== 'all').length + 1;
    const id = `new-channel-${index}`;
    const name = `新增渠道 ${index}`;
    const parentId = selectedChannel === 'all' ? '' : selectedChannel;
    setChannels((current) => [
      ...current,
      { id, name, kind: '明细', parentId, enabled: true },
    ]);
    setAllRows((current) => [
      ...current,
      { id, type: 'channel', name, parentId: 'summary-all', periods: buildEmptyCostPeriods() },
    ]);
    setSelectedChannel(id);
    markDirty();
  }

  function updateCostChannel(channelId, patch) {
    setChannels((current) => current.map((channel) => (
      String(channel.id) === String(channelId) ? { ...channel, ...patch } : channel
    )));
    if ('name' in patch) {
      setAllRows((current) => current.map((row) => (
        String(row.id) === String(channelId) ? { ...row, name: patch.name } : row
      )));
    }
    markDirty();
  }

  function deleteCostChannel(channelId) {
    if (channelId === 'all') return;
    const deleteIds = getDescendantIds(channels, channelId);
    setChannels((current) => current.filter((channel) => !deleteIds.has(channel.id)));
    setAllRows((current) => current.filter((row) => !deleteIds.has(row.id)));
    Object.keys(draftRef.current).forEach((key) => {
      const rowId = key.split('|')[0];
      if (deleteIds.has(rowId)) delete draftRef.current[key];
    });
    deletedChannelIdsRef.current = Array.from(new Set([
      ...deletedChannelIdsRef.current,
      ...Array.from(deleteIds).filter((id) => !String(id).startsWith('new-channel-') && id !== 'all'),
    ]));
    if (deleteIds.has(selectedChannel)) setSelectedChannel('all');
    markDirty();
  }

  function renderCostChannelAction(node) {
    if (node.id === 'all') return null;
    return (
      <ConfirmDeleteAction
        id={`cost:${node.id}`}
        pendingId={pendingDeleteId}
        setPendingId={setPendingDeleteId}
        onConfirm={() => {
          deleteCostChannel(node.id);
          setPendingDeleteId('');
        }}
        title={`删除${node.name}`}
      />
    );
  }

  return (
    <section className="mnt-layout mnt-layout--cost">
      <Panel title="渠道树" meta={`${channels.length - 1} 个渠道`} className="mnt-side-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addCostChannel}>新增渠道</button>
        {selectedNewChannel && (
          <label className="mnt-channel-group-editor">
            <span>新增渠道名称</span>
            <input
              className="mnt-control"
              value={selectedNewChannel.name}
              onChange={(e) => updateCostChannel(selectedNewChannel.id, { name: e.target.value })}
              aria-label="新增渠道名称"
            />
          </label>
        )}
        <MaintenanceSideNav nodes={costNavNodes} activeId={selectedChannel} onSelect={setSelectedChannel} renderAction={renderCostChannelAction} />
      </Panel>
      <div className="mnt-cost-stack">
        <Panel title="渠道成本维护" meta={<SaveBadge status={status} />} className="mnt-main-panel">
          <MatrixShell>
            <table className="mnt-matrix mnt-matrix--cost">
              <thead>
                <tr>
                  <th>渠道</th>
                  {MAINTENANCE_PERIOD_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} {...getSelectableRowProps(`cost:${row.id}`, selectedCostRow, setSelectedCostRow, row.type === 'group' ? 'mnt-row--summary' : '')}>
                    <td className="mnt-name-cell">
                      <strong>{row.name}</strong>
                      <span>{row.type === 'group' ? '渠道合计' : '明细渠道'}</span>
                    </td>
                    {MAINTENANCE_PERIOD_COLUMNS.map((column) => {
                      const period = row.periods[column.key];
                      const editable = row.type === 'channel' && column.month;
                      return (
                        <td key={column.key} className="mnt-period-cell mnt-period-cell--cost">
                          {editable ? (
                            <label className="mnt-inline-field">
                              <span>运营</span>
                              <div className="mnt-cost-unit-input-wrap">
                                <input
                                  className="mnt-number-input mnt-cost-unit-input"
                                  type="number"
                                  min="0"
                                  defaultValue={period.operations}
                                  onChange={(e) => handleCostFieldEdit(row.id, column.key, 'operations', e.target.value)}
                                  aria-label={`${row.name}${column.label}运营成本`}
                                />
                                <span className="mnt-cost-unit-input-unit">万</span>
                              </div>
                            </label>
                          ) : (
                            <div className="mnt-mini-line">运营 {formatWan(period.operations)}</div>
                          )}
                          {editable ? (
                            <label className="mnt-inline-field">
                              <span>人力</span>
                              <div className="mnt-cost-unit-input-wrap">
                                <input
                                  className="mnt-number-input mnt-cost-unit-input"
                                  type="number"
                                  min="0"
                                  defaultValue={period.labor}
                                  onChange={(e) => handleCostFieldEdit(row.id, column.key, 'labor', e.target.value)}
                                  aria-label={`${row.name}${column.label}人力成本`}
                                />
                                <span className="mnt-cost-unit-input-unit">万</span>
                              </div>
                            </label>
                          ) : (
                            <>
                              <div className="mnt-mini-line">人力 {formatWan(period.labor)}</div>
                              <div className="mnt-mini-line mnt-mini-line--strong">合计 {formatWan(period.totalCost)}</div>
                            </>
                          )}
                          <div className="mnt-mini-line">成交 {period.deals} 单</div>
                          {editable ? (
                            <label className="mnt-inline-field">
                              <span>退款</span>
                              <div className="mnt-cost-unit-input-wrap">
                                <input
                                  className="mnt-number-input mnt-cost-unit-input"
                                  type="number"
                                  min="0"
                                  defaultValue={period.refund || 0}
                                  onChange={(e) => handleCostFieldEdit(row.id, column.key, 'refund', e.target.value)}
                                  aria-label={`${row.name}${column.label}退款`}
                                />
                                <span className="mnt-cost-unit-input-unit">万</span>
                              </div>
                            </label>
                          ) : (
                            <div className="mnt-mini-line">退款 {formatWan(period.refund)}</div>
                          )}
                          <div className="mnt-mini-line mnt-mini-line--strong">ROI {formatRoi(period.roi)}</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </MatrixShell>
        </Panel>
        <Panel title="部门人力成本" meta="销售部人力成本自动汇总 / 市场部人力成本独立填写" className="mnt-main-panel">
          <MatrixShell>
            <table className="mnt-matrix mnt-matrix--cost">
              <thead>
                <tr>
                  <th>部门</th>
                  {MAINTENANCE_PERIOD_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {displayedDepartmentLaborRows.map((row) => (
                  <tr key={row.id} {...getSelectableRowProps(`cost:${row.id}`, selectedCostRow, setSelectedCostRow)}>
                    <td className="mnt-name-cell">
                      <strong>{row.name}</strong>
                      <span>{row.source}</span>
                    </td>
                    {MAINTENANCE_PERIOD_COLUMNS.map((column) => {
                      const period = row.periods?.[column.key] || { cost: 0 };
                      const editable = row.editable !== false && column.month;
                      return (
                        <td key={column.key} className="mnt-period-cell mnt-period-cell--cost">
                          {editable ? (
                            <label className="mnt-inline-field">
                              <span>人力</span>
                              <div className="mnt-cost-unit-input-wrap">
                                <input
                                  className="mnt-number-input mnt-cost-unit-input"
                                  type="number"
                                  min="0"
                                  defaultValue={period.cost}
                                  onChange={(e) => handleDepartmentLaborEdit(row.id, column.key, e.target.value)}
                                  aria-label={`${row.name}${column.label}人力成本`}
                                />
                                <span className="mnt-cost-unit-input-unit">万</span>
                              </div>
                            </label>
                          ) : (
                            <div className="mnt-mini-line mnt-mini-line--strong">人力 {formatWan(period.cost)}</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </MatrixShell>
        </Panel>
      </div>
    </section>
  );
});

const OrgMaintenancePage = forwardRef(function OrgMaintenancePage({ markDirty, status, departments: propDepartments, users: propUsers }, ref) {
  const [departments, setDepartments] = useState(propDepartments ?? []);
  const [users, setUsers] = useState(propUsers ?? []);
  const [selectedDepartment, setSelectedDepartment] = useState(
    () => propDepartments?.find((d) => !d.parentId)?.id ?? 'headquarters'
  );
  const [selectedOrgRow, setSelectedOrgRow] = useState(null);
  const draftRef = useRef({});
  // 父组件按 dataVersion 用 key 重挂载，props 变化时同步本地状态
  useEffect(() => {
    setDepartments(propDepartments ?? []);
    setUsers(propUsers ?? []);
  }, [propDepartments, propUsers]);
  const departmentNavItems = useMemo(() => departments.map((dept) => ({
    ...dept,
    count: users.filter((user) => user.deptId === dept.id && user.enabled).length,
    countText: '人',
  })), [departments, users]);
  const rootDepartmentId = useMemo(
    () => departments.find((dept) => !dept.parentId)?.id ?? departments[0]?.id ?? 'headquarters',
    [departments],
  );
  const departmentNavNodes = useMemo(
    () => buildMaintenanceNavTree(departmentNavItems, { rootId: rootDepartmentId, countText: '人' }),
    [departmentNavItems, rootDepartmentId]
  );
  const selectedDepartmentIds = useMemo(
    () => getDescendantIds(departments, selectedDepartment),
    [departments, selectedDepartment]
  );
  const visibleUsers = selectedDepartment === 'headquarters'
    ? users
    : users.filter((user) => selectedDepartmentIds.has(user.deptId));
  const departmentChoices = useMemo(() => makeSelectOptions(departments), [departments]);

  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: buildOrgSaveRows(users, draftRef.current), departments: buildDepartmentSaveRows(departments), laborRows: [], deletions: [] }),
    addDepartment,
  }));

  function editField(userId, field, value) {
    draftRef.current[`${userId}|${field}`] = value;
    setUsers((currentUsers) => currentUsers.map((user) => (
      String(user.id) === String(userId) ? { ...user, [field]: value } : user
    )));
    markDirty();
  }

  function addDepartment() {
    const nextIndex = departments.length + 1;
    setDepartments([
      ...departments,
      { id: `new-dept-${nextIndex}`, name: `新增组织 ${nextIndex}`, parentId: rootDepartmentId, enabled: true },
    ]);
    markDirty();
  }

  return (
    <section className="mnt-layout mnt-layout--org">
      <Panel title="BI组织架构" meta={`${departments.length} 个组织`} className="mnt-side-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addDepartment}>新增组织</button>
        <MaintenanceSideNav nodes={departmentNavNodes} activeId={selectedDepartment} onSelect={setSelectedDepartment} />
      </Panel>
      <Panel title="BI人员范围" meta={<><span>{users.filter((user) => user.isSales && user.enabled).length} 名销售</span> <SaveBadge status={status} /></>} className="mnt-main-panel">
        <MatrixShell>
          <table className="mnt-user-table">
            <thead>
              <tr>
                <th>人员</th>
                <th>BI组织</th>
                <th>销售</th>
                <th>启用</th>
                <th>卫瓴ID</th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.map((user) => (
                <tr key={user.id} {...getSelectableRowProps(`org:${user.id}`, selectedOrgRow, setSelectedOrgRow, user.enabled && user.isSales ? '' : 'mnt-row--muted')}>
                  <td className="mnt-name-cell">
                    <strong>{user.name}</strong>
                    <span>{user.sourceName}</span>
                  </td>
                  <td>
                    <GlassSelect className="mnt-control" value={String(user.deptId ?? '')} onChange={(value) => editField(user.id, 'deptId', value)} aria-label={`${user.name}所属组织`} options={departmentChoices} />
                  </td>
                  <td>
                    <label className="mnt-check">
                      <input type="checkbox" defaultChecked={user.isSales} onChange={(e) => editField(user.id, 'isSales', e.target.checked)} />
                      销售
                    </label>
                  </td>
                  <td>
                    <label className="mnt-check">
                      <input type="checkbox" defaultChecked={user.enabled} onChange={(e) => editField(user.id, 'enabled', e.target.checked)} />
                      启用
                    </label>
                  </td>
                  <td><code>{user.sourceUserId}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
    </section>
  );
});

const ChannelMaintenancePage = forwardRef(function ChannelMaintenancePage({ markDirty, status, groups: propGroups, sources: propSources }, ref) {
  const [groups, setGroups] = useState(propGroups ?? []);
  const [sources, setSources] = useState(
    (propSources ?? []).map((s) => ({ ...s, _uid: s.code, _isNew: false })),
  );
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedSourceRow, setSelectedSourceRow] = useState(null);
  const [pendingDeleteId, setPendingDeleteId] = useState('');
  const deletedCodesRef = useRef([]);
  const deletedGroupIdsRef = useRef([]);
  const newCounterRef = useRef(0);
  useEffect(() => {
    setGroups(propGroups ?? []);
    setSources((propSources ?? []).map((s) => ({ ...s, _uid: s.code, _isNew: false })));
    setPendingDeleteId('');
    deletedCodesRef.current = [];
    deletedGroupIdsRef.current = [];
  }, [propGroups, propSources]);
  const sourceCountByGroup = useMemo(() => {
    const counts = new Map();
    sources.forEach((source) => {
      counts.set(source.groupId, (counts.get(source.groupId) ?? 0) + 1);
    });
    return counts;
  }, [sources]);
  const channelGroupNavItems = useMemo(() => [
    { id: 'all', name: '全部渠道大类', parentId: '', count: sources.length, countText: '来源', enabled: true },
    ...groups.map((group) => ({
      ...group,
      parentId: group.parentId || 'all',
      count: sourceCountByGroup.get(group.id) ?? 0,
      countText: '来源',
    })),
  ], [groups, sourceCountByGroup, sources.length]);
  const channelGroupNavNodes = useMemo(
    () => buildMaintenanceNavTree(channelGroupNavItems, { rootId: 'all', countText: '来源' }),
    [channelGroupNavItems]
  );
  const selectedGroupIds = useMemo(
    () => getDescendantIds(channelGroupNavItems, selectedGroup),
    [channelGroupNavItems, selectedGroup]
  );
  const visibleSources = selectedGroup === 'all'
    ? sources
    : sources.filter((source) => selectedGroupIds.has(source.groupId));
  const channelGroupChoices = useMemo(() => makeSelectOptions(groups, '选择渠道大类'), [groups]);
  const selectedNewGroup = groups.find((group) => (
    String(group.id) === String(selectedGroup) && String(group.id).startsWith('new-channel-')
  ));

  useImperativeHandle(ref, () => ({
    collect: () => {
      const r = buildChannelSaveRows(sources, deletedCodesRef.current);
      return { rows: r.rows, groups: buildChannelGroupSaveRows(groups), laborRows: [], deletions: r.deletions, groupDeletions: deletedGroupIdsRef.current };
    },
    addChannelGroup: () => addGroup(selectedGroup === 'all' ? '' : selectedGroup),
    addSource,
  }));

  function updateGroup(groupId, patch) {
    setGroups((currentGroups) => currentGroups.map((group) => (
      String(group.id) === String(groupId) ? { ...group, ...patch } : group
    )));
    markDirty();
  }

  function updateSource(uid, patch) {
    setSources((currentSources) => currentSources.map((s) => (s._uid === uid ? { ...s, ...patch } : s)));
    markDirty();
  }

  function addGroup(parentId = '') {
    const nextIndex = groups.length + 1;
    const id = `new-channel-${nextIndex}`;
    setGroups([
      ...groups,
      { id, name: `新增大类 ${nextIndex}`, parentId, enabled: true },
    ]);
    setSelectedGroup(id);
    markDirty();
  }

  function addSource() {
    newCounterRef.current += 1;
    const uid = `new-${newCounterRef.current}`;
    const groupId = selectedGroup === 'all' ? (groups[0]?.id || '') : selectedGroup;
    setSources([
      ...sources,
      { _uid: uid, _isNew: true, code: String(9000 + newCounterRef.current), name: `新增来源 ${newCounterRef.current}`, groupId, enabled: true, excluded: false },
    ]);
    markDirty();
  }

  function deleteSource(source) {
    setSources(sources.filter((s) => s._uid !== source._uid));
    // 仅已落库的来源需要从数据库删除；新增未保存的来源只移除本地行
    if (!source._isNew && source.code) {
      deletedCodesRef.current.push(source.code);
    }
    markDirty();
  }

  function deleteGroup(groupId) {
    if (groupId === 'all') return;
    const deleteIds = getDescendantIds(groups, groupId);
    setGroups(groups.filter((group) => !deleteIds.has(group.id)));
    setSources(sources.filter((source) => {
      if (!deleteIds.has(source.groupId)) return true;
      if (!source._isNew && source.code) deletedCodesRef.current.push(source.code);
      return false;
    }));
    deletedGroupIdsRef.current = Array.from(new Set([
      ...deletedGroupIdsRef.current,
      ...Array.from(deleteIds).filter((id) => !String(id).startsWith('new-channel-')),
    ]));
    if (deleteIds.has(selectedGroup)) setSelectedGroup('all');
    markDirty();
  }

  function renderChannelGroupAction(node) {
    if (node.id === 'all') return null;
    return (
      <ConfirmDeleteAction
        id={`channel:${node.id}`}
        pendingId={pendingDeleteId}
        setPendingId={setPendingDeleteId}
        onConfirm={() => {
          deleteGroup(node.id);
          setPendingDeleteId('');
        }}
        title={`删除${node.name}`}
      />
    );
  }

  return (
    <section className="mnt-layout mnt-layout--channel">
      <Panel title="渠道大类" meta={`${groups.length} 个大类`} className="mnt-side-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={() => addGroup(selectedGroup === 'all' ? '' : selectedGroup)}>新增大类</button>
        {selectedNewGroup && (
          <label className="mnt-channel-group-editor">
            <span>新增大类名称</span>
            <input
              className="mnt-control"
              value={selectedNewGroup.name}
              onChange={(e) => updateGroup(selectedNewGroup.id, { name: e.target.value })}
              aria-label="新增大类名称"
            />
          </label>
        )}
        <MaintenanceSideNav nodes={channelGroupNavNodes} activeId={selectedGroup} onSelect={setSelectedGroup} renderAction={renderChannelGroupAction} />
      </Panel>
      <Panel title="卫瓴线索来源" meta={<SaveBadge status={status} />} className="mnt-main-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addSource}>新增来源</button>
        <MatrixShell>
          <table className="mnt-user-table mnt-source-table">
            <thead>
              <tr>
                <th>来源编码</th>
                <th>来源名称</th>
                <th>归属渠道大类</th>
                <th>启用</th>
                <th>排除</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleSources.map((source) => (
                <tr key={source._uid} {...getSelectableRowProps(`source:${source.code}`, selectedSourceRow, setSelectedSourceRow, source.excluded ? 'mnt-row--muted' : '')}>
                  <td>
                    {source._isNew ? (
                      <input className="mnt-control" value={source.code} onChange={(e) => updateSource(source._uid, { code: e.target.value })} aria-label={`${source.name}来源编码`} />
                    ) : (
                      <code>{source.code}</code>
                    )}
                  </td>
                  <td><input className="mnt-control" value={source.name} onChange={(e) => updateSource(source._uid, { name: e.target.value })} aria-label={`${source.name}来源名称`} /></td>
                  <td>
                    <GlassSelect className="mnt-control" value={String(source.groupId ?? '')} onChange={(value) => updateSource(source._uid, { groupId: value })} aria-label={`${source.name}归属渠道`} options={channelGroupChoices} />
                  </td>
                  <td>
                    <label className="mnt-check">
                      <input type="checkbox" checked={!!source.enabled} onChange={(e) => updateSource(source._uid, { enabled: e.target.checked, excluded: !e.target.checked })} />
                      启用
                    </label>
                  </td>
                  <td>
                    <label className="mnt-check">
                      <input type="checkbox" checked={!!source.excluded} onChange={(e) => updateSource(source._uid, { excluded: e.target.checked, enabled: !e.target.checked })} />
                      排除
                    </label>
                  </td>
                  <td>
                    <ConfirmDeleteAction
                      id={`source:${source._uid}`}
                      pendingId={pendingDeleteId}
                      setPendingId={setPendingDeleteId}
                      onConfirm={() => {
                        deleteSource(source);
                        setPendingDeleteId('');
                      }}
                      title={`删除${source.name}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
    </section>
  );
});

const PAGE_RENDERERS = {
  'update-monitor-maintenance': UpdateMonitorMaintenancePage,
  'target-maintenance': TargetMaintenancePage,
  'cost-maintenance': CostMaintenancePage,
  'org-maintenance': OrgMaintenancePage,
  'channel-maintenance': ChannelMaintenancePage,
  'presale-trial-maintenance': PresaleTrialMaintenancePage,
};

export default function MaintenancePage({ activePage = 'target-maintenance', onDataChanged }) {
  const [statusByPage, setStatusByPage] = useState({});
  const [importOpen, setImportOpen] = useState(false);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [year, setYear] = useState(DEFAULT_MAINTENANCE_YEAR);
  const [data, setData] = useState(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [lastLoadedAt, setLastLoadedAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pageRef = useRef(null);
  const observedPlanningDateRef = useRef(chinaReportingDateKey());
  const Page = PAGE_RENDERERS[activePage] ?? TargetMaintenancePage;
  const isReadonlyPage = READONLY_MAINTENANCE_PAGES.has(activePage);
  const status = statusByPage[activePage] ?? '未修改';
  const dirty = status === '有未保存修改';
  const importConfig = getImportConfig(activePage);
  const importConfigs = useMemo(() => {
    if (activePage === 'target-maintenance') {
      return [
        getImportConfig('target-maintenance'),
        getImportConfig('target-actual-import'),
      ].filter(Boolean);
    }
    if (activePage === 'presale-trial-maintenance') {
      return [
        getImportConfig('presale-trial-maintenance'),
        getImportConfig('presale-trial-behavior-import'),
        getImportConfig('presale-trial-assignment-import'),
      ].filter(Boolean);
    }
    return importConfig ? [importConfig] : [];
  }, [activePage, importConfig]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchMaintenanceData(activePage, year)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLastLoadedAt(new Date().toISOString());
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setData(null);
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [activePage, year, dataVersion]);

  useEffect(() => {
    if (activePage !== 'update-monitor-maintenance') return undefined;
    const intervalId = window.setInterval(() => {
      setDataVersion((v) => v + 1);
    }, UPDATE_MONITOR_REFRESH_MS);
    return () => window.clearInterval(intervalId);
  }, [activePage]);

  useEffect(() => {
    if (activePage !== 'target-maintenance') return undefined;
    function refreshWhenReportingDateChanges() {
      const nextReportingDate = chinaReportingDateKey();
      if (nextReportingDate === observedPlanningDateRef.current) return;
      observedPlanningDateRef.current = nextReportingDate;
      setDataVersion((value) => value + 1);
    }
    refreshWhenReportingDateChanges();
    window.addEventListener('focus', refreshWhenReportingDateChanges);
    const intervalId = window.setInterval(refreshWhenReportingDateChanges, TARGET_REPORTING_DATE_REFRESH_MS);
    return () => {
      window.removeEventListener('focus', refreshWhenReportingDateChanges);
      window.clearInterval(intervalId);
    };
  }, [activePage]);

  function markDirty() {
    setStatusByPage((current) => ({ ...current, [activePage]: '有未保存修改' }));
  }

  function markSaved() {
    setStatusByPage((current) => ({ ...current, [activePage]: `已保存 ${nowLabel()}` }));
  }

  function handleDownloadTemplate(pageKey) {
    // 工具栏按钮把 onDownloadTemplate 直接当 onClick 用时,React 会把事件对象作为第一个参数传入,
    // 不能再依赖默认参数回退 activePage;此处显式判断,只有字符串 pageKey 才采用,否则用当前页。
    const key = typeof pageKey === 'string' && pageKey ? pageKey : activePage;
    const config = getImportConfig(key);
    if (config) downloadTemplate(config);
    setTemplateDialogOpen(false);
  }

  function handleImported() {
    // 导入写库后重拉数据，让表单显示新行
    setDataVersion((v) => v + 1);
    markSaved();
    onDataChanged?.();
  }

  function handlePageAction(action) {
    const handler = pageRef.current?.[action];
    if (typeof handler === 'function') {
      handler();
      return;
    }
    markDirty();
  }

  async function handleSave() {
    if (saving || !dirty) return;
    const collected = pageRef.current?.collect?.();
    const payload = {
      pageKey: activePage,
      year,
      rows: collected?.rows ?? [],
      laborRows: collected?.laborRows ?? [],
      departments: collected?.departments ?? [],
      groups: collected?.groups ?? [],
      deletions: collected?.deletions ?? [],
      groupDeletions: collected?.groupDeletions ?? [],
    };
    if (!payload.rows.length && !payload.laborRows.length && !payload.departments.length && !payload.groups.length && !payload.deletions.length && !payload.groupDeletions.length) {
      markSaved();
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const resp = await authAwareFetch('/api/maintenance/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await resp.json().catch(() => null);
      if (!resp.ok) {
        setSaveError(result?.error || `保存失败（${resp.status}）`);
        return;
      }
      // 写库后重拉，让表单回显数据库最新值并清空 draft（重挂载）
      setDataVersion((v) => v + 1);
      markSaved();
      onDataChanged?.();
      if (result?.errors?.length) {
        setSaveError(`部分行未写入：${result.errors.map((e) => e.message).join('；')}`);
      }
    } catch (err) {
      setSaveError(`网络异常：${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  const pageProps = (() => {
    const d = data || {};
    switch (activePage) {
      case 'update-monitor-maintenance': return { monitor: d, lastLoadedAt };
      case 'target-maintenance': return { rows: d.rows, orgTree: d.orgTree, actualWritePolicy: d.actualWritePolicy, reportingDate: d.reportingDate };
      case 'cost-maintenance': return { costChannels: d.channels, costRows: d.rows, laborRows: d.laborRows };
      case 'org-maintenance': return { departments: d.departments, users: d.users };
      case 'channel-maintenance': return { groups: d.groups, sources: d.sources };
      case 'presale-trial-maintenance': return { summary: d };
      default: return {};
    }
  })();
  const pageRenderKey = activePage === 'update-monitor-maintenance'
    ? `${activePage}-${year}`
    : `${activePage}-${year}-${dataVersion}-${data?.reportingDate || ''}`;

  return (
    <div className={`mnt-page${saving ? ' mnt-page--saving' : ''}`}>
      <MaintenanceToolbar
        activePage={activePage}
        status={status}
        year={year}
        saving={saving}
        canSave={dirty}
        showWriteActions={!isReadonlyPage}
        onYearChange={setYear}
        onSave={handleSave}
        onImport={() => setImportOpen(true)}
        onDownloadTemplate={handleDownloadTemplate}
        onPageAction={handlePageAction}
        onOpenTemplateDialog={() => setTemplateDialogOpen(true)}
      />
      {templateDialogOpen && ['target-maintenance', 'presale-trial-maintenance'].includes(activePage) && (
        <TemplateDownloadDialog
          configs={importConfigs}
          onClose={() => setTemplateDialogOpen(false)}
          onDownloadTemplate={handleDownloadTemplate}
        />
      )}
      {loading && <div className="mnt-state-line">正在加载真实数据库…</div>}
      {error && <div className="mnt-state-line mnt-state-line--error">加载失败：{error}</div>}
      {saveError && <div className="mnt-state-line mnt-state-line--error">{saveError}</div>}
      {!loading && !error && data && (
        <>
          <Page
            ref={pageRef}
            key={pageRenderKey}
            markDirty={markDirty}
            status={status}
            year={year}
            {...pageProps}
          />
          {saving && <div className="mnt-saving-overlay" aria-live="polite">正在写入数据库…</div>}
        </>
      )}
      {importOpen && importConfigs.length > 0 && (
        <MaintenanceImportDialog
          config={importConfigs[0]}
          configs={importConfigs}
          onClose={() => setImportOpen(false)}
          onImported={handleImported}
        />
      )}
    </div>
  );
}
