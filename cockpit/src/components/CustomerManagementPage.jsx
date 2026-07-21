import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { loadCustomerManagement, normalizeCustomerManagementPayload } from '../data/customerManagement';
import './CustomerManagementPage.css';

const PAGE_SIZE = 20;
const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const LIFECYCLE_COPY = Object.freeze({
  active: { label: '试用中', tone: 'info' },
  trial: { label: '试用中', tone: 'info' },
  completed: { label: '试用完成', tone: 'neutral' },
  won: { label: '已转正', tone: 'good' },
  formal: { label: '已转正', tone: 'good' },
  converted: { label: '已转正', tone: 'good' },
  lost: { label: '已流失', tone: 'risk' },
  cancelled: { label: '已停止', tone: 'neutral' },
  stopped: { label: '已停止', tone: 'neutral' },
  refunded: { label: '已退款', tone: 'warn' },
  unknown: { label: '状态未知', tone: 'neutral' },
});

const MONEY_FORMATTER = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function displayText(value) {
  const text = String(value ?? '').trim();
  return text || '—';
}

function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? MONEY_FORMATTER.format(number) : '—';
}

function formatServiceStopped(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (value === true || value === 1 || /^(是|有|已|true|yes|y|1|停止)$/i.test(String(value).trim())) return '是';
  if (value === false || value === 0 || /^(否|无|未|false|no|n|0)$/i.test(String(value).trim())) return '否';
  return displayText(value);
}

function lifecycleMeta(value) {
  const raw = String(value || 'unknown').trim();
  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, '');
  const direct = LIFECYCLE_COPY[normalized];
  if (direct) return direct;
  if (/转正|成交|正式/.test(raw)) return { label: raw, tone: 'good' };
  if (/退款/.test(raw)) return { label: raw, tone: 'warn' };
  if (/流失|超期|风险/.test(raw)) return { label: raw, tone: 'risk' };
  if (/试用|配置|进行/.test(raw)) return { label: raw, tone: 'info' };
  return { label: raw || LIFECYCLE_COPY.unknown.label, tone: 'neutral' };
}

function LifecycleBadge({ value }) {
  const meta = lifecycleMeta(value);
  return <span className={`cm-status cm-status--${meta.tone}`}>{meta.label}</span>;
}

function normalizeSearchTerm(value) {
  return String(value || '').trim().toLocaleLowerCase('zh-CN');
}

function customerSearchText(customer) {
  return normalizeSearchTerm([
    customer.customerName,
    customer.lifecycleStatus,
    lifecycleMeta(customer.lifecycleStatus).label,
    customer.salesOwner,
    customer.configOwner,
    customer.openingDate,
    customer.trialExpiryDate,
    customer.purchasedVersion,
    ...customer.payments.flatMap((row) => [row.orderNo, row.purchaseType, row.version, row.salesOwner]),
    ...customer.refunds.flatMap((row) => [row.orderNo, row.salesOwner, row.reason]),
    ...customer.trials.flatMap((row) => [row.trialCode, row.status, row.salesOwner, row.configOwner]),
  ].filter(Boolean).join(' '));
}

function DetailEmpty({ children }) {
  return <p className="cm-detail-empty">{children}</p>;
}

