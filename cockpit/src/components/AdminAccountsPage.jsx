import { useEffect, useState } from 'react';
import {
  createAccount,
  fetchAccountManagement,
  resetAccountPassword,
  setAccountPassword,
  updateAccount,
} from '../lib/auth';
import { getRoleLabel } from '../lib/permissions';
import AccessibleDialog from './AccessibleDialog';
import GlassSelect from './GlassSelect';
import './AdminSystem.css';

const ROLE_OPTIONS = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'admin', label: '管理员' },
  { value: 'ceo', label: 'CEO' },
  { value: 'employee', label: '员工' },
];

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
  const [staff, setStaff] = useState([]);
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState({ username: '', displayName: '', staffId: '', role: 'employee' });
  const [passwordAccount, setPasswordAccount] = useState(null);
  const [passwordDraft, setPasswordDraft] = useState({ password: '', confirmation: '' });
  const [resetAccount, setResetAccount] = useState(null);
  const [temporarySecret, setTemporarySecret] = useState(null);
  const [copyStatus, setCopyStatus] = useState('idle');

  async function loadAccounts({ quiet = false } = {}) {
    if (!quiet) setStatus('loading');
    if (!quiet) setMessage('');
    try {
      const result = await fetchAccountManagement();
      setAccounts(result.accounts);
      setStaff(result.staff);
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

  function staffOptions(accountId = null) {
    return [
      { value: '', label: '不关联人员' },
      ...staff
        .filter((person) => person.isEnabled && (person.linkedAccountId == null || String(person.linkedAccountId) === String(accountId ?? '')))
        .map((person) => ({
          value: String(person.id),
          label: `${person.name}（${person.code}）`,
        })),
    ];
  }

  async function handleSave(account) {
    setBusyId(String(account.id));
    setMessage('');
    try {
      await updateAccount(account.id, {
        displayName: account.displayName,
        staffId: account.staffId || null,
        role: account.role,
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
        staffId: createDraft.staffId || null,
        role: createDraft.role,
      });
      setCreateOpen(false);
      setCreateDraft({ username: '', displayName: '', staffId: '', role: 'employee' });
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

  function openPasswordDialog(account) {
    setPasswordAccount(account);
    setPasswordDraft({ password: '', confirmation: '' });
    setMessage('');
  }

  async function handleSetPassword(event) {
    event.preventDefault();
    if (!passwordAccount || busyId) return;
    if (passwordDraft.password.length < 8 || passwordDraft.password.length > 128) {
      setStatus('error');
      setMessage('新密码长度需为 8–128 位');
      return;
    }
    if (passwordDraft.password !== passwordDraft.confirmation) {
      setStatus('error');
      setMessage('两次输入的密码不一致');
      return;
    }
    const account = passwordAccount;
    setBusyId(`password:${account.id}`);
    try {
      await setAccountPassword(account.id, passwordDraft.password);
      setPasswordAccount(null);
      setStatus('success');
      setMessage(`${account.username} 的密码已更新，其现有会话已注销`);
      await loadAccounts({ quiet: true });
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '密码更新失败');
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

  return (
    <div className="adm-page">
      <header className="adm-toolbar">
        <div>
          <h2>账户管理</h2>
          <span>管理账号与人员主档关联、角色、启用状态和密码</span>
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
                <tr><th>账号</th><th>显示名称</th><th>关联人员</th><th>权限</th><th>状态</th><th>密码</th><th>操作</th></tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const isCurrent = String(account.id) === String(currentUser?.id);
                  const busy = busyId && (busyId === String(account.id) || busyId.endsWith(`:${account.id}`));
                  return (
                    <tr key={account.id}>
                      <td data-label="账号">
                        <strong>{account.username}</strong>
                        {isCurrent && <span className="adm-inline-note">当前账号</span>}
                      </td>
                      <td data-label="显示名称"><input className="adm-input adm-input--table" value={account.displayName ?? ''} onChange={(event) => updateDraft(account.id, { displayName: event.target.value })} disabled={busy} maxLength={64} aria-label={`${account.username}显示名称`} /></td>
                      <td data-label="关联人员">
                        <GlassSelect
                          className="adm-select"
                          value={account.staffId || ''}
                          onChange={(staffId) => updateDraft(account.id, { staffId })}
                          options={staffOptions(account.id)}
                          disabled={Boolean(busy)}
                          aria-label={`${account.username}关联人员`}
                        />
                      </td>
                      <td data-label="权限">
                        <GlassSelect
                          className="adm-select"
                          value={account.role}
                          onChange={(role) => updateDraft(account.id, { role })}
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
                          <button className="adm-btn adm-btn--small" type="button" onClick={() => openPasswordDialog(account)} disabled={busy || isCurrent} title={isCurrent ? '请使用侧栏的修改密码' : ''}>设定密码</button>
                          <button className="adm-btn adm-btn--small" type="button" onClick={() => { setMessage(''); setResetAccount(account); }} disabled={busy || isCurrent} title={isCurrent ? '不能将当前会话重置为临时密码' : ''}>重置</button>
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

      <AccessibleDialog open={createOpen} title="新增账户" description="系统将生成仅显示一次的临时密码。" onClose={() => setCreateOpen(false)} lockClose={busyId === 'create'} className="adm-dialog__panel--narrow">
        <form className="adm-form" onSubmit={handleCreate}>
          <label className="adm-field"><span>账号</span><input data-autofocus className="adm-input" value={createDraft.username} onChange={(event) => setCreateDraft((current) => ({ ...current, username: event.target.value }))} autoComplete="off" maxLength={64} required /></label>
          <label className="adm-field"><span>显示名称</span><input className="adm-input" value={createDraft.displayName} onChange={(event) => setCreateDraft((current) => ({ ...current, displayName: event.target.value }))} maxLength={64} required /></label>
          <label className="adm-field">
            <span>关联人员（可选）</span>
            <GlassSelect
              className="adm-select"
              value={createDraft.staffId}
              onChange={(staffId) => setCreateDraft((current) => ({ ...current, staffId }))}
              options={staffOptions()}
              aria-label="关联人员"
            />
          </label>
          <label className="adm-field">
            <span>权限</span>
            <GlassSelect
              className="adm-select"
              value={createDraft.role}
              onChange={(role) => setCreateDraft((current) => ({ ...current, role }))}
              options={ROLE_OPTIONS}
              aria-label="权限"
            />
          </label>
          {message && status === 'error' && <p className="adm-message adm-message--error" role="alert">{message}</p>}
          <footer className="adm-dialog__actions">
            <button className="adm-btn" type="button" onClick={() => setCreateOpen(false)} disabled={busyId === 'create'}>取消</button>
            <button className="adm-btn adm-btn--primary" type="submit" disabled={busyId === 'create'}>{busyId === 'create' ? '创建中…' : '创建账户'}</button>
          </footer>
        </form>
      </AccessibleDialog>

      <AccessibleDialog open={Boolean(passwordAccount)} title={`设定 ${passwordAccount?.username || ''} 的密码`} description="此密码立即生效，不要在系统外留存明文。" onClose={() => setPasswordAccount(null)} lockClose={Boolean(passwordAccount && busyId === `password:${passwordAccount.id}`)} className="adm-dialog__panel--narrow">
        <form className="adm-form" onSubmit={handleSetPassword}>
          <label className="adm-field"><span>新密码</span><input data-autofocus className="adm-input" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passwordDraft.password} onChange={(event) => setPasswordDraft((current) => ({ ...current, password: event.target.value }))} disabled={Boolean(passwordAccount && busyId === `password:${passwordAccount.id}`)} required /></label>
          <label className="adm-field"><span>确认新密码</span><input className="adm-input" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passwordDraft.confirmation} onChange={(event) => setPasswordDraft((current) => ({ ...current, confirmation: event.target.value }))} disabled={Boolean(passwordAccount && busyId === `password:${passwordAccount.id}`)} required /></label>
          {message && status === 'error' && <p className="adm-message adm-message--error" role="alert">{message}</p>}
          <footer className="adm-dialog__actions"><button className="adm-btn" type="button" onClick={() => setPasswordAccount(null)} disabled={Boolean(passwordAccount && busyId === `password:${passwordAccount.id}`)}>取消</button><button className="adm-btn adm-btn--primary" type="submit" disabled={Boolean(passwordAccount && busyId === `password:${passwordAccount.id}`)}>{passwordAccount && busyId === `password:${passwordAccount.id}` ? '保存中…' : '保存密码'}</button></footer>
        </form>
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
