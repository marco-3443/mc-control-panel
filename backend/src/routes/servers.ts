import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { db, getRoleArabicLabel, recordAuditLog, type ServerRow } from '../db.js';
import { authenticate, requireRoles } from '../auth.js';
import { processManager } from '../processManager.js';

const createServerSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).min(2).max(40),
  name: z.string().min(2).max(60),
  edition: z.enum(['java', 'bedrock']),
  loader: z.enum(['paper', 'purpur', 'fabric', 'forge', 'vanilla', 'bedrock']),
  game_version: z.string().min(2).max(30).default('1.21.4'),
  java_bin: z.string().default('java'),
  executable_path: z.string().optional(),
  memory_mb: z.number().int().min(512).max(65536).default(2048),
  port: z.number().int().min(1024).max(65535).default(25565),
});

const powerSchema = z.object({
  action: z.enum(['start', 'stop', 'restart', 'kill']),
});

const startupSchema = z.object({
  name: z.string().min(2).max(60).optional(),
  loader: z.enum(['paper', 'purpur', 'fabric', 'forge', 'vanilla', 'bedrock']).optional(),
  game_version: z.string().min(2).max(30).optional(),
  startup_command: z.string().min(1).optional(),
  java_bin: z.string().min(1).optional(),
  executable_path: z.string().min(1).optional(),
  memory_mb: z.number().int().min(512).max(65536).optional(),
  jvm_flags: z.string().optional(),
  port: z.number().int().min(1024).max(65535).optional(),
});

function parseProperties(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    result[key] = val;
  }
  return result;
}

function serializeProperties(existingContent: string, updates: Record<string, string>): string {
  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  const handled = new Set<string>();
  const output = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) return line;
    const key = trimmed.slice(0, eqIndex).trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      handled.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  for (const [k, v] of Object.entries(updates)) {
    if (!handled.has(k)) {
      output.push(`${k}=${v}`);
    }
  }
  return output.join('\n');
}

