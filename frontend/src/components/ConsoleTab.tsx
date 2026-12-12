import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getWsUrl } from '../api';
import { browserStorage } from '../storage';
import type { LogEntry, PowerState, ServerStats } from '../types';

interface Props {
  serverId: string;
  serverState: PowerState;
  onStateChange: (state: PowerState) => void;
  onStatsChange: (stats: ServerStats) => void;
}

export function ConsoleTab({ serverId, serverState, onStateChange, onStatsChange }: Props) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [rawMode, setRawMode] = useState(() => browserStorage.getUiPreferences().rawLogsDefault);
  const [command, setCommand] = useState('');
  const [wsError, setWsError] = useState('');
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLogs([]);
    setWsError('');
    const ws = new WebSocket(getWsUrl(serverId));
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as { event: string; data: unknown };
        if (msg.event === 'console output') {
          const entry = msg.data as LogEntry;
          setLogs((prev) => [...prev.slice(-499), entry]);
        } else if (msg.event === 'status') {
          const d = msg.data as { status: PowerState };
          onStateChange(d.status);
        } else if (msg.event === 'stats') {
          onStatsChange(msg.data as ServerStats);
        } else if (msg.event === 'error') {
          const d = msg.data as { message: string };
          setWsError(d.message);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      setConnected(false);
    };

    ws.onerror = () => {
      setConnected(false);
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [serverId, onStateChange, onStatsChange]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [logs, rawMode]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    setWsError('');
    wsRef.current.send(JSON.stringify({ event: 'send command', data: { command: trimmed } }));
    setCommand('');
  }

  function formatTime(iso: string): string {
    try {
      return `[${new Date(iso).toLocaleTimeString('en-GB', { hour12: false })}]`;
    } catch {
      return '';
    }
  }

  function getLineClass(entry: LogEntry): string {
    if (entry.level === 'error') return 'log-err';
    if (entry.level === 'warn') return 'log-warn';
    if (entry.arabic.startsWith('[جاهز]') || entry.arabic.startsWith('[دخول')) return 'log-ok';
    if (entry.raw.startsWith('>')) return 'log-cmd';
    return '';
  }

  return (
    <div className="terminal-window">
      <div className="terminal-header">
        <div className="terminal-title">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="2" y="4" width="20" height="14" rx="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="18" x2="12" y2="21" />
          </svg>
          <span>
            الطرفية — سجل الأحداث المباشر ({connected ? 'متصل' : 'غير متصل'})
          </span>
        </div>

        <button
          type="button"
          className={`lang-toggle ${rawMode ? 'raw-active' : ''}`}
          onClick={() =>
            setRawMode((v) => {
              const next = !v;
              browserStorage.saveUiPreferences({ rawLogsDefault: next });
              return next;
            })
          }
          aria-pressed={rawMode}
        >
          {rawMode ? 'عرض السجل المترجم للعربية' : 'التبديل للسجل الإنجليزي الخام'}
        </button>
      </div>

      {wsError && (
        <div className="alert-box error" style={{ margin: '10px 18px 0' }}>
          {wsError}
        </div>
      )}

      <div ref={bodyRef} className={`terminal-body ${rawMode ? 'raw-mode' : ''}`} aria-live="polite">
        {logs.length === 0 ? (
          <div className="log-line">
            لا توجد سجلات بعد. اضغط على «تشغيل» لبدء الخادم ومشاهدة المخرجات المباشرة.
          </div>
        ) : (
          logs.map((entry) => (
            <div key={entry.id} className={`log-line ${getLineClass(entry)}`}>
              <span className="log-time">{formatTime(entry.timestamp)}</span>
              <span>{rawMode ? entry.raw : entry.arabic}</span>
            </div>
          ))
        )}
      </div>

      <form className="terminal-input-row" onSubmit={handleSubmit}>
        <span className="prompt-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="4 17 10 11 4 5" />
            <line x1="12" y1="19" x2="20" y2="19" />
          </svg>
        </span>
        <input
          type="text"
          className="terminal-input"
          placeholder={
            serverState === 'offline'
              ? 'الخادم متوقف حالياً...'
              : 'أدخل أمراً للخادم (مثال: say مرحباً بالجميع)...'
          }
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          disabled={serverState === 'offline'}
          aria-label="شريط إدخال الأوامر"
        />
        <button type="submit" className="send-cmd-btn" disabled={serverState === 'offline'}>
          إرسال
        </button>
      </form>
    </div>
  );
}
