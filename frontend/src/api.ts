import type {
  AuditLogItem,
  FileItem,
  HealthResponse,
  InstalledModItem,
  ModrinthHit,
  ServerItem,
  User,
  UserRole,
} from './types';

const STORAGE_URL_KEY = 'mc_panel_backend_url';
const STORAGE_TOKEN_KEY = 'mc_panel_jwt_token';

export function getBackendUrl(): string {
  return (localStorage.getItem(STORAGE_URL_KEY) || '').replace(/\/+$/, '');
}

export function setBackendUrl(url: string): void {
  localStorage.setItem(STORAGE_URL_KEY, url.trim().replace(/\/+$/, ''));
}

const RAW_TUNNEL_CONFIG_URL =
  'https://raw.githubusercontent.com/marco-3443/mc-control-panel/main/frontend/public/tunnel-config.json';

export async function resolveBackendUrl(): Promise<{ url: string; online: boolean }> {
  let resolved = '';
  const urlsToTry = [
    `${RAW_TUNNEL_CONFIG_URL}?t=${Date.now()}`,
    `./tunnel-config.json?t=${Date.now()}`,
  ];

  for (const configUrl of urlsToTry) {
    try {
      const res = await fetch(configUrl, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { backendUrl?: string };
        if (data.backendUrl && data.backendUrl.trim()) {
          resolved = data.backendUrl.trim().replace(/\/+$/, '');
          break;
        }
      }
    } catch {
      // Try next fallback
    }
  }

  if (!resolved && window.location.hostname === 'localhost') {
    resolved = 'http://localhost:3001';
  }

  if (!resolved) {
    setBackendUrl('');
    return { url: '', online: false };
  }

  setBackendUrl(resolved);
  try {
    await api.health(resolved);
    return { url: resolved, online: true };
  } catch {
    return { url: resolved, online: false };
  }
}

export function getAuthToken(): string {
  return localStorage.getItem(STORAGE_TOKEN_KEY) || '';
}

export function setAuthToken(token: string): void {
  if (token) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
  }
}

export function getWsUrl(serverId: string): string {
  const base = getBackendUrl();
  const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  const token = encodeURIComponent(getAuthToken());
  return `${wsBase}/ws/servers/${encodeURIComponent(serverId)}?token=${token}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getBackendUrl();
  if (!base) {
    throw new Error('لم يتم تعيين رابط الوكيل المحلي (Cloudflare Tunnel URL)');
  }

  const headers = new Headers(init.headers);
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${base}${path}`, {
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `خطأ في الاتصال بالخادم (${res.status})`);
  }
  return data;
}

