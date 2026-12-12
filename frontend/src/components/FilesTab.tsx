import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { api } from '../api';
import type { FileItem, UserRole } from '../types';

interface Props {
  serverId: string;
  userRole: UserRole;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FilesTab({ serverId, userRole }: Props) {
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [saving, setSaving] = useState(false);

  const canWrite = userRole === 'owner' || userRole === 'admin';

  const loadFiles = useCallback(async (dir: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listFiles(serverId, dir);
      setItems(res.items);
      setCurrentPath(res.path);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void loadFiles('');
  }, [loadFiles]);

  async function handleOpenFile(item: FileItem) {
    if (item.isDirectory) {
      void loadFiles(item.path);
      return;
    }
    setError('');
    try {
      const res = await api.readFile(serverId, item.path);
      setEditingPath(res.path);
      setEditorContent(res.content);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveFile() {
    if (!editingPath) return;
    setSaving(true);
    setError('');
    try {
      await api.writeFile(serverId, editingPath, editorContent);
      setEditingPath(null);
      await loadFiles(currentPath);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateFolder() {
    const name = window.prompt('أدخل اسم المجلد الجديد:');
    if (!name?.trim()) return;
    const target = currentPath ? `${currentPath}/${name.trim()}` : name.trim();
    try {
      await api.createFolder(serverId, target);
      await loadFiles(currentPath);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRename(item: FileItem) {
    const nextName = window.prompt('أدخل الاسم الجديد:', item.name);
    if (!nextName?.trim() || nextName.trim() === item.name) return;
    const parent = item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : '';
    const to = parent ? `${parent}/${nextName.trim()}` : nextName.trim();
    try {
      await api.renameFile(serverId, item.path, to);
      await loadFiles(currentPath);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDelete(item: FileItem) {
    if (!window.confirm(`هل أنت متأكد من حذف «${item.name}»؟`)) return;
    try {
      await api.deleteFile(serverId, item.path);
      await loadFiles(currentPath);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      await api.uploadFile(serverId, currentPath, file);
      await loadFiles(currentPath);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      e.target.value = '';
    }
  }

  const breadcrumbs = currentPath ? currentPath.split('/').filter(Boolean) : [];

  return (
    <div className="panel-card">
      <div className="panel-toolbar">
        <div className="server-meta">
          <button type="button" className="meta-chip" onClick={() => void loadFiles('')}>
            / الجذر
          </button>
          {breadcrumbs.map((seg, idx) => {
            const segPath = breadcrumbs.slice(0, idx + 1).join('/');
            return (
              <button
                key={segPath}
                type="button"
                className="meta-chip"
                onClick={() => void loadFiles(segPath)}
              >
                {seg}
              </button>
            );
          })}
        </div>

        {canWrite && (
          <div className="power-controls">
            <button type="button" className="btn btn-sm" onClick={handleCreateFolder}>
              مجلد جديد
            </button>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              رفع ملف
              <input type="file" hidden onChange={handleUpload} />
            </label>
          </div>
        )}
      </div>

      {error && (
        <div className="alert-box error" style={{ margin: '12px 20px' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="panel-row">
          <span className="panel-row-meta">جاري تحميل الملفات...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="panel-row">
          <span className="panel-row-meta">هذا المجلد فارغ حالياً.</span>
        </div>
      ) : (
        items.map((item) => (
          <div key={item.path} className="panel-row">
            <button
              type="button"
              className="panel-row-main"
              onClick={() => void handleOpenFile(item)}
              style={{ textAlign: 'right' }}
            >
              {item.isDirectory ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
                  <polyline points="14 3 14 9 20 9" />
                </svg>
              )}
              <span>{item.isDirectory ? `${item.name}/` : item.name}</span>
            </button>

            <div className="panel-row-meta">
              <span>{item.isDirectory ? 'مجلد' : formatSize(item.size)}</span>
              {!item.isDirectory && (
                <a
                  href={api.downloadFileUrl(serverId, item.path)}
                  className="copy-btn"
                  target="_blank"
                  rel="noreferrer"
                >
                  تنزيل
                </a>
              )}
              {canWrite && (
                <>
                  <button type="button" className="copy-btn" onClick={() => void handleRename(item)}>
                    إعادة تسمية
                  </button>
                  <button
                    type="button"
                    className="copy-btn"
                    style={{ color: 'var(--status-offline)' }}
                    onClick={() => void handleDelete(item)}
                  >
                    حذف
                  </button>
                </>
              )}
            </div>
          </div>
        ))
      )}

      {editingPath !== null && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="panel-toolbar">
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13 }}>{editingPath}</span>
              <div className="power-controls">
                {canWrite && (
                  <button
                    type="button"
                    className="btn btn-sm btn-start"
                    onClick={() => void handleSaveFile()}
                    disabled={saving}
                  >
                    {saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setEditingPath(null)}>
                  إغلاق
                </button>
              </div>
            </div>
            <div style={{ padding: 16 }}>
              <textarea
                className="field-textarea"
                rows={18}
                value={editorContent}
                onChange={(e) => setEditorContent(e.target.value)}
                readOnly={!canWrite}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
