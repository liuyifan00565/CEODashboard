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
import { canOpenMaintenancePage, hasPermission, PERMISSIONS } from '../lib/permissions.js';
import { chinaReportingDateKey } from '../lib/reportingDate.js';
import { buildTargetPlanningColumns, describeFuturePlanningWindow } from '../lib/targetPlanningPeriod.js';
import { useCrmSync } from '../hooks/useCrmSync.js';
import {
  distributeAnnualTargetAcrossBlankMonths,
  buildTargetSaveRows,
  buildCostSaveRows,
  buildOrgSaveRows,
  buildDepartmentSaveRows,
  buildDeliverySaveData,
  buildChannelSaveRows,
  buildChannelGroupSaveRows,
} from '../lib/maintenanceSaveBuilders.js';
import MaintenanceImportDialog from './MaintenanceImportDialog.jsx';
import GlassSelect from './GlassSelect.jsx';
import AccessibleDialog from './AccessibleDialog.jsx';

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
  'org-maintenance': '组织与人员',
  'channel-maintenance': '渠道维护',
  'presale-trial-maintenance': '试用数据导入',
  'delivery-maintenance': '正式交付维护',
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

// 成本为 0（未投入）显示 —，避免"0 万"误读为已配置。
function formatWanOrDash(value) {
  return Number(value) ? formatWan(value) : '—';
}

