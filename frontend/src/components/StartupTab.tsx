import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { ServerItem, UserRole } from '../types';

interface Props {
  server: ServerItem;
  userRole: UserRole;
  onUpdated: (server: ServerItem) => void;
}

export function StartupTab({ server, userRole, onUpdated }: Props) {
  const [memoryMb, setMemoryMb] = useState(server.memory_mb);
  const [javaBin, setJavaBin] = useState(server.java_bin);
  const [exePath, setExePath] = useState(server.executable_path);
  const [jvmFlags, setJvmFlags] = useState(server.jvm_flags);
  const [startupCmd, setStartupCmd] = useState(server.startup_command);
  const [gameVersion, setGameVersion] = useState(server.game_version);
  const [port, setPort] = useState(server.port);

  const [props, setProps] = useState<Record<string, string>>({});
  const [savingStartup, setSavingStartup] = useState(false);
  const [savingProps, setSavingProps] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const canManage = userRole === 'owner' || userRole === 'admin';
  const isOwner = userRole === 'owner';

  useEffect(() => {
    setMemoryMb(server.memory_mb);
    setJavaBin(server.java_bin);
    setExePath(server.executable_path);
    setJvmFlags(server.jvm_flags);
    setStartupCmd(server.startup_command);
    setGameVersion(server.game_version);
    setPort(server.port);

    void api
      .getProperties(server.id)
      .then((res) => setProps(res.properties))
      .catch(() => setProps({}));
  }, [server]);

  async function handleSaveStartup(e: FormEvent) {
    e.preventDefault();
    setSavingStartup(true);
    setMessage('');
    setError('');
    try {
      const payload: Partial<ServerItem> = {
        memory_mb: Number(memoryMb),
        java_bin: javaBin.trim(),
        executable_path: exePath.trim(),
        jvm_flags: jvmFlags.trim(),
        game_version: gameVersion.trim(),
        port: Number(port),
      };
      if (isOwner) {
        payload.startup_command = startupCmd.trim();
      }
      const res = await api.updateStartup(server.id, payload);
      onUpdated(res.server);
      setMessage('تم حفظ إعدادات التشغيل ومتغيرات المحرك بنجاح.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingStartup(false);
    }
  }

  async function handleSaveProps(e: FormEvent) {
    e.preventDefault();
    setSavingProps(true);
    setMessage('');
    setError('');
    try {
      const res = await api.updateProperties(server.id, props);
      setProps(res.properties);
      setMessage('تم تحديث ملف خصائص الخادم (server.properties) بنجاح.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingProps(false);
    }
  }

  async function handleAcceptEula() {
    setMessage('');
    setError('');
    try {
      await api.acceptEula(server.id);
      setMessage('تمت الموافقة على اتفاقية EULA وكتابة ملف eula.txt بنجاح.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {message && <div className="alert-box success">{message}</div>}
      {error && <div className="alert-box error">{error}</div>}

      <form onSubmit={handleSaveStartup} className="panel-card">
        <div className="panel-toolbar">
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            متغيرات التشغيل والمحرك ({server.edition === 'java' ? 'إصدار جافا' : 'إصدار بيدروك'})
          </span>
          <div className="power-controls">
            {canManage && server.edition === 'java' && (
              <button type="button" className="btn btn-sm" onClick={() => void handleAcceptEula()}>
                الموافقة على EULA
              </button>
            )}
            {canManage && (
              <button type="submit" className="btn btn-sm btn-start" disabled={savingStartup}>
                {savingStartup ? 'جاري الحفظ...' : 'حفظ إعدادات التشغيل'}
              </button>
            )}
          </div>
        </div>

        <div className="form-grid">
          <div className="form-field">
            <label className="form-label">الذاكرة المخصصة (RAM بالميجابايت)</label>
            <input
              type="number"
              className="field-input"
              value={memoryMb}
              onChange={(e) => setMemoryMb(Number(e.target.value))}
              disabled={!canManage}
            />
          </div>

          <div className="form-field">
            <label className="form-label">
              {server.edition === 'java' ? 'مسار ملف الخادم (JAR)' : 'مسار ملف التشغيل (EXE)'}
            </label>
            <input
              type="text"
              className="field-input"
              style={{ direction: 'ltr', textAlign: 'left' }}
              value={exePath}
              onChange={(e) => setExePath(e.target.value)}
              disabled={!canManage}
            />
          </div>

          {server.edition === 'java' && (
            <div className="form-field">
              <label className="form-label">مسار مشغل جافا (Java Binary)</label>
              <input
                type="text"
                className="field-input"
                style={{ direction: 'ltr', textAlign: 'left' }}
                value={javaBin}
                onChange={(e) => setJavaBin(e.target.value)}
                disabled={!canManage}
              />
            </div>
          )}

          <div className="form-field">
            <label className="form-label">إصدار اللعبة ومنفذ الشبكة</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="field-input"
                value={gameVersion}
                onChange={(e) => setGameVersion(e.target.value)}
                disabled={!canManage}
              />
              <input
                type="number"
                className="field-input"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                disabled={!canManage}
              />
            </div>
          </div>

          {server.edition === 'java' && (
            <div className="form-field" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label">معاملات جافا (JVM Flags)</label>
              <input
                type="text"
                className="field-input"
                style={{ direction: 'ltr', textAlign: 'left', fontFamily: 'var(--font-mono)' }}
                value={jvmFlags}
                onChange={(e) => setJvmFlags(e.target.value)}
                disabled={!canManage}
              />
            </div>
          )}

          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label">قالب أمر التشغيل (Startup Command Template — للمالك فقط)</label>
            <input
              type="text"
              className="field-input"
              style={{ direction: 'ltr', textAlign: 'left', fontFamily: 'var(--font-mono)' }}
              value={startupCmd}
              onChange={(e) => setStartupCmd(e.target.value)}
              disabled={!isOwner}
            />
          </div>
        </div>
      </form>

      <form onSubmit={handleSaveProps} className="panel-card">
        <div className="panel-toolbar">
          <span style={{ fontSize: 13, fontWeight: 500 }}>خصائص الخادم (server.properties)</span>
          {canManage && (
            <button type="submit" className="btn btn-sm btn-start" disabled={savingProps}>
              {savingProps ? 'جاري الحفظ...' : 'حفظ الخصائص'}
            </button>
          )}
        </div>

        <div className="form-grid">
          {[
            { key: 'motd', label: 'رسالة الترحيب (MOTD)' },
            { key: 'max-players', label: 'الحد الأقصى للاعبين' },
            { key: 'gamemode', label: 'نمط اللعب (survival / creative / adventure)' },
            { key: 'difficulty', label: 'مستوى الصعوبة (peaceful / easy / normal / hard)' },
            { key: 'server-port', label: 'منفذ الخادم (Port)' },
            { key: 'view-distance', label: 'مسافة الرؤية (View Distance)' },
            { key: 'online-mode', label: 'التحقق من الحسابات الأصلية (online-mode)' },
            { key: 'pvp', label: 'القتال بين اللاعبين (PVP)' },
            { key: 'white-list', label: 'القائمة البيضاء (white-list)' },
          ].map((field) => (
            <div key={field.key} className="form-field">
              <label className="form-label">{field.label}</label>
              <input
                type="text"
                className="field-input"
                value={props[field.key] ?? ''}
                onChange={(e) => setProps((prev) => ({ ...prev, [field.key]: e.target.value }))}
                disabled={!canManage}
              />
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}
