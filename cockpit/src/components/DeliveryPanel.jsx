import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  DEFAULT_PRESALE_TRIAL_MONTH,
  DELIVERY_CAPACITY_LIMIT,
  PRESALE_TRIAL_MONTH_OPTIONS,
  loadPresaleTrialDashboard,
  saveTrialExtension,
} from '../data/presaleTrialDelivery';
import { useThemeTokens } from '../lib/theme';
import AppIcon from './AppIcon';
import EChart from './EChart';
import GlassSelect from './GlassSelect.jsx';
import Segmented from './Segmented';
import './DeliveryPanel.css';

const DISTRIBUTION_OPTIONS = [
  { value: 'count', label: '当前用户数' },
  { value: 'amount', label: '本月预计额' },
];

const EXTENSION_FILTER_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'near', label: '临期' },
  { value: 'overdue', label: '超期' },
  { value: 'extended', label: '已延期' },
];

const TONE_NAMES = new Set(['good', 'warn', 'risk', 'neutral', 'info', 'primary']);
const DEFAULT_DELIVERY_LOADER = loadPresaleTrialDashboard;

function safeTone(tone) {
  return TONE_NAMES.has(tone) ? tone : 'neutral';
}

function formatInt(value) {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function formatWan(value) {
  return `${(Number(value) || 0).toFixed(2)}万`;
}

function formatOptionalWan(value) {
  return Number(value) > 0 ? formatWan(value) : '—';
}

function formatNullableWan(value) {
  return value == null ? '—' : formatWan(value);
}

function formatPct(value) {
  return `${(Number(value) || 0).toFixed(1)}%`;
}

function ratio(value, total) {
  return total > 0 ? (Number(value || 0) / total) * 100 : 0;
}

function compactMonthLabel(label) {
  const month = String(label || '').match(/(\d{1,2})月/);
  return month ? `${Number(month[1])}月` : String(label || '');
}

function getComparisonDirection(currentValue, previousValue) {
  if (currentValue > previousValue) return 'up';
  if (currentValue < previousValue) return 'down';
  return 'flat';
}

function buildDistributionOption({ snapshot, metric, selectedChannel, tokens }) {
  const totalCount = snapshot.distribution.reduce((sum, item) => sum + Number(item.count || 0), 0);
  const totalAmount = snapshot.distribution.reduce((sum, item) => sum + Number(item.expectedAmountWan || 0), 0);
  const palette = [tokens.accentMid, tokens.semanticCapacity, tokens.chartCyan, tokens.semanticGoal];

  return {
    backgroundColor: 'transparent',
    animationDuration: 420,
    animationDurationUpdate: 280,
    animationEasing: 'cubicOut',
    aria: {
      enabled: true,
      description: `${snapshot.monthLabel}当前试用用户渠道构成与本月预计金额`,
    },
    tooltip: {
      trigger: 'item',
      appendToBody: true,
      confine: true,
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      borderWidth: 1,
      padding: [11, 12],
      extraCssText: 'border-radius:12px;backdrop-filter:blur(18px) saturate(140%);box-shadow:0 14px 34px rgba(0,0,0,.34)',
      textStyle: { color: tokens.text, fontSize: 12, fontFamily: 'inherit' },
      formatter: (params) => {
        const item = params.data;
        return [
          `<div style="font-size:13px;font-weight:750;color:${tokens.text};margin-bottom:8px">${item.name}</div>`,
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}"><span>当前试用</span><b style="color:${tokens.text}">${formatInt(item.count)}个 · ${formatPct(ratio(item.count, totalCount))}</b></div>`,
          `<div style="display:flex;justify-content:space-between;gap:22px;line-height:1.8;color:${tokens.muted}"><span>本月预计</span><b style="color:${tokens.semanticGoal}">${formatWan(item.expectedAmountWan)} · ${formatPct(ratio(item.expectedAmountWan, totalAmount))}</b></div>`,
        ].join('');
      },
    },
    series: [
      {
        name: '当前试用用户分布',
        type: 'pie',
        radius: ['58%', '82%'],
        center: ['50%', '51%'],
        startAngle: 90,
        clockwise: true,
        minAngle: 3,
        padAngle: 2,
        stillShowZeroSum: false,
        selectedMode: 'single',
        selectedOffset: 4,
        label: { show: false },
        labelLine: { show: false },
        emphasis: { scale: true, scaleSize: 4 },
        itemStyle: {
          borderColor: tokens.theme === 'light' ? '#F3F6FA' : '#0B1020',
          borderWidth: 2,
          borderRadius: 5,
          shadowBlur: 5,
          shadowColor: 'rgba(0,0,0,.18)',
        },
        data: snapshot.distribution.map((item, index) => ({
          ...item,
          value: metric === 'amount' ? item.expectedAmountWan : item.count,
          selected: item.key === selectedChannel,
          itemStyle: { color: palette[index % palette.length] },
        })),
      },
    ],
  };
}

