import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ADMIN_DATA_SHEET_NAMES,
  EMPTY_FULL_IMPORT_WORKBOOK_CODE,
  EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
  WORKBOOK_TEMPLATE_VERSION,
  countAdminDataBusinessRows,
  validateAdminDataWorkbookMatrices,
} from '../lib/adminDataWorkbookSchema';
import { authAwareFetch } from '../lib/auth';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import AccessibleDialog from './AccessibleDialog';
import AdminDataRollbackSection from './AdminDataRollbackSection';
import './AdminSystem.css';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const CLEAR_CONFIRMATION = '清空全部业务数据';
const DAILY_DATASET_LABELS = {
  revenue_daily: '回款日报',
  revenue_order: '回款订单',
  opening_daily: '开户日报',
  version_sales_daily: '版本销售',
  renewal_daily: '续费日报',
  delivery_order: '交付订单',
};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function AdminDataPage({ user, onDataChanged, onComputeSyncComplete }) {
  const canImport = hasPermission(user, PERMISSIONS.BULK_IMPORT);
  const canClear = hasPermission(user, PERMISSIONS.CLEAR_DATA);
  const canSyncCompute = hasPermission(user, PERMISSIONS.WRITE_BUSINESS_DATA);
  const fileInputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [overwriteConfirmOpen, setOverwriteConfirmOpen] = useState(false);
  const [overwriteImpact, setOverwriteImpact] = useState(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearPassword, setClearPassword] = useState('');
  const [clearPhrase, setClearPhrase] = useState('');
  const [clearStatus, setClearStatus] = useState('idle');
  const [clearMessage, setClearMessage] = useState('');
  const [syncStatus, setSyncStatus] = useState('idle');
  const [syncMessage, setSyncMessage] = useState('');

  const totalRows = useMemo(() => (
    countAdminDataBusinessRows(preview?.rowCounts)
  ), [preview]);

  async function handleDownloadTemplate() {
    setStatus('downloading');
    setMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/template', {
        headers: { Accept: XLSX_CONTENT_TYPE },
      });
      if (!response.ok) {
        const body = await responseJson(response);
        throw new Error(body?.error || `模板下载失败（${response.status}）`);
      }
      downloadBlob(await response.blob(), `CEO驾驶舱全量数据模板-${WORKBOOK_TEMPLATE_VERSION}.xlsx`);
      setStatus('idle');
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '模板下载失败');
    }
  }

  async function handleSyncCompute() {
    if (syncStatus === 'loading') return;
    setSyncStatus('loading');
    setSyncMessage('正在从算力平台同步最新数据…');
    try {
      const response = await authAwareFetch('/api/compute-sync', { method: 'POST' });
      const body = await responseJson(response);
      if (!response.ok) throw new Error(body?.error || `同步失败（${response.status}）`);
      await onComputeSyncComplete?.();
      setSyncStatus('success');
      setSyncMessage('同步完成，token 用量数据已刷新。');
    } catch (error) {
      setSyncStatus('error');
      setSyncMessage(error.message || '同步失败');
    }
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setPreview(null);
    setOverwriteImpact(null);
    setOverwriteConfirmOpen(false);
    setMessage('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setStatus('error');
      setMessage('请选择 .xlsx 工作簿');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setStatus('error');
      setMessage('工作簿不能超过 25 MB');
      return;
    }

    setStatus('validating');
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const matrices = Object.fromEntries(workbook.SheetNames.map((name) => [
        name,
        XLSX.utils.sheet_to_json(workbook.Sheets[name], {
          header: 1,
          blankrows: true,
          defval: null,
          raw: true,
        }),
      ]));
      const result = validateAdminDataWorkbookMatrices(workbook.SheetNames, matrices);
      const emptyFullImport = result.valid && countAdminDataBusinessRows(result.rowCounts) === 0;
      const checkedResult = emptyFullImport ? {
        ...result,
        valid: false,
        errors: [...result.errors, {
          sheet: '00_说明',
          row: null,
          column: null,
          code: EMPTY_FULL_IMPORT_WORKBOOK_CODE,
          message: EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
        }],
      } : result;
      setPreview(checkedResult);
      setStatus(checkedResult.valid ? 'ready' : 'error');
      const oldTemplate = checkedResult.errors.some((error) => ['VERSION_MISMATCH', 'MISSING_SHEET'].includes(error.code));
      setMessage(checkedResult.valid
        ? '本地校验通过，可提交服务端复核并导入。'
        : emptyFullImport
          ? EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE
          : oldTemplate
          ? `已拒绝旧版或不完整模板。请下载 ${WORKBOOK_TEMPLATE_VERSION} 最新版，将原数据迁移后再导入。`
          : `发现 ${checkedResult.errors.length} 个问题，修正后重新选择文件。`);
    } catch (error) {
      setStatus('error');
      setMessage(`无法解析工作簿：${error.message}`);
    }
  }

  async function handleImport({ confirmOverwriteCorrections = false } = {}) {
    if (!selectedFile || !preview?.valid) return;
    setImportConfirmOpen(false);
    setOverwriteConfirmOpen(false);
    setStatus('importing');
    setMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/import', {
        method: 'POST',
        headers: {
          'Content-Type': XLSX_CONTENT_TYPE,
          'X-File-Name': encodeURIComponent(selectedFile.name),
          ...(confirmOverwriteCorrections ? {
            'X-Confirm-Daily-Correction-Overwrite': 'true',
            'X-Daily-Correction-Overwrite-Token': overwriteImpact?.confirmationToken || '',
          } : {}),
        },
        body: selectedFile,
      });
      const body = await responseJson(response);
      if (!response.ok) {
        if (body?.code === EMPTY_FULL_IMPORT_WORKBOOK_CODE) {
          setPreview((current) => ({
            ...(current ?? {}),
            valid: false,
            errors: Array.isArray(body?.errors) ? body.errors : [{
              sheet: '00_说明',
              row: null,
              column: null,
              code: EMPTY_FULL_IMPORT_WORKBOOK_CODE,
              message: body?.error || EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
            }],
            rowCounts: body?.rowCounts ?? current?.rowCounts ?? {},
          }));
          throw new Error(body?.error || EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE);
        }
        if (response.status === 409 && body?.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED') {
          setOverwriteImpact({
            ...(body?.dailyCorrectionImpact ?? {}),
            confirmationToken: body?.overwriteConfirmationToken || '',
          });
          setStatus('ready');
          setMessage('检测到尚未同步回 Excel 的页面修正。请核对影响并再次确认，导入后这些修正的撤销会立即失效。');
          setOverwriteConfirmOpen(true);
          return;
        }
        if (Array.isArray(body?.errors)) {
          setPreview((current) => ({
            ...(current ?? {}),
            valid: false,
            errors: body.errors,
            rowCounts: body.rowCounts ?? current?.rowCounts ?? {},
          }));
        }
        throw new Error(body?.error || `全量导入失败（${response.status}）`);
      }
      setStatus('success');
      setOverwriteImpact(null);
      setMessage(`已原子替换 ${Number(body?.totalRows ?? totalRows).toLocaleString('zh-CN')} 行数据。`);
      onDataChanged?.();
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '全量导入失败');
    }
  }

  function openClearDialog() {
    setClearPassword('');
    setClearPhrase('');
    setClearStatus('idle');
    setClearMessage('');
    setClearOpen(true);
  }

  async function handleClear(event) {
    event.preventDefault();
    if (clearPhrase !== CLEAR_CONFIRMATION) {
      setClearStatus('error');
      setClearMessage(`请完整输入“${CLEAR_CONFIRMATION}”`);
      return;
    }
    setClearStatus('submitting');
    setClearMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: clearPassword, confirmation: CLEAR_CONFIRMATION }),
      });
      const body = await responseJson(response);
      if (!response.ok) throw new Error(body?.error || `清空失败（${response.status}）`);
      setClearStatus('success');
      setClearMessage(`已清空 ${Number(body?.totalRows ?? 0).toLocaleString('zh-CN')} 行业务数据，外部算力、基础资料、账号与审计记录已保留。`);
      onDataChanged?.();
    } catch (error) {
      setClearStatus('error');
      setClearMessage(error.message || '清空失败');
    }
  }

  return (
    <div className="adm-page">
      <header className="adm-toolbar">
        <div>
          <h2>全量数据管理</h2>
          <span>模板 {WORKBOOK_TEMPLATE_VERSION} · {ADMIN_DATA_SHEET_NAMES.length} 个必需 Sheet</span>
        </div>
        {canImport && <button className="adm-btn" type="button" onClick={handleDownloadTemplate} disabled={status === 'downloading'}>{status === 'downloading' ? '下载中…' : '下载完整模板'}</button>}
      </header>

      {canSyncCompute && (
        <section className="adm-surface" aria-labelledby="admin-compute-sync-title">
          <div className="adm-section-head">
            <div>
              <h3 id="admin-compute-sync-title">算力 token 用量同步</h3>
              <p>手动触发一次与每日定时任务相同的算力平台数据拉取，落库后立即刷新算力用量分析页。</p>
            </div>
            <div className="adm-section-actions">
              <button className="adm-btn" type="button" onClick={handleSyncCompute} disabled={syncStatus === 'loading'}>{syncStatus === 'loading' ? '同步中…' : '手动同步 token 用量'}</button>
            </div>
          </div>
          {syncMessage && <p className={`adm-message adm-message--${syncStatus}`} role={syncStatus === 'error' ? 'alert' : 'status'}>{syncMessage}</p>}
        </section>
      )}

      {canImport && (
        <section className="adm-surface" aria-labelledby="admin-import-title">
          <div className="adm-section-head">
            <div>
              <h3 id="admin-import-title">完整工作簿导入</h3>
              <p>本地先校验结构、列、类型、自然键与引用；提交后服务端会再次完整校验。</p>
            </div>
            <div className="adm-section-actions">
              <input ref={fileInputRef} className="adm-file-input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={handleFileChange} tabIndex={-1} aria-hidden="true" />
              <button className="adm-btn" type="button" onClick={() => { if (fileInputRef.current) { fileInputRef.current.value = ''; fileInputRef.current.click(); } }} disabled={status === 'validating' || status === 'importing'}>选择 XLSX</button>
              <button className="adm-btn adm-btn--primary" type="button" onClick={() => setImportConfirmOpen(true)} disabled={!preview?.valid || status === 'importing'}>{status === 'importing' ? '导入中…' : '确认全量导入'}</button>
            </div>
          </div>

          <div className="adm-file-summary" aria-live="polite">
            <span>{selectedFile ? selectedFile.name : '尚未选择文件'}</span>
            <span>{selectedFile ? formatFileSize(selectedFile.size) : '上限 25 MB'}</span>
            {preview && <span>{totalRows.toLocaleString('zh-CN')} 行数据</span>}
          </div>
          {message && <p className={`adm-message adm-message--${status}`} role={status === 'error' ? 'alert' : 'status'}>{message}</p>}

          {preview && (
            <div className="adm-table-shell adm-table-shell--preview">
              <table className="adm-table">
                <thead><tr><th>Sheet</th><th>数据行</th><th>校验状态</th></tr></thead>
                <tbody>
                  {ADMIN_DATA_SHEET_NAMES.map((name) => {
                    const issueCount = preview.errors.filter((error) => error.sheet === name).length;
                    return (
                      <tr key={name}>
                        <td><strong>{name}</strong></td>
                        <td>{Number(preview.rowCounts?.[name] ?? 0).toLocaleString('zh-CN')}</td>
                        <td><span className={`adm-status${issueCount ? ' adm-status--risk' : ' adm-status--ok'}`}>{issueCount ? `${issueCount} 个问题` : '通过'}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {preview?.errors?.length > 0 && (
            <details className="adm-issues" open>
              <summary>校验问题（{preview.errors.length}）</summary>
              <ol>
                {preview.errors.slice(0, 100).map((error, index) => (
                  <li key={`${error.sheet}-${error.row}-${error.column}-${error.code}-${index}`}>
                    <b>{error.sheet}</b>{error.row ? ` 第 ${error.row} 行` : ''}{error.column ? ` · ${error.column}` : ''}：{error.message}
                  </li>
                ))}
              </ol>
              {preview.errors.length > 100 && <p>仅显示前 100 个问题。</p>}
            </details>
          )}
        </section>
      )}

      {canClear && (
        <details className="adm-danger-operations">
          <summary>
            <span>
              <strong>高级危险操作</strong>
              <small>仅限超级管理员处理整批数据严重损坏</small>
            </span>
            <span className="adm-danger-operations__toggle" aria-hidden="true">展开</span>
          </summary>
          <div className="adm-danger-operations__body">
            <p className="adm-danger-operations__warning">
              日常录入错误请使用“日数据修正”。灾备恢复和永久清空都可能造成大范围、不可逆的数据丢失。
            </p>

            <AdminDataRollbackSection onDataChanged={onDataChanged} />

            <section className="adm-surface adm-danger-zone" aria-labelledby="admin-clear-title">
              <div className="adm-section-head">
                <div>
                  <h3 id="admin-clear-title">永久清空全部业务数据</h3>
                  <p>与灾备恢复分开执行；外部算力数据、账号、会话、基础资料、迁移及审计记录保留。</p>
                </div>
                <button className="adm-btn adm-btn--danger" type="button" onClick={openClearDialog}>清空全部业务数据</button>
              </div>
            </section>
          </div>
        </details>
      )}

      <AccessibleDialog
        open={importConfirmOpen}
        title="确认替换全部业务数据"
        description={`将以 ${selectedFile?.name || '当前工作簿'} 原子替换现有数据，共 ${totalRows.toLocaleString('zh-CN')} 行。`}
        onClose={() => setImportConfirmOpen(false)}
      >
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setImportConfirmOpen(false)}>取消</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={() => handleImport()} data-autofocus>执行全量导入</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={overwriteConfirmOpen}
        title="确认覆盖尚未同步的日数据修正"
        description="Excel 是最终权威来源。继续导入会覆盖下列页面修正，并使对应的 30 天撤销立即失效。"
        onClose={() => setOverwriteConfirmOpen(false)}
        lockClose={status === 'importing'}
      >
        <dl className="adm-import-impact" aria-label="Excel 导入覆盖影响">
          <div><dt>修正批次</dt><dd>{Number(overwriteImpact?.batchCount ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>受影响行</dt><dd>{Number(overwriteImpact?.changeCount ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>涉及日期</dt><dd>{overwriteImpact?.dates?.length ? overwriteImpact.dates.join('、') : '—'}</dd></div>
          <div><dt>数据类型</dt><dd>{overwriteImpact?.datasets?.length ? overwriteImpact.datasets.map((key) => DAILY_DATASET_LABELS[key] || key).join('、') : '—'}</dd></div>
        </dl>
        <p className="adm-rollback-warning" role="note">请先确认这些页面修正已经合并进本次工作簿，或者明确接受以本次 Excel 内容覆盖它们。</p>
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setOverwriteConfirmOpen(false)} disabled={status === 'importing'}>取消</button>
          <button className="adm-btn adm-btn--danger" type="button" onClick={() => handleImport({ confirmOverwriteCorrections: true })} disabled={status === 'importing'} data-autofocus>{status === 'importing' ? '导入中…' : '确认覆盖并导入'}</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={clearOpen}
        title="永久清空全部业务数据"
        description="此操作无法在页面中撤销，需验证当前超管密码。"
        onClose={() => setClearOpen(false)}
        lockClose={clearStatus === 'submitting'}
        className="adm-dialog__panel--narrow"
      >
        <form className="adm-form" onSubmit={handleClear}>
          <label className="adm-field">
            <span>当前密码</span>
            <input data-autofocus className="adm-input" type="password" autoComplete="current-password" value={clearPassword} onChange={(event) => setClearPassword(event.target.value)} disabled={clearStatus === 'submitting'} required />
          </label>
          <label className="adm-field">
            <span>输入确认短语“{CLEAR_CONFIRMATION}”</span>
            <input className="adm-input" value={clearPhrase} onChange={(event) => setClearPhrase(event.target.value)} disabled={clearStatus === 'submitting'} autoComplete="off" required />
          </label>
          {clearMessage && <p className={`adm-message adm-message--${clearStatus}`} role={clearStatus === 'error' ? 'alert' : 'status'}>{clearMessage}</p>}
          <footer className="adm-dialog__actions">
            {clearStatus !== 'success' && <button className="adm-btn" type="button" onClick={() => setClearOpen(false)} disabled={clearStatus === 'submitting'}>取消</button>}
            {clearStatus === 'success' ? (
              <button className="adm-btn" type="button" onClick={() => setClearOpen(false)}>关闭</button>
            ) : (
              <button className="adm-btn adm-btn--danger" type="submit" disabled={clearStatus === 'submitting' || !clearPassword || clearPhrase !== CLEAR_CONFIRMATION}>{clearStatus === 'submitting' ? '清空中…' : '确认清空'}</button>
            )}
          </footer>
        </form>
      </AccessibleDialog>
    </div>
  );
}
