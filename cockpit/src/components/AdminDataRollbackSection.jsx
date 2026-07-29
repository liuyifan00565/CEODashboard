import { useCallback, useEffect, useMemo, useState } from 'react';
import { authAwareFetch } from '../lib/auth';
import AccessibleDialog from './AccessibleDialog';

const PRESERVED_LABELS = {
  external_compute: '外部积分数据',
  compute: '外部积分数据',
  accounts: '账号',
  sessions: '会话',
  audit: '审计记录',
  migrations: '迁移记录',
  configuration: '基础资料',
  dimensions: '基础资料',
};

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function formatCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? count.toLocaleString('zh-CN') : '0';
}

function preservedLabel(value) {
  return PRESERVED_LABELS[value] || String(value || '').trim();
}

export default function AdminDataRollbackSection({ onDataChanged }) {
  const [sourceState, setSourceState] = useState('loading');
  const [source, setSource] = useState(null);
  const [sectionMessage, setSectionMessage] = useState('');
  const [previewState, setPreviewState] = useState('idle');
  const [preview, setPreview] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [executeState, setExecuteState] = useState('idle');
  const [executeMessage, setExecuteMessage] = useState('');
  const [executionUnresolved, setExecutionUnresolved] = useState(false);

  const confirmation = preview?.confirmation || source?.confirmation || '';
  const preserved = useMemo(() => (
    Array.from(new Set((source?.preserved || []).map(preservedLabel).filter(Boolean)))
  ), [source?.preserved]);

  const loadStatus = useCallback(async () => {
    setSourceState('loading');
    setSectionMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/rollback/status');
      const body = await responseJson(response);
      if (!response.ok) throw new Error(body?.error || body?.message || `恢复点检查失败（${response.status}）`);
      setSource(body);
      setSourceState(body?.ready === true ? 'ready' : 'blocked');
      setSectionMessage(body?.message || (body?.ready ? '隔离只读恢复源已校验，可以生成灾备差异预览。' : '没有可用且已校验的隔离只读恢复源。'));
    } catch (error) {
      setSource(null);
      setSourceState('error');
      setSectionMessage(error.message || '恢复点检查失败');
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  async function handlePreview() {
    if (sourceState !== 'ready' || executionUnresolved || previewState === 'loading') return;
    setPreviewState('loading');
    setSectionMessage('正在比较当前数据与备份恢复点…');
    try {
      const response = await authAwareFetch('/api/admin/data/rollback/preview', {
        method: 'POST',
      });
      const body = await responseJson(response);
      if (response.status === 409) {
        const conflictMessage = body?.error || body?.message || '恢复点或当前数据已变化，请重新检查后生成预览。';
        setPreview(null);
        setPreviewState('error');
        setSectionMessage(conflictMessage);
        await loadStatus();
        setPreviewState('error');
        setSectionMessage(conflictMessage);
        return;
      }
      if (!response.ok) throw new Error(body?.error || body?.message || `回退预览失败（${response.status}）`);
      if (!body?.previewId || !body?.confirmation) throw new Error('服务端未返回完整的回退预览，已阻止执行。');
      setPreview(body);
      setPreviewState('ready');
      setSectionMessage('差异预览已生成；核对无误后再执行回退。');
      setPassword('');
      setPhrase('');
      setExecuteState('idle');
      setExecuteMessage('');
      setDialogOpen(true);
    } catch (error) {
      setPreview(null);
      setPreviewState('error');
      setSectionMessage(error.message || '回退预览失败');
    }
  }

  function closeDialog() {
    if (executeState === 'submitting') return;
    setDialogOpen(false);
    setPassword('');
    setPhrase('');
    setPreview(null);
    setPreviewState('idle');
    if (executeState === 'unknown') {
      setExecutionUnresolved(true);
      setSectionMessage('上次回退请求的结果无法确认。为防止重复执行，已暂停再次回退；请刷新页面并核对审计记录。');
      return;
    }
    setExecuteState('idle');
    setExecuteMessage('');
  }

  async function handleExecute(event) {
    event.preventDefault();
    if (executionUnresolved || executeState === 'submitting' || executeState === 'unknown' || executeState === 'expired') return;
    if (!preview?.previewId || phrase !== confirmation) {
      setExecuteState('error');
      setExecuteMessage(`请完整输入“${confirmation}”`);
      return;
    }

    setExecuteState('submitting');
    setExecuteMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/rollback/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previewId: preview.previewId, password, confirmation: phrase }),
      });
      const body = await responseJson(response);
      if (response.status === 409) {
        setPreview(null);
        setPreviewState('error');
        setExecuteState('expired');
        setExecuteMessage(body?.error || body?.message || '预览已失效，未执行回退。请关闭后重新生成预览。');
        return;
      }
      if ([408, 425, 429].includes(response.status) || response.status >= 500) {
        setExecuteState('unknown');
        setExecutionUnresolved(true);
        setExecuteMessage('服务端结果无法确认，请勿重复执行；请刷新页面并核对审计记录。');
        return;
      }
      if (!response.ok) {
        setExecuteState('error');
        setExecuteMessage(body?.error || body?.message || `业务数据回退失败（${response.status}）`);
        return;
      }
      if (body?.ok !== true || body?.previewId !== preview.previewId || !body?.auditId) {
        setExecuteState('unknown');
        setExecutionUnresolved(true);
        setExecuteMessage('服务端返回不完整，回退结果无法确认。请勿重复执行，并刷新页面核对审计记录。');
        return;
      }
      setExecuteState('success');
      setExecuteMessage(body?.message || `已将业务数据恢复到 ${source?.cutoffLabel || source?.rollbackMonthLabel || '备份恢复点'}；外部积分与基础资料未改变。`);
      onDataChanged?.();
      await loadStatus();
    } catch (error) {
      setExecuteState('unknown');
      setExecutionUnresolved(true);
      setExecuteMessage(error?.message
        ? `请求结果无法确认（${error.message}）。请勿重复执行，并刷新页面核对审计记录。`
        : '请求结果无法确认，请勿重复执行；请刷新页面并核对审计记录。');
    }
  }

  const summary = preview?.summary || {};
  const tables = Array.isArray(preview?.tables) ? preview.tables : [];
  const canExecute = executeState !== 'submitting'
    && executeState !== 'unknown'
    && executeState !== 'expired'
    && Boolean(preview?.previewId)
    && Boolean(password)
    && Boolean(confirmation)
    && phrase === confirmation;

  return (
    <>
      <section className="adm-surface adm-rollback-zone" aria-labelledby="admin-rollback-title">
        <div className="adm-section-head">
          <div>
            <h3 id="admin-rollback-title">灾难恢复：恢复到上月月末</h3>
            <p>仅用于整批经营数据严重损坏；执行后，上月月末之后的全部业务变更都会丢失，包括正确录入的数据。</p>
          </div>
          <div className="adm-section-actions">
            <span className={`adm-status${sourceState === 'ready' && !executionUnresolved ? ' adm-status--ok' : sourceState === 'loading' ? '' : ' adm-status--risk'}`}>
              {executionUnresolved ? '结果待核对' : sourceState === 'loading' ? '检查灾备恢复点…' : sourceState === 'ready' ? '恢复点可用' : '暂不可恢复'}
            </span>
            {sourceState === 'ready' ? (
              <button className="adm-btn adm-btn--primary" type="button" onClick={handlePreview} disabled={previewState === 'loading' || executionUnresolved}>
                {executionUnresolved ? '已暂停再次恢复' : previewState === 'loading' ? '正在生成预览…' : '预览全库恢复影响'}
              </button>
            ) : (
              <button className="adm-btn" type="button" onClick={loadStatus} disabled={sourceState === 'loading'}>重新检查</button>
            )}
          </div>
        </div>

        <dl className="adm-rollback-meta" aria-live="polite">
          <div><dt>影响范围</dt><dd>{source?.currentMonthLabel ? `${source.currentMonthLabel}及之后的业务变更` : '等待服务端确认'}</dd></div>
          <div><dt>恢复到</dt><dd>{source?.cutoffLabel || source?.rollbackMonthLabel || '尚无有效恢复点'}</dd></div>
          <div><dt>备份标识</dt><dd>{source?.sourceId || '—'}</dd></div>
        </dl>

        <p className="adm-rollback-preserved">
          <strong>明确保留：</strong>{preserved.length ? preserved.join('、') : '外部积分数据、账号、会话、基础资料、审计及迁移记录'}
        </p>
        {sectionMessage && <p className={`adm-message adm-message--${executionUnresolved || previewState === 'error' || sourceState === 'error' || sourceState === 'blocked' ? 'error' : sourceState === 'ready' ? 'ready' : 'idle'}`} role={executionUnresolved || previewState === 'error' || sourceState === 'error' || sourceState === 'blocked' ? 'alert' : 'status'}>{sectionMessage}</p>}
      </section>

      <AccessibleDialog
        open={dialogOpen}
        title="确认恢复到上月月末"
        description={`将整批业务数据恢复到 ${source?.cutoffLabel || source?.rollbackMonthLabel || '上月月末恢复点'}。上月月末之后正确录入的数据也会丢失，请先核对差异，再验证当前超管密码。`}
        onClose={closeDialog}
        lockClose={executeState === 'submitting'}
      >
        <div className="adm-rollback-summary" aria-label="回退影响汇总">
          <div><strong>{formatCount(summary.removeAdded)}</strong><span>撤销本月新增</span></div>
          <div><strong>{formatCount(summary.restoreModified)}</strong><span>还原本月修改</span></div>
          <div><strong>{formatCount(summary.restoreDeleted)}</strong><span>恢复本月删除</span></div>
        </div>

        {tables.length > 0 && (
          <div className="adm-table-shell adm-table-shell--rollback">
            <table className="adm-table" aria-label="按业务表统计的回退差异">
              <thead><tr><th>业务表</th><th>撤销新增</th><th>还原修改</th><th>恢复删除</th></tr></thead>
              <tbody>
                {tables.map((row, index) => (
                  <tr key={row.table || row.label || index}>
                    <td><strong>{row.label || row.table || '未命名业务表'}</strong></td>
                    <td>{formatCount(row.removeAdded)}</td>
                    <td>{formatCount(row.restoreModified)}</td>
                    <td>{formatCount(row.restoreDeleted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="adm-rollback-warning" role="note">这是全库灾备恢复，不属于日数据的 30 天撤销；外部积分、账号、会话、基础资料、审计与迁移记录不参与恢复。</p>

        <form className="adm-form" onSubmit={handleExecute}>
          <label className="adm-field">
            <span>当前密码</span>
            <input data-autofocus className="adm-input" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={executeState === 'submitting' || executeState === 'unknown' || executeState === 'expired'} required />
          </label>
          <label className="adm-field">
            <span>输入确认短语“{confirmation}”</span>
            <input className="adm-input" value={phrase} onChange={(event) => setPhrase(event.target.value)} disabled={executeState === 'submitting' || executeState === 'unknown' || executeState === 'expired'} autoComplete="off" required />
          </label>
          {executeMessage && <p className={`adm-message adm-message--${executeState}`} role={executeState === 'success' ? 'status' : 'alert'}>{executeMessage}</p>}
          <footer className="adm-dialog__actions">
            {executeState === 'success' || executeState === 'unknown' || executeState === 'expired' ? (
              <button className="adm-btn" type="button" onClick={closeDialog}>关闭</button>
            ) : (
              <>
                <button className="adm-btn" type="button" onClick={closeDialog} disabled={executeState === 'submitting'}>取消</button>
                <button className="adm-btn adm-btn--danger" type="submit" disabled={!canExecute}>{executeState === 'submitting' ? '恢复中…' : `确认恢复到${source?.rollbackMonthLabel || '上月月末'}`}</button>
              </>
            )}
          </footer>
        </form>
      </AccessibleDialog>
    </>
  );
}
