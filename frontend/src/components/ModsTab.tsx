import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { InstalledModItem, ModrinthHit, ServerItem, UserRole } from '../types';

interface Props {
  server: ServerItem;
  userRole: UserRole;
}

export function ModsTab({ server, userRole }: Props) {
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(server.game_version || '1.21.4');
  const [loader, setLoader] = useState<string>(server.loader === 'bedrock' ? 'paper' : server.loader);
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [installed, setInstalled] = useState<InstalledModItem[]>([]);
  const [folderName, setFolderName] = useState('plugins');
  const [searching, setSearching] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const canManage = userRole === 'owner' || userRole === 'admin';

  const loadInstalled = useCallback(async () => {
    try {
      const res = await api.listInstalledMods(server.id);
      setInstalled(res.items);
      setFolderName(res.folder);
    } catch {
      // Ignore
    }
  }, [server.id]);

  useEffect(() => {
    void loadInstalled();
  }, [loadInstalled]);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    setSearching(true);
    setError('');
    setMessage('');
    try {
      const res = await api.searchMods(query.trim(), version.trim(), loader);
      setHits(res.hits);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  async function handleInstall(hit: ModrinthHit) {
    setInstallingId(hit.project_id);
    setError('');
    setMessage('');
    try {
      const res = await api.installMod(server.id, {
        projectId: hit.project_id,
        title: hit.title,
        gameVersion: version.trim(),
        loader,
      });
      setMessage(`تم تثبيت (${res.filename}) في مجلد ${res.folder}/ بنجاح.`);
      await loadInstalled();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setInstallingId(null);
    }
  }

  async function handleDelete(filename: string) {
    if (!window.confirm(`هل تريد حذف «${filename}»؟`)) return;
    try {
      await api.deleteMod(server.id, filename);
      await loadInstalled();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel-card">
        <form onSubmit={handleSearch} className="panel-toolbar">
          <div style={{ display: 'flex', gap: 10, flex: 1, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="field-input"
              style={{ flex: 2, minWidth: 200 }}
              placeholder="ابحث في Modrinth عن مود أو إضافة (مثال: EssentialsX, LuckPerms)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <input
              type="text"
              className="field-input"
              style={{ width: 120, direction: 'ltr', textAlign: 'center' }}
              placeholder="1.21.4"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
            <select
              className="field-select"
              style={{ width: 130 }}
              value={loader}
              onChange={(e) => setLoader(e.target.value)}
            >
              <option value="paper">Paper</option>
              <option value="purpur">Purpur</option>
              <option value="spigot">Spigot</option>
              <option value="fabric">Fabric</option>
              <option value="forge">Forge</option>
            </select>
          </div>
          <button type="submit" className="btn btn-sm btn-start" disabled={searching}>
            {searching ? 'جاري البحث...' : 'بحث في Modrinth'}
          </button>
        </form>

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

        {hits.length > 0 &&
          hits.map((hit) => (
            <div key={hit.project_id} className="panel-row">
              <div className="panel-row-main">
                {hit.icon_url && (
                  <img
                    src={hit.icon_url}
                    alt={hit.title}
                    width={28}
                    height={28}
                    style={{ borderRadius: '6px', objectFit: 'cover' }}
                  />
                )}
                <div>
                  <div>{hit.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }}>
                    {hit.description}
                  </div>
                </div>
              </div>
              <div className="panel-row-meta">
                <span>{hit.downloads.toLocaleString()} تنزيل</span>
                {canManage && (
                  <button
                    type="button"
                    className="btn btn-sm btn-start"
                    disabled={installingId === hit.project_id}
                    onClick={() => void handleInstall(hit)}
                  >
                    {installingId === hit.project_id ? 'جاري التثبيت...' : 'تثبيت بنقرة واحدة'}
                  </button>
                )}
              </div>
            </div>
          ))}
      </div>

      <div className="panel-card">
        <div className="panel-toolbar">
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            الملفات المثبتة حالياً في ({folderName}/)
          </span>
          <span className="meta-chip">{installed.length} ملف</span>
        </div>
        {installed.length === 0 ? (
          <div className="panel-row">
            <span className="panel-row-meta">لا توجد إضافات أو مودات مثبتة بعد.</span>
          </div>
        ) : (
          installed.map((item) => (
            <div key={item.name} className="panel-row">
              <div className="panel-row-main">
                <span>{item.name}</span>
              </div>
              <div className="panel-row-meta">
                <span>{(item.size / 1024).toFixed(1)} KB</span>
                <span className="badge-ok">مثبت</span>
                {canManage && (
                  <button
                    type="button"
                    className="copy-btn"
                    style={{ color: 'var(--status-offline)' }}
                    onClick={() => void handleDelete(item.name)}
                  >
                    حذف
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
