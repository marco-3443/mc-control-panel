import { useState, type FormEvent } from 'react';
import { api, getBackendUrl, setAuthToken, setBackendUrl } from '../api';
import { browserStorage, type TunnelProfile } from '../storage';
import type { User } from '../types';

interface Props {
  onAuthenticated: (user: User, tunnelUrl: string) => void;
}

export function GatewayLogin({ onAuthenticated }: Props) {
  const [profiles, setProfiles] = useState<TunnelProfile[]>(() => browserStorage.getTunnelProfiles());
  const [urlInput, setUrlInput] = useState(
    getBackendUrl() || profiles[0]?.url || 'http://localhost:3001'
  );
  const [profileLabel, setProfileLabel] = useState('');
  const [pingStatus, setPingStatus] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle');
  const [pingMessage, setPingMessage] = useState('');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleTestConnection() {
    setPingStatus('checking');
    setPingMessage('جاري فحص الاتصال بالعقدة المحلية...');
    setError('');
    try {
      const cleanUrl = urlInput.trim().replace(/\/+$/, '');
      const health = await api.health(cleanUrl);
      setBackendUrl(cleanUrl);
      setProfiles(browserStorage.saveTunnelProfile(cleanUrl, profileLabel));
      setPingStatus('ok');
      setPingMessage(
        health.tunnel?.url
          ? `متصل بنجاح — النفق النشط: ${health.tunnel.url}`
          : 'متصل بالعقدة المحلية بنجاح'
      );
    } catch (err) {
      setPingStatus('error');
      setPingMessage((err as Error).message || 'تعذر الوصول إلى الرابط المدخل');
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const cleanUrl = urlInput.trim().replace(/\/+$/, '');
      if (!cleanUrl) {
        throw new Error('يرجى إدخال رابط الوكيل المحلي أو رابط Cloudflare Tunnel');
      }
      setBackendUrl(cleanUrl);
      setProfiles(browserStorage.saveTunnelProfile(cleanUrl, profileLabel));
      const res = await api.login(username.trim(), password);
      setAuthToken(res.token);
      onAuthenticated(res.user, cleanUrl);
    } catch (err) {
      setError((err as Error).message || 'فشل تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  }

  function handleSelectProfile(url: string) {
    setUrlInput(url);
    setPingStatus('idle');
    setPingMessage('');
  }

  function handleRemoveProfile(url: string) {
    setProfiles(browserStorage.removeTunnelProfile(url));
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

        <p style={{ color: 'var(--ink-body)', fontSize: 13 }}>
          أدخل رابط نفق Cloudflare السريع (<span style={{ fontFamily: 'var(--font-mono)' }}>*.trycloudflare.com</span>) أو
          اختر عقدة محفوظة للاتصال بوكيل الاستضافة ثم سجّل الدخول.
        </p>

        {profiles.length > 0 && (
          <div className="form-field">
            <span className="form-label">الروابط المحفوظة سابقاً</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {profiles.map((prof) => (
                <div
                  key={prof.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--bg-sidebar)',
                    border: '1px solid var(--border-chip)',
                  }}
                >
                  <button
                    type="button"
                    style={{
                      textAlign: 'right',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      color: urlInput === prof.url ? 'var(--status-online)' : 'var(--ink-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                    }}
                    onClick={() => handleSelectProfile(prof.url)}
                  >
                    {prof.label}
                  </button>
                  <button
                    type="button"
                    className="copy-btn"
                    style={{ color: 'var(--status-offline)' }}
                    onClick={() => handleRemoveProfile(prof.url)}
                  >
                    حذف
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="form-field">
          <label className="form-label" htmlFor="gatewayUrl">
            رابط الوكيل المحلي (Cloudflare Tunnel URL)
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="gatewayUrl"
              type="url"
              className="field-input"
              style={{ direction: 'ltr', textAlign: 'left', fontFamily: 'var(--font-mono)' }}
              placeholder="https://example.trycloudflare.com"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button type="button" className="btn" onClick={handleTestConnection}>
              فحص
            </button>
          </div>
          <input
            type="text"
            className="field-input"
            placeholder="اسم اختياري للعقدة (مثال: سيرفر المنزل)"
            value={profileLabel}
            onChange={(e) => setProfileLabel(e.target.value)}
          />
        </div>

        {pingMessage && (
          <div className={`alert-box ${pingStatus === 'ok' ? 'success' : pingStatus === 'error' ? 'error' : ''}`}>
            {pingMessage}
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

          <button type="submit" className="btn btn-start" disabled={loading} style={{ width: '100%' }}>
            {loading ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول والاتصال'}
          </button>
        </form>
      </div>
    </div>
  );
}
