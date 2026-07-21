// 更新时间: 2026-07-21
// 更新内容: 待归属回款人工标注弹窗：列出 pending 明细，逐笔选择 归个人/部门公共/公司公共，
// 可附说明（如"领导转介绍"）；保存后数字自动流回对应部门或公司公共。
import { useEffect, useMemo, useState } from 'react';

import AccessibleDialog from './AccessibleDialog.jsx';
import { authAwareFetch } from '../lib/auth.js';

const LEVEL_OPTIONS = [
  { value: '', label: '暂不处理' },
  { value: 'personal', label: '归个人' },
  { value: 'dept_public', label: '部门公共' },
  { value: 'company_public', label: '公司公共' },
];

function formatAmountWan(amountYuan) {
  return `${(Number(amountYuan || 0) / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 万`;
}

function sourceKindLabel(sourceKind) {
  return sourceKind === 'order' ? '订单明细' : '日报事实';
}

export default function PendingRevenueDialog({ open, year, onClose, onAssigned }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [staff, setStaff] = useState([]);
  const [drafts, setDrafts] = useState({});

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    setDrafts({});
    authAwareFetch(`/api/maintenance/pending-revenue?year=${encodeURIComponent(year)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || `待归属明细接口返回 ${response.status}`);
        if (cancelled) return;
        setItems(payload?.data?.items ?? []);
        setDepartments(payload?.data?.departments ?? []);
        setStaff(payload?.data?.staff ?? []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, year]);

  const staffByDepartment = useMemo(() => {
    const map = new Map();
    staff.forEach((person) => {
      if (!map.has(person.departmentId)) map.set(person.departmentId, []);
      map.get(person.departmentId).push(person);
    });
    return map;
  }, [staff]);

  function draftKey(item) {
    return `${item.sourceKind}:${item.sourceId}`;
  }

  function updateDraft(item, patch) {
    setDrafts((current) => {
      const key = draftKey(item);
      const next = { ...(current[key] ?? { ownershipLevel: '', departmentId: '', staffId: '', note: '' }), ...patch };
      return { ...current, [key]: next };
    });
  }

  const pendingAssignments = useMemo(() => items
    .map((item) => ({ item, draft: drafts[draftKey(item)] }))
    .filter(({ draft }) => draft?.ownershipLevel), [items, drafts]);

  const invalidReasons = useMemo(() => pendingAssignments
    .map(({ item, draft }) => {
      if (draft.ownershipLevel === 'personal' && !draft.staffId) return `${item.statDate} ${formatAmountWan(item.amountYuan)}：归个人需选择人员`;
      if (draft.ownershipLevel === 'dept_public' && !draft.departmentId) return `${item.statDate} ${formatAmountWan(item.amountYuan)}：部门公共需选择部门`;
      return null;
    })
    .filter(Boolean), [pendingAssignments]);

  async function handleSave() {
    if (!pendingAssignments.length || invalidReasons.length) return;
    setSaving(true);
    setError('');
    try {
      const body = {
        items: pendingAssignments.map(({ item, draft }) => ({
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          ownershipLevel: draft.ownershipLevel,
          departmentId: draft.departmentId || null,
          staffId: draft.staffId || null,
          note: draft.note || null,
        })),
      };
      const response = await authAwareFetch('/api/maintenance/pending-revenue/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || `待归属标注接口返回 ${response.status}`);
      onAssigned?.(payload?.data);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AccessibleDialog
      open={open}
      title="处理待归属回款"
      description="逐笔选择业绩归属；保存后数字自动流回对应部门、人员或公司公共。已标注的记录不会被后续导入覆盖。"
      onClose={saving ? undefined : onClose}
      lockClose={saving}
      className="mnt-pending-dialog"
    >
      <div className="mnt-pending-dialog__body">
        {loading && <p className="mnt-pending-dialog__state">正在加载待归属明细…</p>}
        {!loading && error && <p className="mnt-pending-dialog__state mnt-pending-dialog__state--error" role="alert">{error}</p>}
        {!loading && !error && !items.length && <p className="mnt-pending-dialog__state">当前没有待归属回款。</p>}
        {!loading && !!items.length && (
          <table className="mnt-pending-table">
            <thead>
              <tr>
                <th>日期</th>
                <th>金额</th>
                <th>来源</th>
                <th>客户 / 备注</th>
                <th>归属</th>
                <th>部门</th>
                <th>人员</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const draft = drafts[draftKey(item)] ?? { ownershipLevel: '', departmentId: '', staffId: '', note: '' };
                const staffOptions = draft.departmentId
                  ? (staffByDepartment.get(draft.departmentId) ?? [])
                  : staff;
                return (
                  <tr key={draftKey(item)}>
                    <td>{item.statDate}</td>
                    <td className="mnt-pending-table__amount">{formatAmountWan(item.amountYuan)}</td>
                    <td>{sourceKindLabel(item.sourceKind)}</td>
                    <td className="mnt-pending-table__meta">
                      {item.customerName || item.remark
                        ? `${item.customerName}${item.customerName && item.remark ? ' · ' : ''}${item.remark}`
                        : '—'}
                    </td>
                    <td>
                      <select
                        value={draft.ownershipLevel}
                        onChange={(event) => updateDraft(item, {
                          ownershipLevel: event.target.value,
                          ...(event.target.value === 'company_public' ? { departmentId: '', staffId: '' } : {}),
                        })}
                        aria-label={`${item.statDate} ${formatAmountWan(item.amountYuan)} 归属类型`}
                      >
                        {LEVEL_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={draft.departmentId}
                        onChange={(event) => updateDraft(item, { departmentId: event.target.value, staffId: '' })}
                        disabled={!draft.ownershipLevel || draft.ownershipLevel === 'company_public'}
                        aria-label={`${item.statDate} 归属部门`}
                      >
                        <option value="">选择部门</option>
                        {departments.map((department) => (
                          <option key={department.id} value={department.id}>{department.name}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={draft.staffId}
                        onChange={(event) => {
                          const person = staff.find((candidate) => candidate.id === event.target.value);
                          updateDraft(item, {
                            staffId: event.target.value,
                            ...(person ? { departmentId: person.departmentId } : {}),
                          });
                        }}
                        disabled={draft.ownershipLevel !== 'personal'}
                        aria-label={`${item.statDate} 归属人员`}
                      >
                        <option value="">选择人员</option>
                        {staffOptions.map((person) => (
                          <option key={person.id} value={person.id}>{person.name}（{person.departmentName}）</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="text"
                        value={draft.note}
                        maxLength={120}
                        placeholder="如：领导转介绍"
                        onChange={(event) => updateDraft(item, { note: event.target.value })}
                        disabled={!draft.ownershipLevel}
                        aria-label={`${item.statDate} 标注说明`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!!invalidReasons.length && (
          <ul className="mnt-pending-dialog__issues" role="alert">
            {invalidReasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        )}
      </div>
      <footer className="mnt-pending-dialog__footer">
        <span className="mnt-pending-dialog__count">
          {pendingAssignments.length ? `将标注 ${pendingAssignments.length} 笔` : '尚未选择任何归属'}
        </span>
        <button className="mnt-btn" type="button" onClick={onClose} disabled={saving}>取消</button>
        <button
          className="mnt-btn mnt-btn--primary"
          type="button"
          onClick={handleSave}
          disabled={saving || !pendingAssignments.length || !!invalidReasons.length}
        >
          {saving ? '保存中…' : '保存归属'}
        </button>
      </footer>
    </AccessibleDialog>
  );
}
