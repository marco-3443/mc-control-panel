import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from '../api';
import type { AuditLogItem, User, UserRole } from '../types';

interface Props {
  mode: 'users' | 'audit';
  currentUser: User;
}

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'المالك',
  admin: 'مشرف عام',
  moderator: 'مراقب',
};

export function UsersAuditView({ mode, currentUser }: Props) {
  const [users, setUsers] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('admin');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadData = useCallback(async () => {
    setError('');
    try {
      if (mode === 'users' && currentUser.role === 'owner') {
        const res = await api.listUsers();
        setUsers(res.users);
      } else if (mode === 'audit') {
        const res = await api.getAuditLogs(150);
        setLogs(res.logs);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [mode, currentUser.role]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createUser({ username: username.trim(), password, role });
      setUsername('');
      setPassword('');
      setMessage('تم إضافة العضو الجديد وتعيين صلاحياته بنجاح.');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleChangeRole(userId: number, nextRole: UserRole) {
    try {
      await api.updateUser(userId, { role: nextRole });
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteUser(user: User) {
    if (!window.confirm(`هل أنت متأكد من حذف المستخدم «${user.username}»؟`)) return;
    try {
      await api.deleteUser(user.id);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleExportState() {
    setError('');
    setMessage('');
    try {
      const data = await api.exportSystemState();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mc-panel-state-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage('تم تصدير نسخة إعدادات النظام (JSON) إلى جهازك بنجاح.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleImportState(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');
    try {
      const text = await file.text();
      const json = JSON.parse(text) as unknown;
      const res = await api.importSystemState(json);
      setMessage(
        `تم استيراد الإعدادات بنجاح (${res.importedServers} خادم، ${res.importedUsers} مستخدم).`
      );
      await loadData();
    } catch (err) {
      setError((err as Error).message || 'فشل قراءة ملف JSON');
    } finally {
      e.target.value = '';
    }
  }

  if (mode === 'users') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <header className="server-header">
          <div className="server-identity">
            <h1 className="server-title">إدارة المستخدمين والصلاحيات</h1>
            <p style={{ color: 'var(--ink-body)', fontSize: 13 }}>
              أضف أعضاء الفريق وحدد أدوارهم (المالك، مشرف عام، مراقب) أو صدّر واستورد إعدادات النظام.
            </p>
          </div>
          <div className="power-controls">
            <button type="button" className="btn" onClick={() => void handleExportState()}>
              تصدير الإعدادات (JSON)
            </button>
            <label className="btn" style={{ cursor: 'pointer' }}>
              استيراد الإعدادات (JSON)
              <input type="file" accept=".json" hidden onChange={handleImportState} />
            </label>
          </div>
        </header>

        {message && <div className="alert-box success">{message}</div>}
        {error && <div className="alert-box error">{error}</div>}

        <form onSubmit={handleCreateUser} className="panel-card">
          <div className="panel-toolbar">
            <span style={{ fontSize: 13, fontWeight: 500 }}>إضافة عضو جديد</span>
            <button type="submit" className="btn btn-sm btn-start">
              إضافة المستخدم
            </button>
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="form-field">
              <label className="form-label">اسم المستخدم</label>
              <input
                type="text"
                className="field-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label">كلمة المرور</label>
              <input
                type="password"
                className="field-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label">الدور الوظيفي</label>
              <select
                className="field-select"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
              >
                <option value="admin">مشرف عام (Admin)</option>
                <option value="moderator">مراقب (Moderator)</option>
                <option value="owner">مالك (Owner)</option>
              </select>
            </div>
          </div>
        </form>

        <div className="panel-card">
          <div className="panel-toolbar">
            <span style={{ fontSize: 13, fontWeight: 500 }}>الأعضاء المسجلون</span>
            <span className="meta-chip">{users.length} مستخدم</span>
          </div>
          {users.map((u) => (
            <div key={u.id} className="panel-row">
              <div className="panel-row-main">
                <span>{u.username}</span>
                {u.id === currentUser.id && <span className="badge-ok">أنت</span>}
              </div>
              <div className="panel-row-meta">
                <select
                  className="field-select"
                  style={{ width: 150, padding: '5px 8px' }}
                  value={u.role}
                  disabled={u.id === currentUser.id}
                  onChange={(e) => void handleChangeRole(u.id, e.target.value as UserRole)}
                >
                  <option value="owner">{ROLE_LABELS.owner}</option>
                  <option value="admin">{ROLE_LABELS.admin}</option>
                  <option value="moderator">{ROLE_LABELS.moderator}</option>
                </select>
                {u.id !== currentUser.id && (
                  <button
                    type="button"
                    className="copy-btn"
                    style={{ color: 'var(--status-offline)' }}
                    onClick={() => void handleDeleteUser(u)}
                  >
                    حذف
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header className="server-header">
        <div className="server-identity">
          <h1 className="server-title">سجل التدقيق والنشاط العربي</h1>
          <p style={{ color: 'var(--ink-body)', fontSize: 13 }}>
            توثيق زمني كامل لجميع عمليات التشغيل، الأوامر، تعديلات الملفات، والنسخ الاحتياطي.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void loadData()}>
          تحديث السجل
        </button>
      </header>

      {error && <div className="alert-box error">{error}</div>}

      <div className="panel-card">
        {logs.length === 0 ? (
          <div className="panel-row">
            <span className="panel-row-meta">لا توجد سجلات نشاط مسجلة بعد.</span>
          </div>
        ) : (
          logs.map((entry) => (
            <div key={entry.id} className="panel-row">
              <div className="panel-row-main" style={{ fontFamily: 'var(--font-sans)' }}>
                <span>{entry.arabic_message}</span>
              </div>
              <div className="panel-row-meta">
                <span className="meta-chip">{entry.action}</span>
                <span>{new Date(entry.created_at + 'Z').toLocaleString('ar-SA')}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