function PageHeader({ monthKey, monthOptions, onMonthChange, loading, updatedAt, asOfDate, containsSeedData }) {
  return (
    <header className="dlv-page-head">
      <div>
        <h2 id="delivery-dashboard-title">交付看板</h2>
        <p>
          售前试用转化与配置负载
          <span className="dlv-source-badge">MySQL 明细{containsSeedData ? ' · 含本地种子' : ''}</span>
        </p>
      </div>
      <div className="dlv-page-head__actions">
        <label className="dlv-month-control">
          <span>月份</span>
          <GlassSelect
            value={monthKey}
            onChange={onMonthChange}
            options={monthOptions}
            aria-label="选择交付看板月份"
            disabled={loading}
            align="end"
            className="dlv-month-select"
          />
        </label>
        <span className="dlv-updated-at">统计日 {asOfDate || '—'} · 更新 {updatedAt || '—'}</span>
      </div>
    </header>
  );
}

function KpiCard({ label, value, unit, helper, tone = 'primary' }) {
  return (
    <article className={`dlv-kpi dlv-kpi--${safeTone(tone)}`}>
      <span>{label}</span>
      <div className="dlv-kpi__value">
        <strong>{value}</strong>
        {unit && <i>{unit}</i>}
      </div>
      <p>{helper}</p>
    </article>
  );
}

