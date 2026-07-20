import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';

import { authAwareFetch } from '../lib/auth';
import { parseCustomerWorkbook } from '../lib/customerWorkbookSchema';
import AccessibleDialog from './AccessibleDialog';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_FILE_BYTES = 25 * 1024 * 1024;

async function responseJson(response) {
  try { return await response.json(); } catch { return null; }
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function CustomerWorkbookImportSection({ onDataChanged }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const importedRows = useMemo(() => (
    Number(preview?.rowCounts?.payments || 0)
    + Number(preview?.rowCounts?.trials || 0)
    + Number(preview?.rowCounts?.refunds || 0)
  ), [preview]);

  async function selectFile(event) {
    const nextFile = event.target.files?.[0] ?? null;
    setFile(nextFile);
    setPreview(null);
    setMessage('');
    if (!nextFile) return;
    if (!nextFile.name.toLowerCase().endsWith('.xlsx')) {
      setStatus('error');
      setMessage('请选择 .xlsx 工作簿');
      return;
    }
    if (nextFile.size > MAX_FILE_BYTES) {
      setStatus('error');
      setMessage('工作簿不能超过 25 MB');
      return;
    }
    setStatus('validating');
    try {
      const workbook = XLSX.read(await nextFile.arrayBuffer(), { type: 'array', cellDates: true, cellFormula: false, raw: true });
      const result = parseCustomerWorkbook(workbook);
      setPreview(result);
      if (!result.valid) {
        setStatus('error');
        setMessage(`发现 ${result.errors.length} 个问题，修正后重新选择文件。`);
      } else if (!Object.values(result.rowCounts).some(Number)) {
        setStatus('error');
        setMessage('三张业务表都没有数据行，不会执行空导入。');
      } else {
        setStatus('ready');
        setMessage(`已按客户名称精确匹配 ${result.rowCounts.customers} 个客户，可提交导入。`);
      }
    } catch (error) {
      setStatus('error');
      setMessage(`无法解析工作簿：${error.message}`);
    }
  }

  async function importWorkbook() {
    if (!file || !preview?.valid || importedRows === 0) return;
    setConfirmOpen(false);
    setStatus('importing');
    setMessage('');
    try {
      const response = await authAwareFetch('/api/admin/customer-workbook/import', {
        method: 'POST',
        headers: {
          'Content-Type': XLSX_CONTENT_TYPE,
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const body = await responseJson(response);
      if (!response.ok) {
        if (Array.isArray(body?.errors)) {
          setPreview((current) => ({
            ...(current ?? {}),
            valid: false,
            errors: body.errors,
            warnings: body.warnings ?? current?.warnings ?? [],
            rowCounts: body.rowCounts ?? current?.rowCounts ?? {},
          }));
        }
        throw new Error(body?.error || `客户数据导入失败（${response.status}）`);
      }
      setStatus('success');
      setMessage(`已导入 ${Number(body?.rowCounts?.customers || preview.rowCounts.customers).toLocaleString('zh-CN')} 个客户，回款、试用与退款已按名称匹配。`);
      onDataChanged?.();
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '客户数据导入失败');
    }
  }

  const metrics = [
    ['匹配客户', preview?.rowCounts?.customers],
    ['销售回款', preview?.rowCounts?.payments],
    ['试用转正', preview?.rowCounts?.trials],
    ['退款流水', preview?.rowCounts?.refunds],
  ];

  return (
    <section className="adm-surface" aria-labelledby="customer-workbook-import-title">
      <div className="adm-section-head">
        <div>
          <h3 id="customer-workbook-import-title">客户业务工作簿导入</h3>
          <p>读取销售回款、试用转正式和退款明细，按客户名称精确匹配；汇总表与算力数据不参与导入。</p>
        </div>
        <div className="adm-section-actions">
          <input ref={inputRef} className="adm-file-input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={selectFile} tabIndex={-1} aria-hidden="true" />
          <button className="adm-btn" type="button" onClick={() => { if (inputRef.current) { inputRef.current.value = ''; inputRef.current.click(); } }} disabled={status === 'validating' || status === 'importing'}>选择客户 XLSX</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={() => setConfirmOpen(true)} disabled={!preview?.valid || importedRows === 0 || status === 'importing'}>{status === 'importing' ? '导入中…' : '确认匹配导入'}</button>
        </div>
      </div>

      <div className="adm-file-summary" aria-live="polite">
        <span>{file ? file.name : '尚未选择文件'}</span>
        <span>{file ? formatFileSize(file.size) : '上限 25 MB'}</span>
        {preview && <span>{Number(preview.rowCounts?.customers || 0).toLocaleString('zh-CN')} 个客户</span>}
      </div>
      {message && <p className={`adm-message adm-message--${status}`} role={status === 'error' ? 'alert' : 'status'}>{message}</p>}

      {preview && (
        <div className="adm-table-shell adm-table-shell--preview">
          <table className="adm-table">
            <thead><tr><th>匹配内容</th><th>有效行数</th></tr></thead>
            <tbody>{metrics.map(([label, value]) => <tr key={label}><td><strong>{label}</strong></td><td>{Number(value || 0).toLocaleString('zh-CN')}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {(preview?.errors?.length > 0 || preview?.warnings?.length > 0) && (
        <details className="adm-issues" open={preview?.errors?.length > 0}>
          <summary>校验提示（{Number(preview.errors?.length || 0) + Number(preview.warnings?.length || 0)}）</summary>
          <ol>
            {[...(preview.errors ?? []), ...(preview.warnings ?? [])].slice(0, 100).map((issue, index) => (
              <li key={`${issue.code}-${issue.sheetName}-${issue.rowNumber}-${index}`}>
                {issue.sheetName && <b>{issue.sheetName}</b>}{issue.rowNumber ? ` 第 ${issue.rowNumber} 行：` : issue.sheetName ? '：' : ''}{issue.message}
              </li>
            ))}
          </ol>
        </details>
      )}

      <AccessibleDialog
        open={confirmOpen}
        title="确认按客户名称匹配导入"
        description={`将导入 ${preview?.rowCounts?.customers || 0} 个客户、${importedRows} 行业务数据；同一文件再次导入会替换该文件已有回款与退款。${Number(preview?.rowCounts?.trials || 0) > 0 ? '本次试用转正表有数据，将替换此前客户工作簿试用快照。' : '本次试用转正表无有效行，将保留已有试用快照。'}`}
        onClose={() => setConfirmOpen(false)}
      >
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setConfirmOpen(false)}>取消</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={importWorkbook} data-autofocus>执行匹配导入</button>
        </footer>
      </AccessibleDialog>
    </section>
  );
}
