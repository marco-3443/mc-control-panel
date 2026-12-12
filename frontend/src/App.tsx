import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, getAuthToken, getBackendUrl, resolveBackendUrl, setAuthToken } from './api';
import { browserStorage } from './storage';
import { BackupsTab } from './components/BackupsTab';
import { ConsoleTab } from './components/ConsoleTab';
import { FilesTab } from './components/FilesTab';
import { GatewayLogin } from './components/GatewayLogin';
import { ModsTab } from './components/ModsTab';
import { Sidebar } from './components/Sidebar';
import { StartupTab } from './components/StartupTab';
import { UsersAuditView } from './components/UsersAuditView';
import type { PowerState, ServerItem, ServerStats, User } from './types';

type TabKey = 'console' | 'files' | 'mods' | 'backups' | 'settings';

const STATE_LABELS: Record<PowerState, string> = {
  running: 'يعمل',
  starting: 'جاري التشغيل',
  stopping: 'جاري الإيقاف',
  offline: 'متوقف',
};

function formatBytesToGb(bytes: number): string {
  if (!bytes) return '0.00 GB';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [backendOnline, setBackendOnline] = useState(false);
  const [checkingBackend, setCheckingBackend] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [tunnelUrl, setTunnelUrl] = useState(getBackendUrl());

  const [servers, setServers] = useState<ServerItem[]>(() => browserStorage.getCachedServers());
  const [selectedServerId, setSelectedServerId] = useState<string | null>(
    () => browserStorage.getUiPreferences().selectedServerId
  );
  const [activeView, setActiveView] = useState<'server' | 'users' | 'audit'>('server');
  const [activeTab, setActiveTab] = useState<TabKey>('console');
  const [copiedTunnel, setCopiedTunnel] = useState(false);

  const [showNewServerModal, setShowNewServerModal] = useState(false);
  const [newServerId, setNewServerId] = useState('');
  const [newServerName, setNewServerName] = useState('');
  const [newEdition, setNewEdition] = useState<'java' | 'bedrock'>('java');
  const [newLoader, setNewLoader] = useState('paper');
  const [newVersion, setNewVersion] = useState('1.21.4');
  const [newMemory, setNewMemory] = useState(2048);
  const [newPort, setNewPort] = useState(25565);
  const [actionError, setActionError] = useState('');

  const loadServers = useCallback(async () => {
    const res = await api.getServers();
    setServers(res.servers);
    browserStorage.setCachedServers(res.servers);
    setSelectedServerId((prev) => {
      const next = prev && res.servers.some((s) => s.id === prev) ? prev : res.servers[0]?.id ?? null;
      browserStorage.saveUiPreferences({ selectedServerId: next });
      return next;
    });
  }, []);

  const initConnection = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) {
      setCheckingBackend(true);
    }
    const { url, online } = await resolveBackendUrl();
    setBackendOnline(online);
    setTunnelUrl(url);

    const token = getAuthToken();
    if (!online) {
      setCheckingBackend(false);
      setBooting(false);
      return false;
    }

    try {
      const setup = await api.setupStatus();
      setNeedsSetup(setup.needsSetup);
      if (setup.needsSetup) {
        setAuthToken('');
        setCheckingBackend(false);
        setBooting(false);
        return true;
      }
    } catch {
      // Ignore if setup-status is unavailable
    }

    if (!token) {
      setCheckingBackend(false);
      setBooting(false);
      return true;
    }

    try {
      const meRes = await api.me();
      setUser(meRes.user);
      await loadServers();
    } catch {
      setAuthToken('');
    } finally {
      setCheckingBackend(false);
      setBooting(false);
    }
    return true;
  }, [loadServers]);

  useEffect(() => {
    let cancelled = false;
    let retryCount = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const attempt = async (silent: boolean) => {
      const ok = await initConnection(silent);
      if (!ok && !cancelled && retryCount < 7) {
        retryCount += 1;
        timer = setTimeout(() => {
          void attempt(true);
        }, 2000);
      }
    };

    void attempt(false);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [initConnection]);

  const selectedServer = servers.find((s) => s.id === selectedServerId) || null;

  const handleStateChange = useCallback(
    (nextState: PowerState) => {
      setServers((prev) =>
        prev.map((s) => (s.id === selectedServerId ? { ...s, state: nextState } : s))
      );
    },
    [selectedServerId]
  );

  const handleStatsChange = useCallback(
    (stats: ServerStats) => {
      setServers((prev) =>
        prev.map((s) => (s.id === selectedServerId ? { ...s, stats } : s))
      );
    },
    [selectedServerId]
  );

  async function handlePower(action: 'start' | 'stop' | 'restart' | 'kill') {
    if (!selectedServer) return;
    setActionError('');
    try {
      await api.power(selectedServer.id, action);
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  async function handleCreateServer(e: FormEvent) {
    e.preventDefault();
    setActionError('');
    try {
      const res = await api.createServer({
        id: newServerId.trim().toLowerCase(),
        name: newServerName.trim(),
        edition: newEdition,
        loader: newEdition === 'bedrock' ? 'bedrock' : newLoader,
        game_version: newVersion.trim(),
        memory_mb: Number(newMemory),
        port: Number(newPort),
      });
      setServers((prev) => [...prev, res.server]);
      setSelectedServerId(res.server.id);
      setActiveView('server');
      setShowNewServerModal(false);
      setNewServerId('');
      setNewServerName('');
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  function handleLogout() {
    setAuthToken('');
    setUser(null);
    setServers([]);
    setSelectedServerId(null);
  }

  async function handleCopyTunnel() {
    if (!tunnelUrl) return;
    await navigator.clipboard.writeText(tunnelUrl);
    setCopiedTunnel(true);
    setTimeout(() => setCopiedTunnel(false), 1800);
  }

  if (booting) {
    return (
      <div className="gateway-shell">
        <div className="meta-chip">جاري التحقق من الاتصال بلوحة التحكم...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <GatewayLogin
        backendOnline={backendOnline}
        checkingBackend={checkingBackend}
        needsSetup={needsSetup}
        onRetryConnect={() => void initConnection()}
        onAuthenticated={async (loggedUser) => {
          setNeedsSetup(false);
          setUser(loggedUser);
          await loadServers();
        }}
      />
    );
  }

  const canControlPower = user.role === 'owner' || user.role === 'admin';
  const ramPct = selectedServer
    ? Math.min(
        100,
        Math.round(
          (selectedServer.stats.memoryBytes / Math.max(1, selectedServer.stats.memoryLimitBytes)) * 100
        )
      )
    : 0;
  const cpuPct = selectedServer ? Math.min(100, Math.round(selectedServer.stats.cpuPercent)) : 0;

  return (
    <>
      <div className="mobile-bar">
        <div className="brand">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <polygon points="12,2 21,7 12,12 3,7" fill="#ffffff" />
            <polygon points="21,7 21,17 12,22 12,12" fill="#d8d8d8" />
            <polygon points="3,7 12,12 12,22 3,17" fill="#22c55e" />
          </svg>
          <span className="brand-name">لوحة تحكم السيرفرات</span>
        </div>
        <button type="button" className="btn btn-sm btn-stop" onClick={handleLogout}>
          خروج
        </button>
      </div>

      <div className="app-shell">
        <Sidebar
          servers={servers}
          selectedServerId={selectedServerId}
          activeView={activeView}
          user={user}
          onSelectServer={(id) => {
            setSelectedServerId(id);
            browserStorage.saveUiPreferences({ selectedServerId: id });
            setActiveView('server');
          }}
          onSelectView={(v) => setActiveView(v)}
          onOpenNewServer={() => setShowNewServerModal(true)}
          onLogout={handleLogout}
        />

        <main className="main">
          {activeView !== 'server' ? (
            <UsersAuditView mode={activeView} currentUser={user} />
          ) : !selectedServer ? (
            <div className="panel-card" style={{ padding: 28, textAlign: 'center' }}>
              <p style={{ color: 'var(--ink-body)' }}>لا توجد خوادم مضافة حالياً.</p>
            </div>
          ) : (
            <>
              <header className="server-header">
                <div className="server-identity">
                  <div className="server-title-row">
                    <h1 className="server-title">{selectedServer.name}</h1>
                    <span className="status-chip" data-state={selectedServer.state}>
                      <span className="status-dot" />
                      <span>{STATE_LABELS[selectedServer.state]}</span>
                    </span>
                  </div>
                  <div className="server-meta">
                    <span className="meta-chip">
                      {selectedServer.edition === 'java' ? 'Java Edition' : 'Bedrock Edition'}
                    </span>
                    <span className="meta-chip">
                      {selectedServer.loader} {selectedServer.game_version}
                    </span>
                    <span className="meta-chip muted">Port: {selectedServer.port}</span>
                  </div>
                </div>

                {canControlPower && (
                  <div className="power-controls" role="group" aria-label="أزرار التحكم السريع">
                    <button
                      type="button"
                      className="btn btn-start"
                      disabled={selectedServer.state !== 'offline'}
                      onClick={() => void handlePower('start')}
                    >
                      <span>تشغيل</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={selectedServer.state === 'offline'}
                      onClick={() => void handlePower('restart')}
                    >
                      <span>إعادة تشغيل</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-stop"
                      disabled={selectedServer.state === 'offline'}
                      onClick={() => void handlePower('stop')}
                    >
                      <span>إيقاف</span>
                    </button>
                    {selectedServer.state === 'stopping' && (
                      <button
                        type="button"
                        className="btn btn-stop"
                        onClick={() => void handlePower('kill')}
                      >
                        <span>إغلاق إجباري</span>
                      </button>
                    )}
                  </div>
                )}
              </header>

              {actionError && <div className="alert-box error">{actionError}</div>}

              <section className="stats-grid" aria-label="إحصائيات الخادم الحية">
                <div className="stat-card">
                  <div className="stat-top">
                    <span>استهلاك المعالج (CPU)</span>
                  </div>
                  <div className="stat-value-row">
                    <span className="stat-value">{cpuPct}%</span>
                    <span className="stat-sub">عملية أصلية</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${cpuPct}%` }} />
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>الذاكرة (RAM)</span>
                  </div>
                  <div className="stat-value-row">
                    <span className="stat-value">
                      {formatBytesToGb(selectedServer.stats.memoryBytes)}
                    </span>
                    <span className="stat-sub">
                      من {(selectedServer.memory_mb / 1024).toFixed(1)} GB
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${ramPct}%` }} />
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>عدد اللاعبين</span>
                  </div>
                  <div className="stat-value-row">
                    <span className="stat-value">{selectedServer.stats.playersOnline}</span>
                    <span className="stat-sub">متصلون الآن</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.min(100, selectedServer.stats.playersOnline * 5)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>عنوان النفق</span>
                    <button type="button" className="copy-btn" onClick={() => void handleCopyTunnel()}>
                      {copiedTunnel ? 'تم النسخ' : 'نسخ'}
                    </button>
                  </div>
                  <div className="stat-value-row">
                    <span className="stat-value tunnel">{tunnelUrl || 'localhost:3001'}</span>
                  </div>
                  <div className="stat-sub">اتصال مشفر HTTPS / WSS</div>
                </div>
              </section>

              <nav className="tabs-bar" role="tablist" aria-label="تبويبات الخادم">
                {[
                  { id: 'console', label: 'وحدة التحكم الحية' },
                  { id: 'files', label: 'مدير الملفات' },
                  { id: 'mods', label: 'المودات والإضافات' },
                  { id: 'backups', label: 'النسخ الاحتياطي' },
                  { id: 'settings', label: 'إعدادات التشغيل والخصائص' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(tab.id as TabKey)}
                  >
                    <span>{tab.label}</span>
                  </button>
                ))}
              </nav>

              {activeTab === 'console' && (
                <ConsoleTab
                  serverId={selectedServer.id}
                  serverState={selectedServer.state}
                  onStateChange={handleStateChange}
                  onStatsChange={handleStatsChange}
                />
              )}
              {activeTab === 'files' && (
                <FilesTab serverId={selectedServer.id} userRole={user.role} />
              )}
              {activeTab === 'mods' && (
                <ModsTab server={selectedServer} userRole={user.role} />
              )}
              {activeTab === 'backups' && (
                <BackupsTab
                  server={selectedServer}
                  username={user.username}
                  userRole={user.role}
                />
              )}
              {activeTab === 'settings' && (
                <StartupTab
                  server={selectedServer}
                  userRole={user.role}
                  onUpdated={(updated) =>
                    setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
                  }
                />
              )}
            </>
          )}
        </main>
      </div>

      {showNewServerModal && (
        <div className="modal-backdrop">
          <form onSubmit={handleCreateServer} className="modal-card" style={{ maxWidth: 520 }}>
            <div className="panel-toolbar">
              <span style={{ fontSize: 14, fontWeight: 500 }}>إنشاء خادم جديد</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowNewServerModal(false)}
              >
                إغلاق
              </button>
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label className="form-label">المعرف الإنجليزي (Slug)</label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="creative-server"
                  value={newServerId}
                  onChange={(e) => setNewServerId(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label">اسم الخادم بالعربية</label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="سيرفر الإبداع"
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label">الإصدار</label>
                <select
                  className="field-select"
                  value={newEdition}
                  onChange={(e) => setNewEdition(e.target.value as 'java' | 'bedrock')}
                >
                  <option value="java">Java Edition</option>
                  <option value="bedrock">Bedrock Edition</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">المشغل (Loader)</label>
                <select
                  className="field-select"
                  value={newEdition === 'bedrock' ? 'bedrock' : newLoader}
                  onChange={(e) => setNewLoader(e.target.value)}
                  disabled={newEdition === 'bedrock'}
                >
                  <option value="paper">Paper</option>
                  <option value="purpur">Purpur</option>
                  <option value="fabric">Fabric</option>
                  <option value="forge">Forge</option>
                  <option value="vanilla">Vanilla</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">إصدار اللعبة</label>
                <input
                  type="text"
                  className="field-input"
                  value={newVersion}
                  onChange={(e) => setNewVersion(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">الذاكرة (MB) والمنفذ</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="number"
                    className="field-input"
                    value={newMemory}
                    onChange={(e) => setNewMemory(Number(e.target.value))}
                  />
                  <input
                    type="number"
                    className="field-input"
                    value={newPort}
                    onChange={(e) => setNewPort(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
            <div className="panel-toolbar">
              <span />
              <button type="submit" className="btn btn-sm btn-start">
                إنشاء الخادم
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export default App;
