import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import multipart from '@fastify/multipart';
import si from 'systeminformation';
import { z } from 'zod';
import { config } from './config.js';
import { authenticate, requireRoles } from './auth.js';
import {
  db,
  getRoleArabicLabel,
  recordAuditLog,
  type AuditLogRow,
  type ServerRow,
  type UserRow,
} from './db.js';
import { processManager } from './processManager.js';
import { tunnelManager } from './tunnel.js';
import { authRoutes } from './routes/auth.js';
import { serverRoutes } from './routes/servers.js';
import { fileRoutes } from './routes/files.js';
import { modRoutes } from './routes/mods.js';
import { backupRoutes } from './routes/backups.js';
import { wsRoutes } from './routes/ws.js';

const app = Fastify({ logger: false });

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.github.io') ||
      host.endsWith('.trycloudflare.com')
    );
  } catch {
    return false;
  }
}

await app.register(cors, {
  origin: (origin, cb) => {
    if (isAllowedOrigin(origin)) {
      cb(null, true);
    } else {
      cb(new Error('Origin not allowed by CORS'), false);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Disposition'],
  credentials: true,
});

await app.register(websocket);
await app.register(multipart, { limits: { fileSize: 1024 * 1024 * 1024 } });

app.get('/api/health', async () => {
  return {
    ok: true,
    service: 'mc-host-agent',
    timestamp: new Date().toISOString(),
    tunnel: tunnelManager.getInfo(),
  };
});

app.get('/api/system/stats', { preHandler: [authenticate] }, async () => {
  const [cpuLoad, mem, osInfo] = await Promise.all([si.currentLoad(), si.mem(), si.osInfo()]);
  return {
    cpuPercent: Number(cpuLoad.currentLoad.toFixed(1)),
    memoryTotalBytes: mem.total,
    memoryUsedBytes: mem.active,
    platform: `${osInfo.distro} (${osInfo.arch})`,
    tunnel: tunnelManager.getInfo(),
  };
});

app.get('/api/audit-logs', { preHandler: [authenticate] }, async (request) => {
  const { limit = '100' } = request.query as { limit?: string };
  const safeLimit = Math.min(300, Math.max(1, Number(limit) || 100));
  const logs = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as AuditLogRow[];
  return { logs };
});

app.get(
  '/api/system/export',
  { preHandler: [authenticate, requireRoles(['owner'])] },
  async (request) => {
    const users = db
      .prepare('SELECT id, username, password_hash, role, created_at FROM users ORDER BY id ASC')
      .all() as UserRow[];
    const servers = db.prepare('SELECT * FROM servers ORDER BY created_at ASC').all() as ServerRow[];
    const auditLogs = db
      .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500')
      .all() as AuditLogRow[];

    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'system_export',
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتصدير نسخة احتياطية لإعدادات النظام (JSON).`,
    });

    return {
      exportedAt: new Date().toISOString(),
      version: '1.0.0',
      users,
      servers,
      auditLogs,
    };
  }
);

const importStateSchema = z.object({
  users: z
    .array(
      z.object({
        username: z.string().min(1),
        password_hash: z.string().min(1),
        role: z.enum(['owner', 'admin', 'moderator']),
      })
    )
    .optional(),
  servers: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        edition: z.enum(['java', 'bedrock']),
        loader: z.string(),
        game_version: z.string(),
        directory: z.string(),
        startup_command: z.string(),
        java_bin: z.string(),
        executable_path: z.string(),
        memory_mb: z.number().int(),
        jvm_flags: z.string(),
        port: z.number().int(),
      })
    )
    .optional(),
});

app.post(
  '/api/system/import',
  { preHandler: [authenticate, requireRoles(['owner'])] },
  async (request, reply) => {
    const parsed = importStateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'صيغة ملف إعدادات النظام (JSON) غير صالحة' });
    }

    const { users = [], servers = [] } = parsed.data;
    const upsertUser = db.prepare(
      `INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET role = excluded.role`
    );
    const upsertServer = db.prepare(
      `INSERT INTO servers (id, name, edition, loader, game_version, directory, startup_command, java_bin, executable_path, memory_mb, jvm_flags, port)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         loader = excluded.loader,
         game_version = excluded.game_version,
         startup_command = excluded.startup_command,
         java_bin = excluded.java_bin,
         executable_path = excluded.executable_path,
         memory_mb = excluded.memory_mb,
         jvm_flags = excluded.jvm_flags,
         port = excluded.port`
    );

    const tx = db.transaction(() => {
      for (const u of users) {
        upsertUser.run(u.username, u.password_hash, u.role);
      }
      for (const s of servers) {
        upsertServer.run(
          s.id,
          s.name,
          s.edition,
          s.loader,
          s.game_version,
          s.directory,
          s.startup_command,
          s.java_bin,
          s.executable_path,
          s.memory_mb,
          s.jvm_flags,
          s.port
        );
      }
    });
    tx();

    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'system_import',
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) باستيراد إعدادات النظام (${servers.length} خادم، ${users.length} مستخدم).`,
    });

    return { ok: true, importedServers: servers.length, importedUsers: users.length };
  }
);

await app.register(authRoutes);
await app.register(serverRoutes);
await app.register(fileRoutes);
await app.register(modRoutes);
await app.register(backupRoutes);
await app.register(wsRoutes);

const shutdown = async () => {
  console.log('\n[Host Agent] Shutting down gracefully...');
  await processManager.shutdownAll();
  tunnelManager.stop();
  await app.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`[Host Agent] Listening on http://localhost:${config.port}`);
  await tunnelManager.start(config.port);
} catch (err) {
  console.error('[Host Agent] Startup error:', err);
  process.exit(1);
}
