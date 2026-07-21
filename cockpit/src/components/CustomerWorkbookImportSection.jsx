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
  const impactRows = useMemo(() => {
    const impact = preview?.impact;
    if (!impact) return [];
    const staff = impact.masterData?.staff ?? [];
    const customers = impact.masterData?.customers ?? [];
    const ambiguousCustomers = impact.masterData?.ambiguousCustomers ?? [];
    const versions = impact.masterData?.versions ?? [];
    const sources = impact.masterData?.channelSources ?? [];
    return [
      { label: '新建线上渠道', count: impact.masterData?.createOnlineChannel ? 1 : 0, detail: impact.masterData?.createOnlineChannel ? '将补建“线上”渠道主数据' : '' },
      { label: '人员主数据变更', count: staff.length, detail: staff.map((item) => `${item.name}（${item.action === 'create' ? '新建' : '补充角色/启用'}）`).join('、') },
      { label: '新增客户主档', count: customers.length, detail: customers.join('、') },
      { label: '待人工确认的同名客户', count: ambiguousCustomers.length, detail: ambiguousCustomers.join('、') },
      { label: '新增产品版本', count: versions.length, detail: versions.join('、') },
      { label: '新增渠道来源', count: sources.length, detail: sources.join('、') },
      { label: '替换同名文件回款', count: Number(impact.replacements?.payments || 0), detail: '仅替换同一文件名、客户工作簿来源的回款行' },
      { label: '替换同名文件退款', count: Number(impact.replacements?.refunds || 0), detail: '仅替换同一文件名、客户工作簿来源的退款行' },
      { label: '替换客户工作簿试用快照', count: Number(impact.replacements?.trials || 0), detail: impact.replacements?.trialScope === 'all_customer_workbooks' ? '试用表有数据时，替换所有客户工作簿来源的试用快照' : '本次不替换已有试用快照' },
    ];
  }, [preview]);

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
        setStatus('previewing');
        setMessage('本地校验通过，正在读取数据库影响范围…');
        const response = await authAwareFetch('/api/admin/customer-workbook/import?preview=1', {
          method: 'POST',
          headers: {
            'Content-Type': XLSX_CONTENT_TYPE,
            'X-File-Name': encodeURIComponent(nextFile.name),
          },
          body: nextFile,
        });
        const body = await responseJson(response);
        if (!response.ok) {
          setPreview((current) => ({
            ...(current ?? result),
            valid: false,
            errors: body?.errors ?? current?.errors ?? result.errors,
            warnings: body?.warnings ?? current?.warnings ?? result.warnings,
            rowCounts: body?.rowCounts ?? current?.rowCounts ?? result.rowCounts,
          }));
          throw new Error(body?.error || `数据库影响预检失败（${response.status}）`);
        }
        setPreview({
          ...result,
          warnings: body?.warnings ?? result.warnings,
          rowCounts: body?.rowCounts ?? result.rowCounts,
          impact: body?.impact,
          previewToken: body?.previewToken,
        });
        if (body?.impact?.canImport === false) {
          setStatus('error');
          setMessage('发现同一规范化名称对应多个客户主档；为避免错配，本次导入已阻止，请先确认客户档案。');
        } else {
          setStatus('ready');
          setMessage(`已匹配 ${result.rowCounts.customers} 个客户，并完成数据库影响预检；请核对下方变更范围。`);
        }
      }
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '无法校验客户工作簿');
    }
  }

  async function importWorkbook() {
    if (!file || !preview?.valid || !preview?.previewToken || importedRows === 0) return;
    setConfirmOpen(false);
    setStatus('importing');
    setMessage('');
    try {
      const response = await authAwareFetch('/api/admin/customer-workbook/import', {
        method: 'POST',
        headers: {
          'Content-Type': XLSX_CONTENT_TYPE,
          'X-File-Name': encodeURIComponent(file.name),
          'X-Confirm-Data-Impact': 'true',
          'X-Customer-Import-Preview-Token': preview.previewToken,
        },
        body: file,
      });
      const body = await responseJson(response);
      if (!response.ok) {
        if (['CUSTOMER_IMPORT_PREVIEW_STALE', 'CUSTOMER_IMPORT_CONFIRMATION_REQUIRED'].includes(body?.code)) {
          setPreview((current) => ({ ...(current ?? {}), previewToken: null }));
        }
        if (Array.isArray(body?.errors)) {
          setPreview((current) => ({
            ...(current ?? {}),
            valid: false,
            errors: body.errors,
            warnings: body.warnings ?? current?.warnings ?? [],
            rowCounts: body.rowCounts ?? current?.rowCounts ?? {},
          }));
        }
        throw new Error(body?.error || `客户业务工作簿导入失败（${response.status}）`);
      }
      setStatus('success');
      setMessage(`已导入 ${Number(body?.rowCounts?.customers || preview.rowCounts.customers).toLocaleString('zh-CN')} 个客户，回款、试用与退款已按名称匹配。`);
      onDataChanged?.();
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '客户业务工作簿导入失败');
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
          <p>读取销售回款、试用转正式和退款明细，映射稳定客户身份；选择文件后先只读预览新增主数据与替换行数，确认影响后才写入。汇总表与算力数据不参与导入。</p>
        </div>
        <div className="adm-section-actions">
          <input ref={inputRef} className="adm-file-input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={selectFile} tabIndex={-1} aria-hidden="true" />
          <button className="adm-btn" type="button" onClick={() => { if (inputRef.current) { inputRef.current.value = ''; inputRef.current.click(); } }} disabled={['validating', 'previewing', 'importing'].includes(status)}>选择客户 XLSX</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={() => setConfirmOpen(true)} disabled={!preview?.valid || !preview?.impact || !preview?.previewToken || preview?.impact?.canImport === false || importedRows === 0 || status === 'importing'}>{status === 'importing' ? '导入中…' : '确认影响并导入'}</button>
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

      {preview?.impact && (
        <div className="adm-table-shell adm-table-shell--preview">
          <table className="adm-table">
            <thead><tr><th>数据库影响</th><th>数量</th><th>范围</th></tr></thead>
            <tbody>
              {impactRows.map((item) => (
                <tr key={item.label}>
                  <td><strong>{item.label}</strong></td>
                  <td>{item.count.toLocaleString('zh-CN')}</td>
                  <td>{item.detail || '无变更'}</td>
                </tr>
              ))}
            </tbody>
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
        title="确认数据库影响并导入"
        description={`将写入 ${preview?.rowCounts?.customers || 0} 个客户、${importedRows} 行业务数据；预检显示将替换 ${Number(preview?.impact?.replacements?.payments || 0)} 行回款、${Number(preview?.impact?.replacements?.refunds || 0)} 行退款和 ${Number(preview?.impact?.replacements?.trials || 0)} 条试用快照。主数据变更与完整范围请以页面影响表为准。`}
        onClose={() => setConfirmOpen(false)}
      >
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setConfirmOpen(false)}>取消</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={importWorkbook} data-autofocus>确认影响并执行导入</button>
        </footer>
      </AccessibleDialog>
    </section>
  );
}
