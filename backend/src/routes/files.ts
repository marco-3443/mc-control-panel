import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { db, getRoleArabicLabel, recordAuditLog, type ServerRow } from '../db.js';
import { authenticate, requireRoles } from '../auth.js';

function resolveSandboxedPath(serverDir: string, relPath = ''): string {
  const root = path.resolve(serverDir);
  const cleanRel = relPath.replace(/^[/\\]+/, '');
  const target = path.resolve(root, cleanRel);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error('مسار غير مسموح به خارج مجلد الخادم');
  }
  return target;
}

export async function fileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers/:id/files/list', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { path: relPath = '' } = request.query as { path?: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

    try {
      const targetDir = resolveSandboxedPath(row.directory, relPath);
      if (!fsSync.existsSync(targetDir)) {
        await fs.mkdir(targetDir, { recursive: true });
      }
      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const items = await Promise.all(
        entries.map(async (entry) => {
          const full = path.join(targetDir, entry.name);
          const stat = await fs.stat(full);
          const itemRel = path.relative(row.directory, full).replace(/\\/g, '/');
          return {
            name: entry.name,
            path: itemRel,
            isDirectory: entry.isDirectory(),
            size: entry.isDirectory() ? 0 : stat.size,
            modifiedAt: stat.mtime.toISOString(),
          };
        })
      );
      items.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
      return { path: relPath.replace(/\\/g, '/'), items };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.get('/api/servers/:id/files/read', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { path: relPath = '' } = request.query as { path?: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

    try {
      const target = resolveSandboxedPath(row.directory, relPath);
      const stat = await fs.stat(target);
      if (stat.isDirectory()) {
        return reply.code(400).send({ error: 'لا يمكن قراءة مجلد كملف نصي' });
      }
      if (stat.size > 2 * 1024 * 1024) {
        return reply.code(400).send({ error: 'حجم الملف يتجاوز الحد الأقصى للتحرير المباشر (2 ميجابايت)' });
      }
      const content = await fs.readFile(target, 'utf-8');
      return { path: relPath, content };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.put(
    '/api/servers/:id/files/write',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { path: relPath, content } = request.body as { path?: string; content?: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });
      if (!relPath || typeof content !== 'string') {
        return reply.code(400).send({ error: 'المسار والمحتوى مطلوبان' });
      }

      try {
        const target = resolveSandboxedPath(row.directory, relPath);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, content, 'utf-8');

        const actor = request.authUser!;
        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: 'file_write',
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتحرير الملف (${relPath}) في خادم (${row.name}).`,
        });

        return { ok: true };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    '/api/servers/:id/files/create-folder',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { path: relPath } = request.body as { path?: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });
      if (!relPath) return reply.code(400).send({ error: 'مسار المجلد مطلوب' });

      try {
        const target = resolveSandboxedPath(row.directory, relPath);
        await fs.mkdir(target, { recursive: true });
        return { ok: true };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    '/api/servers/:id/files/rename',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { from, to } = request.body as { from?: string; to?: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });
      if (!from || !to) return reply.code(400).send({ error: 'المسار القديم والجديد مطلوبان' });

      try {
        const src = resolveSandboxedPath(row.directory, from);
        const dest = resolveSandboxedPath(row.directory, to);
        await fs.rename(src, dest);
        return { ok: true };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.delete(
    '/api/servers/:id/files',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { path: relPath } = request.query as { path?: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });
      if (!relPath) return reply.code(400).send({ error: 'مسار الملف مطلوب' });

      try {
        const target = resolveSandboxedPath(row.directory, relPath);
        if (target === path.resolve(row.directory)) {
          return reply.code(400).send({ error: 'لا يمكن حذف المجلد الرئيسي للخادم' });
        }
        await fs.rm(target, { recursive: true, force: true });

        const actor = request.authUser!;
        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: 'file_delete',
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بحذف (${relPath}) من خادم (${row.name}).`,
        });

        return { ok: true };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    '/api/servers/:id/files/upload',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { path: dirRel = '' } = request.query as { path?: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

      const data = await request.file();
      if (!data) {
        return reply.code(400).send({ error: 'لم يتم إرفاق أي ملف' });
      }

      try {
        const safeFilename = path.basename(data.filename);
        const destDir = resolveSandboxedPath(row.directory, dirRel);
        await fs.mkdir(destDir, { recursive: true });
        const destFile = resolveSandboxedPath(row.directory, path.join(dirRel, safeFilename));
        await pipeline(data.file, fsSync.createWriteStream(destFile));

        const actor = request.authUser!;
        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: 'file_upload',
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) برفع الملف (${safeFilename}) إلى خادم (${row.name}).`,
        });

        return { ok: true, filename: safeFilename };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.get('/api/servers/:id/files/download', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { path: relPath = '' } = request.query as { path?: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

    try {
      const target = resolveSandboxedPath(row.directory, relPath);
      const stat = await fs.stat(target);
      if (stat.isDirectory()) {
        return reply.code(400).send({ error: 'لا يمكن تنزيل مجلد مباشر' });
      }
      reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(path.basename(target))}"`);
      return reply.send(fsSync.createReadStream(target));
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
}
