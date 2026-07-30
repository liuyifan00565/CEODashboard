/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 账号「关联人员」列改为「可见页面」：弹窗按分组勾选；页面与角色预设不一致时权限显示为自定义。
 */
import { useEffect, useState } from 'react';
import {
  createAccount,
  deleteAccount,
  fetchAccountManagement,
  resetAccountPassword,
  updateAccount,
} from '../lib/auth';
import { getRoleLabel, SYSTEM_ADMIN_ROLES } from '../lib/permissions';
import { isRolePreset, PAGES, ROLE_PAGE_PRESETS } from '../lib/pageAccess';
import AccessibleDialog from './AccessibleDialog';
import GlassSelect from './GlassSelect';
import PageAccessDialog from './PageAccessDialog';
import TotpEnrollment from './TotpEnrollment';
import './AdminSystem.css';

const ROLE_OPTIONS = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'admin', label: '管理员' },
  { value: 'ceo', label: 'CEO' },
  { value: 'employee', label: '员工' },
];

// 「自定义」不是可以选的角色，而是页面清单偏离角色预设时的显示态；
// 重新选一个角色即把页面恢复成该角色的预设。
const CUSTOM_ROLE_OPTION = { value: 'custom', label: '自定义' };

function rolePreset(role) {
  return [...(ROLE_PAGE_PRESETS[role] ?? [])];
}

function roleCapabilityOf(roles, role) {
  const capability = roles.find((item) => item.key === role);
  return {
    canAccessMaintenance: capability?.canAccessMaintenance === true,
    isSystemAdmin: SYSTEM_ADMIN_ROLES.includes(role),
  };
}

