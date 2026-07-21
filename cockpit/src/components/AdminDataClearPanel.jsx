import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ADMIN_DATA_CLEAR_CONFIRMATION,
  ADMIN_DATA_CLEAR_GROUPS,
  isAdminDataClearPreviewComplete,
} from '../lib/adminDataClearSchema';
import { authAwareFetch } from '../lib/auth';
import AccessibleDialog from './AccessibleDialog';
import AdminDataRangeCalendar from './AdminDataRangeCalendar';

async function responseJson(response) {
  try { return await response.json(); } catch { return null; }
}

function orderedGroupKeys(keys) {
  const selected = new Set(keys);
  return ADMIN_DATA_CLEAR_GROUPS.filter((group) => selected.has(group.key)).map((group) => group.key);
}

function toggleGroup(setSelectedKeys, key) {
  setSelectedKeys((current) => orderedGroupKeys(
    current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
  ));
}

export default function AdminDataClearPanel({ onDataChanged }) {
  const [range, setRange] = useState({ startDate: '', endDate: '' });
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [previewStatus, setPreviewStatus] = useState('idle');
  const [preview, setPreview] = useState(null);
  const [previewMessage, setPreviewMessage] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [submitStatus, setSubmitStatus] = useState('idle');
  const [submitMessage, setSubmitMessage] = useState('');
  const [previewRevision, setPreviewRevision] = useState(0);
  const previewRequestRef = useRef(0);
  const { startDate, endDate } = range;

  useEffect(() => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setPreview(null);
    setPreviewMessage('');
    if (!startDate || !endDate || selectedKeys.length === 0) {
      setPreviewStatus('idle');
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    const isCurrentRequest = () => active && previewRequestRef.current === requestId;
    setPreviewStatus('loading');
    authAwareFetch('/api/admin/data/clear/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startDate,
        endDate,
        groupKeys: selectedKeys,
      }),
      cache: 'no-store',
      signal: controller.signal,
    }).then(async (response) => {
      const body = await responseJson(response);
      if (!isCurrentRequest()) return;
      if (!response.ok) throw new Error(body?.error || `删除预览失败（${response.status}）`);
      if (!isAdminDataClearPreviewComplete(body, { startDate, endDate }, selectedKeys)) throw new Error('删除预览数据不完整，请重新选择范围');
      if (!isCurrentRequest()) return;
      setPreview(body);
      if (!isCurrentRequest()) return;
      setPreviewStatus('ready');
    }).catch((error) => {
      if (!isCurrentRequest()) return;
      if (error.name === 'AbortError') return;
      setPreviewStatus('error');
      if (!isCurrentRequest()) return;
      setPreviewMessage(error.message || '删除预览失败');
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [startDate, endDate, selectedKeys, previewRevision]);

  const selectedGroups = useMemo(() => (
    ADMIN_DATA_CLEAR_GROUPS.filter((group) => selectedKeys.includes(group.key))
  ), [selectedKeys]);
  const hasMonthlyGroup = selectedGroups.some((group) => group.monthly);
  const currentPreview = isAdminDataClearPreviewComplete(preview, range, selectedKeys) ? preview : null;
  const previewIsCurrent = previewStatus === 'ready' && Boolean(currentPreview);
  const emptyPreview = previewIsCurrent && currentPreview.totalRows === 0;
  const canOpenDialog = previewIsCurrent && Number(currentPreview?.totalRows || 0) > 0;
  const canSubmit = canOpenDialog
    && submitStatus !== 'submitting'
    && Boolean(currentPreview?.previewToken)
    && Boolean(password)
    && phrase === ADMIN_DATA_CLEAR_CONFIRMATION;

  function handleDialogClose() {
    setPassword('');
    setPhrase('');
    setDialogOpen(false);
  }

  async function handleClear(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitStatus('submitting');
    setSubmitMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate: range.startDate,
          endDate: range.endDate,
          groupKeys: selectedKeys,
          password,
          confirmation: ADMIN_DATA_CLEAR_CONFIRMATION,
          previewToken: currentPreview.previewToken,
        }),
      });
      const body = await responseJson(response);
      if (!response.ok) {
        if (body?.code === 'INVALID_CURRENT_PASSWORD') setPassword('');
        if (body?.code === 'CLEAR_PREVIEW_STALE') {
          setPassword('');
          setPhrase('');
          setDialogOpen(false);
          setPreviewRevision((revision) => revision + 1);
        }
        throw new Error(body?.error || `清除失败（${response.status}）`);
      }
      setSubmitStatus('success');
      setSubmitMessage(`已清除 ${Number(body?.totalRows || 0).toLocaleString('zh-CN')} 行业务数据。`);
      setPassword('');
      setPhrase('');
      setPreviewRevision((revision) => revision + 1);
      onDataChanged?.();
    } catch (error) {
      setSubmitStatus('error');
      setSubmitMessage(error.message || '清除失败');
    }
  }

  return (
    <>
      <section className="adm-surface adm-danger-zone" aria-labelledby="admin-clear-title">
        <div className="adm-section-head">
          <div>
            <h3 id="admin-clear-title">按范围清空业务数据</h3>
            <p>只清除所选日期和类别，未选择的数据保留；适合处理边界明确的误导入或错误数据。</p>
          </div>
        </div>
        <div className="adm-clear-workspace">
          <AdminDataRangeCalendar value={range} onChange={setRange} disabled={submitStatus === 'submitting'} />
          <article className="adm-clear-card adm-clear-groups" aria-labelledby="admin-clear-groups-title">
            <header className="adm-clear-card__head">
              <div><h4 id="admin-clear-groups-title">选择业务数据</h4><p>可同时选择多个业务类别</p></div>
            </header>
            <div className="adm-clear-groups__grid">
              {ADMIN_DATA_CLEAR_GROUPS.map((group) => {
                const checked = selectedKeys.includes(group.key);
                const rows = Number(currentPreview?.groups?.find((item) => item.key === group.key)?.rows || 0);
                const unavailable = submitStatus === 'submitting';
                const stateClass = previewStatus === 'loading' && checked
                  ? ' is-loading'
                  : previewStatus === 'error' && checked ? ' is-error' : '';
                return (
                  <label className={`adm-clear-group${checked ? ' is-selected' : ''}${stateClass}${unavailable ? ' is-disabled' : ''}`} key={group.key}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={unavailable}
                      onChange={() => toggleGroup(setSelectedKeys, group.key)}
                    />
                    <span><strong>{group.label}</strong><small>{group.grainLabel}</small></span>
                    <b>{previewStatus === 'loading' && checked ? '统计中…' : `${rows.toLocaleString('zh-CN')} 行`}</b>
                  </label>
                );
              })}
            </div>
            <p className="adm-clear-groups__scope" role="note">
              业务目标会按所跨月份整月处理；外部同步算力事实及算力目标始终保留，不进入任何范围清除。
            </p>
          </article>
        </div>
        <footer className="adm-clear-summary">
          <div>
            <strong>{range.startDate && range.endDate ? `${range.startDate} 至 ${range.endDate}` : '请选择完整日期范围'}</strong>
            <span>{emptyPreview
              ? '所选范围暂无数据'
              : `${selectedKeys.length} 类数据 · 预计删除 ${Number(currentPreview?.totalRows || 0).toLocaleString('zh-CN')} 行`}</span>
            {hasMonthlyGroup && currentPreview?.months?.length > 0 && (
              <em>月度数据将按整月删除：{currentPreview.months.join('、')}</em>
            )}
            {previewMessage && <p className="adm-message adm-message--error" role="alert">{previewMessage}</p>}
          </div>
          <button
            className="adm-btn adm-btn--danger"
            type="button"
            disabled={!canOpenDialog}
            onClick={() => { setPassword(''); setPhrase(''); setSubmitStatus('idle'); setSubmitMessage(''); setDialogOpen(true); }}
          >清除所选数据</button>
        </footer>
      </section>

      <AccessibleDialog
        open={dialogOpen}
        title="确认清除所选业务数据"
        description="此操作无法在页面中撤销，请核对范围并验证当前超管密码。"
        onClose={handleDialogClose}
        lockClose={submitStatus === 'submitting'}
      >
        {submitStatus === 'success' ? (
          <>
            <p className="adm-message adm-message--success" role="status">{submitMessage}</p>
            <footer className="adm-dialog__actions">
              <button className="adm-btn" type="button" onClick={handleDialogClose}>关闭</button>
            </footer>
          </>
        ) : (
          <form className="adm-form" onSubmit={handleClear}>
            <dl className="adm-clear-confirmation">
              <div><dt>日期范围</dt><dd>{range.startDate} 至 {range.endDate}</dd></div>
              <div><dt>业务类别</dt><dd>{selectedGroups.map((group) => group.label).join('、')}</dd></div>
              {hasMonthlyGroup && currentPreview?.months?.length > 0 && (
                <div><dt>整月删除月份</dt><dd>{currentPreview.months.join('、')}</dd></div>
              )}
              {selectedGroups.map((group) => {
                const rows = Number(currentPreview?.groups?.find((item) => item.key === group.key)?.rows || 0);
                return <div key={group.key}><dt>{group.label}</dt><dd>{rows.toLocaleString('zh-CN')} 行</dd></div>;
              })}
              <div className="adm-clear-confirmation__total"><dt>预计删除</dt><dd>{Number(currentPreview?.totalRows || 0).toLocaleString('zh-CN')} 行</dd></div>
            </dl>
            <label className="adm-field">
              <span>当前密码</span>
              <input data-autofocus className="adm-input" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={submitStatus === 'submitting'} required />
            </label>
            <label className="adm-field">
              <span>输入确认短语“{ADMIN_DATA_CLEAR_CONFIRMATION}”</span>
              <input className="adm-input" value={phrase} onChange={(event) => setPhrase(event.target.value)} disabled={submitStatus === 'submitting'} autoComplete="off" required />
            </label>
            {submitMessage && <p className={`adm-message adm-message--${submitStatus}`} role={submitStatus === 'error' ? 'alert' : 'status'}>{submitMessage}</p>}
            <footer className="adm-dialog__actions">
              <button className="adm-btn" type="button" onClick={handleDialogClose} disabled={submitStatus === 'submitting'}>取消</button>
              <button className="adm-btn adm-btn--danger" type="submit" disabled={!canSubmit}>{submitStatus === 'submitting' ? '清除中…' : '确认清除'}</button>
            </footer>
          </form>
        )}
      </AccessibleDialog>
    </>
  );
}
