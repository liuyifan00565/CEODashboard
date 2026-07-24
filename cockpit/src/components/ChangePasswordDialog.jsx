import { useState } from 'react';
import { changePassword } from '../lib/auth';
import AccessibleDialog from './AccessibleDialog';
import './AdminSystem.css';

export default function ChangePasswordDialog({ open, forced = false, onClose, onChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  function clearSensitiveState() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setStatus('idle');
    setMessage('');
  }

  function handleClose() {
    if (forced || status === 'submitting') return;
    clearSensitiveState();
    onClose?.();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (newPassword.length < 8 || newPassword.length > 128) {
      setStatus('error');
      setMessage('新密码长度需为 8–128 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus('error');
      setMessage('两次输入的新密码不一致');
      return;
    }

    setStatus('submitting');
    setMessage('');
    try {
      const user = await changePassword(currentPassword, newPassword);
      setStatus('success');
      setMessage('密码已更新');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onChanged?.(user);
      if (!forced) {
        clearSensitiveState();
        onClose?.();
      }
    } catch (error) {
      setStatus('error');
      setMessage(error.message || '密码修改失败');
    }
  }

  return (
    <AccessibleDialog
      open={open}
      title={forced ? '首次登录需修改密码' : '修改密码'}
      description={forced ? '完成改密后才能访问经营数据。' : '修改成功后，其他设备的登录会话将失效。'}
      onClose={handleClose}
      lockClose={forced || status === 'submitting'}
      className="adm-dialog__panel--narrow"
    >
      <form className="adm-form" onSubmit={handleSubmit}>
        {!forced && (
          <label className="adm-field">
            <span>当前密码</span>
            <input
              data-autofocus
              className="adm-input"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={status === 'submitting'}
              required
            />
          </label>
        )}
        <label className="adm-field">
          <span>新密码</span>
          <input
            data-autofocus={forced ? true : undefined}
            className="adm-input"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={status === 'submitting'}
            required
          />
          <small>8–128 位</small>
        </label>
        <label className="adm-field">
          <span>确认新密码</span>
          <input
            className="adm-input"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={status === 'submitting'}
            required
          />
        </label>
        {message && <p className={`adm-message adm-message--${status}`} role={status === 'error' ? 'alert' : 'status'}>{message}</p>}
        <footer className="adm-dialog__actions">
          {forced && onLogout && <button className="adm-btn" type="button" onClick={onLogout} disabled={status === 'submitting'}>退出登录</button>}
          {!forced && <button className="adm-btn" type="button" onClick={handleClose} disabled={status === 'submitting'}>取消</button>}
          <button className="adm-btn adm-btn--primary" type="submit" disabled={status === 'submitting'}>
            {status === 'submitting' ? '正在保存…' : '保存新密码'}
          </button>
        </footer>
      </form>
    </AccessibleDialog>
  );
}
