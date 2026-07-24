import { useState } from 'react';
import { login } from '../lib/auth';
import './LoginPage.css';

export default function LoginPage({ onLoggedIn }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [step, setStep] = useState('password'); // password | totp
  const [status, setStatus] = useState('idle'); // idle | submitting | error
  const [error, setError] = useState('');

  function backToPassword() {
    setStep('password');
    setToken('');
    setStatus('idle');
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (step === 'password' && (!username.trim() || !password)) {
      setStatus('error');
      setError('请输入账号和密码');
      return;
    }
    if (step === 'totp' && !token.trim()) {
      setStatus('error');
      setError('请输入两步验证码');
      return;
    }
    setStatus('submitting');
    setError('');
    try {
      const result = await login(username.trim(), password, step === 'totp' ? token.trim() : undefined);
      if (result.totpRequired) {
        setStep('totp');
        setStatus('idle');
        return;
      }
      onLoggedIn(result.user);
    } catch (err) {
      setStatus('error');
      setError(err.message || '登录失败');
      // 服务端提示仍需两步验证（验证码错误或已锁定）时，停留在验证码步骤。
      if (err.totpRequired) setStep('totp');
    }
  }

  const submitting = status === 'submitting';

  return (
    <div className="login-page">
      <div className="bg" aria-hidden="true" />
      <form className="login-card" onSubmit={handleSubmit}>
        <b className="login-card__title">福客经营驾驶舱</b>
        <span className="login-card__subtitle">
          {step === 'totp' ? '请输入两步验证码完成登录' : '请登录后查看经营数据'}
        </span>

        {step === 'password' ? (
          <>
            <label className="login-field">
              <span>账号</span>
              <input
                className="login-input"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="login-field">
              <span>密码</span>
              <input
                className="login-input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
              />
            </label>
          </>
        ) : (
          <label className="login-field">
            <span>两步验证码</span>
            <input
              className="login-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="6 位动态码"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={submitting}
            />
            <small className="login-hint">请输入任一已绑定验证器 App 显示的 6 位动态码。</small>
          </label>
        )}

        {status === 'error' && <span className="login-error" role="alert">{error}</span>}

        <button className="login-submit" type="submit" disabled={submitting}>
          {submitting ? '登录中…' : step === 'totp' ? '验证并登录' : '登录'}
        </button>

        {step === 'totp' && (
          <button className="login-secondary" type="button" onClick={backToPassword} disabled={submitting}>
            返回重新输入账号密码
          </button>
        )}
      </form>
    </div>
  );
}
