import type { ServerItem, User } from '../types';

interface Props {
  servers: ServerItem[];
  selectedServerId: string | null;
  activeView: 'server' | 'users' | 'audit';
  user: User;
  onSelectServer: (id: string) => void;
  onSelectView: (view: 'users' | 'audit') => void;
  onOpenNewServer: () => void;
  onLogout: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'المالك',
  admin: 'مشرف عام',
  moderator: 'مراقب',
};

export function Sidebar({
  servers,
  selectedServerId,
  activeView,
  user,
  onSelectServer,
  onSelectView,
  onOpenNewServer,
  onLogout,
}: Props) {
  return (
    <aside className="sidebar" aria-label="التنقل الرئيسي">
      <div className="brand">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,2 21,7 12,12 3,7" fill="#ffffff" />
          <polygon points="21,7 21,17 12,22 12,12" fill="#d8d8d8" />
          <polygon points="3,7 12,12 12,22 3,17" fill="#22c55e" />
        </svg>
        <span className="brand-name">لوحة تحكم السيرفرات</span>
      </div>

      <nav className="nav-group" aria-label="الخوادم">
        <div className="nav-label-row">
          <span className="nav-label">الخوادم</span>
          {user.role === 'owner' && (
            <button
              type="button"
              className="copy-btn"
              onClick={onOpenNewServer}
              title="إنشاء خادم جديد"
            >
              + جديد
            </button>
          )}
        </div>

        {servers.map((srv) => {
          const isActive = activeView === 'server' && selectedServerId === srv.id;
          return (
            <button
              key={srv.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectServer(srv.id)}
            >
              <span className="nav-item-main">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="4" width="18" height="6" rx="1.5" />
                  <rect x="3" y="14" width="18" height="6" rx="1.5" />
                  <line x1="7" y1="7" x2="7.01" y2="7" />
                  <line x1="7" y1="17" x2="7.01" y2="17" />
                </svg>
                <span>{srv.name}</span>
              </span>
              <span className={`nav-dot ${srv.state}`} />
            </button>
          );
        })}
      </nav>

      <nav className="nav-group" aria-label="الإدارة">
        <div className="nav-label-row">
          <span className="nav-label">الإدارة</span>
        </div>

        {user.role === 'owner' && (
          <button
            type="button"
            className={`nav-item ${activeView === 'users' ? 'active' : ''}`}
            onClick={() => onSelectView('users')}
          >
            <span className="nav-item-main">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
              <span>إدارة المستخدمين</span>
            </span>
          </button>
        )}

        <button
          type="button"
          className={`nav-item ${activeView === 'audit' ? 'active' : ''}`}
          onClick={() => onSelectView('audit')}
        >
          <span className="nav-item-main">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
              <polyline points="14 3 14 9 20 9" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="13" y2="17" />
            </svg>
            <span>السجلات</span>
          </span>
        </button>
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-footer-row">
          <span>{user.username}</span>
          <span>{ROLE_LABELS[user.role] || user.role}</span>
        </div>
        <button type="button" className="btn btn-sm btn-stop" onClick={onLogout} style={{ width: '100%' }}>
          تسجيل الخروج
        </button>
      </div>
    </aside>
  );
}
