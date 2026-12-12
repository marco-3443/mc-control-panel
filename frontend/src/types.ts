export type UserRole = 'owner' | 'admin' | 'moderator';
export type PowerState = 'offline' | 'starting' | 'running' | 'stopping';
export type ServerEdition = 'java' | 'bedrock';
export type ServerLoader = 'paper' | 'purpur' | 'fabric' | 'forge' | 'vanilla' | 'bedrock';

export interface User {
  id: number;
  username: string;
  role: UserRole;
  created_at?: string;
}

export interface ServerStats {
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
  uptimeMs: number;
  playersOnline: number;
}

export interface ServerItem {
  id: string;
  name: string;
  edition: ServerEdition;
  loader: ServerLoader;
  game_version: string;
  directory: string;
  startup_command: string;
  java_bin: string;
  executable_path: string;
  memory_mb: number;
  jvm_flags: string;
  port: number;
  state: PowerState;
  stats: ServerStats;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'system';
  raw: string;
  arabic: string;
}

export interface FileItem {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

export interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string;
  project_type: string;
  categories: string[];
  versions: string[];
}

export interface InstalledModItem {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface BackupItem {
  id: string;
  server_id: string;
  label_ar: string;
  filename: string;
  size_bytes: number;
  created_by: string;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  user_id: number | null;
  username: string;
  role: string;
  action: string;
  server_id: string | null;
  arabic_message: string;
  raw_details: string;
  created_at: string;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  timestamp: string;
  tunnel: {
    status: 'disabled' | 'starting' | 'connected' | 'error';
    url: string | null;
  };
}
