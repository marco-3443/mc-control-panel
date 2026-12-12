import { spawn, exec, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import pidusage from 'pidusage';
import type { WebSocket } from 'ws';
import { db, type ServerRow } from './db.js';
import { translateLogLine, type TranslatedLogEntry } from './translator.js';

export type PowerState = 'offline' | 'starting' | 'running' | 'stopping';

export interface ServerStats {
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
  uptimeMs: number;
  playersOnline: number;
}

interface ManagedServer {
  id: string;
  state: PowerState;
  process: ChildProcessWithoutNullStreams | null;
  startedAt: number | null;
  playersOnline: number;
  logs: TranslatedLogEntry[];
  clients: Set<WebSocket>;
  statsTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  lastStats: ServerStats;
}

const MAX_LOG_BUFFER = 500;

function splitCommandArgs(cmd: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

function interpolateStartup(server: ServerRow): string {
  return server.startup_command
    .replace(/\{\{JAVA_BIN\}\}/g, server.java_bin || 'java')
    .replace(/\{\{SERVER_MEMORY\}\}/g, String(server.memory_mb || 2048))
    .replace(/\{\{JVM_FLAGS\}\}/g, server.jvm_flags || '')
    .replace(/\{\{SERVER_JARFILE\}\}/g, server.executable_path || 'server.jar')
    .replace(/\{\{BEDROCK_EXE\}\}/g, server.executable_path || 'bedrock_server.exe');
}

class ProcessManager {
  private servers = new Map<string, ManagedServer>();

  private getOrCreateRuntime(serverRow: ServerRow): ManagedServer {
    let runtime = this.servers.get(serverRow.id);
    if (!runtime) {
      runtime = {
        id: serverRow.id,
        state: 'offline',
        process: null,
        startedAt: null,
        playersOnline: 0,
        logs: [],
        clients: new Set(),
        statsTimer: null,
        killTimer: null,
        lastStats: {
          cpuPercent: 0,
          memoryBytes: 0,
          memoryLimitBytes: serverRow.memory_mb * 1024 * 1024,
          uptimeMs: 0,
          playersOnline: 0,
        },
      };
      this.servers.set(serverRow.id, runtime);
    } else {
      runtime.lastStats.memoryLimitBytes = serverRow.memory_mb * 1024 * 1024;
    }
    return runtime;
  }

  public getServerRow(serverId: string): ServerRow | undefined {
    return db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as ServerRow | undefined;
  }

  public getStatus(serverId: string): { state: PowerState; stats: ServerStats } {
    const row = this.getServerRow(serverId);
    if (!row) {
      return {
        state: 'offline',
        stats: { cpuPercent: 0, memoryBytes: 0, memoryLimitBytes: 0, uptimeMs: 0, playersOnline: 0 },
      };
    }
    const runtime = this.getOrCreateRuntime(row);
    return { state: runtime.state, stats: runtime.lastStats };
  }

  public getLogs(serverId: string): TranslatedLogEntry[] {
    const row = this.getServerRow(serverId);
    if (!row) return [];
    return this.getOrCreateRuntime(row).logs;
  }

  public attachClient(serverId: string, ws: WebSocket): void {
    const row = this.getServerRow(serverId);
    if (!row) return;
    const runtime = this.getOrCreateRuntime(row);
    runtime.clients.add(ws);

    this.sendToClient(ws, 'status', { status: runtime.state });
    this.sendToClient(ws, 'stats', runtime.lastStats);
    for (const entry of runtime.logs) {
      this.sendToClient(ws, 'console output', entry);
    }
  }

  public detachClient(serverId: string, ws: WebSocket): void {
    const runtime = this.servers.get(serverId);
    if (runtime) {
      runtime.clients.delete(ws);
    }
  }

  private sendToClient(ws: WebSocket, event: string, data: unknown): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ event, data }));
    }
  }

  private broadcast(runtime: ManagedServer, event: string, data: unknown): void {
    const payload = JSON.stringify({ event, data });
    for (const ws of runtime.clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    }
  }

  private appendLog(runtime: ManagedServer, rawLine: string, isStderr = false): void {
    if (!rawLine.trim()) return;
    const entry = translateLogLine(rawLine, isStderr);
    runtime.logs.push(entry);
    if (runtime.logs.length > MAX_LOG_BUFFER) {
      runtime.logs.shift();
    }
    this.broadcast(runtime, 'console output', entry);

    // Track state readiness & player count
    if (
      runtime.state === 'starting' &&
      (/Done \([^)]+\)! For help, type "help"/i.test(rawLine) || /Server started\./i.test(rawLine))
    ) {
      this.setState(runtime, 'running');
    }
    if (/:\s+[A-Za-z0-9_]{2,24} joined the game/i.test(rawLine) || /Player connected:/i.test(rawLine)) {
      runtime.playersOnline += 1;
      runtime.lastStats.playersOnline = runtime.playersOnline;
    } else if (/:\s+[A-Za-z0-9_]{2,24} left the game/i.test(rawLine) || /Player disconnected:/i.test(rawLine)) {
      runtime.playersOnline = Math.max(0, runtime.playersOnline - 1);
      runtime.lastStats.playersOnline = runtime.playersOnline;
    }
  }

  private setState(runtime: ManagedServer, nextState: PowerState): void {
    runtime.state = nextState;
    this.broadcast(runtime, 'status', { status: nextState });
  }

  public async startServer(serverId: string): Promise<void> {
    const row = this.getServerRow(serverId);
    if (!row) throw new Error('الخادم غير موجود');

    const runtime = this.getOrCreateRuntime(row);
    if (runtime.state !== 'offline') {
      throw new Error('الخادم يعمل بالفعل أو قيد التشغيل');
    }

    if (!fs.existsSync(row.directory)) {
      fs.mkdirSync(row.directory, { recursive: true });
    }

    const exeFull = path.isAbsolute(row.executable_path)
      ? row.executable_path
      : path.join(row.directory, row.executable_path);

    if (!fs.existsSync(exeFull)) {
      const missingMsg = `[خطأ] ملف التشغيل غير موجود: ${exeFull}`;
      this.appendLog(runtime, missingMsg, true);
      throw new Error(`ملف التشغيل غير موجود في المجلد: ${row.executable_path}`);
    }

    const interpolated = interpolateStartup(row);
    const tokens = splitCommandArgs(interpolated);
    if (tokens.length === 0) {
      throw new Error('أمر التشغيل غير صالح');
    }

    const [command, ...args] = tokens;
    this.setState(runtime, 'starting');
    runtime.playersOnline = 0;
    runtime.startedAt = Date.now();
    this.appendLog(runtime, `[الوكيل] جاري تنفيذ أمر التشغيل: ${interpolated}`, false);

    const child = spawn(command, args, {
      cwd: row.directory,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    runtime.process = child;

    const rlOut = readline.createInterface({ input: child.stdout });
    rlOut.on('line', (line) => this.appendLog(runtime, line, false));

    const rlErr = readline.createInterface({ input: child.stderr });
    rlErr.on('line', (line) => this.appendLog(runtime, line, true));

    child.on('error', (err) => {
      this.appendLog(runtime, `[خطأ تشغيل] تعذر بدء العملية: ${err.message}`, true);
      this.cleanupProcess(runtime, row);
    });

    child.on('exit', (code, signal) => {
      this.appendLog(
        runtime,
        `[الوكيل] توقفت عملية الخادم (رمز الخروج: ${code ?? 'null'}, الإشارة: ${signal ?? 'none'}).`,
        code !== 0 && code !== null
      );
      this.cleanupProcess(runtime, row);
    });

    runtime.statsTimer = setInterval(async () => {
      if (!runtime.process || !runtime.process.pid) return;
      try {
        const usage = await pidusage(runtime.process.pid);
        runtime.lastStats = {
          cpuPercent: Number(usage.cpu.toFixed(1)),
          memoryBytes: Math.round(usage.memory),
          memoryLimitBytes: row.memory_mb * 1024 * 1024,
          uptimeMs: runtime.startedAt ? Date.now() - runtime.startedAt : 0,
          playersOnline: runtime.playersOnline,
        };
        this.broadcast(runtime, 'stats', runtime.lastStats);
      } catch {
        // Process may have exited between poll ticks
      }
    }, 2000);
  }

  private cleanupProcess(runtime: ManagedServer, row: ServerRow): void {
    if (runtime.statsTimer) {
      clearInterval(runtime.statsTimer);
      runtime.statsTimer = null;
    }
    if (runtime.killTimer) {
      clearTimeout(runtime.killTimer);
      runtime.killTimer = null;
    }
    runtime.process = null;
    runtime.startedAt = null;
    runtime.playersOnline = 0;
    runtime.lastStats = {
      cpuPercent: 0,
      memoryBytes: 0,
      memoryLimitBytes: row.memory_mb * 1024 * 1024,
      uptimeMs: 0,
      playersOnline: 0,
    };
    this.setState(runtime, 'offline');
    this.broadcast(runtime, 'stats', runtime.lastStats);
  }

  public async stopServer(serverId: string, force = false): Promise<void> {
    const row = this.getServerRow(serverId);
    if (!row) throw new Error('الخادم غير موجود');
    const runtime = this.getOrCreateRuntime(row);

    if (runtime.state === 'offline' || !runtime.process) {
      return;
    }

    if (force) {
      this.forceKill(runtime);
      return;
    }

    this.setState(runtime, 'stopping');
    this.appendLog(runtime, '[الوكيل] تم إرسال أمر الإيقاف الآمن (stop)...', false);

    try {
      runtime.process.stdin.write('stop\n');
    } catch {
      this.forceKill(runtime);
      return;
    }

    if (!runtime.killTimer) {
      runtime.killTimer = setTimeout(() => {
        if (runtime.process && runtime.state !== 'offline') {
          this.appendLog(runtime, '[الوكيل] انتهت مهلة الإيقاف الآمن؛ جاري الإغلاق الإجباري...', true);
          this.forceKill(runtime);
        }
      }, 15000);
    }
  }

  private forceKill(runtime: ManagedServer): void {
    const pid = runtime.process?.pid;
    if (!pid) return;
    if (process.platform === 'win32') {
      exec(`taskkill /PID ${pid} /T /F`);
    } else {
      runtime.process?.kill('SIGKILL');
    }
  }

  public async restartServer(serverId: string): Promise<void> {
    const { state } = this.getStatus(serverId);
    if (state !== 'offline') {
      await this.stopServer(serverId, false);
      await new Promise<void>((resolve) => {
        const check = setInterval(() => {
          if (this.getStatus(serverId).state === 'offline') {
            clearInterval(check);
            resolve();
          }
        }, 400);
        setTimeout(() => {
          clearInterval(check);
          resolve();
        }, 17000);
      });
    }
    await this.startServer(serverId);
  }

  public sendCommand(serverId: string, command: string): void {
    const row = this.getServerRow(serverId);
    if (!row) throw new Error('الخادم غير موجود');
    const runtime = this.getOrCreateRuntime(row);
    if (!runtime.process || runtime.state === 'offline') {
      throw new Error('لا يمكن إرسال أوامر والخادم متوقف');
    }
    const clean = command.trim();
    if (!clean) return;
    runtime.process.stdin.write(`${clean}\n`);
    this.appendLog(runtime, `> ${clean}`, false);
  }

  public async shutdownAll(): Promise<void> {
    const activeIds = Array.from(this.servers.entries())
      .filter(([, rt]) => rt.state !== 'offline')
      .map(([id]) => id);
    await Promise.all(activeIds.map((id) => this.stopServer(id, false)));
  }
}

export const processManager = new ProcessManager();
