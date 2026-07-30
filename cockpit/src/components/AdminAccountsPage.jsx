/*
 * 更新时间: 2026-07-30 14:00:00 CST
 * 更新内容: CEO 角色下线；新增自定义角色——逐页勾选可见页面，权限位随页面推导。
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 账号「关联人员」列改为「可见页面」，弹窗按分组勾选。
 */
import { useEffect, useState } from 'react';
import {
  createAccount,
  deleteAccount,
  fetchAccountManagement,
  resetAccountPassword,
  updateAccount,
} from '../lib/auth';
import { getRoleLabel } from '../lib/permissions';
import { CUSTOM_ROLE, isFixedRole, PAGES, ROLE_PAGE_PRESETS } from '../lib/pageAccess';
import AccessibleDialog from './AccessibleDialog';
import GlassSelect from './GlassSelect';
import PageAccessDialog from './PageAccessDialog';
import TotpEnrollment from './TotpEnrollment';
import './AdminSystem.css';

// 固定角色套预设页面；自定义角色逐页勾选，权限位由页面推导。
const ROLE_OPTIONS = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'admin', label: '管理员' },
  { value: 'employee', label: '员工' },
  { value: CUSTOM_ROLE, label: '自定义' },
];

function rolePreset(role) {
  return [...(ROLE_PAGE_PRESETS[role] ?? [])];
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
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');
  const [pagesDialogAccountId, setPagesDialogAccountId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createPagesOpen, setCreatePagesOpen] = useState(false);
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
      setAccounts((await fetchAccountManagement()).accounts);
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
        // 角色和可见页面成组提交；自己的角色与页面服务端都不允许改，因此不带这两个字段。
        ...(isCurrent ? {} : { role: account.role, visiblePages: account.visiblePages }),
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
        visiblePages: createDraft.visiblePages,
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
                  const isCustom = account.role === CUSTOM_ROLE;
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
                          title={isCurrent
                            ? '不能修改自己的可见页面'
                            : isCustom
                              ? `${visiblePages.length} / ${PAGES.length} 个页面，逐页可改`
                              : `${getRoleLabel(account.role)}的预设页面，改动会把角色切换为自定义`}
                          aria-label={`${account.username}可见页面`}
                        >
                          {visiblePages.length} / {PAGES.length} 页
                        </button>
                      </td>
                      <td data-label="权限">
                        <GlassSelect
                          className="adm-select"
                          value={account.role}
                          onChange={(role) => updateDraft(account.id, {
                            role,
                            // 换成固定角色即回到该角色预设；换成自定义时保留当前页面作为起点。
                            visiblePages: role === CUSTOM_ROLE ? visiblePages : rolePreset(role),
                          })}
                          options={ROLE_OPTIONS}
                          disabled={busy || isCurrent}
                          aria-label={`${account.username}权限`}
                          title={isCurrent ? '不能修改当前超管的权限' : getRoleLabel(account.role)}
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
        role={pagesDialogAccount?.role}
        selected={pagesDialogAccount?.visiblePages ?? []}
        // 固定角色的页面等于角色预设，动了就不再是那个角色：这里顺手把角色切成自定义。
        onChange={(visiblePages) => updateDraft(pagesDialogAccount.id, { visiblePages, role: CUSTOM_ROLE })}
        onClose={() => setPagesDialogAccountId('')}
      />

      <PageAccessDialog
        open={createPagesOpen}
        accountLabel={createDraft.username.trim() || '新账号'}
        role={createDraft.role}
        selected={createDraft.visiblePages}
        onChange={(visiblePages) => setCreateDraft((current) => ({ ...current, visiblePages, role: CUSTOM_ROLE }))}
        onClose={() => setCreatePagesOpen(false)}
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
              onChange={(role) => setCreateDraft((current) => ({
                ...current,
                role,
                visiblePages: role === CUSTOM_ROLE ? current.visiblePages : rolePreset(role),
              }))}
              options={ROLE_OPTIONS}
              aria-label="权限"
            />
          </label>
          <div className="adm-field">
            <span>可见页面</span>
            <button className="adm-btn" type="button" onClick={() => setCreatePagesOpen(true)}>
              {createDraft.visiblePages.length} / {PAGES.length} 页{isFixedRole(createDraft.role) ? '（角色预设）' : ''}
            </button>
          </div>
          <p className="adm-inline-note">
            {isFixedRole(createDraft.role)
              ? '固定角色套用预设页面；逐页调整会把角色改为自定义。'
              : '自定义角色的权限由勾选的页面决定：勾了维护页即可写业务数据，勾了全量数据管理即可导入和清空，勾了账户管理即可管账号。'}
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