function formatDateTime(value) {
  if (!value) return '尚未修改';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function AdminAccountsPage({ currentUser, onCurrentUserChanged }) {
  const [accounts, setAccounts] = useState([]);
  const [roles, setRoles] = useState([]);
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');
  const [pagesDialogAccountId, setPagesDialogAccountId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState({
    username: '', displayName: '', role: 'employee', visiblePages: rolePreset('employee'),
  });
  const [deleteAccountTarget, setDeleteAccountTarget] = useState(null);
  const [resetAccount, setResetAccount] = useState(null);
  const [temporarySecret, setTemporarySecret] = useState(null);
  const [copyStatus, setCopyStatus] = useState('idle');

  async function loadAccounts({ quiet = false } = {}) {
    if (!quiet) setStatus('loading');
    if (!quiet) setMessage('');
    try {
      const result = await fetchAccountManagement();
      setAccounts(result.accounts);
      setRoles(result.roles);
      if (!quiet) setStatus('ready');
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '账户列表加载失败');
    }
  }

  useEffect(() => {
    loadAccounts();
  }, []);

  function updateDraft(accountId, patch) {
    setAccounts((current) => current.map((account) => (
      String(account.id) === String(accountId) ? { ...account, ...patch } : account
    )));
  }

  async function handleSave(account) {
    const isCurrent = String(account.id) === String(currentUser?.id);
    setBusyId(String(account.id));
    setMessage('');
    try {
      await updateAccount(account.id, {
        displayName: account.displayName,
        role: account.role,
        // 与角色预设一致时存 null，账号继续跟随预设；自己的可见页面服务端不允许改，不带这个字段。
        ...(isCurrent
          ? {}
          : { visiblePages: isRolePreset(account.role, account.visiblePages) ? null : account.visiblePages }),
        isEnabled: account.isEnabled === true,
      });
      setStatus('success');
      setMessage(`${account.username} 的账户设置已保存`);
      await loadAccounts({ quiet: true });
      if (String(account.id) === String(currentUser?.id)) await onCurrentUserChanged?.();
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '账户保存失败');
    } finally {
      setBusyId('');
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (busyId) return;
    setBusyId('create');
    setMessage('');
    try {
      const result = await createAccount({
        username: createDraft.username.trim(),
        displayName: createDraft.displayName.trim(),
        role: createDraft.role,
        visiblePages: isRolePreset(createDraft.role, createDraft.visiblePages) ? null : createDraft.visiblePages,
      });
      setCreateOpen(false);
      setCreateDraft({
        username: '', displayName: '', role: 'employee', visiblePages: rolePreset('employee'),
      });
      setTemporarySecret({ username: result.account?.username || createDraft.username.trim(), password: result.temporaryPassword });
      setCopyStatus('idle');
      await loadAccounts({ quiet: true });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '新增账户失败');
    } finally {
      setBusyId('');
    }
  }

  async function handleDeleteAccount() {
    if (!deleteAccountTarget || busyId) return;
    const account = deleteAccountTarget;
    setBusyId(`delete:${account.id}`);
    try {
      await deleteAccount(account.id);
      setDeleteAccountTarget(null);
      setStatus('success');
      setMessage(`${account.username} 的账号已删除，其现有会话已注销`);
      await loadAccounts({ quiet: true });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '账号删除失败');
    } finally {
      setBusyId('');
    }
  }

  async function handleResetPassword() {
    if (!resetAccount || busyId) return;
    const account = resetAccount;
    setBusyId(`reset:${account.id}`);
    try {
      const result = await resetAccountPassword(account.id);
      setResetAccount(null);
      setTemporarySecret({ username: account.username, password: result.temporaryPassword });
      setCopyStatus('idle');
      await loadAccounts({ quiet: true });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '密码重置失败');
    } finally {
      setBusyId('');
    }
  }

  async function handleCopySecret() {
    if (!temporarySecret?.password) return;
    try {
      await navigator.clipboard.writeText(temporarySecret.password);
      setCopyStatus('success');
    } catch {
      setCopyStatus('error');
    }
  }

  const pagesDialogAccount = accounts.find((account) => String(account.id) === pagesDialogAccountId) ?? null;

  return (
    <div className="adm-page">
      <header className="adm-toolbar">
        <div>
          <h2>账户管理</h2>
          <span>管理账号的可见页面、角色、启用状态和密码</span>
        </div>
        <div className="adm-section-actions">
          <button className="adm-btn" type="button" onClick={() => loadAccounts()} disabled={status === 'loading'}>刷新</button>
          <button className="adm-btn adm-btn--primary" type="button" onClick={() => { setCreateOpen(true); setMessage(''); }}>新增账户</button>
        </div>
      </header>

      {message && <p className={`adm-message adm-message--${status}`} role={status === 'error' ? 'alert' : 'status'}>{message}</p>}

      <section className="adm-surface" aria-label="账户列表">
        {status === 'loading' ? (
          <div className="adm-empty" role="status">正在加载账户…</div>
        ) : accounts.length === 0 ? (
          <div className="adm-empty">暂无账户</div>
        ) : (
          <div className="adm-table-shell">
            <table className="adm-table adm-table--accounts">
              <thead>
                <tr><th>账号</th><th>显示名称</th><th>可见页面</th><th>权限</th><th>状态</th><th>密码</th><th>操作</th></tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const isCurrent = String(account.id) === String(currentUser?.id);
                  const busy = busyId && (busyId === String(account.id) || busyId.endsWith(`:${account.id}`));
                  const visiblePages = account.visiblePages ?? [];
                  const isCustom = !isRolePreset(account.role, visiblePages);
                  return (
                    <tr key={account.id}>
                      <td data-label="账号">
                        <strong>{account.username}</strong>
                        {isCurrent && <span className="adm-inline-note">当前账号</span>}
                      </td>
                      <td data-label="显示名称"><input className="adm-input adm-input--table" value={account.displayName ?? ''} onChange={(event) => updateDraft(account.id, { displayName: event.target.value })} disabled={busy} maxLength={64} aria-label={`${account.username}显示名称`} /></td>
                      <td data-label="可见页面">
                        <button
                          className="adm-btn adm-btn--small"
                          type="button"
                          onClick={() => { setMessage(''); setPagesDialogAccountId(String(account.id)); }}
                          disabled={busy || isCurrent}
                          title={isCurrent ? '不能修改自己的可见页面' : `${visiblePages.length} / ${PAGES.length} 个页面`}
                          aria-label={`${account.username}可见页面`}
                        >
                          {visiblePages.length} / {PAGES.length} 页
                        </button>
                      </td>
                      <td data-label="权限">
                        <GlassSelect
                          className="adm-select"
                          value={isCustom ? CUSTOM_ROLE_OPTION.value : account.role}
                          onChange={(role) => {
                            if (role === CUSTOM_ROLE_OPTION.value) return;
                            updateDraft(account.id, { role, visiblePages: rolePreset(role) });
                          }}
                          options={isCustom ? [CUSTOM_ROLE_OPTION, ...ROLE_OPTIONS] : ROLE_OPTIONS}
                          disabled={busy || isCurrent}
                          aria-label={`${account.username}权限`}
                          title={isCurrent
                            ? '不能修改当前超管的权限'
                            : isCustom
                              ? `${getRoleLabel(account.role)}（页面已自定义，重新选择角色会恢复该角色的预设页面）`
                              : getRoleLabel(account.role)}
                        />
                      </td>
                      <td data-label="状态">
                        <label className="adm-check" title={isCurrent ? '不能停用当前超管' : ''}>
                          <input type="checkbox" checked={account.isEnabled === true} onChange={(event) => updateDraft(account.id, { isEnabled: event.target.checked })} disabled={busy || isCurrent} />
                          {account.isEnabled === true ? '已启用' : '已停用'}
                        </label>
                      </td>
                      <td data-label="密码">
                        <span className={`adm-status${account.mustChangePassword ? ' adm-status--warn' : ' adm-status--ok'}`}>{account.mustChangePassword ? '待首次改密' : '正常'}</span>
                        <small className="adm-table-subtext">{formatDateTime(account.passwordChangedAt)}</small>
                      </td>
                      <td data-label="操作">
                        <div className="adm-row-actions">
                          <button className="adm-btn adm-btn--small" type="button" onClick={() => handleSave(account)} disabled={busy}>保存</button>
                          <button className="adm-btn adm-btn--small" type="button" onClick={() => { setMessage(''); setResetAccount(account); }} disabled={busy || isCurrent} title={isCurrent ? '不能将当前会话重置为临时密码' : ''}>重置</button>
                          <button className="adm-btn adm-btn--small adm-btn--danger" type="button" onClick={() => { setMessage(''); setDeleteAccountTarget(account); }} disabled={busy || isCurrent} title={isCurrent ? '不能删除自己的账号' : ''}>删除用户</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {currentUser?.role === 'super_admin' && (
        <TotpEnrollment currentUser={currentUser} onChanged={onCurrentUserChanged} />
      )}

      <PageAccessDialog
        open={Boolean(pagesDialogAccount)}
        accountLabel={pagesDialogAccount?.username}
        selected={pagesDialogAccount?.visiblePages ?? []}
        roleCapability={roleCapabilityOf(roles, pagesDialogAccount?.role)}
        onChange={(visiblePages) => updateDraft(pagesDialogAccount.id, { visiblePages })}
        onClose={() => setPagesDialogAccountId('')}
      />

      <AccessibleDialog open={createOpen} title="新增账户" description="系统将生成仅显示一次的临时密码。" onClose={() => setCreateOpen(false)} lockClose={busyId === 'create'} className="adm-dialog__panel--narrow">
        <form className="adm-form" onSubmit={handleCreate}>
          <label className="adm-field"><span>账号</span><input data-autofocus className="adm-input" value={createDraft.username} onChange={(event) => setCreateDraft((current) => ({ ...current, username: event.target.value }))} autoComplete="off" maxLength={64} required /></label>
          <label className="adm-field"><span>显示名称</span><input className="adm-input" value={createDraft.displayName} onChange={(event) => setCreateDraft((current) => ({ ...current, displayName: event.target.value }))} maxLength={64} required /></label>
          <label className="adm-field">
            <span>权限</span>
            <GlassSelect
              className="adm-select"
              value={createDraft.role}
              onChange={(role) => setCreateDraft((current) => ({ ...current, role, visiblePages: rolePreset(role) }))}
              options={ROLE_OPTIONS}
              aria-label="权限"
            />
          </label>
          <p className="adm-inline-note">
            将按该角色的预设开放 {createDraft.visiblePages.length} 个页面，创建后可在列表里逐页调整。
          </p>
          {message && status === 'error' && <p className="adm-message adm-message--error" role="alert">{message}</p>}
          <footer className="adm-dialog__actions">
            <button className="adm-btn" type="button" onClick={() => setCreateOpen(false)} disabled={busyId === 'create'}>取消</button>
            <button className="adm-btn adm-btn--primary" type="submit" disabled={busyId === 'create'}>{busyId === 'create' ? '创建中…' : '创建账户'}</button>
          </footer>
        </form>
      </AccessibleDialog>

      <AccessibleDialog open={Boolean(deleteAccountTarget)} title="删除账号" description={`${deleteAccountTarget?.username || '该账号'} 将被永久删除，其现有会话立即失效，此操作不可撤销。`} onClose={() => setDeleteAccountTarget(null)} lockClose={Boolean(deleteAccountTarget && busyId === `delete:${deleteAccountTarget.id}`)}>
        {message && status === 'error' && <p className="adm-message adm-message--error" role="alert">{message}</p>}
        <footer className="adm-dialog__actions"><button className="adm-btn" type="button" onClick={() => setDeleteAccountTarget(null)} disabled={Boolean(deleteAccountTarget && busyId === `delete:${deleteAccountTarget.id}`)}>取消</button><button className="adm-btn adm-btn--danger" type="button" onClick={handleDeleteAccount} disabled={Boolean(deleteAccountTarget && busyId === `delete:${deleteAccountTarget.id}`)} data-autofocus>{deleteAccountTarget && busyId === `delete:${deleteAccountTarget.id}` ? '删除中…' : '确认删除'}</button></footer>
      </AccessibleDialog>

      <AccessibleDialog open={Boolean(resetAccount)} title="重置为临时密码" description={`${resetAccount?.username || '该账户'} 的现有会话将失效，下次登录必须改密。`} onClose={() => setResetAccount(null)} lockClose={Boolean(resetAccount && busyId === `reset:${resetAccount.id}`)}>
        {message && status === 'error' && <p className="adm-message adm-message--error" role="alert">{message}</p>}
        <footer className="adm-dialog__actions"><button className="adm-btn" type="button" onClick={() => setResetAccount(null)} disabled={Boolean(resetAccount && busyId === `reset:${resetAccount.id}`)}>取消</button><button className="adm-btn adm-btn--danger" type="button" onClick={handleResetPassword} disabled={Boolean(resetAccount && busyId === `reset:${resetAccount.id}`)} data-autofocus>{resetAccount && busyId === `reset:${resetAccount.id}` ? '重置中…' : '确认重置'}</button></footer>
      </AccessibleDialog>

      <AccessibleDialog open={Boolean(temporarySecret)} title="临时密码" description="确认保存后无法再次查看，请立即交给账号使用者。" onClose={() => {}} lockClose className="adm-dialog__panel--narrow">
        <dl className="adm-secret">
          <div><dt>账号</dt><dd>{temporarySecret?.username}</dd></div>
          <div><dt>临时密码</dt><dd><code>{temporarySecret?.password}</code></dd></div>
        </dl>
        <p className={`adm-message${copyStatus === 'error' ? ' adm-message--error' : ''}`} role={copyStatus === 'error' ? 'alert' : 'status'}>{copyStatus === 'success' ? '已复制到剪贴板' : copyStatus === 'error' ? '复制失败，请手动选择并保存临时密码。' : '使用者首次登录时必须修改密码。'}</p>
        <footer className="adm-dialog__actions"><button className="adm-btn" type="button" onClick={handleCopySecret} data-autofocus>复制密码</button><button className="adm-btn adm-btn--primary" type="button" onClick={() => { setTemporarySecret(null); setCopyStatus('idle'); }}>我已保存</button></footer>
      </AccessibleDialog>
    </div>
  );
}