export const api = {
  health: async (customUrl?: string): Promise<HealthResponse> => {
    const base = (customUrl ?? getBackendUrl()).replace(/\/+$/, '');
    const res = await fetch(`${base}/api/health`);
    if (!res.ok) throw new Error('تعذر الوصول إلى العقدة المحلية');
    return (await res.json()) as HealthResponse;
  },

  systemStats: () =>
    request<{
      cpuPercent: number;
      memoryTotalBytes: number;
      memoryUsedBytes: number;
      platform: string;
      tunnel: { status: string; url: string | null };
    }>('/api/system/stats'),

  setupStatus: () => request<{ needsSetup: boolean }>('/api/auth/setup-status'),

  setupOwner: (username: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  login: (username: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  getServers: () => request<{ servers: ServerItem[] }>('/api/servers'),

  createServer: (payload: {
    id: string;
    name: string;
    edition: 'java' | 'bedrock';
    loader: string;
    game_version: string;
    memory_mb: number;
    port: number;
  }) =>
    request<{ server: ServerItem }>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteServer: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  power: (id: string, action: 'start' | 'stop' | 'restart' | 'kill') =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/power`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  getProperties: (id: string) =>
    request<{ properties: Record<string, string> }>(`/api/servers/${encodeURIComponent(id)}/properties`),

  updateProperties: (id: string, properties: Record<string, string>) =>
    request<{ ok: boolean; properties: Record<string, string> }>(
      `/api/servers/${encodeURIComponent(id)}/properties`,
      {
        method: 'PUT',
        body: JSON.stringify({ properties }),
      }
    ),

  updateStartup: (id: string, payload: Partial<ServerItem>) =>
    request<{ server: ServerItem }>(`/api/servers/${encodeURIComponent(id)}/startup`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  acceptEula: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/eula`, { method: 'POST' }),

  listFiles: (id: string, dirPath = '') =>
    request<{ path: string; items: FileItem[] }>(
      `/api/servers/${encodeURIComponent(id)}/files/list?path=${encodeURIComponent(dirPath)}`
    ),

  readFile: (id: string, filePath: string) =>
    request<{ path: string; content: string }>(
      `/api/servers/${encodeURIComponent(id)}/files/read?path=${encodeURIComponent(filePath)}`
    ),

  writeFile: (id: string, filePath: string, content: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/files/write`, {
      method: 'PUT',
      body: JSON.stringify({ path: filePath, content }),
    }),

  createFolder: (id: string, folderPath: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/files/create-folder`, {
      method: 'POST',
      body: JSON.stringify({ path: folderPath }),
    }),

  renameFile: (id: string, from: string, to: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/files/rename`, {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  deleteFile: (id: string, targetPath: string) =>
    request<{ ok: boolean }>(
      `/api/servers/${encodeURIComponent(id)}/files?path=${encodeURIComponent(targetPath)}`,
      { method: 'DELETE' }
    ),

  uploadFile: (id: string, dirPath: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ ok: boolean; filename: string }>(
      `/api/servers/${encodeURIComponent(id)}/files/upload?path=${encodeURIComponent(dirPath)}`,
      { method: 'POST', body: form }
    );
  },

  downloadFileUrl: (id: string, filePath: string) =>
    `${getBackendUrl()}/api/servers/${encodeURIComponent(id)}/files/download?path=${encodeURIComponent(
      filePath
    )}&token=${encodeURIComponent(getAuthToken())}`,

  searchMods: (q: string, version: string, loader: string) =>
    request<{ hits: ModrinthHit[] }>(
      `/api/mods/search?q=${encodeURIComponent(q)}&version=${encodeURIComponent(
        version
      )}&loader=${encodeURIComponent(loader)}`
    ),

  listInstalledMods: (id: string) =>
    request<{ folder: string; items: InstalledModItem[] }>(
      `/api/servers/${encodeURIComponent(id)}/mods/installed`
    ),

  installMod: (id: string, payload: { projectId: string; title: string; gameVersion: string; loader: string }) =>
    request<{ ok: boolean; filename: string; folder: string }>(
      `/api/servers/${encodeURIComponent(id)}/mods/install`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteMod: (id: string, filename: string) =>
    request<{ ok: boolean }>(
      `/api/servers/${encodeURIComponent(id)}/mods/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    ),

  streamBackupToDevice: async (id: string): Promise<{ filename: string; sizeBytes: number }> => {
    const base = getBackendUrl();
    const token = getAuthToken();
    const res = await fetch(`${base}/api/servers/${encodeURIComponent(id)}/backups/stream`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'تعذر تحميل النسخة الاحتياطية');
    }

    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `backup-${id}-${Date.now()}.zip`;

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    return { filename, sizeBytes: blob.size };
  },

  restoreBackupFromDevice: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ ok: boolean; filename: string }>(
      `/api/servers/${encodeURIComponent(id)}/backups/restore`,
      { method: 'POST', body: form }
    );
  },

  listUsers: () => request<{ users: User[] }>('/api/users'),

  createUser: (payload: { username: string; password: string; role: UserRole }) =>
    request<{ user: User }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (userId: number, payload: { role?: UserRole; password?: string }) =>
    request<{ ok: boolean }>(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteUser: (userId: number) =>
    request<{ ok: boolean }>(`/api/users/${userId}`, { method: 'DELETE' }),

  getAuditLogs: (limit = 120) => request<{ logs: AuditLogItem[] }>(`/api/audit-logs?limit=${limit}`),

  exportSystemState: () => request<Record<string, unknown>>('/api/system/export'),

  importSystemState: (payload: unknown) =>
    request<{ ok: boolean; importedServers: number; importedUsers: number }>('/api/system/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