function Panel({ title, subtitle, actions, className = '', onTitleClick = null, expanded = false, children }) {
  return (
    <section className={`dlv-card${className ? ` ${className}` : ''}`}>
      <header className="dlv-card-head">
        {onTitleClick ? (
          <div className="dlv-card-title-block">
            <h3>
              <button className="dlv-card-title-button" type="button" onClick={onTitleClick} aria-expanded={expanded} aria-controls="delivery-version-detail">
                <span>{title}</span>
                <i aria-hidden="true">{expanded ? '收起' : '展开'}</i>
              </button>
            </h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        ) : (
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        )}
        {actions && <div className="dlv-card-head__actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

function ComparisonSlope({ row, monthLabel, previousMonthLabel }) {
  const direction = getComparisonDirection(row.currentRaw, row.previousRaw);
  const tone = safeTone(row.statusTone);
  const currentPointY = direction === 'up' ? '18%' : direction === 'down' ? '82%' : '50%';
  const ariaLabel = `${row.label}：${previousMonthLabel}${row.previousLabel}到${monthLabel}${row.currentLabel}，${row.status}，环比${row.changeLabel}`;

  return (
    <article className="dlv-comparison-item">
      <figure
        className={`dlv-slope dlv-slope--${tone} dlv-slope--${direction}`}
        aria-label={ariaLabel}
      >
        <figcaption className="dlv-slope__head">
          <span>{row.label}</span>
          <span className={`dlv-slope__result dlv-slope__result--${tone}`}>
            <em>{row.status}</em>
            <b>{row.changeLabel}</b>
          </span>
        </figcaption>
        <svg className="dlv-slope__plot" width="100%" height="28" aria-hidden="true" focusable="false">
          <line className="dlv-slope__line" x1="4%" y1="50%" x2="96%" y2={currentPointY} pathLength="1" />
          <circle className="dlv-slope__point dlv-slope__point--previous" cx="4%" cy="50%" r="3" />
          <circle className="dlv-slope__point dlv-slope__point--current" cx="96%" cy={currentPointY} r="4" />
        </svg>
        <div className="dlv-slope__values">
          <span><em>{compactMonthLabel(previousMonthLabel)}</em><b>{row.previousLabel}</b></span>
          <span><em>{compactMonthLabel(monthLabel)}</em><b>{row.currentLabel}</b></span>
        </div>
      </figure>
    </article>
  );
}

function ComparisonBand({ rows, monthLabel, previousMonthLabel }) {
  return (
    <section className="dlv-comparison-band" aria-labelledby="delivery-comparison-title">
      <header className="dlv-comparison-head">
        <div>
          <h3 id="delivery-comparison-title">本月与上月交付对比</h3>
          <p>连线只看方向，环比看幅度；风险和周期下降为改善</p>
        </div>
        <span className="dlv-period-note">{monthLabel} / {previousMonthLabel}</span>
      </header>
      {rows.length ? (
        <div className="dlv-comparison-grid">
          {rows.map((row) => (
            <ComparisonSlope
              row={row}
              monthLabel={monthLabel}
              previousMonthLabel={previousMonthLabel}
              key={row.key}
            />
          ))}
        </div>
      ) : <EmptyBlock text="该月暂无可比较数据" />}
    </section>
  );
}

function EmptyBlock({ text }) {
  return (
    <div className="dlv-empty" role="status">
      <span aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

function LoadingView() {
  return (
    <div className="dlv-loading" role="status" aria-label="正在加载售前试用交付数据">
      <div className="dlv-kpi-grid">
        {Array.from({ length: 5 }, (_, index) => <span className="dlv-skeleton dlv-skeleton--kpi" key={index} />)}
      </div>
      <span className="dlv-skeleton dlv-skeleton--comparison" />
      <div className="dlv-overview-grid">
        <span className="dlv-skeleton dlv-skeleton--panel" />
        <span className="dlv-skeleton dlv-skeleton--panel" />
      </div>
      <span className="dlv-skeleton dlv-skeleton--operations" />
    </div>
  );
}

function DataState({ status, error, onRetry }) {
  return (
    <div className={`dlv-data-state dlv-data-state--${status}`} role={status === 'error' ? 'alert' : 'status'}>
      <span className="dlv-data-state__mark" aria-hidden="true" />
      <div>
        <b>{status === 'error' ? '售前试用数据加载失败' : '该月暂无试用交付数据'}</b>
        <p>{status === 'error' ? error : '请切换其它月份，或等待后续数据同步。'}</p>
      </div>
      {status === 'error' && <button type="button" onClick={onRetry}>重试</button>}
    </div>
  );
}

function extensionStatus(candidate) {
  if (candidate.riskState === 'overdue') return { label: `超期${Math.abs(candidate.daysRemaining)}天`, tone: 'risk' };
  if (candidate.riskState === 'near') return { label: `剩余${candidate.daysRemaining}天`, tone: 'warn' };
  if (candidate.forecastEligible) return { label: '计入本月预计', tone: 'good' };
  return { label: '已移出本月预计', tone: 'neutral' };
}

function DistributionDetailPanel({ snapshot, selectedChannel, onClearChannel }) {
  const visibleChannels = selectedChannel
    ? snapshot.distribution.filter((channel) => channel.key === selectedChannel)
    : snapshot.distribution;
  const populatedChannels = visibleChannels.filter((channel) => channel.versionBreakdown.length > 0);
  const scopeName = selectedChannel ? visibleChannels[0]?.name || '所选渠道' : '全部渠道';
  const currentTotal = visibleChannels.reduce((sum, channel) => sum + Number(channel.currentTrials || 0), 0);
  const forecastTotal = visibleChannels.reduce((sum, channel) => (
    sum + channel.versionBreakdown.reduce((versionSum, version) => versionSum + Number(version.forecastUsers || 0), 0)
  ), 0);
  const amountTotal = visibleChannels.reduce((sum, channel) => sum + Number(channel.expectedAmountWan || 0), 0);

  return (
    <section className="dlv-version-drawer" id="delivery-version-detail" aria-labelledby="delivery-version-detail-title">
      <header className="dlv-version-drawer__head">
        <div>
          <h3 id="delivery-version-detail-title">意向版本与预计金额</h3>
          <p>紧跟分布展示当前范围；预计金额仅纳入本月到期、距离到期至少 5 天且尚未超期的用户</p>
        </div>
        {selectedChannel && (
          <button className="dlv-filter-chip" type="button" onClick={onClearChannel} aria-label={`清除${scopeName}筛选`}>
            {scopeName}<span aria-hidden="true">×</span>
          </button>
        )}
      </header>

      <dl className="dlv-version-summary" aria-label={`${scopeName}版本预计摘要`}>
        <div><dt>当前范围</dt><dd>{scopeName}</dd></div>
        <div><dt>当前试用</dt><dd>{formatInt(currentTotal)}个</dd></div>
        <div><dt>本月可预计</dt><dd>{formatInt(forecastTotal)}个</dd></div>
        <div className="dlv-version-summary__money"><dt>预计金额</dt><dd>{formatOptionalWan(amountTotal)}</dd></div>
      </dl>

      {populatedChannels.length ? (
        <div className="dlv-version-groups">
          {populatedChannels.map((channel, index) => (
            <article className="dlv-version-group" key={channel.key}>
              <header className="dlv-version-group__head">
                <span className="dlv-version-group__swatch" style={{ '--dlv-channel-index': index }} aria-hidden="true" />
                <div>
                  <h4>{channel.name}</h4>
                  <p>{formatInt(channel.currentTrials)}个当前试用 · {formatOptionalWan(channel.expectedAmountWan)}预计</p>
                </div>
              </header>
              <div className="dlv-version-rows" role="table" aria-label={`${channel.name}意向版本与预计金额`}>
                <div className="dlv-version-row dlv-version-row--head" role="row">
                  <span role="columnheader">意向版本</span>
                  <span role="columnheader">当前试用</span>
                  <span role="columnheader">本月可预计</span>
                  <span role="columnheader">参考标准价</span>
                  <span role="columnheader">预计金额</span>
                </div>
                {channel.versionBreakdown.map((row) => (
                  <div className="dlv-version-row" role="row" key={row.key}>
                    <span role="cell" data-label="意向版本"><b className="dlv-version-chip">{row.name}</b></span>
                    <span role="cell" data-label="当前试用">{formatInt(row.currentTrials)}个</span>
                    <span role="cell" data-label="本月可预计">{formatInt(row.forecastUsers)}个</span>
                    <span role="cell" data-label="参考标准价">{row.standardPriceWan > 0 ? formatWan(row.standardPriceWan) : '—'}</span>
                    <strong className="dlv-money" role="cell" data-label="预计金额">{formatOptionalWan(row.expectedAmountWan)}</strong>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : <EmptyBlock text={`${scopeName}暂无当前试用版本数据`} />}
    </section>
  );
}

function ExtensionPanel({
  snapshot,
  canWriteBusinessData,
  statusFilter,
  onStatusFilterChange,
  extensionDrafts,
  extensionNotice,
  onDraftChange,
  onExtend,
  submittingTrialId,
}) {
  const visibleCandidates = snapshot.extensionCandidates.filter((candidate) => {
    if (statusFilter === 'near') return candidate.riskState === 'near';
    if (statusFilter === 'overdue') return candidate.riskState === 'overdue';
    if (statusFilter === 'extended') return candidate.extensionDays > 0;
    return true;
  });

  return (
    <section className="dlv-extension-panel" aria-labelledby="delivery-extension-title">
      <header className="dlv-extension-head">
        <div>
          <h3 id="delivery-extension-title">试用到期与延期</h3>
          <p>{canWriteBusinessData
            ? (snapshot.canExtend ? '独立查看全部渠道的到期状态；延期会写入数据库并叠加到已有天数' : '历史月份仅供回看；请切回本月办理延期')
            : '当前账号为只读权限，可查看到期与延期记录。'}</p>
        </div>
        <div className="dlv-extension-head__actions">
          {extensionNotice && <span className="dlv-extension-notice" role="status">{extensionNotice}</span>}
          <Segmented options={EXTENSION_FILTER_OPTIONS} value={statusFilter} onChange={onStatusFilterChange} />
        </div>
      </header>

      <div className="dlv-extension-list" role="list" aria-label="试用延期用户列表">
        {visibleCandidates.map((candidate) => {
          const state = extensionStatus(candidate);
          return (
            <article className={`dlv-extension-row${canWriteBusinessData ? '' : ' dlv-extension-row--readonly'}`} role="listitem" key={candidate.id}>
              <div className="dlv-extension-row__identity">
                <b>{candidate.customerName}</b>
                <span>{candidate.channelName} · {candidate.configOwner || '未配置负责人'} · {candidate.expectedVersionName}</span>
              </div>
              <div className="dlv-extension-row__date">
                <span>当前到期日</span>
                <b>{candidate.expiryDate}</b>
                {candidate.extensionDays > 0 && <em>累计延长 {candidate.extensionDays} 天</em>}
              </div>
              <span className={`dlv-status dlv-status--${state.tone}`}>{state.label}</span>
              {canWriteBusinessData && (
                <>
                  <label className="dlv-extension-control">
                    <span>延期</span>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      step="1"
                      value={extensionDrafts[candidate.id] ?? 7}
                      onChange={(event) => onDraftChange(candidate.id, event.target.value)}
                      aria-label={`${candidate.customerName}延期天数`}
                      disabled={!snapshot.canExtend || Boolean(submittingTrialId)}
                    />
                    <i>天</i>
                  </label>
                  <button
                    className="dlv-extension-button"
                    type="button"
                    onClick={() => onExtend(candidate.id)}
                    disabled={!snapshot.canExtend || Boolean(submittingTrialId)}
                    aria-busy={submittingTrialId === candidate.id}
                  >
                    {submittingTrialId === candidate.id ? '正在保存' : '确认延期'}
                  </button>
                </>
              )}
            </article>
          );
        })}
        {!visibleCandidates.length && <EmptyBlock text="当前状态下暂无在办试用用户" />}
      </div>
    </section>
  );
}

function StaffCustomerModal({ staff, channelName, returnFocusElement, onClose }) {
  const closeButtonRef = useRef(null);
  const cardRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...(cardRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!cardRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      returnFocusElement?.focus?.();
    };
  }, [returnFocusElement]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="dlv-staff-modal" id="delivery-staff-customer-dialog" role="dialog" aria-modal="true" aria-labelledby="delivery-staff-customer-title">
      <button className="dlv-staff-modal__mask" type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} />
      <section className="dlv-staff-modal__card" ref={cardRef}>
        <header className="dlv-staff-modal__head">
          <div>
            <span>{channelName} · 配置人员</span>
            <h3 id="delivery-staff-customer-title">{staff.name}负责的客户</h3>
            <p>当前负责及本月接手/成交归属，共 {formatInt(staff.customers.length)} 个客户</p>
          </div>
          <button ref={closeButtonRef} className="dlv-staff-modal__close" type="button" onClick={onClose} aria-label="关闭客户明细">
            <AppIcon name="close" size={17} />
          </button>
        </header>

        {staff.customers.length ? (
          <div className="dlv-customer-table-shell">
            <table className="dlv-customer-table">
              <thead>
                <tr>
                  <th>客户名</th>
                  <th>开户日期</th>
                  <th>试用到期日期</th>
                  <th>购买版本</th>
                  <th>付款金额</th>
                  <th>风险及超期</th>
                </tr>
              </thead>
              <tbody>
                {staff.customers.map((customer) => (
                  <tr key={customer.id}>
                    <td data-label="客户名"><b>{customer.customerName}</b></td>
                    <td data-label="开户日期">{customer.accountOpenedDate || '—'}</td>
                    <td data-label="试用到期日期">{customer.trialExpiryDate || '—'}</td>
                    <td data-label="购买版本">{customer.purchasedVersionName || '—'}</td>
                    <td data-label="付款金额" className="dlv-money">{formatNullableWan(customer.paidAmountWan)}</td>
                    <td data-label="风险及超期"><span className={`dlv-status dlv-status--${safeTone(customer.riskTone)}`}>{customer.riskLabel}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyBlock text="该人员当前暂无负责客户" />}
      </section>
    </div>,
    document.body,
  );
}

export default function DeliveryPanel({ dataLoader = DEFAULT_DELIVERY_LOADER, canWriteBusinessData = false }) {
  const tokens = useThemeTokens();
  const [monthKey, setMonthKey] = useState(DEFAULT_PRESALE_TRIAL_MONTH);
  const [distributionMetric, setDistributionMetric] = useState('count');
  const [distributionChannel, setDistributionChannel] = useState(null);
  const [versionBreakdownOpen, setVersionBreakdownOpen] = useState(false);
  const [extensionStatusFilter, setExtensionStatusFilter] = useState('all');
  const [staffChannel, setStaffChannel] = useState('');
  const [staffModal, setStaffModal] = useState(null);
  const [extensionDrafts, setExtensionDrafts] = useState({});
  const [extensionNotice, setExtensionNotice] = useState('');
  const [submittingTrialId, setSubmittingTrialId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [dataState, setDataState] = useState({ status: 'loading', data: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    setDataState({ status: 'loading', data: null, error: '' });

    Promise.resolve()
      .then(() => dataLoader(monthKey))
      .then((data) => {
        if (cancelled) return;
        setDataState({ status: data ? 'ready' : 'empty', data, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        setDataState({ status: 'error', data: null, error: error?.message || '未知数据异常' });
      });

    return () => {
      cancelled = true;
    };
  }, [dataLoader, monthKey, reloadKey]);

  const snapshot = dataState.data;
  const distributionTotal = snapshot?.distribution?.reduce((sum, item) => sum + Number(item.count || 0), 0) ?? 0;
  const distributionAmountTotal = snapshot?.distribution?.reduce((sum, item) => sum + Number(item.expectedAmountWan || 0), 0) ?? 0;
  const distributionOption = useMemo(
    () => snapshot && distributionTotal > 0
      ? buildDistributionOption({ snapshot, metric: distributionMetric, selectedChannel: distributionChannel, tokens })
      : null,
    [snapshot, distributionMetric, distributionChannel, tokens, distributionTotal],
  );
  const chartEvents = useMemo(() => ({
    click: (params) => {
      if (params?.seriesType !== 'pie' || !params?.data?.key) return;
      setDistributionChannel((current) => current === params.data.key ? null : params.data.key);
      setVersionBreakdownOpen(true);
    },
  }), []);

  function handleMonthChange(nextMonthKey) {
    if (nextMonthKey === monthKey) return;
    setDistributionChannel(null);
    setStaffChannel('');
    setStaffModal(null);
    setExtensionStatusFilter('all');
    setExtensionNotice('');
    setDataState({ status: 'loading', data: null, error: '' });
    setMonthKey(nextMonthKey);
  }

  function handleExtensionDraftChange(trialId, value) {
    setExtensionDrafts((current) => ({ ...current, [trialId]: value }));
  }

  async function handleExtendTrial(trialId) {
    const days = Number(extensionDrafts[trialId] ?? 7);
    if (!canWriteBusinessData) {
      setExtensionNotice('当前账号没有业务数据写入权限');
      return;
    }
    if (!snapshot?.canExtend) {
      setExtensionNotice('历史月份不可修改，请切回本月办理延期');
      return;
    }
    const candidate = snapshot.extensionCandidates.find((item) => item.id === trialId);
    setSubmittingTrialId(trialId);
    try {
      const result = await saveTrialExtension({
        trialId,
        additionalDays: days,
        reason: '交付看板申请延期',
      });
      setExtensionDrafts((current) => ({ ...current, [trialId]: 7 }));
      setExtensionNotice(`${candidate?.customerName || '试用用户'}已写入延期 ${days} 天，新到期日 ${result.extension.expiryDate}`);
      setReloadKey((key) => key + 1);
    } catch (error) {
      setExtensionNotice(error?.message || '延期处理失败');
    } finally {
      setSubmittingTrialId('');
    }
  }

  const conversionRows = snapshot?.channelConversion ?? [];
  const selectedStaffChannelRow = snapshot?.distribution?.find((item) => item.key === staffChannel);
  const selectedStaffChannelName = selectedStaffChannelRow?.name
    ?? conversionRows.find((item) => item.channelKey === staffChannel)?.name
    ?? '';
  const selectedStaffLoads = staffChannel
    ? snapshot?.staffLoadsByChannel?.[staffChannel] ?? []
    : [];
  const selectedAssignedCount = selectedStaffLoads
    .reduce((sum, row) => sum + Number(row.currentAssigned || 0), 0);
  const selectedUnassignedOwners = selectedStaffChannelRow?.unassignedOwners ?? 0;
  const conversionBehaviorTotal = conversionRows.reduce((sum, row) => sum + Number(row.trialBehaviorUsers || 0), 0);
  const conversionClosedTotal = conversionRows.reduce((sum, row) => sum + Number(row.closedDeals || 0), 0);
  const capacityLimit = snapshot?.capacityLimit || DELIVERY_CAPACITY_LIMIT;

  return (
    <section className="dlv-panel" aria-labelledby="delivery-dashboard-title">
      <PageHeader
        monthKey={monthKey}
        monthOptions={snapshot?.monthOptions || PRESALE_TRIAL_MONTH_OPTIONS}
        onMonthChange={handleMonthChange}
        loading={dataState.status === 'loading'}
        updatedAt={snapshot?.updatedAt}
        asOfDate={snapshot?.asOfDate}
        containsSeedData={snapshot?.containsSeedData}
      />

      {dataState.status === 'loading' && <LoadingView />}
      {dataState.status === 'error' && (
        <DataState status="error" error={dataState.error} onRetry={() => setReloadKey((key) => key + 1)} />
      )}
      {(dataState.status === 'empty' || (dataState.status === 'ready' && !snapshot?.hasData)) && (
        <DataState status="empty" />
      )}

      {dataState.status === 'ready' && snapshot?.hasData && (
        <>
          <div className="dlv-kpi-grid" aria-label="整体试用情况">
            <KpiCard
              label="当前试用用户"
              value={formatInt(snapshot.kpis.currentTrials)}
              unit="个"
              helper={`历史延续${formatInt(snapshot.kpis.historicalCarryover)} · 本月在试${formatInt(snapshot.kpis.currentMonthActiveTrials)}`}
            />
            <KpiCard
              label="试用转化率"
              value={formatPct(snapshot.kpis.conversionRate)}
              helper={`成交 ${formatInt(snapshot.kpis.convertedCustomers)} / 有试用行为 ${formatInt(snapshot.kpis.conversionCohort)}个`}
              tone="good"
            />
            <KpiCard
              label="总预计成交金额"
              value={(Number(snapshot.kpis.expectedAmountWan) || 0).toFixed(2)}
              unit="万"
              helper={`${formatInt(snapshot.kpis.pricedForecastUserCount)}个本月到期用户按版本计价`}
              tone="warn"
            />
            <KpiCard
              label="风险及超期用户"
              value={formatInt(snapshot.kpis.urgentRisk)}
              unit="个"
              helper={`${formatInt(snapshot.kpis.nearDeadline)}个临期 · ${formatInt(snapshot.kpis.overdue)}个超期`}
              tone="risk"
            />
            <KpiCard
              label="平均试用周期"
              value={(Number(snapshot.kpis.averageTrialDays) || 0).toFixed(1)}
              unit="天"
              helper={`${formatInt(snapshot.kpis.averageTrialCustomerCount)}个本月成交用户 · 结束点为成交日`}
              tone="good"
            />
          </div>

          <ComparisonBand
            rows={snapshot.comparisonRows}
            monthLabel={snapshot.monthLabel}
            previousMonthLabel={snapshot.previousMonthLabel}
          />

          <div className="dlv-overview-grid">
            <Panel
              className="dlv-card--distribution"
              title="当前试用用户分布"
              subtitle="当前试用用户渠道构成"
              onTitleClick={() => setVersionBreakdownOpen((current) => !current)}
              expanded={versionBreakdownOpen}
              actions={(
                <Segmented
                  options={DISTRIBUTION_OPTIONS}
                  value={distributionMetric}
                  onChange={setDistributionMetric}
                />
              )}
            >
              {distributionOption ? (
                <div className="dlv-distribution-body">
                  <div className="dlv-ring-wrap">
                    <EChart option={distributionOption} onEvents={chartEvents} style={{ height: '100%' }} />
                    <div className="dlv-ring-center" aria-label={distributionMetric === 'amount' ? `${formatWan(snapshot.kpis.expectedAmountWan)}本月预计` : `${formatInt(distributionTotal)}个当前试用`}>
                      <strong>{distributionMetric === 'amount' ? formatWan(snapshot.kpis.expectedAmountWan) : `${formatInt(distributionTotal)}个`}</strong>
                      <span>{distributionMetric === 'amount' ? '本月预计' : '当前试用'}</span>
                    </div>
                  </div>
                  <div className="dlv-distribution-legend">
                    {snapshot.distribution.map((item, index) => {
                      const color = [tokens.accentMid, tokens.semanticCapacity, tokens.chartCyan, tokens.semanticGoal][index % 4];
                      const activeValue = distributionMetric === 'amount' ? item.expectedAmountWan : item.count;
                      const activeTotal = distributionMetric === 'amount' ? distributionAmountTotal : distributionTotal;
                      return (
                        <button
                          className={`dlv-legend-row${item.key === distributionChannel ? ' is-selected' : ''}`}
                          type="button"
                          aria-pressed={item.key === distributionChannel}
                          onClick={() => {
                            setDistributionChannel((current) => current === item.key ? null : item.key);
                            setVersionBreakdownOpen(true);
                          }}
                          key={item.key}
                        >
                          <span className="dlv-legend-swatch" style={{ background: color }} aria-hidden="true" />
                          <span className="dlv-legend-name">{item.name}</span>
                          <b>{distributionMetric === 'amount' ? formatWan(activeValue) : `${formatInt(activeValue)}个`}</b>
                          <em>{formatPct(ratio(activeValue, activeTotal))}</em>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : <EmptyBlock text="该月暂无可用的渠道分布数据" />}
            </Panel>

            <Panel
              className="dlv-card--stage"
              title="试用阶段与风险"
              subtitle={`在办总数 ${formatInt(snapshot.kpis.operationalTrials)}个 · 临期与超期统一覆盖阶段状态`}
            >
              {snapshot.stages.length ? (
                <>
                  <div
                    className="dlv-stage-progress"
                    role="img"
                    aria-label={snapshot.stages.map((stage) => `${stage.name}${formatInt(stage.count)}个`).join('，')}
                  >
                    {snapshot.stages.map((stage) => (
                      <span
                        className={`dlv-stage-segment dlv-stage-segment--${safeTone(stage.tone)}`}
                        style={{ flexGrow: Math.max(0, Number(stage.count) || 0) }}
                        key={stage.key}
                      />
                    ))}
                  </div>
                  <div className="dlv-stage-labels">
                    {snapshot.stages.map((stage) => (
                      <div key={stage.key}>
                        <span>{stage.name}</span>
                        <b>{formatInt(stage.count)}</b>
                      </div>
                    ))}
                  </div>
                </>
              ) : <EmptyBlock text="该月暂无试用阶段数据" />}

              <div className="dlv-risk-list" aria-label="试用风险提醒">
                {snapshot.riskAlerts.map((alert) => (
                  <div className="dlv-risk-row" key={alert.key}>
                    <span className={`dlv-risk-icon dlv-risk-icon--${safeTone(alert.tone)}`} aria-hidden="true" />
                    <p>{alert.text}</p>
                    <span className="dlv-risk-arrow" aria-hidden="true">›</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          {versionBreakdownOpen && (
            <DistributionDetailPanel
              snapshot={snapshot}
              selectedChannel={distributionChannel}
              onClearChannel={() => setDistributionChannel(null)}
            />
          )}

          <ExtensionPanel
            snapshot={snapshot}
            canWriteBusinessData={canWriteBusinessData}
            statusFilter={extensionStatusFilter}
            onStatusFilterChange={setExtensionStatusFilter}
            extensionDrafts={extensionDrafts}
            extensionNotice={extensionNotice}
            onDraftChange={handleExtensionDraftChange}
            onExtend={handleExtendTrial}
            submittingTrialId={submittingTrialId}
          />

          <section className="dlv-operations" aria-labelledby="delivery-operations-title">
            <header className="dlv-operations-head">
              <div>
                <h3 id="delivery-operations-title">交付执行明细</h3>
                <p>同屏核对转化效率与配置承载，快速定位渠道和人员风险</p>
              </div>
            </header>

            <div className="dlv-operations-grid">
              <section className="dlv-operation-pane dlv-operation-pane--conversion" aria-labelledby="delivery-conversion-title">
                <header className="dlv-operation-pane-head">
                  <div>
                    <h4 id="delivery-conversion-title">按渠道试用转化率</h4>
                    <p>本月有试用行为用户完成成交 {formatInt(conversionClosedTotal)} / {formatInt(conversionBehaviorTotal)}个 · 点击渠道查看配置人员</p>
                  </div>
                </header>

                {conversionRows.length ? (
                  <div className="dlv-conversion-list" role="list" aria-label="按渠道试用行为转化明细">
                    {conversionRows.map((row) => (
                      <article
                        className={`dlv-conversion-row${row.channelKey === staffChannel ? ' is-selected' : ''}`}
                        role="listitem"
                        key={row.key}
                      >
                        <button
                          className="dlv-row-hit"
                          type="button"
                          aria-pressed={row.channelKey === staffChannel}
                          aria-controls="delivery-staff-pane"
                          aria-label={`${row.name}渠道，查看配置人员完成情况`}
                          onClick={() => {
                            setStaffChannel((current) => current === row.channelKey ? '' : row.channelKey);
                            setStaffModal(null);
                          }}
                        />
                        <div className="dlv-detail-row__top">
                          <div className="dlv-detail-row__identity">
                            <b>{row.name}</b>
                            <span className={`dlv-status dlv-status--${safeTone(row.statusTone)}`}>{row.status}</span>
                          </div>
                          <strong className="dlv-money">{formatWan(row.expectedAmountWan)}</strong>
                        </div>
                        <dl className="dlv-detail-metrics dlv-detail-metrics--conversion">
                          <div><dt>当前试用</dt><dd>{formatInt(row.currentTrials)}个</dd></div>
                          <div><dt>成交 / 本月试用行为</dt><dd>{formatInt(row.closedDeals)} / {formatInt(row.trialBehaviorUsers)}个</dd></div>
                          <div><dt>转化率</dt><dd>{formatPct(row.conversionRate)}</dd></div>
                        </dl>
                      </article>
                    ))}
                  </div>
                ) : <EmptyBlock text="当前筛选下暂无转化数据" />}
              </section>

              <section className="dlv-operation-pane dlv-operation-pane--staff" id="delivery-staff-pane" aria-labelledby="delivery-staff-title" aria-live="polite">
                <header className="dlv-operation-pane-head">
                  <div>
                    <h4 id="delivery-staff-title">配置人员完成情况</h4>
                    <p>
                      {selectedStaffChannelName
                        ? `${selectedStaffChannelName} · 在办已分配 ${formatInt(selectedAssignedCount)}个 · 未分配人员 ${formatInt(selectedUnassignedOwners)}个`
                        : '由左侧渠道联动 · 默认不选择'}
                    </p>
                  </div>
                </header>

                {!staffChannel ? (
                  <EmptyBlock text="请点击左侧渠道查看对应人员完成情况" />
                ) : selectedStaffLoads.length ? (
                  <>
                    <div className="dlv-staff-list" role="list" aria-label="配置人员完成情况明细">
                      {selectedStaffLoads.map((row) => (
                        <article className="dlv-staff-row" role="listitem" key={row.key}>
                          <button
                            className="dlv-row-hit"
                            type="button"
                            aria-haspopup="dialog"
                            aria-label={`查看${row.name}负责的${formatInt(row.customers.length)}个客户`}
                            onClick={(event) => setStaffModal({ staff: row, returnFocusElement: event.currentTarget })}
                          />
                          <div className="dlv-detail-row__top">
                            <div className="dlv-detail-row__identity">
                              <b>{row.name}</b>
                              <span className={`dlv-status dlv-status--${safeTone(row.loadTone)}`}>{row.loadStatus}</span>
                            </div>
                            <div className="dlv-staff-row__actions">
                              <strong>{formatInt(row.configurationCompleted)} / {formatInt(row.monthlyTotal)} 本月接手完成</strong>
                              <span className="dlv-staff-row__customer-cue">{formatInt(row.customers.length)}个客户<AppIcon name="chevronRight" size={13} /></span>
                            </div>
                          </div>
                          <div
                            className="dlv-load-bar"
                            role="progressbar"
                            aria-label={`${row.name}交付配置完成率`}
                            aria-valuemin="0"
                            aria-valuemax="100"
                            aria-valuenow={Math.min(100, Math.max(0, Number(row.completionRate) || 0))}
                            aria-valuetext={`${row.configurationCompleted}个已完成，共${row.monthlyTotal}个，完成率${formatPct(row.completionRate)}`}
                          >
                            <span style={{ width: `${Math.min(100, Math.max(0, Number(row.completionRate) || 0))}%` }} />
                          </div>
                          <dl className="dlv-detail-metrics dlv-detail-metrics--staff">
                            <div><dt>当前负责 / 容量</dt><dd>{formatInt(row.currentAssigned)} / {formatInt(capacityLimit)}个</dd></div>
                            <div><dt>已转化</dt><dd>{formatInt(row.converted)}个</dd></div>
                            <div><dt>风险及超期</dt><dd className={row.riskOverdue > 0 ? 'dlv-overdue' : ''}>{formatInt(row.riskOverdue)}个</dd></div>
                            <div><dt>预计金额</dt><dd className="dlv-money">{formatWan(row.expectedAmountWan)}</dd></div>
                          </dl>
                        </article>
                      ))}
                    </div>
                    <p className="dlv-load-note">进度条按“本月接手且三项配置均在接手后完成”计算；状态标签按当前负责数 / {formatInt(capacityLimit)}单容量判断</p>
                  </>
                ) : <EmptyBlock text="该渠道暂无配置人员完成情况" />}
              </section>
            </div>
          </section>
          {staffModal && (
            <StaffCustomerModal
              staff={staffModal.staff}
              channelName={selectedStaffChannelName}
              returnFocusElement={staffModal.returnFocusElement}
              onClose={() => setStaffModal(null)}
            />
          )}
        </>
      )}
    </section>
  );
}
