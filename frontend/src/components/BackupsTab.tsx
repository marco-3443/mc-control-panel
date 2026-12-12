import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { api } from '../api';
import { browserStorage, type ClientBackupRecord } from '../storage';
import type { ServerItem, UserRole } from '../types';

interface Props {
  server: ServerItem;
  username: string;
  userRole: UserRole;
}

export function BackupsTab({ server, username, userRole }: Props) {
  const [records, setRecords] = useState<ClientBackupRecord[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const canManage = userRole === 'owner' || userRole === 'admin';

  const loadHistory = useCallback(async () => {
    try {
      const list = await browserStorage.listClientBackupRecords(server.id);
      setRecords(list);
    } catch {
      // Ignore IndexedDB unavailability
    }
  }, [server.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleDownloadBackup() {
    setDownloading(true);
    setError('');
    setMessage('');
    try {
      const result = await api.streamBackupToDevice(server.id);
      await browserStorage.addClientBackupRecord({
        id: `bkp-${Date.now()}`,
        serverId: server.id,
        serverName: server.name,
        filename: result.filename,
        sizeBytes: result.sizeBytes,
        downloadedAt: new Date().toISOString(),
        username,
      });
      setMessage(
        `تم تحميل النسخة الاحتياطية (${result.filename}) مباشرة إلى جهازك دون استهلاك مساحة من الخادم.`
      );
      await loadHistory();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleRestoreUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm(`هل تريد استعادة النسخة الاحتياطية «${file.name}»؟ تأكد من إيقاف الخادم أولاً.`)) {
      e.target.value = '';
      return;
    }

    setRestoring(true);
    setError('');
    setMessage('');
    try {
      const res = await api.restoreBackupFromDevice(server.id, file);
      setMessage(`تم رفع واستعادة النسخة الاحتياطية (${res.filename}) بنجاح.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  }

  async function handleRemoveRecord(id: string) {
    await browserStorage.deleteClientBackupRecord(id);
    await loadHistory();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel-card">
        <div className="panel-toolbar">
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>
              النسخ الاحتياطي المباشر على جهازك (بلا استهلاك لمساحة الخادم)
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              يتم ضغط ملفات العالم وإرسالها مباشرة إلى متصفحك بصيغة .zip، ويمكنك استعادتها في أي وقت.
            </div>
          </div>

          {canManage && (
            <div className="power-controls">
              <button
                type="button"
                className="btn btn-sm btn-start"
                disabled={downloading}
                onClick={() => void handleDownloadBackup()}
              >
                {downloading ? 'جاري التحضير والبث...' : 'تحميل نسخة احتياطية إلى جهازي'}
              </button>

              <label className="btn btn-sm" style={{ cursor: restoring ? 'not-allowed' : 'pointer' }}>
                {restoring ? 'جاري الاستعادة...' : 'استعادة نسخة من جهازي'}
                <input
                  type="file"
                  accept=".zip"
                  hidden
                  disabled={restoring}
                  onChange={handleRestoreUpload}
                />
              </label>
            </div>
          )}
        </div>

        {message && (
          <div className="alert-box success" style={{ margin: '12px 20px' }}>
            {message}
          </div>
        )}
        {error && (
          <div className="alert-box error" style={{ margin: '12px 20px' }}>
            {error}
          </div>
        )}
      </div>

      <div className="panel-card">
        <div className="panel-toolbar">
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            سجل النسخ المحفوظة على متصفحك (IndexedDB)
          </span>
          <span className="meta-chip">{records.length} سجل</span>
        </div>

        {records.length === 0 ? (
          <div className="panel-row">
            <span className="panel-row-meta">
              لم تقم بتحميل أي نسخة احتياطية من هذا المتصفح بعد.
            </span>
          </div>
        ) : (
          records.map((rec) => (
            <div key={rec.id} className="panel-row">
              <div className="panel-row-main">
                <div>
                  <div>{rec.filename}</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    تم التحميل بواسطة {rec.username} — {new Date(rec.downloadedAt).toLocaleString('ar-SA')}
                  </div>
                </div>
              </div>
              <div className="panel-row-meta">
                <span>{(rec.sizeBytes / (1024 * 1024)).toFixed(2)} MB</span>
                <span className="badge-ok">محفوظ محلياً</span>
                <button
                  type="button"
                  className="copy-btn"
                  style={{ color: 'var(--status-offline)' }}
                  onClick={() => void handleRemoveRecord(rec.id)}
                >
                  إزالة من السجل
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