function PaymentDetails({ rows }) {
  if (!rows.length) return <DetailEmpty>暂无可展开的回款流水。</DetailEmpty>;
  return (
    <div className="cm-detail-table-wrap">
      <table className="cm-detail-table cm-detail-table--payments">
        <thead>
          <tr>
            <th>回款日期</th>
            <th>订单号</th>
            <th>购买类型</th>
            <th>版本</th>
            <th>销售</th>
            <th>备注</th>
            <th className="cm-align-right">回款金额</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{displayText(row.date)}</td>
              <td>{displayText(row.orderNo)}</td>
              <td>{displayText(row.purchaseType)}</td>
              <td>{displayText(row.version)}</td>
              <td>{displayText(row.salesOwner)}</td>
              <td>{displayText(row.note)}</td>
              <td className="cm-money cm-align-right">{formatMoney(row.amountYuan)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RefundDetails({ rows }) {
  if (!rows.length) return <DetailEmpty>暂无退款流水。</DetailEmpty>;
  return (
    <div className="cm-detail-table-wrap">
      <table className="cm-detail-table cm-detail-table--refunds">
        <thead>
          <tr>
            <th>退款日期</th>
            <th>原回款日期</th>
            <th>订单号</th>
            <th>销售</th>
            <th>+1 管理</th>
            <th>退款原因</th>
            <th className="cm-align-right">退款金额</th>
            <th className="cm-align-right">扣销售提成</th>
            <th className="cm-align-right">扣管理提成</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{displayText(row.date)}</td>
              <td>{displayText(row.originalPaymentDate)}</td>
              <td>{displayText(row.orderNo)}</td>
              <td>{displayText(row.salesOwner)}</td>
              <td>{displayText(row.managerName)}</td>
              <td>{displayText(row.reason)}</td>
              <td className="cm-refund cm-align-right">{formatMoney(row.amountYuan)}</td>
              <td className="cm-align-right">{formatMoney(row.salesCommissionDeductionYuan)}</td>
              <td className="cm-align-right">{formatMoney(row.managerCommissionDeductionYuan)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TrialDetails({ rows }) {
  if (!rows.length) return <DetailEmpty>暂无试用转正明细。</DetailEmpty>;
  return (
    <div className="cm-detail-table-wrap">
      <table className="cm-detail-table cm-detail-table--trials">
        <thead>
          <tr>
            <th>试用编码</th>
            <th>状态</th>
            <th>开户日期</th>
            <th>试用开始</th>
            <th>试用到期</th>
            <th>销售</th>
            <th>配置负责人</th>
            <th>前配置员</th>
            <th>接手日期</th>
            <th>购买版本</th>
            <th>升级日期</th>
            <th>付款日期</th>
            <th>转接售中</th>
            <th>转化概率</th>
            <th>停止服务</th>
            <th>对接备注</th>
            <th className="cm-align-right">付款金额</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{displayText(row.trialCode)}</td>
              <td><LifecycleBadge value={row.status} /></td>
              <td>{displayText(row.openingDate)}</td>
              <td>{displayText(row.trialStartDate)}</td>
              <td>{displayText(row.trialExpiryDate)}</td>
              <td>{displayText(row.salesOwner)}</td>
              <td>{displayText(row.configOwner)}</td>
              <td>{displayText(row.previousConfigOwner)}</td>
              <td>{displayText(row.assignedDate)}</td>
              <td>{displayText(row.purchasedVersion)}</td>
              <td>{displayText(row.upgradeDate)}</td>
              <td>{displayText(row.paymentDate)}</td>
              <td>{displayText(row.transferDate)}</td>
              <td>{displayText(row.conversionProbability)}</td>
              <td>{formatServiceStopped(row.serviceStopped)}</td>
              <td>{displayText(row.note)}</td>
              <td className="cm-money cm-align-right">{formatMoney(row.paidAmountYuan)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CustomerDetailDialog({ selection, onClose }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const customer = selection?.customer;

  useEffect(() => {
    if (!customer) return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll(FOCUSABLE_SELECTOR) || []);
      if (!focusable.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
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
      selection?.returnFocusElement?.focus?.();
    };
  }, [customer, onClose, selection]);

  if (!customer || typeof document === 'undefined') return null;
  return createPortal(
    <div className="cm-dialog" role="presentation">
      <button className="cm-dialog__mask" type="button" aria-label="关闭用户详情" onClick={onClose} />
      <section
        className="cm-dialog__panel"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
      >
        <header className="cm-dialog__header">
          <div>
            <span>用户经营明细</span>
            <div className="cm-dialog__title-row">
              <h2 id={titleId}>{customer.customerName}</h2>
              <LifecycleBadge value={customer.lifecycleStatus} />
            </div>
            <p id={descriptionId}>按客户名关联的试用转正、销售回款与退款记录。</p>
          </div>
          <button ref={closeButtonRef} className="cm-icon-button" type="button" onClick={onClose} aria-label="关闭用户详情">×</button>
        </header>

        <div className="cm-dialog__body">
          <dl className="cm-detail-summary">
            <div><dt>销售</dt><dd>{displayText(customer.salesOwner)}</dd></div>
            <div><dt>配置负责人</dt><dd>{displayText(customer.configOwner)}</dd></div>
            <div><dt>开户 / 试用到期</dt><dd>{displayText(customer.openingDate)} / {displayText(customer.trialExpiryDate)}</dd></div>
            <div><dt>购买版本</dt><dd>{displayText(customer.purchasedVersion)}</dd></div>
            <div><dt>累计回款</dt><dd className="cm-money">{formatMoney(customer.cumulativePaymentYuan)}</dd></div>
            <div><dt>累计退款</dt><dd className="cm-refund">{formatMoney(customer.cumulativeRefundYuan)}</dd></div>
            <div><dt>净回款</dt><dd className={customer.netPaymentYuan < 0 ? 'cm-refund' : 'cm-money'}>{formatMoney(customer.netPaymentYuan)}</dd></div>
          </dl>

          <section className="cm-detail-section" aria-labelledby={`${titleId}-trials`}>
            <header><h3 id={`${titleId}-trials`}>试用转正明细</h3><span>{customer.trials.length} 条</span></header>
            <TrialDetails rows={customer.trials} />
          </section>
          <section className="cm-detail-section" aria-labelledby={`${titleId}-payments`}>
            <header><h3 id={`${titleId}-payments`}>销售回款明细</h3><span>{customer.payments.length} 条</span></header>
            <PaymentDetails rows={customer.payments} />
          </section>
          <section className="cm-detail-section" aria-labelledby={`${titleId}-refunds`}>
            <header><h3 id={`${titleId}-refunds`}>退款明细</h3><span>{customer.refunds.length} 条</span></header>
            <RefundDetails rows={customer.refunds} />
          </section>
        </div>
      </section>
    </div>,
    document.body,
  );
}

function LoadingState() {
  return (
    <div className="cm-data-state" role="status">
      <span className="cm-loading-dot" aria-hidden="true" />
      <div><b>正在加载全量用户</b><p>正在关联试用、回款与退款明细。</p></div>
    </div>
  );
}

export default function CustomerManagementPage({ dataLoader = loadCustomerManagement }) {
  const [dataState, setDataState] = useState({ status: 'loading', rows: [], total: 0, updatedAt: '', error: '' });
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [selection, setSelection] = useState(null);
  const closeCustomerDetail = useCallback(() => setSelection(null), []);

  useEffect(() => {
    let cancelled = false;
    setDataState((current) => ({ ...current, status: 'loading', error: '' }));
    Promise.resolve(dataLoader())
      .then((payload) => {
        if (cancelled) return;
        const normalized = normalizeCustomerManagementPayload(payload);
        setDataState({ status: 'ready', rows: normalized.rows, total: normalized.total, updatedAt: normalized.updatedAt, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        setDataState({ status: 'error', rows: [], total: 0, updatedAt: '', error: error?.message || '全量用户数据加载失败' });
      });
    return () => {
      cancelled = true;
    };
  }, [dataLoader, reloadKey]);

  const normalizedTerm = normalizeSearchTerm(searchTerm);
  const filteredRows = useMemo(() => (
    normalizedTerm
      ? dataState.rows.filter((customer) => customerSearchText(customer).includes(normalizedTerm))
      : dataState.rows
  ), [dataState.rows, normalizedTerm]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const rangeStart = pageRows.length ? (safePage - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = pageRows.length ? rangeStart + pageRows.length - 1 : 0;

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  function handleSearchChange(event) {
    setSearchTerm(event.target.value);
    setPage(1);
  }

  return (
    <main className="cm-page" aria-labelledby="cm-page-title">
      <section className="cm-header">
        <div className="cm-header__main">
          <div className="cm-title-block">
            <span>客户经营数据</span>
            <h2 id="cm-page-title">客户概览</h2>
            <p>客户的试用转正、销售回款和退款聚合视图；客户、回款、退款导入请到数据维护的"客户业务工作簿"。</p>
          </div>
          <div className="cm-header__meta">
            <b>{dataState.total.toLocaleString('zh-CN')}</b>
            <span>已关联用户{dataState.updatedAt ? ` · 更新 ${dataState.updatedAt}` : ''}</span>
          </div>
        </div>
        <div className="cm-toolbar">
          <label className="cm-search">
            <span className="cm-search__label">搜索用户</span>
            <input
              type="search"
              value={searchTerm}
              onChange={handleSearchChange}
              placeholder="客户名、销售、配置负责人、版本或订单号"
              aria-controls="cm-customer-table"
            />
            {searchTerm && <button type="button" onClick={() => { setSearchTerm(''); setPage(1); }} aria-label="清除搜索">清除</button>}
          </label>
          <span className="cm-result-count" role="status" aria-live="polite">
            {rangeStart}-{rangeEnd} / {filteredRows.length.toLocaleString('zh-CN')} 条
          </span>
        </div>
      </section>

      {dataState.status === 'loading' && <LoadingState />}
      {dataState.status === 'error' && (
        <div className="cm-data-state cm-data-state--error" role="alert">
          <span className="cm-error-mark" aria-hidden="true">!</span>
          <div><b>客户概览加载失败</b><p>{dataState.error}</p></div>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)}>重新加载</button>
        </div>
      )}

      {dataState.status === 'ready' && (
        <section className="cm-table-panel" aria-label="客户概览列表">
          <div className="cm-table-scroll">
            <table className="cm-table" id="cm-customer-table">
              <thead>
                <tr>
                  <th>客户名</th>
                  <th>生命周期</th>
                  <th>销售</th>
                  <th>配置负责人</th>
                  <th>开户日期</th>
                  <th>试用到期</th>
                  <th>购买版本</th>
                  <th className="cm-align-right">累计回款</th>
                  <th className="cm-align-right">累计退款</th>
                  <th className="cm-align-right">净回款</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <button
                        className="cm-customer-link"
                        type="button"
                        onClick={(event) => setSelection({ customer, returnFocusElement: event.currentTarget })}
                        aria-haspopup="dialog"
                        aria-label={`查看${customer.customerName}的用户详情`}
                      >
                        <b>{customer.customerName}</b><span>查看明细</span>
                      </button>
                    </td>
                    <td><LifecycleBadge value={customer.lifecycleStatus} /></td>
                    <td>{displayText(customer.salesOwner)}</td>
                    <td>{displayText(customer.configOwner)}</td>
                    <td>{displayText(customer.openingDate)}</td>
                    <td>{displayText(customer.trialExpiryDate)}</td>
                    <td>{displayText(customer.purchasedVersion)}</td>
                    <td className="cm-money cm-align-right">{formatMoney(customer.cumulativePaymentYuan)}</td>
                    <td className="cm-refund cm-align-right">{formatMoney(customer.cumulativeRefundYuan)}</td>
                    <td className={`cm-align-right ${customer.netPaymentYuan < 0 ? 'cm-refund' : 'cm-money'}`}>{formatMoney(customer.netPaymentYuan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!pageRows.length && (
            <div className="cm-empty-state">
              <b>{searchTerm ? '没有匹配的用户' : '暂无用户数据'}</b>
              <span>{searchTerm ? '请尝试客户名、负责人、版本或订单号。' : '导入业务 Excel 后，用户会按客户名汇总到这里。'}</span>
            </div>
          )}

          <footer className="cm-pagination" aria-label="全量用户分页">
            <span>每页 {PAGE_SIZE} 条</span>
            <div>
              <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={safePage <= 1}>上一页</button>
              <b><span className="cm-sr-only">当前页</span>{safePage} / {pageCount}</b>
              <button type="button" onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={safePage >= pageCount}>下一页</button>
            </div>
          </footer>
        </section>
      )}

      <CustomerDetailDialog selection={selection} onClose={closeCustomerDetail} />
    </main>
  );
}