// 费比 = 总成本 ÷ 不含税净回款，显示 33.3%；无成本或无回款时无从计算，显示 —。
function formatCostRatioDisplay(period) {
  return Number(period?.totalCost) && Number(period?.costRatio)
    ? `${Number(period.costRatio).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
    : '—';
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
  const updateMonitor = activePage === 'update-monitor-maintenance';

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
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存成本'}</button>
      </>
    ),
    'org-maintenance': (
      <>
        <button className="mnt-btn" type="button" onClick={onDownloadTemplate} disabled={saving}>下载模板</button>
        <button className="mnt-btn" type="button" onClick={onImport} disabled={saving}>Excel导入</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addDepartment')} disabled={saving}>新增组织</button>
        <button className="mnt-btn" type="button" onClick={() => onPageAction('addStaff')} disabled={saving}>新增人员</button>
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
    'delivery-maintenance': (
      <>
        <GlassSelect className="mnt-control mnt-year-control" value={year} onChange={handleYearChange} aria-label="正式交付维护年份" disabled={saving} options={YEAR_OPTIONS} />
        <button className="mnt-btn mnt-btn--primary" type="button" onClick={onSave} disabled={saving || !canSave}>{saving ? '保存中…' : '保存交付数据'}</button>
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
            : <span className="mnt-save-badge">{updateMonitor ? '按组更新' : '只读'}</span>}
          {showWriteActions
            ? (saving
                ? <span className="mnt-saving-hint">正在写入数据库…</span>
                : (importOnly
                    ? <span className="mnt-save-hint">按客户名称幂等写入</span>
                    : <span className="mnt-save-hint" title="页内编辑保存后写入数据库；新增组织、人员与渠道大类也会在保存后落库">页内可保存</span>))
            : <span className="mnt-save-hint">{updateMonitor ? '同步或前往维护' : '不写入数据库'}</span>}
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

const UpdateMonitorMaintenancePage = forwardRef(function UpdateMonitorMaintenancePage({
  monitor,
  lastLoadedAt,
  user,
  onRefreshMonitor,
  onDataChanged,
  onComputeSyncComplete,
  onNavigatePage,
}, ref) {
  const groups = monitor?.groups ?? EMPTY_ARRAY;
  const summary = monitor?.summary ?? {};
  const canSyncPlatform = hasPermission(user, PERMISSIONS.WRITE_BUSINESS_DATA);
  const canSyncCrmTest = user?.role === 'super_admin';
  const [selectedFilters, setSelectedFilters] = useState([]);
  const [relativeNow, setRelativeNow] = useState(() => Date.now());
  const [platformSyncState, setPlatformSyncState] = useState({ status: 'idle', message: '' });
  const completedCrmSyncRunIdsRef = useRef(new Set());
  const activeCrmSyncRef = useRef(false);
  const crmSync = useCrmSync({
    enabled: canSyncCrmTest,
    completedRunIds: completedCrmSyncRunIdsRef.current,
    onComplete: (completedSync) => {
      if (!activeCrmSyncRef.current) return;
      activeCrmSyncRef.current = false;
      onRefreshMonitor?.();
      const status = completedSync?.status;
      if (status === 'success') {
        setPlatformSyncState({ status: 'success', message: 'CRM 测试数据同步完成；测试数据未写入经营收入。' });
      } else if (status === 'partial') {
        setPlatformSyncState({ status: 'partial', message: 'CRM 测试数据部分同步完成；测试数据未写入经营收入。' });
      } else {
        setPlatformSyncState({ status: 'error', message: completedSync?.errorMessage || 'CRM 测试数据同步失败。' });
      }
    },
  });
  const visibleGroups = useMemo(() => groups.filter((group) => {
    if (!selectedFilters.length) return true;
    return selectedFilters.some((key) => isUpdateMonitorGroupInFilter(group, key));
  }), [groups, selectedFilters]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setRelativeNow(Date.now()), 60000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!crmSync.error) return;
    activeCrmSyncRef.current = false;
    setPlatformSyncState({
      status: 'error',
      message: crmSync.error.message || 'CRM 测试数据同步失败。',
    });
  }, [crmSync.error]);

  useEffect(() => {
    if (crmSync.sync?.status === 'running') activeCrmSyncRef.current = true;
  }, [crmSync.sync?.status]);

  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: [], laborRows: [], departments: [], groups: [], deletions: [] }),
  }), []);

  function toggleStatusFilter(key) {
    setSelectedFilters((current) => (
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    ));
  }

  async function syncPlatformData() {
    if (!canSyncPlatform || platformSyncState.status === 'loading') return;
    setPlatformSyncState({
      status: 'loading',
      message: '正在同步积分、客户账号、日级快照、开户衍生与转化识别，可能需要几分钟…',
    });
    try {
      const response = await authAwareFetch('/api/compute-sync', { method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || `平台同步失败（${response.status}）`);
      await onComputeSyncComplete?.();
      onDataChanged?.();
      onRefreshMonitor?.();
      if (body?.platformAccountError) {
        setPlatformSyncState({
          status: 'partial',
          message: `积分数据已更新，但客户账号与转化识别失败：${body.platformAccountError}`,
        });
        return;
      }
      setPlatformSyncState({
        status: 'success',
        message: '全部正式 API 数据已更新。CRM 测试数据未包含，也未写入经营收入。',
      });
    } catch (error) {
      setPlatformSyncState({ status: 'error', message: error.message || '平台同步失败。' });
    }
  }

  function updateGroup(group) {
    if (group.syncKey === 'platform') {
      void syncPlatformData();
      return;
    }
    if (group.syncKey === 'crm_test') {
      if (canSyncCrmTest && !crmSync.starting && crmSync.sync?.status !== 'running') {
        crmSync.openConfirmation();
      }
      return;
    }
    if (group.updateTarget && canOpenMaintenancePage(user, group.updateTarget)) {
      onNavigatePage?.(group.updateTarget);
    }
  }

  function confirmCrmTestSync() {
    activeCrmSyncRef.current = true;
    void crmSync.confirmStart();
  }

  function groupActionDisabled(group) {
    if (group.syncKey === 'platform') {
      return !canSyncPlatform
        || platformSyncState.status === 'loading'
        || crmSync.starting
        || crmSync.sync?.status === 'running';
    }
    if (group.syncKey === 'crm_test') {
      return !canSyncCrmTest || crmSync.starting || crmSync.sync?.status === 'running';
    }
    return !group.updateTarget || !canOpenMaintenancePage(user, group.updateTarget);
  }

  function groupActionLabel(group) {
    if (group.syncKey === 'platform') return '同步';
    if (group.syncKey === 'crm_test') return '测试';
    if (group.updateTarget === 'target-maintenance') return '目标';
    if (group.updateTarget === 'cost-maintenance') return '成本';
    return '导入';
  }

  return (
    <section className="mnt-update-monitor">
      <Panel
        title="数据组更新状态"
        meta={`检查时间 ${formatMonitorCheckedAt(monitor?.checkedAt)} · 当前日期 ${monitor?.today ?? '—'} · 日级要求 ${monitor?.expectedDailyDate ?? '—'} · 数据拉取 ${formatUpdateMonitorAge(lastLoadedAt || monitor?.checkedAt, relativeNow)}`}
        className="mnt-main-panel"
      >
        <div className="mnt-update-actions">
          <p>“更新全部”只同步正式平台 API 数据。CRM 当前为测试数据，需单独同步，且不会进入经营收入；Excel 仍是收入唯一来源。</p>
          <div>
            <button className="mnt-btn" type="button" onClick={onRefreshMonitor}>刷新状态</button>
            <button
              className="mnt-btn mnt-btn--primary"
              type="button"
              onClick={() => { void syncPlatformData(); }}
              disabled={!canSyncPlatform
                || platformSyncState.status === 'loading'
                || crmSync.starting
                || crmSync.sync?.status === 'running'}
            >
              {platformSyncState.status === 'loading' ? '更新中…' : '更新全部正式 API 数据'}
            </button>
          </div>
        </div>
        {platformSyncState.message && (
          <p
            className={`mnt-update-feedback mnt-update-feedback--${platformSyncState.status}`}
            role={platformSyncState.status === 'error' ? 'alert' : 'status'}
          >
            {platformSyncState.message}
          </p>
        )}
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
                <th>更新</th>
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map((group) => (
                <tr key={group.key} className={group.status === 'error' || group.status === 'ahead' ? 'mnt-row--muted' : ''}>
                  <td className="mnt-name-cell mnt-update-name-cell">
                    <strong>{group.name}</strong>
                  </td>
                  <td>
                    <span className={`mnt-update-status ${UPDATE_MONITOR_STATUS_CLASS[group.status] ?? UPDATE_MONITOR_STATUS_CLASS.empty}`}>
                      {group.statusLabel}
                    </span>
                  </td>
                  <td>{group.latestValue || '—'}</td>
                  <td>{Number(group.rowCount || 0).toLocaleString('zh-CN')}</td>
                  <td>{formatLagDays(group.lagDays)}</td>
                  <td>
                    <button
                      className="mnt-btn mnt-update-row-action"
                      type="button"
                      onClick={() => updateGroup(group)}
                      disabled={groupActionDisabled(group)}
                    >
                      {groupActionLabel(group)}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
      <AccessibleDialog
        open={crmSync.confirmationOpen}
        title="确认同步 CRM 测试数据"
        description="将同步 23 类已授权对象到 CRM 测试表，不会更新经营收入。"
        onClose={crmSync.closeConfirmation}
        closeLabel="取消 CRM 同步"
        lockClose={crmSync.starting}
        className="adm-dialog__panel--narrow"
      >
        <div className="mnt-update-confirm-body">
          <p>同步由后台继续执行，运行期间无法重复发起。Excel 仍是收入唯一来源。</p>
          {crmSync.error && (
            <p className="mnt-update-feedback mnt-update-feedback--error">
              {crmSync.error.message || 'CRM 测试数据同步失败。'}
            </p>
          )}
        </div>
        <footer className="adm-dialog__actions">
          <button className="mnt-btn" type="button" onClick={crmSync.closeConfirmation} disabled={crmSync.starting}>取消</button>
          <button
            className="mnt-btn mnt-btn--primary"
            type="button"
            onClick={confirmCrmTestSync}
            disabled={crmSync.starting}
            data-autofocus
          >
            {crmSync.starting ? '正在启动…' : '确认同步'}
          </button>
        </footer>
      </AccessibleDialog>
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
        title="试用数据导入"
        meta={`真实主记录 ${Number(summary?.businessTrials || 0).toLocaleString('zh-CN')} 条 · 本地种子 ${Number(summary?.seedTrials || 0).toLocaleString('zh-CN')} 条`}
        className="mnt-main-panel"
      >
        <p className="mnt-readonly-note">本页按客户名称导入已经发生的主记录、试用行为和人员归属，试用编码由系统自动生成维护；回款、试用转正和退款请在“数据管理”按完整工作簿导入。本页不会创建未来目标或经营预期，系统会校验渠道、版本、交付人员与时间范围，且不会覆盖 local_seed。</p>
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

function deliveryClientKey(prefix, row, index) {
  return `${prefix}-${row?.deliveryId ?? row?.deliveryTargetId ?? row?.deliveryCode ?? row?.engineerId ?? 'new'}-${index}`;
}

function normalizeDeliveryOrders(rows) {
  return (Array.isArray(rows) ? rows : []).map((row, index) => ({
    deliveryId: row.deliveryId ?? null,
    deliveryCode: row.deliveryCode ?? '',
    deliveryDate: row.deliveryDate ?? '',
    engineerId: row.engineerId ?? '',
    engineerName: row.engineerName ?? '',
    customerName: row.customerName ?? '',
    orderValueWan: Number(row.orderValueWan) || 0,
    knowledgebaseConfig: Boolean(row.knowledgebaseConfig),
    _clientId: deliveryClientKey('order', row, index),
  }));
}

function normalizeDeliveryTargets(rows) {
  return (Array.isArray(rows) ? rows : []).map((row, index) => ({
    deliveryTargetId: row.deliveryTargetId ?? null,
    yearMonth: row.yearMonth ?? '',
    engineerId: row.engineerId ?? '',
    engineerName: row.engineerName ?? '',
    targetOrders: Math.max(0, Math.trunc(Number(row.targetOrders) || 0)),
    _clientId: deliveryClientKey('target', row, index),
  }));
}

const DeliveryMaintenancePage = forwardRef(function DeliveryMaintenancePage({ markDirty, status, summary, year }, ref) {
  const [orders, setOrders] = useState(() => normalizeDeliveryOrders(summary?.orders));
  const [targets, setTargets] = useState(() => normalizeDeliveryTargets(summary?.targets));
  const nextClientIdRef = useRef(0);
  const touchedOrderIdsRef = useRef(new Set());
  const touchedTargetIdsRef = useRef(new Set());
  const engineers = useMemo(() => (Array.isArray(summary?.engineers) ? summary.engineers : []), [summary?.engineers]);
  const engineerOptions = useMemo(() => [
    { value: '', label: '选择交付工程师' },
    ...engineers.map((engineer) => ({ value: String(engineer.staffId ?? ''), label: engineer.staffName ?? String(engineer.staffId ?? '') })),
  ], [engineers]);

  useEffect(() => {
    setOrders(normalizeDeliveryOrders(summary?.orders));
    setTargets(normalizeDeliveryTargets(summary?.targets));
    touchedOrderIdsRef.current = new Set();
    touchedTargetIdsRef.current = new Set();
  }, [summary]);

  useImperativeHandle(ref, () => ({
    collect: () => ({
      data: buildDeliverySaveData(
        orders.filter((row) => touchedOrderIdsRef.current.has(row._clientId)),
        targets.filter((row) => touchedTargetIdsRef.current.has(row._clientId)),
      ),
    }),
  }), [orders, targets]);

  function updateOrder(clientId, patch) {
    touchedOrderIdsRef.current.add(clientId);
    setOrders((current) => current.map((row) => (row._clientId === clientId ? { ...row, ...patch } : row)));
    markDirty();
  }

  function updateTarget(clientId, patch) {
    touchedTargetIdsRef.current.add(clientId);
    setTargets((current) => current.map((row) => (row._clientId === clientId ? { ...row, ...patch } : row)));
    markDirty();
  }

  function selectOrderEngineer(clientId, engineerId) {
    const engineer = engineers.find((item) => String(item.staffId) === String(engineerId));
    updateOrder(clientId, { engineerId, engineerName: engineer?.staffName ?? '' });
  }

  function selectTargetEngineer(clientId, engineerId) {
    const engineer = engineers.find((item) => String(item.staffId) === String(engineerId));
    updateTarget(clientId, { engineerId, engineerName: engineer?.staffName ?? '' });
  }

  function nextClientId(prefix) {
    nextClientIdRef.current += 1;
    return `${prefix}-new-${nextClientIdRef.current}`;
  }

  function addOrder() {
    const clientId = nextClientId('order');
    touchedOrderIdsRef.current.add(clientId);
    setOrders((current) => [
      ...current,
      {
        deliveryId: null,
        deliveryCode: '',
        deliveryDate: `${year}-01-01`,
        engineerId: '',
        engineerName: '',
        customerName: '',
        orderValueWan: 0,
        knowledgebaseConfig: false,
        _clientId: clientId,
      },
    ]);
    markDirty();
  }

  function addTarget() {
    const clientId = nextClientId('target');
    touchedTargetIdsRef.current.add(clientId);
    setTargets((current) => [
      ...current,
      {
        deliveryTargetId: null,
        yearMonth: `${year}-01`,
        engineerId: '',
        engineerName: '',
        targetOrders: 0,
        _clientId: clientId,
      },
    ]);
    markDirty();
  }

  return (
    <section className="mnt-delivery-maintenance">
      <p className="mnt-scope-note mnt-scope-note--page"><strong>正式交付与售前试用分开维护。</strong>本页只写正式交付订单与工程师月目标；试用主记录、行为和归属请使用“试用数据导入”。</p>
      <Panel title="正式交付订单" meta={<><span>{orders.length} 条</span> <SaveBadge status={status} /></>} className="mnt-main-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addOrder}>新增交付订单</button>
        <MatrixShell>
          <table className="mnt-user-table mnt-delivery-table">
            <thead>
              <tr>
                <th>交付编码</th>
                <th>交付日期</th>
                <th>交付工程师</th>
                <th>客户名称</th>
                <th>订单价值（万）</th>
                <th>知识库配置</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((row) => (
                <tr key={row._clientId}>
                  <td className="mnt-name-cell">
                    <input
                      className="mnt-control"
                      value={row.deliveryCode}
                      onChange={(event) => updateOrder(row._clientId, { deliveryCode: event.target.value })}
                      aria-label="交付编码"
                      readOnly={row.deliveryId != null}
                      title={row.deliveryId != null ? '已有订单的稳定交付编码不可修改' : '填写稳定交付编码'}
                    />
                    {row.deliveryId != null && <span>稳定编码，只读</span>}
                  </td>
                  <td><input className="mnt-control" type="date" value={row.deliveryDate} onChange={(event) => updateOrder(row._clientId, { deliveryDate: event.target.value })} aria-label={`${row.deliveryCode || '新交付'}交付日期`} /></td>
                  <td><GlassSelect className="mnt-control" value={String(row.engineerId ?? '')} onChange={(value) => selectOrderEngineer(row._clientId, value)} options={engineerOptions} aria-label={`${row.deliveryCode || '新交付'}交付工程师`} /></td>
                  <td><input className="mnt-control" value={row.customerName} onChange={(event) => updateOrder(row._clientId, { customerName: event.target.value })} aria-label={`${row.deliveryCode || '新交付'}客户名称`} /></td>
                  <td><input className="mnt-control mnt-number-input" type="number" min="0" step="0.01" value={row.orderValueWan} onChange={(event) => updateOrder(row._clientId, { orderValueWan: event.target.value })} aria-label={`${row.deliveryCode || '新交付'}订单价值`} /></td>
                  <td><label className="mnt-check"><input type="checkbox" checked={row.knowledgebaseConfig} onChange={(event) => updateOrder(row._clientId, { knowledgebaseConfig: event.target.checked })} />已配置</label></td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatrixShell>
      </Panel>
      <Panel title="工程师月交付目标" meta={`${targets.length} 条`} className="mnt-main-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addTarget}>新增月目标</button>
        <MatrixShell>
          <table className="mnt-user-table mnt-delivery-target-table">
            <thead><tr><th>目标月份</th><th>交付工程师</th><th>目标订单数</th></tr></thead>
            <tbody>
              {targets.map((row) => (
                <tr key={row._clientId}>
                  <td><input className="mnt-control" type="month" value={row.yearMonth} onChange={(event) => updateTarget(row._clientId, { yearMonth: event.target.value })} aria-label="交付目标月份" /></td>
                  <td><GlassSelect className="mnt-control" value={String(row.engineerId ?? '')} onChange={(value) => selectTargetEngineer(row._clientId, value)} options={engineerOptions} aria-label={`${row.yearMonth || '新目标'}交付工程师`} /></td>
                  <td><input className="mnt-control mnt-number-input" type="number" min="0" step="1" value={row.targetOrders} onChange={(event) => updateTarget(row._clientId, { targetOrders: event.target.value })} aria-label={`${row.engineerName || '交付工程师'}${row.yearMonth || ''}目标订单数`} /></td>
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
  const displayValue = value == null || Number(value) === 0 ? '' : value;
  return (
    <label className="mnt-target-edit-row">
      <span className="mnt-target-edit-label">{label}</span>
      <span className="mnt-target-input-wrap">
        <input
          className="mnt-number-input mnt-target-input"
          type="number"
          min="0"
          value={displayValue}
          placeholder="填写"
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

function TargetPeriodCell({ row, column, onEdit, onAnnualEdit, targetDraft }) {
  const period = row.periods[column.key];
  const future = column.targetPhase === 'future';
  const annual = column.key === 'year';
  const editable = row.type === 'department' && (column.month || annual)
    && row.id !== 'summary-all' && row.id !== 'summary-company-public';
  const targetValue = annual
    ? COST_MONTH_KEYS.reduce((sum, monthKey) => {
        const draftKey = `${row.id}|${monthKey}|target`;
        const value = Object.hasOwn(targetDraft, draftKey) ? targetDraft[draftKey] : row.periods[monthKey].target;
        return sum + (Number(value) || 0);
      }, 0)
    : (Object.hasOwn(targetDraft, `${row.id}|${column.key}|target`)
        ? targetDraft[`${row.id}|${column.key}|target`]
        : period.target);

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
            // 与已发生月同构：第一行"实际 —"占位，输入框与左侧"目标"行垂直对齐。
            <div key="future-targets" className="mnt-target-edit-stack">
              <div className="mnt-target-readonly-value mnt-target-actual-fact">
                <span>实际 <strong>—</strong></span>
              </div>
              <TargetAmountInput label="回款" value={targetValue} onChange={(value) => onEdit?.(row.id, column.key, 'target', value)} ariaLabel={`${row.name}${column.label}回款预期`} />
            </div>
          ) : (
            <div key="occurred-targets" className="mnt-target-edit-stack">
              {/* 实际回款是只读事实（权威来源汇总），不再提供手填输入；只有目标可维护。 */}
              <div className="mnt-target-readonly-value mnt-target-actual-fact">
                <span>
                  实际 <strong>{formatWanCompact(period.actual)}</strong>
                  {column.targetCurrentMonth && <small className="mnt-target-asof-note">截至 D-1</small>}
                </span>
              </div>
              <TargetAmountInput
                label="目标"
                value={targetValue}
                onChange={(value) => annual
                  ? onAnnualEdit?.(row, value)
                  : onEdit?.(row.id, column.key, 'target', value)}
                ariaLabel={`${row.name}${column.label}目标`}
                title={annual ? '保留已填写月份，并把剩余全年目标平均分配到空白月份' : undefined}
              />
            </div>
          )
        ) : (
          future ? (
            <div className="mnt-target-readonly-value">
              <span>实际 <strong>—</strong></span>
              <span>回款预期 <strong>{formatWanCompact(period.target)}</strong></span>
            </div>
          ) : (
            <div className="mnt-target-readonly-value">
              <span>
                实际 <strong>{formatWanCompact(period.actual)}</strong>
                {column.targetCurrentMonth && <small className="mnt-target-asof-note">截至 D-1</small>}
              </span>
              <span>目标 <strong>{formatWanCompact(period.target)}</strong></span>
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
  const annualGeneratedKeysRef = useRef(new Map());
  const [targetDraft, setTargetDraft] = useState({});
  const targetPeriodColumns = useMemo(() => buildTargetPlanningColumns(
    MAINTENANCE_PERIOD_COLUMNS,
    { selectedYear: year, reportingDate: effectiveReportingDate },
  ), [effectiveReportingDate, year]);
  const futurePlanningWindow = useMemo(
    () => describeFuturePlanningWindow(targetPeriodColumns, year),
    [targetPeriodColumns, year],
  );
  const rowList = useMemo(() => rows ?? EMPTY_ARRAY, [rows]);
  const selectedOrgIds = useMemo(
    () => getNestedDescendantIds(orgTree, selectedOrg),
    [orgTree, selectedOrg]
  );
  const visibleTargetRows = useMemo(() => {
    // 目标维护改为部门级：只保留部门行，不再显示人员明细行
    const deptRows = rowList.filter((row) => row.type === 'department' && row.id !== 'summary-unassigned');
    if (!orgTree || selectedOrg === orgTree.id || selectedOrgIds.size === 0) return deptRows;
    return deptRows.filter((row) => targetRowBelongsToOrg(row, selectedOrgIds));
  }, [orgTree, rowList, selectedOrg, selectedOrgIds]);
  const visibleDeptCount = visibleTargetRows.filter((row) => (
    row.type === 'department' && row.id !== 'summary-all'
    && row.id !== 'summary-company-public'
  )).length;
  const selectedTargetRowIndex = visibleTargetRows.findIndex((row) => `target:${row.id}` === selectedTargetRow);
  const actualSourceSummary = actualWritePolicy?.fields
    ? `实际回款来源：${actualWritePolicy.fields.amount.sourceLabel}（只读）`
    : actualWritePolicy?.writable === false
      ? `实际回款来源：${actualWritePolicy.sourceLabel}（只读）`
      : '实际回款由业务事实自动汇总（只读）';

  useImperativeHandle(ref, () => ({
    collect: () => ({ rows: buildTargetSaveRows(rowList, draftRef.current, year), laborRows: [], deletions: [] }),
  }), [rowList, year]);

  function handleEdit(rowId, monthKey, field, value) {
    const draftKey = `${rowId}|${monthKey}|${field}`;
    draftRef.current[draftKey] = Number(value) || 0;
    if (field === 'target') annualGeneratedKeysRef.current.get(rowId)?.delete(draftKey);
    setTargetDraft({ ...draftRef.current });
    markDirty();
  }

  function handleAnnualEdit(row, value) {
    const previouslyGenerated = annualGeneratedKeysRef.current.get(row.id) ?? new Set();
    const preservedMonthlyTargets = Object.fromEntries(COST_MONTH_KEYS.map((monthKey) => {
      const draftKey = `${row.id}|${monthKey}|target`;
      const currentValue = Object.hasOwn(draftRef.current, draftKey)
        ? draftRef.current[draftKey]
        : row.periods[monthKey].target;
      return [monthKey, previouslyGenerated.has(draftKey) ? 0 : currentValue];
    }));
    const distributed = distributeAnnualTargetAcrossBlankMonths(preservedMonthlyTargets, value);
    const nextGenerated = new Set();
    COST_MONTH_KEYS.forEach((monthKey) => {
      const draftKey = `${row.id}|${monthKey}|target`;
      draftRef.current[draftKey] = distributed[monthKey];
      if (Number(preservedMonthlyTargets[monthKey]) === 0) nextGenerated.add(draftKey);
    });
    annualGeneratedKeysRef.current.set(row.id, nextGenerated);
    setTargetDraft({ ...draftRef.current });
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
          <p><strong>未来目标不会由存量业务数据导入自动生成。</strong>请在这里维护回款目标与未来回款预期；未来月份只维护目标预期；实际数据在业务发生后由事实数据形成。</p>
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
                        <TargetPeriodCell
                          key={column.key}
                          row={row}
                          column={column}
                          onEdit={handleEdit}
                          onAnnualEdit={handleAnnualEdit}
                          targetDraft={targetDraft}
                        />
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

function withDeliveryLaborRow(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];
  if (safeRows.some((row) => row?.costType === 'delivery')) return safeRows;
  return [
    ...safeRows,
    {
      id: 'labor-delivery',
      costType: 'delivery',
      name: '交付部人力成本',
      source: '独立维护',
      editable: true,
      periods: buildDepartmentLaborPeriods({}),
    },
  ];
}

const CostMaintenancePage = forwardRef(function CostMaintenancePage({ markDirty, status, costChannels, costRows, laborRows, year }, ref) {
  const channels = useMemo(() => costChannels ?? EMPTY_ARRAY, [costChannels]);
  const [allRows, setAllRows] = useState(costRows ?? EMPTY_ARRAY);
  const [departmentLaborRows, setDepartmentLaborRows] = useState(() => withDeliveryLaborRow(laborRows));
  const [selectedChannel, setSelectedChannel] = useState('all');
  const [selectedCostRow, setSelectedCostRow] = useState(null);
  const draftRef = useRef({});
  useEffect(() => {
    setAllRows(costRows ?? EMPTY_ARRAY);
    setDepartmentLaborRows(withDeliveryLaborRow(laborRows));
    draftRef.current = {};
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
  const displayedDepartmentLaborRows = useMemo(() => departmentLaborRows.map((row) => {
    if (row.costType !== 'sales') return row;
    const channelRows = allRows.filter((costRow) => costRow.type === 'channel');
    const monthCosts = Object.fromEntries(COST_MONTH_KEYS.map((monthKey) => [
      monthKey,
      channelRows.length > 0 && channelRows.every((costRow) => costRow.periods?.[monthKey]?.laborConfigured)
        ? channelRows.reduce((sum, costRow) => sum + (Number(costRow.periods?.[monthKey]?.labor) || 0), 0)
        : (Number(row.periods?.[monthKey]?.cost) || 0),
    ]));
    return { ...row, periods: buildDepartmentLaborPeriods(monthCosts) };
  }), [allRows, departmentLaborRows]);

  useImperativeHandle(ref, () => ({
    collect: () => {
      const r = buildCostSaveRows({ rows: allRows, laborRows: departmentLaborRows }, draftRef.current, year);
      return { rows: r.rows, laborRows: r.laborRows, groups: [], deletions: [] };
    },
  }));

  function handleCostFieldEdit(rowId, monthKey, field, value) {
    const key = `${rowId}|${monthKey}|${field}`;
    const amount = Number(value) || 0;
    draftRef.current[key] = amount;
    // 运营/人力任一变动立即重算 合计成本 与 费比（净回款来自事实，不随成本变化）。
    setAllRows((current) => current.map((row) => {
      if (String(row.id) !== String(rowId)) return row;
      const period = row.periods?.[monthKey] || {};
      const operations = field === 'operations' ? amount : Number(period.operations) || 0;
      const labor = field === 'labor' ? amount : Number(period.labor) || 0;
      const totalCost = Math.round((operations + labor) * 100) / 100;
      const netRecovered = Number(period.netRecovered) || 0;
      return {
        ...row,
        periods: {
          ...row.periods,
          [monthKey]: {
            ...period,
            operations,
            labor,
            ...(field === 'labor' ? { laborConfigured: true } : {}),
            totalCost,
            costRatio: netRecovered ? Math.round((totalCost / (netRecovered / 1.06)) * 1000) / 10 : 0,
          },
        },
      };
    }));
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

  return (
    <section className="mnt-layout mnt-layout--cost">
      <Panel title="渠道范围" meta={`${Math.max(0, channels.length - 1)} 个渠道`} className="mnt-side-panel">
        <p className="mnt-scope-note">这里只选择成本归属范围；新增、改名或停用渠道请到“渠道维护”。</p>
        <MaintenanceSideNav nodes={costNavNodes} activeId={selectedChannel} onSelect={setSelectedChannel} />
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
                            <div className="mnt-mini-line mnt-mini-line--slot">运营 {formatWanOrDash(period.operations)}</div>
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
                            <div className="mnt-mini-line mnt-mini-line--slot">人力 {formatWanOrDash(period.labor)}</div>
                          )}
                          {/* 只读事实：合计成本即时重算；退款冲减来自统一退款事实，不在成本页编辑。
                              费比按 总成本/不含税净回款 计算，毛回款与净回款不再单独展示。 */}
                          <div className="mnt-mini-line mnt-mini-line--strong">合计 {formatWanOrDash(period.totalCost)}</div>
                          <div className="mnt-mini-line">退款冲减 {formatWanOrDash(period.refund)}</div>
                          <div className="mnt-mini-line mnt-mini-line--strong">费比 {formatCostRatioDisplay(period)}</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </MatrixShell>
        </Panel>
        <Panel title="部门人力成本" meta="销售自动汇总 / 市场与交付独立填写" className="mnt-main-panel">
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

const OrgMaintenancePage = forwardRef(function OrgMaintenancePage({ markDirty, status, departments: propDepartments, users: propUsers, performanceYear }, ref) {
  const [departments, setDepartments] = useState(propDepartments ?? []);
  const [users, setUsers] = useState(propUsers ?? []);
  const [selectedDepartment, setSelectedDepartment] = useState(
    () => propDepartments?.find((d) => !d.parentId)?.id ?? 'headquarters'
  );
  const [selectedOrgRow, setSelectedOrgRow] = useState(null);
  const draftRef = useRef({});
  const touchedDepartmentIdsRef = useRef(new Set());
  // 父组件按 dataVersion 用 key 重挂载，props 变化时同步本地状态
  useEffect(() => {
    setDepartments(propDepartments ?? []);
    setUsers(propUsers ?? []);
    draftRef.current = {};
    touchedDepartmentIdsRef.current = new Set();
  }, [propDepartments, propUsers]);
  // 侧栏人数按“本部门 + 全部下级部门”汇总，父级（如线下销售部、根组织）才不会显示 0 人。
  const departmentNavItems = useMemo(() => departments.map((dept) => {
    const deptIds = getDescendantIds(departments, dept.id);
    return {
      ...dept,
      count: users.filter((user) => deptIds.has(user.deptId) && user.enabled).length,
      countText: '人',
    };
  }), [departments, users]);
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
  const visibleUsers = selectedDepartment === rootDepartmentId
    ? users
    : users.filter((user) => selectedDepartmentIds.has(user.deptId));
  const departmentChoices = useMemo(() => makeSelectOptions(departments), [departments]);
  const selectedDepartmentRecord = departments.find((dept) => String(dept.id) === String(selectedDepartment));
  const parentDepartmentChoices = useMemo(() => {
    const excluded = getDescendantIds(departments, selectedDepartment);
    return makeSelectOptions(
      departments.filter((dept) => !excluded.has(dept.id)),
      '无（根组织）',
    );
  }, [departments, selectedDepartment]);

  useImperativeHandle(ref, () => ({
    collect: () => ({
      rows: buildOrgSaveRows(users, draftRef.current),
      departments: buildDepartmentSaveRows(departments, Array.from(touchedDepartmentIdsRef.current)),
      laborRows: [],
      deletions: [],
    }),
    addDepartment,
    addStaff,
  }));

  function editField(userId, field, value) {
    draftRef.current[`${userId}|${field}`] = value;
    setUsers((currentUsers) => currentUsers.map((user) => (
      String(user.id) === String(userId) ? { ...user, [field]: value } : user
    )));
    markDirty();
  }

  function editDepartmentField(departmentId, field, value) {
    touchedDepartmentIdsRef.current.add(String(departmentId));
    setDepartments((currentDepartments) => currentDepartments.map((department) => (
      String(department.id) === String(departmentId) ? { ...department, [field]: value } : department
    )));
    markDirty();
  }

  function addDepartment() {
    const nextIndex = departments.length + 1;
    const id = `new-dept-${nextIndex}`;
    setDepartments([
      ...departments,
      { id, code: '', name: `新增组织 ${nextIndex}`, parentId: rootDepartmentId, enabled: true },
    ]);
    setSelectedDepartment(id);
    markDirty();
  }

  function addStaff() {
    const nextIndex = users.filter((user) => String(user.id).startsWith('new-staff-')).length + 1;
    const id = `new-staff-${nextIndex}`;
    const deptId = selectedDepartment && selectedDepartment !== rootDepartmentId ? selectedDepartment : rootDepartmentId;
    const user = {
      id,
      staffCode: '',
      name: `新增人员 ${nextIndex}`,
      sourceName: '本页新增',
      sourceUserId: '',
      deptId,
      isSales: false,
      isDelivery: false,
      isSuccess: false,
      enabled: true,
      salesOrderCount: 0,
      salesRecoveredWan: 0,
      deliveryOrderCount: 0,
      deliveryValueWan: 0,
    };
    draftRef.current[`${id}|name`] = user.name;
    setUsers((currentUsers) => [...currentUsers, user]);
    setSelectedOrgRow(`org:${id}`);
    markDirty();
  }

  return (
    <section className="mnt-layout mnt-layout--org">
      <Panel title="BI组织架构" meta={`${departments.length} 个组织`} className="mnt-side-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addDepartment}>新增组织</button>
        <MaintenanceSideNav nodes={departmentNavNodes} activeId={selectedDepartment} onSelect={setSelectedDepartment} />
        {selectedDepartmentRecord && (
          <div className="mnt-department-editor" aria-label="部门编辑">
            <strong>编辑当前部门</strong>
            <label>
              <span>部门名称</span>
              <input className="mnt-control" value={selectedDepartmentRecord.name ?? ''} onChange={(event) => editDepartmentField(selectedDepartmentRecord.id, 'name', event.target.value)} />
            </label>
            {/* 组织编码由系统自动生成并维护，页面不再展示或要求填写。 */}
            <label>
              <span>上级部门</span>
              <GlassSelect className="mnt-control" value={String(selectedDepartmentRecord.parentId ?? '')} onChange={(value) => editDepartmentField(selectedDepartmentRecord.id, 'parentId', value)} options={parentDepartmentChoices} aria-label={`${selectedDepartmentRecord.name}上级部门`} />
            </label>
            <label className="mnt-check">
              <input type="checkbox" checked={selectedDepartmentRecord.enabled !== false} onChange={(event) => editDepartmentField(selectedDepartmentRecord.id, 'enabled', event.target.checked)} />
              部门启用
            </label>
          </div>
        )}
      </Panel>
      <Panel title="人员与业务角色" meta={<><span>{visibleUsers.length} 人</span> <SaveBadge status={status} /></>} className="mnt-main-panel">
        <button className="mnt-btn mnt-local-action" type="button" onClick={addStaff}>新增人员</button>
        <p className="mnt-scope-note"><strong>业绩来自事实表，只读不可手改。</strong>人员基础信息、所属部门、销售/交付/客户成功角色与启用状态可在本页维护。</p>
        <MatrixShell>
          <table className="mnt-user-table mnt-org-user-table">
            <thead>
              <tr>
                <th>姓名</th>
                <th>所属部门</th>
                <th>业务角色</th>
                <th>启用</th>
                <th>年度业绩（只读）</th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.map((user) => (
                <tr key={user.id} {...getSelectableRowProps(`org:${user.id}`, selectedOrgRow, setSelectedOrgRow, user.enabled ? '' : 'mnt-row--muted')}>
                  {/* 编码由系统自动维护（staff_<ID>），页面不再展示或要求填写。 */}
                  <td className="mnt-name-cell">
                    <input className="mnt-control" value={user.name ?? ''} onChange={(event) => editField(user.id, 'name', event.target.value)} aria-label={`${user.name || '人员'}姓名`} />
                  </td>
                  <td>
                    <GlassSelect className="mnt-control" value={String(user.deptId ?? '')} onChange={(value) => editField(user.id, 'deptId', value)} aria-label={`${user.name}所属组织`} options={departmentChoices} />
                  </td>
                  <td className="mnt-role-cell">
                    <div className="mnt-role-checks">
                      <label className="mnt-check"><input type="checkbox" checked={!!user.isSales} onChange={(event) => editField(user.id, 'isSales', event.target.checked)} />销售</label>
                      <label className="mnt-check"><input type="checkbox" checked={!!user.isDelivery} onChange={(event) => editField(user.id, 'isDelivery', event.target.checked)} />交付</label>
                      <label className="mnt-check"><input type="checkbox" checked={!!user.isSuccess} onChange={(event) => editField(user.id, 'isSuccess', event.target.checked)} />客户成功</label>
                    </div>
                  </td>
                  <td>
                    <label className="mnt-check">
                      <input type="checkbox" checked={!!user.enabled} onChange={(e) => editField(user.id, 'enabled', e.target.checked)} />
                      启用
                    </label>
                  </td>
                  <td>
                    <div className="mnt-performance-cell">
                      <span>{user.performanceYear || performanceYear ? `${user.performanceYear || performanceYear} 年` : '—'}</span>
                      <span>销售 {Number(user.salesOrderCount || 0).toLocaleString('zh-CN')} 单 · {formatWanCompact(user.salesRecoveredWan)}</span>
                      <span>交付 {Number(user.deliveryOrderCount || 0).toLocaleString('zh-CN')} 单 · {formatWanCompact(user.deliveryValueWan)}</span>
                    </div>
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
  'delivery-maintenance': DeliveryMaintenancePage,
};

export default function MaintenancePage({
  activePage = 'target-maintenance',
  user,
  onDataChanged,
  onComputeSyncComplete,
  onNavigatePage,
}) {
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
      // 组织实际完成 Excel 覆盖入口已按统一改造计划移除：实际回款只读、由业务事实自动汇总。
      return [getImportConfig('target-maintenance')].filter(Boolean);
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
    const deliverySave = activePage === 'delivery-maintenance';
    const payload = deliverySave
      ? {
          page: 'delivery-maintenance',
          year,
          data: collected?.data ?? { orders: [], targets: [] },
        }
      : {
          pageKey: activePage,
          year,
          rows: collected?.rows ?? [],
          laborRows: collected?.laborRows ?? [],
          departments: collected?.departments ?? [],
          groups: collected?.groups ?? [],
          deletions: collected?.deletions ?? [],
          groupDeletions: collected?.groupDeletions ?? [],
        };
    const hasDeliveryRows = deliverySave && (payload.data.orders.length || payload.data.targets.length);
    const hasGenericRows = !deliverySave && (payload.rows.length || payload.laborRows.length || payload.departments.length || payload.groups.length || payload.deletions.length || payload.groupDeletions.length);
    if (!hasDeliveryRows && !hasGenericRows) {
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
      case 'update-monitor-maintenance': return {
        monitor: d,
        lastLoadedAt,
        user,
        onRefreshMonitor: () => setDataVersion((v) => v + 1),
        onDataChanged,
        onComputeSyncComplete,
        onNavigatePage,
      };
      case 'target-maintenance': return { rows: d.rows, orgTree: d.orgTree, actualWritePolicy: d.actualWritePolicy, reportingDate: d.reportingDate };
      case 'cost-maintenance': return { costChannels: d.channels, costRows: d.rows, laborRows: d.laborRows };
      case 'org-maintenance': return { departments: d.departments, users: d.users, performanceYear: d.performanceYear };
      case 'channel-maintenance': return { groups: d.groups, sources: d.sources };
      case 'presale-trial-maintenance': return { summary: d };
      case 'delivery-maintenance': return { summary: d.summary ?? d };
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
