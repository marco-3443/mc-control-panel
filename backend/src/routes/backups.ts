import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import archiver from 'archiver';
import AdmZip from 'adm-zip';
import { db, getRoleArabicLabel, recordAuditLog, type ServerRow } from '../db.js';
import { authenticate, requireRoles } from '../auth.js';
import { processManager } from '../processManager.js';

export async function backupRoutes(app: FastifyInstance): Promise<void> {
  // Stream a .zip backup directly to the user's browser (zero host disk overhead)
  app.get(
    '/api/servers/:id/backups/stream',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) {
        return reply.code(404).send({ error: 'الخادم غير موجود' });
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `backup-${row.id}-${stamp}.zip`;
      const actor = request.authUser!;

      recordAuditLog({
        userId: actor.userId,
        username: actor.username,
        role: actor.role,
        action: 'backup_download',
        serverId: id,
        arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتحميل نسخة احتياطية لخادم (${row.name}) إلى جهازه.`,
      });

      reply.hijack();
      const rawRes = reply.raw;
      const origin = request.headers.origin;
      if (origin) {
        rawRes.setHeader('Access-Control-Allow-Origin', origin);
        rawRes.setHeader('Access-Control-Allow-Credentials', 'true');
      }
      rawRes.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      rawRes.setHeader('Content-Type', 'application/zip');
      rawRes.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      const archive = archiver('zip', { zlib: { level: 6 } });
      archive.on('error', () => {
        if (!rawRes.writableEnded) {
          rawRes.end();
        }
      });

      archive.pipe(rawRes);
      if (fs.existsSync(row.directory)) {
        archive.directory(row.directory, false);
      }
      await archive.finalize();
    }
  );

  // Restore a .zip backup uploaded directly from the user's device
  app.post(
    '/api/servers/:id/backups/restore',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) {
        return reply.code(404).send({ error: 'الخادم غير موجود' });
      }

      const { state } = processManager.getStatus(id);
      if (state !== 'offline') {
        return reply.code(400).send({ error: 'يجب إيقاف الخادم أولاً قبل استعادة النسخة الاحتياطية' });
      }

      const filePart = await request.file();
      if (!filePart) {
        return reply.code(400).send({ error: 'يرجى إرفاق ملف نسخة احتياطية بصيغة .zip' });
      }

      const chunks: Buffer[] = [];
      for await (const chunk of filePart.file) {
        chunks.push(chunk as Buffer);
      }
      const zipBuffer = Buffer.concat(chunks);

      try {
        if (!fs.existsSync(row.directory)) {
          fs.mkdirSync(row.directory, { recursive: true });
        }
        const zip = new AdmZip(zipBuffer);
        zip.extractAllTo(row.directory, true);

        const actor = request.authUser!;
        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: 'backup_restore',
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) برفع واستعادة نسخة احتياطية (${filePart.filename}) لخادم (${row.name}).`,
        });

        return { ok: true, filename: filePart.filename };
      } catch (err) {
        return reply.code(400).send({
          error: `ملف الأرشيف غير صالح أو تالف: ${(err as Error).message}`,
        });
      }
    }
  );
}
