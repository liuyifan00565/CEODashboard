import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ADMIN_DATA_SHEET_NAMES,
  EMPTY_FULL_IMPORT_WORKBOOK_CODE,
  EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
  WORKBOOK_TEMPLATE_VERSION,
  countAdminDataWritableRows,
  validateAdminDataWorkbookMatrices,
} from '../lib/adminDataWorkbookSchema';
import { authAwareFetch } from '../lib/auth';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import AccessibleDialog from './AccessibleDialog';
import AdminDataClearPanel from './AdminDataClearPanel';
import AdminDataRollbackSection from './AdminDataRollbackSection';
import CrmSyncControl from './CrmSyncControl';
import './AdminSystem.css';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const CLEAR_ALL_CONFIRMATION = '清空全部业务数据';
// Unlike every other sheet (which fully replaces its category, disclosed via the
// replace-impact confirmation dialog even when blank), these two only ever touch the
// specific dates they list -- a blank sheet here genuinely means "left untouched."
const SKIP_IF_BLANK_SHEET_NAMES = ['14_算力用量日报', '15_算力开户回补'];
const DAILY_DATASET_LABELS = {
  revenue_daily: '回款日报',
  revenue_order: '回款订单',
  version_sales_daily: '版本销售',
  renewal_daily: '续费日报',
  delivery_order: '交付订单',
};
const CLEAR_ALL_FUTURE_PLAN_LABELS = {
  organizationTargets: '未来组织目标',
  deliveryTargets: '未来交付目标',
  channelCosts: '未来渠道成本',
  laborCosts: '未来人力成本',
};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatChinaTimestamp(value) {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return '—';
  return timestamp.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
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
  const canClear = user?.role === 'super_admin'
    && hasPermission(user, PERMISSIONS.CLEAR_DATA);
  const canSyncCompute = hasPermission(user, PERMISSIONS.WRITE_BUSINESS_DATA);
  const fileInputRef = useRef(null);
  const completedCrmSyncRunIdsRef = useRef(new Set());
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [replaceDataConfirmOpen, setReplaceDataConfirmOpen] = useState(false);
  const [replaceDataImpact, setReplaceDataImpact] = useState(null);
  const [overwriteConfirmOpen, setOverwriteConfirmOpen] = useState(false);
  const [overwriteImpact, setOverwriteImpact] = useState(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearAllPassword, setClearAllPassword] = useState('');
  const [clearAllPhrase, setClearAllPhrase] = useState('');
  const [clearAllStatus, setClearAllStatus] = useState('idle');
  const [clearAllMessage, setClearAllMessage] = useState('');
  const [clearAllPreview, setClearAllPreview] = useState(null);
  const [clearAllPreviewStatus, setClearAllPreviewStatus] = useState('idle');
  const [syncStatus, setSyncStatus] = useState('idle');
  const [syncMessage, setSyncMessage] = useState('');

  const totalRows = useMemo(() => (
    countAdminDataWritableRows(preview?.rowCounts)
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
    setSyncMessage('正在同步积分、平台账号、客户日快照与转化识别，可能需要几分钟…');
    try {
      const response = await authAwareFetch('/api/compute-sync', { method: 'POST' });
      const body = await responseJson(response);
      if (!response.ok) throw new Error(body?.error || `同步失败（${response.status}）`);
      await onComputeSyncComplete?.();
      onDataChanged?.();
      if (body?.platformAccountError) {
        setSyncStatus('partial');
        setSyncMessage(`积分数据已刷新，但平台账号、客户快照与转化识别失败：${body.platformAccountError}`);
        return;
      }
      const accountCount = Number(body?.platformAccounts);
      const dailyCount = Number(body?.platformAccountDailyRows);
      const dealCount = Number(body?.currentCustomerDeals?.detected);
      const summary = [
        Number.isFinite(accountCount) ? `${accountCount.toLocaleString('zh-CN')} 个平台账号` : '',
        Number.isFinite(dailyCount) ? `${dailyCount.toLocaleString('zh-CN')} 条账号日快照` : '',
        Number.isFinite(dealCount) ? `${dealCount.toLocaleString('zh-CN')} 条转化识别结果` : '',
      ].filter(Boolean).join('、');
      setSyncStatus('success');
      setSyncMessage(`同步完成，积分、客户与转化数据已刷新${summary ? `：${summary}` : ''}。`);
    } catch (error) {
      setSyncStatus('error');
      setSyncMessage(error.message || '同步失败');
    }
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setPreview(null);
    setReplaceDataImpact(null);
    setReplaceDataConfirmOpen(false);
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
      const emptyFullImport = result.valid && countAdminDataWritableRows(result.rowCounts) === 0;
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

  async function handleImport({
    confirmOverwriteCorrections = false,
    confirmReplaceData = false,
  } = {}) {
    if (!selectedFile || !preview?.valid) return;
    const replaceDataConfirmed = confirmReplaceData || replaceDataImpact?.confirmed === true;
    const dailyCorrectionsOverwriteConfirmed = confirmOverwriteCorrections || overwriteImpact?.confirmed === true;
    if (confirmReplaceData) {
      setReplaceDataImpact((current) => (current ? { ...current, confirmed: true } : current));
    }
    if (confirmOverwriteCorrections) {
      setOverwriteImpact((current) => (current ? { ...current, confirmed: true } : current));
    }
    setImportConfirmOpen(false);
    setReplaceDataConfirmOpen(false);
    setOverwriteConfirmOpen(false);
    setStatus('importing');
    setMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/import', {
        method: 'POST',
        headers: {
          'Content-Type': XLSX_CONTENT_TYPE,
          'X-File-Name': encodeURIComponent(selectedFile.name),
          ...(replaceDataConfirmed ? {
            'X-Confirm-Replace-Data': 'true',
            'X-Replace-Data-Token': replaceDataImpact?.confirmationToken || '',
          } : {}),
          ...(dailyCorrectionsOverwriteConfirmed ? {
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
        if (response.status === 409 && body?.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED') {
          setReplaceDataImpact({
            ...(body?.replaceDataImpact ?? {}),
            confirmationToken: body?.replaceDataConfirmationToken || '',
            confirmed: false,
          });
          setStatus('ready');
          setMessage('检测到完整工作簿将替换数据库现有数据。请逐表核对现有数据与工作簿数据的行数变化后再次确认。');
          setReplaceDataConfirmOpen(true);
          return;
        }
        if (response.status === 409 && body?.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED') {
          setOverwriteImpact({
            ...(body?.dailyCorrectionImpact ?? {}),
            confirmationToken: body?.overwriteConfirmationToken || '',
            confirmed: false,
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
      setReplaceDataImpact(null);
      setOverwriteImpact(null);
      const skippedSheets = Array.isArray(body?.skippedSheets) ? body.skippedSheets : [];
      setMessage(`已原子导入 ${Number(body?.totalRows ?? totalRows).toLocaleString('zh-CN')} 行可写数据；业务数据已按快照替换，人员和产品版本已按编码维护。${skippedSheets.length ? `以下 Sheet 无数据，未变更：${skippedSheets.join('、')}。` : ''}`);
      onDataChanged?.();
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '全量导入失败');
    }
  }

  async function loadClearAllPreview({ refreshed = false } = {}) {
    setClearAllPreview(null);
    setClearAllPreviewStatus('loading');
    setClearAllMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/clear-all/preview', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const body = await responseJson(response);
      if (!response.ok || !body?.previewToken) {
        throw new Error(body?.error || `永久清空影响预览加载失败（${response.status}）`);
      }
      setClearAllPreview(body);
      setClearAllPreviewStatus('ready');
      if (refreshed) setClearAllMessage('数据状态已变化，影响预览已重新加载。请重新核对后再确认。');
      return true;
    } catch (error) {
      setClearAllPreviewStatus('error');
      setClearAllMessage(`${error.message || '永久清空影响预览加载失败'}；为避免误删，已禁止执行。`);
      return false;
    }
  }

  function openClearAllDialog() {
    setClearAllPassword('');
    setClearAllPhrase('');
    setClearAllStatus('idle');
    setClearAllMessage('');
    setClearAllPreview(null);
    setClearAllPreviewStatus('loading');
    setClearAllOpen(true);
    void loadClearAllPreview();
  }

  function closeClearAllDialog() {
    setClearAllPassword('');
    setClearAllPhrase('');
    setClearAllPreview(null);
    setClearAllPreviewStatus('idle');
    setClearAllOpen(false);
  }

  async function handleClearAll(event) {
    event.preventDefault();
    if (clearAllPreviewStatus !== 'ready' || !clearAllPreview?.previewToken) {
      setClearAllStatus('error');
      setClearAllMessage('必须先成功加载并核对永久清空影响预览。');
      return;
    }
    if (clearAllPhrase !== CLEAR_ALL_CONFIRMATION) {
      setClearAllStatus('error');
      setClearAllMessage(`请完整输入“${CLEAR_ALL_CONFIRMATION}”`);
      return;
    }
    setClearAllStatus('submitting');
    setClearAllMessage('');
    try {
      const response = await authAwareFetch('/api/admin/data/clear-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: clearAllPassword,
          confirmation: CLEAR_ALL_CONFIRMATION,
          previewToken: clearAllPreview.previewToken,
        }),
      });
      const body = await responseJson(response);
      if (response.status === 409 && ['CLEAR_ALL_PREVIEW_STALE', 'CLEAR_PREVIEW_STALE'].includes(body?.code)) {
        setClearAllStatus('idle');
        setClearAllPassword('');
        setClearAllPhrase('');
        await loadClearAllPreview({ refreshed: true });
        return;
      }
      if (!response.ok) {
        if (body?.code === 'INVALID_CURRENT_PASSWORD') setClearAllPassword('');
        throw new Error(body?.error || `永久清空失败（${response.status}）`);
      }
      setClearAllStatus('success');
      setClearAllPassword('');
      setClearAllPhrase('');
      setClearAllMessage(`已永久清空 ${Number(body?.totalRows ?? 0).toLocaleString('zh-CN')} 行经营事实、业务目标与成本；外部同步积分事实、基础资料、账号与审计记录已保留。`);
      onDataChanged?.();
    } catch (error) {
      setClearAllStatus('error');
      setClearAllMessage(error.message || '永久清空失败');
    }
  }

  return (
    <div className="adm-page">
      <header className="adm-toolbar">
        <div>
          <h2>数据管理 · 系统恢复</h2>
          <span>仅超级管理员 · 模板 {WORKBOOK_TEMPLATE_VERSION} · {ADMIN_DATA_SHEET_NAMES.length} 个必需 Sheet</span>
        </div>
        {canImport && <button className="adm-btn" type="button" onClick={handleDownloadTemplate} disabled={status === 'downloading'}>{status === 'downloading' ? '下载中…' : '下载完整模板'}</button>}
      </header>

      <div className="adm-responsibility-note adm-responsibility-note--super" role="note">
        <strong>系统级恢复边界</strong>
        <span>完整工作簿会覆盖模板承载的数据，但只恢复“10_组织目标”中 2026 年 8 月前的历史目标，也不会从回款、客户或订单事实推导目标。切换后的经营目标由 CRM 同步。</span>
      </div>

      {(canSyncCompute || user?.role === 'super_admin') && (
        <section className="adm-surface adm-api-sync" aria-labelledby="admin-api-sync-title">
          <div className="adm-section-head">
            <div>
              <h3 id="admin-api-sync-title">部署后从外部 API 重建</h3>
              <p>先配置服务器私有连接信息，再运行下列同步。转化识别已经包含在积分与客户平台同步中，不需要单独执行。</p>
            </div>
          </div>

          <div className="adm-data-boundary" role="note" aria-label="部署数据边界">
            <div>
              <strong>可部署后同步</strong>
              <p>积分汇总与日趋势、平台账号和客户资料、账号日级与等级快照、开户衍生数据、试用转正式识别；CRM 的 23 类授权对象同步后刷新 2026 年 8 月起的回款与目标。</p>
            </div>
            <div>
              <strong>必须随恢复包保留</strong>
              <p>组织、人员、渠道、产品和归属别名；全部经营回款与订单、目标、成本、覆盖值；售前生命周期和历史转化日期、正式交付；账号、角色、权限及系统配置。</p>
            </div>
          </div>

          {canSyncCompute && (
            <div className="adm-api-sync__control">
              <div className="adm-section-head">
                <div>
                  <h3>积分、客户与转化同步</h3>
                  <p>执行与每日任务相同的完整平台拉取，同时更新积分事实、客户账号、日级快照、开户统计和转化识别。</p>
                </div>
                <div className="adm-section-actions">
                  <button className="adm-btn" type="button" onClick={handleSyncCompute} disabled={syncStatus === 'loading'}>{syncStatus === 'loading' ? '同步中…' : '同步积分与客户平台'}</button>
                </div>
              </div>
              {syncMessage && <p className={`adm-message adm-message--${syncStatus}`} role={syncStatus === 'error' ? 'alert' : 'status'}>{syncMessage}</p>}
            </div>
          )}

          <CrmSyncControl
            user={user}
            completedRunIds={completedCrmSyncRunIdsRef.current}
            onCompleted={() => onDataChanged?.()}
          />
        </section>
      )}

      {canImport && (
        <section className="adm-surface" aria-labelledby="admin-import-title">
          <div className="adm-section-head">
            <div>
              <h3 id="admin-import-title">完整工作簿覆盖导入</h3>
              <p>这是 15 类业务数据的覆盖快照，并会同步维护人员和产品版本；执行前会逐项展示数据库现有 → 工作簿传入及将停用行数。组织、渠道和渠道来源 Sheet 仅校验已有编码，不能新增、修改或停用这些基础资料。</p>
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
                    const rowCount = Number(preview.rowCounts?.[name] ?? 0);
                    const willSkip = !issueCount && !rowCount && SKIP_IF_BLANK_SHEET_NAMES.includes(name);
                    const statusLabel = issueCount ? `${issueCount} 个问题` : willSkip ? '无数据，未变更' : '通过';
                    const statusModifier = issueCount ? 'risk' : willSkip ? 'skip' : 'ok';
                    return (
                      <tr key={name}>
                        <td><strong>{name}</strong></td>
                        <td>{rowCount.toLocaleString('zh-CN')}</td>
                        <td><span className={`adm-status adm-status--${statusModifier}`}>{statusLabel}</span></td>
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
        <>
          <AdminDataClearPanel onDataChanged={onDataChanged} />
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
                日常原始事实错误请重新导入对应工作簿；2026 年 8 月起的经营回款与目标请在 CRM 维护后重新同步。灾备恢复和永久清空都可能造成大范围数据丢失，请先核对实时影响。
              </p>
              <AdminDataRollbackSection onDataChanged={onDataChanged} />
              <section className="adm-surface adm-danger-zone" aria-labelledby="admin-clear-all-title">
                <div className="adm-section-head">
                  <div>
                    <h3 id="admin-clear-all-title">永久清空经营事实、业务目标与成本</h3>
                    <p>删除经营、售前和交付事实，组织与交付目标，以及渠道与人力成本；外部同步积分事实、账号、基础资料和审计记录保留。</p>
                  </div>
                  <button className="adm-btn adm-btn--danger" type="button" onClick={openClearAllDialog}>预览影响并永久清空</button>
                </div>
              </section>
            </div>
          </details>
        </>
      )}

      <AccessibleDialog
        open={importConfirmOpen}
        title="确认覆盖模板范围数据"
        description={`将以 ${selectedFile?.name || '当前工作簿'} 原子替换 15 类业务数据并维护人员、产品版本，共 ${totalRows.toLocaleString('zh-CN')} 行；组织、渠道和渠道来源 Sheet 只校验已有编码，不会新增、修改或停用基础资料。`}
        onClose={() => setImportConfirmOpen(false)}
      >
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setImportConfirmOpen(false)}>取消</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={() => handleImport()} data-autofocus>执行全量导入</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={replaceDataConfirmOpen}
        title="完整快照覆盖确认"
        description="完整工作簿会替换下列 15 类业务数据，并按人员、产品版本 Sheet 新增、更新或停用对应资料。请逐项核对实际影响。"
        onClose={() => setReplaceDataConfirmOpen(false)}
        lockClose={status === 'importing'}
      >
        <dl className="adm-import-impact" aria-label="Excel 完整快照覆盖影响">
          <div><dt>数据库现有业务行</dt><dd>{Number(replaceDataImpact?.existingRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>工作簿业务数据行</dt><dd>{Number(replaceDataImpact?.incomingRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>现有未来目标与成本</dt><dd>{Number(replaceDataImpact?.futureRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>工作簿未来目标与成本</dt><dd>{Number(replaceDataImpact?.incomingFutureRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>未来分界</dt><dd>{replaceDataImpact?.reportingMonth ? `${replaceDataImpact.reportingMonth} 之后` : '—'}</dd></div>
          <div><dt>现有人员/产品版本</dt><dd>{Number(replaceDataImpact?.managedExistingRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>工作簿人员/产品版本</dt><dd>{Number(replaceDataImpact?.managedIncomingRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          <div><dt>将停用人员/产品版本</dt><dd>{Number(replaceDataImpact?.managedDeactivateRows ?? 0).toLocaleString('zh-CN')}</dd></div>
          {(replaceDataImpact?.items ?? []).map((item) => (
            <div key={item.key}>
              <dt>{item.sheet} · {item.label}</dt>
              <dd>现有 {Number(item.existingRows ?? 0).toLocaleString('zh-CN')} 行 → 工作簿 {Number(item.incomingRows ?? 0).toLocaleString('zh-CN')} 行{item.plan ? `（未来 ${Number(item.futureRows ?? 0).toLocaleString('zh-CN')} → ${Number(item.incomingFutureRows ?? 0).toLocaleString('zh-CN')}）` : ''}{Number(item.incomingRows ?? 0) === 0 ? ' · 空 Sheet，将清空该类可替换数据' : ''}</dd>
            </div>
          ))}
          {(replaceDataImpact?.managedItems ?? []).map((item) => (
            <div key={item.key}>
              <dt>{item.sheet} · {item.label}</dt>
              <dd>现有 {Number(item.existingRows ?? 0).toLocaleString('zh-CN')} 行（启用 {Number(item.existingEnabledRows ?? 0).toLocaleString('zh-CN')}） → 工作簿 {Number(item.incomingRows ?? 0).toLocaleString('zh-CN')} 行（启用 {Number(item.incomingEnabledRows ?? 0).toLocaleString('zh-CN')}）；新增 {Number(item.createRows ?? 0).toLocaleString('zh-CN')}，匹配更新 {Number(item.updateRows ?? 0).toLocaleString('zh-CN')}，将停用 {Number(item.deactivateRows ?? 0).toLocaleString('zh-CN')}</dd>
            </div>
          ))}
        </dl>
        <p className="adm-rollback-warning" role="note">人员或产品版本未出现在工作簿中时会被停用；未来成本不能由存量事实自动恢复，2026 年 8 月起的经营目标只由 CRM 同步。确认后还会继续检查待覆盖的历史日级修正记录；若两类风险同时存在，必须依次完成两次确认，最终请求会同时携带两枚状态令牌。</p>
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setReplaceDataConfirmOpen(false)} disabled={status === 'importing'}>取消</button>
          <button className="adm-btn adm-btn--danger" type="button" onClick={() => handleImport({ confirmReplaceData: true })} disabled={status === 'importing'} data-autofocus>{status === 'importing' ? '导入中…' : '确认逐表覆盖并继续'}</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={overwriteConfirmOpen}
        title="确认覆盖尚未同步的日级修正记录"
        description="Excel 是最终权威来源。继续导入会覆盖下列历史修正记录，并使对应的 30 天撤销立即失效。"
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
        open={clearAllOpen}
        title="永久清空经营事实、业务目标与成本"
        description="先核对实时影响，再输入当前超管密码与固定确认短语。提交时服务端会在事务内重新复核状态令牌；数据有变化就会阻止清空。"
        onClose={closeClearAllDialog}
        lockClose={clearAllStatus === 'submitting'}
        className="adm-dialog__panel--clear-preview"
      >
        <form className="adm-form" onSubmit={handleClearAll}>
          {clearAllPreviewStatus === 'loading' && <p className="adm-message" role="status">正在读取各业务表、未来计划与待失效日修正的实时影响…</p>}
          {clearAllPreviewStatus === 'error' && (
            <div className="adm-clear-preview__blocked" role="alert">
              <strong>影响预览不可用，已禁止执行永久清空</strong>
              <button className="adm-btn" type="button" onClick={() => loadClearAllPreview()}>重新加载预览</button>
            </div>
          )}
          {clearAllPreviewStatus === 'ready' && clearAllPreview && (
            <div className="adm-clear-preview">
              <p className="adm-clear-preview__sampled">预览时间（北京时间）：{formatChinaTimestamp(clearAllPreview.sampledAt)} · “未来”指 {clearAllPreview.reportingMonth} 之后月份</p>
              <dl className="adm-clear-preview__summary" aria-label="永久清空影响汇总">
                <div><dt>将删除总行数</dt><dd>{Number(clearAllPreview.totalRows ?? 0).toLocaleString('zh-CN')}</dd></div>
                <div><dt>未来目标与成本</dt><dd>{Number(clearAllPreview.futurePlans?.totalRows ?? 0).toLocaleString('zh-CN')}</dd></div>
                <div><dt>待失效修正批次</dt><dd>{Number(clearAllPreview.dailyCorrections?.batchCount ?? 0).toLocaleString('zh-CN')}</dd></div>
                <div><dt>待失效修正行数</dt><dd>{Number(clearAllPreview.dailyCorrections?.changeCount ?? 0).toLocaleString('zh-CN')}</dd></div>
              </dl>

              <section className="adm-clear-preview__section" aria-labelledby="clear-all-future-impact-title">
                <h3 id="clear-all-future-impact-title">未来计划与成本也会永久删除</h3>
                <dl className="adm-clear-preview__future">
                  {(clearAllPreview.futurePlans?.items ?? []).map((item) => (
                    <div key={item.key}>
                      <dt>{CLEAR_ALL_FUTURE_PLAN_LABELS[item.key] || item.label || item.key}</dt>
                      <dd>{Number(item.rows ?? 0).toLocaleString('zh-CN')} 行</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="adm-clear-preview__section" aria-labelledby="clear-all-correction-impact-title">
                <h3 id="clear-all-correction-impact-title">日级修正记录撤销影响</h3>
                <p>{clearAllPreview.dailyCorrections?.datasets?.length
                  ? clearAllPreview.dailyCorrections.datasets.map((key) => DAILY_DATASET_LABELS[key] || key).join('、')
                  : '当前没有待失效的日级修正记录'}{clearAllPreview.dailyCorrections?.dates?.length ? ` · 日期：${clearAllPreview.dailyCorrections.dates.join('、')}` : ''}</p>
              </section>

              <details className="adm-clear-preview__tables">
                <summary>查看各表将删除行数（{clearAllPreview.tableCounts?.length ?? 0} 张表）</summary>
                <div className="adm-table-shell">
                  <table className="adm-table">
                    <thead><tr><th>业务表</th><th>数据库表</th><th>将删除</th></tr></thead>
                    <tbody>
                      {(clearAllPreview.tableCounts ?? []).map((item) => (
                        <tr key={item.table}><td>{item.label}</td><td><code>{item.table}</code></td><td>{Number(item.rows ?? 0).toLocaleString('zh-CN')} 行</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>

              <section className="adm-clear-preview__preserved" aria-labelledby="clear-all-preserved-title">
                <h3 id="clear-all-preserved-title">明确保留</h3>
                <ul>{(clearAllPreview.preservedItems ?? []).map((item) => <li key={item.key}><strong>{item.label}</strong>：{item.description}</li>)}</ul>
              </section>
            </div>
          )}
          <label className="adm-field">
            <span>当前密码</span>
            <input data-autofocus className="adm-input" type="password" autoComplete="current-password" value={clearAllPassword} onChange={(event) => setClearAllPassword(event.target.value)} disabled={clearAllStatus === 'submitting'} required />
          </label>
          <label className="adm-field">
            <span>输入确认短语“{CLEAR_ALL_CONFIRMATION}”</span>
            <input className="adm-input" value={clearAllPhrase} onChange={(event) => setClearAllPhrase(event.target.value)} disabled={clearAllStatus === 'submitting'} autoComplete="off" required />
          </label>
          {clearAllMessage && <p className={`adm-message adm-message--${clearAllStatus}`} role={clearAllStatus === 'error' ? 'alert' : 'status'}>{clearAllMessage}</p>}
          <footer className="adm-dialog__actions">
            {clearAllStatus !== 'success' && <button className="adm-btn" type="button" onClick={closeClearAllDialog} disabled={clearAllStatus === 'submitting'}>取消</button>}
            {clearAllStatus === 'success' ? (
              <button className="adm-btn" type="button" onClick={closeClearAllDialog}>关闭</button>
            ) : (
              <button className="adm-btn adm-btn--danger" type="submit" disabled={clearAllStatus === 'submitting' || clearAllPreviewStatus !== 'ready' || !clearAllPreview?.previewToken || !clearAllPassword || clearAllPhrase !== CLEAR_ALL_CONFIRMATION}>{clearAllStatus === 'submitting' ? '清空中…' : '确认永久清空'}</button>
            )}
          </footer>
        </form>
      </AccessibleDialog>

    </div>
  );
}
