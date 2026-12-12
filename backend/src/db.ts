import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { config } from './config.js';

export type UserRole = 'owner' | 'admin' | 'moderator';
export type ServerEdition = 'java' | 'bedrock';
export type ServerLoader = 'paper' | 'purpur' | 'fabric' | 'forge' | 'vanilla' | 'bedrock';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

export interface ServerRow {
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
  created_at: string;
}

export interface AuditLogRow {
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

export interface BackupRow {
  id: string;
  server_id: string;
  label_ar: string;
  filename: string;
  size_bytes: number;
  created_by: string;
  created_at: string;
}

const dbPath = path.join(config.dataDir, 'panel.db');
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'moderator')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    edition TEXT NOT NULL CHECK (edition IN ('java', 'bedrock')),
    loader TEXT NOT NULL,
    game_version TEXT NOT NULL DEFAULT '1.21.4',
    directory TEXT NOT NULL,
    startup_command TEXT NOT NULL,
    java_bin TEXT NOT NULL DEFAULT 'java',
    executable_path TEXT NOT NULL DEFAULT 'server.jar',
    memory_mb INTEGER NOT NULL DEFAULT 2048,
    jvm_flags TEXT NOT NULL DEFAULT '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200',
    port INTEGER NOT NULL DEFAULT 25565,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL,
    role TEXT NOT NULL,
    action TEXT NOT NULL,
    server_id TEXT,
    arabic_message TEXT NOT NULL,
    raw_details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS backups (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL,
    label_ar TEXT NOT NULL,
    filename TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS system_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export function seedDatabase(): void {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (userCount.count === 0) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(
      'admin',
      hash,
      'owner'
    );
  }

  const serverCount = db.prepare('SELECT COUNT(*) AS count FROM servers').get() as { count: number };
  if (serverCount.count === 0) {
    const defaultDir = path.join(config.serversDir, 'survival-java');
    if (!fs.existsSync(defaultDir)) {
      fs.mkdirSync(defaultDir, { recursive: true });
    }
    const propsPath = path.join(defaultDir, 'server.properties');
    if (!fs.existsSync(propsPath)) {
      fs.writeFileSync(
        propsPath,
        [
          '#Minecraft server properties',
          'motd=خادم البقاء العربي - مدعوم بلوحة التحكم الذاتية',
          'server-port=25565',
          'max-players=20',
          'difficulty=normal',
          'gamemode=survival',
          'online-mode=true',
          'pvp=true',
          'view-distance=10',
          'white-list=false',
        ].join('\n'),
        'utf-8'
      );
    }

    db.prepare(
      `INSERT INTO servers (
        id, name, edition, loader, game_version, directory,
        startup_command, java_bin, executable_path, memory_mb, jvm_flags, port
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'survival-java',
      'سيرفر البقاء',
      'java',
      'paper',
      '1.21.4',
      defaultDir,
      '{{JAVA_BIN}} -Xms{{SERVER_MEMORY}}M -Xmx{{SERVER_MEMORY}}M {{JVM_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
      'java',
      'server.jar',
      2048,
      '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200',
      25565
    );
  }
}

export function getRoleArabicLabel(role: string): string {
  switch (role) {
    case 'owner':
      return 'المالك';
    case 'admin':
      return 'مشرف عام';
    case 'moderator':
      return 'مراقب';
    default:
      return role;
  }
}

export function recordAuditLog(params: {
  userId?: number | null;
  username: string;
  role: string;
  action: string;
  serverId?: string | null;
  arabicMessage: string;
  rawDetails?: string;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, role, action, server_id, arabic_message, raw_details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    params.username,
    params.role,
    params.action,
    params.serverId ?? null,
    params.arabicMessage,
    params.rawDetails ?? ''
  );
}

export function isSetupNeeded(): boolean {
  const meta = db.prepare("SELECT value FROM system_meta WHERE key = 'setup_completed'").get() as
    | { value: string }
    | undefined;
  if (meta?.value === 'true') {
    return false;
  }

  const users = db.prepare('SELECT username, password_hash FROM users').all() as Array<{
    username: string;
    password_hash: string;
  }>;
  if (users.length === 0) {
    return true;
  }
  if (users.length === 1 && users[0].username === 'admin') {
    return bcrypt.compareSync('admin123', users[0].password_hash);
  }
  return false;
}

export function markSetupCompleted(): void {
  db.prepare("INSERT OR REPLACE INTO system_meta (key, value) VALUES ('setup_completed', 'true')").run();
}

seedDatabase();
