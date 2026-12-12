import type { ServerItem } from './types';

export interface TunnelProfile {
  id: string;
  label: string;
  url: string;
  lastUsedAt: string;
}

export interface ClientBackupRecord {
  id: string;
  serverId: string;
  serverName: string;
  filename: string;
  sizeBytes: number;
  downloadedAt: string;
  username: string;
}

export interface UiPreferences {
  rawLogsDefault: boolean;
  selectedServerId: string | null;
}

const PROFILES_KEY = 'mc_panel_tunnel_profiles';
const PREFS_KEY = 'mc_panel_ui_prefs';
const SERVERS_CACHE_KEY = 'mc_panel_servers_cache';

const IDB_NAME = 'mc_panel_idb';
const IDB_VERSION = 1;
const BACKUP_STORE = 'backup_history';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BACKUP_STORE)) {
        const store = db.createObjectStore(BACKUP_STORE, { keyPath: 'id' });
        store.createIndex('serverId', 'serverId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const browserStorage = {
  getTunnelProfiles(): TunnelProfile[] {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      return raw ? (JSON.parse(raw) as TunnelProfile[]) : [];
    } catch {
      return [];
    }
  },

  saveTunnelProfile(url: string, label?: string): TunnelProfile[] {
    const clean = url.trim().replace(/\/+$/, '');
    if (!clean) return this.getTunnelProfiles();
    const existing = this.getTunnelProfiles().filter((p) => p.url !== clean);
    const derivedLabel =
      label?.trim() ||
      (() => {
        try {
          return new URL(clean).hostname;
        } catch {
          return clean;
        }
      })();
    const next: TunnelProfile[] = [
      {
        id: `prof-${Date.now()}`,
        label: derivedLabel,
        url: clean,
        lastUsedAt: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 10);
    localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
    return next;
  },

  removeTunnelProfile(url: string): TunnelProfile[] {
    const next = this.getTunnelProfiles().filter((p) => p.url !== url);
    localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
    return next;
  },

  getUiPreferences(): UiPreferences {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      return raw
        ? (JSON.parse(raw) as UiPreferences)
        : { rawLogsDefault: false, selectedServerId: null };
    } catch {
      return { rawLogsDefault: false, selectedServerId: null };
    }
  },

  saveUiPreferences(partial: Partial<UiPreferences>): void {
    const current = this.getUiPreferences();
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...current, ...partial }));
  },

  getCachedServers(): ServerItem[] {
    try {
      const raw = localStorage.getItem(SERVERS_CACHE_KEY);
      return raw ? (JSON.parse(raw) as ServerItem[]) : [];
    } catch {
      return [];
    }
  },

  setCachedServers(servers: ServerItem[]): void {
    try {
      localStorage.setItem(SERVERS_CACHE_KEY, JSON.stringify(servers));
    } catch {
      // Ignore quota errors
    }
  },

  async addClientBackupRecord(record: ClientBackupRecord): Promise<void> {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE, 'readwrite');
      tx.objectStore(BACKUP_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async listClientBackupRecords(serverId: string): Promise<ClientBackupRecord[]> {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE, 'readonly');
      const index = tx.objectStore(BACKUP_STORE).index('serverId');
      const req = index.getAll(serverId);
      req.onsuccess = () => {
        const items = (req.result as ClientBackupRecord[]) || [];
        items.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  },

  async deleteClientBackupRecord(id: string): Promise<void> {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE, 'readwrite');
      tx.objectStore(BACKUP_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
