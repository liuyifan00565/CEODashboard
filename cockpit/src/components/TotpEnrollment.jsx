import { useEffect, useState } from 'react';
import {
  addTotpDevice,
  confirmTotpDevice,
  fetchTotpDevices,
  removeTotpDevice,
  toggleTotp,
} from '../lib/auth';
import AccessibleDialog from './AccessibleDialog';

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

// 超级管理员本人的两步验证面板：主开关 + 按设备管理（添加/删除，各设备独立密钥）。
export default function TotpEnrollment({ onChanged }) {
  const [data, setData] = useState(null); // { enabled, devices: [] }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('status');

  const [addOpen, setAddOpen] = useState(false);
  const [addPhase, setAddPhase] = useState('name'); // name | scan
  const [label, setLabel] = useState('');
  const [draft, setDraft] = useState(null); // { deviceId, secret, qrDataUrl }
  const [token, setToken] = useState('');
  const [keyCopied, setKeyCopied] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [password, setPassword] = useState('');

  const devices = data?.devices ?? [];
  const enabled = data?.enabled === true;

  function report(kind, text) { setMessageKind(kind); setMessage(text); }

  async function load() {
    try {
      setData(await fetchTotpDevices());
    } catch (error) {
      report('error', error.message || '两步验证状态加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  // 主开关或设备变化会影响登录侧的 totpEnabled，刷新一次身份。
  async function applyResult(result) {
    setData(result);
    await onChanged?.();
  }

  function closeAdd() {
    setAddOpen(false);
    setAddPhase('name');
    setLabel('');
    setDraft(null);
    setToken('');
    setKeyCopied(false);
  }

  async function handleCopyKey() {
    if (!draft?.secret) return;
    try {
      await navigator.clipboard.writeText(draft.secret);
      setKeyCopied(true);
      setTimeout(() => setKeyCopied(false), 2000);
    } catch {
      report('error', '复制失败，请手动选择密钥复制');
    }
  }

  async function handleAddName(event) {
    event.preventDefault();
    if (!label.trim()) { report('error', '请输入设备名称'); return; }
    setBusy(true);
    try {
      const result = await addTotpDevice(label.trim());
      setDraft(result);
      setAddPhase('scan');
    } catch (error) {
      report('error', error.message || '添加设备失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddConfirm(event) {
    event.preventDefault();
    if (!token.trim()) { report('error', '请输入验证器 App 显示的 6 位验证码'); return; }
    setBusy(true);
    try {
      const result = await confirmTotpDevice(draft.ticket, token.trim());
      closeAdd();
      report('success', `已添加设备「${label.trim()}」`);
      await applyResult(result);
    } catch (error) {
      report('error', error.message || '验证码确认失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const result = await removeTotpDevice(deleteTarget.id);
      setDeleteTarget(null);
      report('success', `已删除设备「${deleteTarget.label}」`);
      await applyResult(result);
    } catch (error) {
      report('error', error.message || '删除设备失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable() {
    setBusy(true);
    try {
      await applyResult(await toggleTotp(true));
      report('success', '两步验证已启用');
    } catch (error) {
      report('error', error.message || '启用失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await toggleTotp(false, password);
      setDisableOpen(false);
      setPassword('');
      report('success', '两步验证已停用（设备仍保留，可随时重新启用）');
      await applyResult(result);
    } catch (error) {
      report('error', error.message || '停用失败');
    } finally {
      setBusy(false);
    }
  }

  // 对话框放在 .adm-surface 之外：该卡片的 backdrop-filter 会成为 fixed 定位的包含块，
  // 留在卡内会让弹窗相对卡片定位而被裁切。
  return (
    <>
      <section className="adm-surface" aria-label="两步验证">
        <div className="adm-totp">
          <div className="adm-totp__head">
            <div>
              <h3>两步验证</h3>
              <span>为超级管理员登录追加验证器 App 动态码。可绑定多台设备（如经理、CEO 各自的手机），任一设备的动态码都能登录；删除某台设备即吊销该设备。停用只暂停登录校验，不删除设备。</span>
            </div>
            <div className="adm-totp__head-actions">
              {devices.length > 0 && (enabled
                ? <button className="adm-btn adm-btn--danger" type="button" onClick={() => { report('status', ''); setDisableOpen(true); }} disabled={busy}>停用两步验证</button>
                : <button className="adm-btn" type="button" onClick={handleEnable} disabled={busy}>启用两步验证</button>)}
              <button className="adm-btn adm-btn--primary" type="button" onClick={() => { report('status', ''); setAddOpen(true); }} disabled={busy}>
                <span className="adm-btn__plus" aria-hidden="true">+</span>添加设备
              </button>
            </div>
          </div>

          {message && (
            <p className={`adm-message adm-message--${messageKind}`} role={messageKind === 'error' ? 'alert' : 'status'}>{message}</p>
          )}

          <div className="adm-table-shell">
            <table className="adm-table">
              <thead>
                <tr><th>设备名称</th><th>添加时间</th><th>最近使用</th><th>操作</th></tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={4} className="adm-empty">正在加载…</td></tr>
                ) : devices.length === 0 ? (
                  <tr><td colSpan={4} className="adm-empty">尚未添加设备</td></tr>
                ) : devices.map((device) => (
                  <tr key={device.id}>
                    <td data-label="设备名称"><strong>{device.label}</strong></td>
                    <td data-label="添加时间">{formatDateTime(device.createdAt)}</td>
                    <td data-label="最近使用">{formatDateTime(device.lastUsedAt)}</td>
                    <td data-label="操作">
                      <button className="adm-btn adm-btn--small adm-btn--danger" type="button" onClick={() => { report('status', ''); setDeleteTarget(device); }} disabled={busy}>删除</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <AccessibleDialog
        open={addOpen}
        title="添加设备"
        description={addPhase === 'name'
          ? '给这台设备起个名字（如「CEO 手机」「经理」），便于日后识别与删除。'
          : '用验证器 App 扫描二维码（或手动输入下方密钥），再回填 App 显示的 6 位验证码。'}
        onClose={() => { if (!busy) closeAdd(); }}
        lockClose={busy}
        className="adm-dialog__panel--narrow"
      >
        {addPhase === 'name' ? (
          <form className="adm-form" onSubmit={handleAddName}>
            <label className="adm-field">
              <span>设备名称</span>
              <input data-autofocus className="adm-input" type="text" maxLength={64} placeholder="例如：CEO 手机" value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} />
            </label>
            {messageKind === 'error' && message && <p className="adm-message adm-message--error" role="alert">{message}</p>}
            <footer className="adm-dialog__actions">
              <button className="adm-btn" type="button" onClick={closeAdd} disabled={busy}>取消</button>
              <button className="adm-btn adm-btn--primary" type="submit" disabled={busy}>{busy ? '处理中…' : '下一步'}</button>
            </footer>
          </form>
        ) : (
          <form className="adm-form" onSubmit={handleAddConfirm}>
            <div className="adm-totp__step">
              <span className="adm-totp__step-title">第 1 步 · 用验证器 App（Google Authenticator、Microsoft Authenticator、Apple 密码等）扫描二维码</span>
              <div className="adm-totp__qr">
                <img src={draft?.qrDataUrl} alt="两步验证绑定二维码" width={160} height={160} />
              </div>
              <div className="adm-totp__manual-key">
                <span>或手动输入密钥：</span>
                <div className="adm-totp__secret">
                  <code>{draft?.secret}</code>
                  <button
                    className="adm-totp__copy"
                    type="button"
                    onClick={handleCopyKey}
                    aria-label={keyCopied ? '密钥已复制' : '复制密钥'}
                    title={keyCopied ? '已复制' : '复制密钥'}
                  >
                    {keyCopied ? (
                      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                        <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                        <rect x="5.75" y="5.75" width="8" height="8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M10.5 3.6a1.6 1.6 0 0 0-1.35-1.35H3.85A1.6 1.6 0 0 0 2.25 3.85v5.3A1.6 1.6 0 0 0 3.6 10.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            </div>
            <label className="adm-field adm-totp__step">
              <span className="adm-totp__step-title">第 2 步 · 输入 App 上显示的 6 位验证码</span>
              <input className="adm-input" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="6 位动态码" value={token} onChange={(e) => setToken(e.target.value)} disabled={busy} />
            </label>
            {messageKind === 'error' && message && <p className="adm-message adm-message--error" role="alert">{message}</p>}
            <footer className="adm-dialog__actions">
              <button className="adm-btn" type="button" onClick={closeAdd} disabled={busy}>取消</button>
              <button className="adm-btn adm-btn--primary" type="submit" disabled={busy}>{busy ? '确认中…' : '确认添加'}</button>
            </footer>
          </form>
        )}
      </AccessibleDialog>

      <AccessibleDialog
        open={Boolean(deleteTarget)}
        title="删除设备"
        description={`删除后「${deleteTarget?.label || '该设备'}」的验证码立即失效，该设备将无法再用于登录。`}
        onClose={() => { if (!busy) setDeleteTarget(null); }}
        lockClose={busy}
        className="adm-dialog__panel--narrow"
      >
        {messageKind === 'error' && message && <p className="adm-message adm-message--error" role="alert">{message}</p>}
        <footer className="adm-dialog__actions">
          <button className="adm-btn" type="button" onClick={() => setDeleteTarget(null)} disabled={busy}>取消</button>
          <button className="adm-btn adm-btn--danger" type="button" onClick={handleDelete} disabled={busy} data-autofocus>{busy ? '删除中…' : '确认删除'}</button>
        </footer>
      </AccessibleDialog>

      <AccessibleDialog
        open={disableOpen}
        title="停用两步验证"
        description="停用后账号将仅凭密码登录（已绑定的设备会保留，可随时重新启用）。请输入当前密码确认。"
        onClose={() => { if (!busy) { setDisableOpen(false); setPassword(''); } }}
        lockClose={busy}
        className="adm-dialog__panel--narrow"
      >
        <form className="adm-form" onSubmit={handleDisable}>
          <label className="adm-field">
            <span>当前密码</span>
            <input data-autofocus className="adm-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
          </label>
          {messageKind === 'error' && message && <p className="adm-message adm-message--error" role="alert">{message}</p>}
          <footer className="adm-dialog__actions">
            <button className="adm-btn" type="button" onClick={() => { setDisableOpen(false); setPassword(''); }} disabled={busy}>取消</button>
            <button className="adm-btn adm-btn--danger" type="submit" disabled={busy}>{busy ? '停用中…' : '确认停用'}</button>
          </footer>
        </form>
      </AccessibleDialog>
    </>
  );
}
