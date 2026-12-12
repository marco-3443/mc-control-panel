import { useState, type FormEvent } from 'react';
import { api, setAuthToken } from '../api';
import type { User } from '../types';

interface Props {
  backendOnline: boolean;
  checkingBackend: boolean;
  onRetryConnect: () => void;
  onAuthenticated: (user: User) => void;
}

export function GatewayLogin({
  backendOnline,
  checkingBackend,
  onRetryConnect,
  onAuthenticated,
}: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (!backendOnline) {
      setError('الخادم المحلي غير متصل حالياً، يرجى التأكد من تشغيل برنامج الاستضافة على الجهاز.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await api.login(username.trim(), password);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message || 'اسم المستخدم أو كلمة المرور غير صحيحة');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="gateway-shell">
      <div className="gateway-card">
        <div className="brand" style={{ padding: 0 }}>
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <polygon points="12,2 21,7 12,12 3,7" fill="#ffffff" />
            <polygon points="21,7 21,17 12,22 12,12" fill="#d8d8d8" />
            <polygon points="3,7 12,12 12,22 3,17" fill="#22c55e" />
          </svg>
          <span className="brand-name" style={{ fontSize: 18 }}>
            لوحة تحكم خوادم ماين كرافت
          </span>
        </div>

        {!checkingBackend && !backendOnline && (
          <div className="alert-box error" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span>الخادم المحلي غير متصل حالياً، يرجى التأكد من تشغيل برنامج الاستضافة على الجهاز.</span>
            <button type="button" className="btn btn-sm" onClick={onRetryConnect}>
              إعادة فحص الاتصال
            </button>
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-field">
            <label className="form-label" htmlFor="loginUser">
              اسم المستخدم
            </label>
            <input
              id="loginUser"
              type="text"
              className="field-input"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="loginPass">
              كلمة المرور
            </label>
            <input
              id="loginPass"
              type="password"
              className="field-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && <div className="alert-box error">{error}</div>}

          <button
            type="submit"
            className="btn btn-start"
            disabled={loading || checkingBackend || !backendOnline}
            style={{ width: '100%' }}
          >
            {checkingBackend
              ? 'جاري التحقق من الخادم...'
              : loading
              ? 'جاري تسجيل الدخول...'
              : 'تسجيل الدخول'}
          </button>
        </form>
      </div>
    </div>
  );
}