export async function serverRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers', { preHandler: [authenticate] }, async () => {
    const rows = db.prepare('SELECT * FROM servers ORDER BY created_at ASC').all() as ServerRow[];
    const servers = rows.map((row) => ({
      ...row,
      ...processManager.getStatus(row.id),
    }));
    return { servers };
  });

  app.get('/api/servers/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) {
      return reply.code(404).send({ error: 'الخادم غير موجود' });
    }
    return {
      server: {
        ...row,
        ...processManager.getStatus(row.id),
      },
    };
  });

  app.post('/api/servers', { preHandler: [authenticate, requireRoles(['owner'])] }, async (request, reply) => {
    const parsed = createServerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'بيانات الخادم غير صالحة' });
    }

    const d = parsed.data;
    const existing = db.prepare('SELECT id FROM servers WHERE id = ?').get(d.id);
    if (existing) {
      return reply.code(409).send({ error: 'معرف الخادم مستخدم بالفعل' });
    }

    const dir = path.join(config.serversDir, d.id);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const exe = d.executable_path || (d.edition === 'bedrock' ? 'bedrock_server.exe' : 'server.jar');
    const startupCommand =
      d.edition === 'bedrock'
        ? '{{BEDROCK_EXE}}'
        : '{{JAVA_BIN}} -Xms{{SERVER_MEMORY}}M -Xmx{{SERVER_MEMORY}}M {{JVM_FLAGS}} -jar {{SERVER_JARFILE}} nogui';

    db.prepare(
      `INSERT INTO servers (id, name, edition, loader, game_version, directory, startup_command, java_bin, executable_path, memory_mb, port)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(d.id, d.name, d.edition, d.loader, d.game_version, dir, startupCommand, d.java_bin, exe, d.memory_mb, d.port);

    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'server_create',
      serverId: d.id,
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بإنشاء خادم جديد: ${d.name}.`,
    });

    const created = db.prepare('SELECT * FROM servers WHERE id = ?').get(d.id) as ServerRow;
    return reply.code(201).send({ server: { ...created, ...processManager.getStatus(d.id) } });
  });

  app.delete('/api/servers/:id', { preHandler: [authenticate, requireRoles(['owner'])] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) {
      return reply.code(404).send({ error: 'الخادم غير موجود' });
    }

    const { state } = processManager.getStatus(id);
    if (state !== 'offline') {
      return reply.code(400).send({ error: 'يرجى إيقاف الخادم أولاً قبل حذفه' });
    }

    db.prepare('DELETE FROM servers WHERE id = ?').run(id);
    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'server_delete',
      serverId: id,
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بحذف الخادم (${row.name}).`,
    });

    return { ok: true };
  });

  app.post(
    '/api/servers/:id/power',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = powerSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'إجراء الطاقة غير صالح' });
      }

      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) {
        return reply.code(404).send({ error: 'الخادم غير موجود' });
      }

      const action = parsed.data.action;
      const actor = request.authUser!;
      const actionAr: Record<string, string> = {
        start: 'بتشغيل',
        stop: 'بإيقاف',
        restart: 'بإعادة تشغيل',
        kill: 'بالإغلاق الإجباري لـ',
      };

      try {
        if (action === 'start') await processManager.startServer(id);
        else if (action === 'stop') await processManager.stopServer(id, false);
        else if (action === 'kill') await processManager.stopServer(id, true);
        else if (action === 'restart') void processManager.restartServer(id);

        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: `power_${action}`,
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) ${actionAr[action]} خادم (${row.name}).`,
        });

        return { ok: true, ...processManager.getStatus(id) };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.put(
    '/api/servers/:id/startup',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = startupSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'بيانات إعدادات التشغيل غير صالحة' });
      }

      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) {
        return reply.code(404).send({ error: 'الخادم غير موجود' });
      }

      const d = parsed.data;
      if (d.startup_command && request.authUser!.role !== 'owner') {
        return reply.code(403).send({ error: 'تعديل قالب أمر التشغيل متاح للمالك فقط' });
      }

      db.prepare(
        `UPDATE servers SET
          name = COALESCE(?, name),
          loader = COALESCE(?, loader),
          game_version = COALESCE(?, game_version),
          startup_command = COALESCE(?, startup_command),
          java_bin = COALESCE(?, java_bin),
          executable_path = COALESCE(?, executable_path),
          memory_mb = COALESCE(?, memory_mb),
          jvm_flags = COALESCE(?, jvm_flags),
          port = COALESCE(?, port)
         WHERE id = ?`
      ).run(
        d.name ?? null,
        d.loader ?? null,
        d.game_version ?? null,
        d.startup_command ?? null,
        d.java_bin ?? null,
        d.executable_path ?? null,
        d.memory_mb ?? null,
        d.jvm_flags ?? null,
        d.port ?? null,
        id
      );

      const actor = request.authUser!;
      recordAuditLog({
        userId: actor.userId,
        username: actor.username,
        role: actor.role,
        action: 'startup_update',
        serverId: id,
        arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتحديث إعدادات التشغيل لخادم (${row.name}).`,
      });

      const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow;
      return { server: { ...updated, ...processManager.getStatus(id) } };
    }
  );

  app.get('/api/servers/:id/properties', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

    const propsPath = path.join(row.directory, 'server.properties');
    if (!fs.existsSync(propsPath)) {
      return { properties: {} };
    }
    const content = fs.readFileSync(propsPath, 'utf-8');
    return { properties: parseProperties(content) };
  });

  app.put(
    '/api/servers/:id/properties',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

      const body = request.body as { properties?: Record<string, string> };
      if (!body?.properties || typeof body.properties !== 'object') {
        return reply.code(400).send({ error: 'صيغة الخصائص غير صالحة' });
      }

      const propsPath = path.join(row.directory, 'server.properties');
      const existing = fs.existsSync(propsPath) ? fs.readFileSync(propsPath, 'utf-8') : '';
      const next = serializeProperties(existing, body.properties);
      fs.writeFileSync(propsPath, next, 'utf-8');

      const actor = request.authUser!;
      recordAuditLog({
        userId: actor.userId,
        username: actor.username,
        role: actor.role,
        action: 'properties_update',
        serverId: id,
        arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتعديل ملف خصائص الخادم (server.properties) لـ (${row.name}).`,
      });

      return { ok: true, properties: parseProperties(next) };
    }
  );

  app.post(
    '/api/servers/:id/eula',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

      const eulaPath = path.join(row.directory, 'eula.txt');
      fs.writeFileSync(eulaPath, `# Accepted via Control Panel on ${new Date().toISOString()}\neula=true\n`, 'utf-8');

      const actor = request.authUser!;
      recordAuditLog({
        userId: actor.userId,
        username: actor.username,
        role: actor.role,
        action: 'eula_accept',
        serverId: id,
        arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بالموافقة على اتفاقية EULA لخادم (${row.name}).`,
      });

      return { ok: true };
    }
  );
}
