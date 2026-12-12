import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { db, getRoleArabicLabel, recordAuditLog, type ServerRow } from '../db.js';
import { authenticate, requireRoles } from '../auth.js';

function getTargetFolder(loader: string): 'plugins' | 'mods' {
  if (loader === 'fabric' || loader === 'forge') return 'mods';
  return 'plugins';
}

export async function modRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/mods/search', { preHandler: [authenticate] }, async (request, reply) => {
    const {
      q = '',
      version = '',
      loader = 'paper',
      limit = '20',
    } = request.query as {
      q?: string;
      version?: string;
      loader?: string;
      limit?: string;
    };

    const facets: string[][] = [];
    if (loader && loader !== 'vanilla' && loader !== 'bedrock') {
      facets.push([`categories:${loader}`]);
    }
    if (version) {
      facets.push([`versions:${version}`]);
    }

    const params = new URLSearchParams({
      query: q,
      limit: String(Math.min(50, Math.max(1, Number(limit) || 20))),
    });
    if (facets.length > 0) {
      params.set('facets', JSON.stringify(facets));
    }

    try {
      const res = await fetch(`https://api.modrinth.com/v2/search?${params.toString()}`, {
        headers: { 'User-Agent': 'mc-host-agent/1.0.0' },
      });
      if (!res.ok) {
        return reply.code(502).send({ error: 'تعذر الاتصال بخدمة Modrinth حالياً' });
      }
      const data = (await res.json()) as {
        hits: Array<{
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
        }>;
      };
      return { hits: data.hits };
    } catch (err) {
      return reply.code(502).send({ error: `خطأ في البحث عبر Modrinth: ${(err as Error).message}` });
    }
  });

  app.get('/api/servers/:id/mods/installed', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
    if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

    const folderName = getTargetFolder(row.loader);
    const targetDir = path.join(row.directory, folderName);
    if (!fsSync.existsSync(targetDir)) {
      return { folder: folderName, items: [] };
    }

    const entries = await fs.readdir(targetDir, { withFileTypes: true });
    const items = await Promise.all(
      entries
        .filter((e) => e.isFile())
        .map(async (e) => {
          const stat = await fs.stat(path.join(targetDir, e.name));
          return {
            name: e.name,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          };
        })
    );
    return { folder: folderName, items };
  });

  app.post(
    '/api/servers/:id/mods/install',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { projectId, title, gameVersion, loader } = request.body as {
        projectId?: string;
        title?: string;
        gameVersion?: string;
        loader?: string;
      };

      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });
      if (!projectId) return reply.code(400).send({ error: 'معرف المشروع (projectId) مطلوب' });

      const targetLoader = loader || row.loader;
      const targetVersion = gameVersion || row.game_version;
      const folderName = getTargetFolder(targetLoader);
      const targetDir = path.join(row.directory, folderName);
      await fs.mkdir(targetDir, { recursive: true });

      const params = new URLSearchParams();
      if (targetLoader && targetLoader !== 'vanilla' && targetLoader !== 'bedrock') {
        params.set('loaders', JSON.stringify([targetLoader]));
      }
      if (targetVersion) {
        params.set('game_versions', JSON.stringify([targetVersion]));
      }

      try {
        let verRes = await fetch(
          `https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version?${params.toString()}`,
          { headers: { 'User-Agent': 'mc-host-agent/1.0.0' } }
        );
        let versions = (await verRes.json()) as Array<{
          id: string;
          version_number: string;
          files: Array<{ url: string; filename: string; primary: boolean }>;
        }>;

        // Fallback without strict game version if exact match has no build
        if (!Array.isArray(versions) || versions.length === 0) {
          verRes = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`, {
            headers: { 'User-Agent': 'mc-host-agent/1.0.0' },
          });
          versions = (await verRes.json()) as typeof versions;
        }

        const latest = versions[0];
        const file = latest?.files?.find((f) => f.primary) ?? latest?.files?.[0];
        if (!file) {
          return reply.code(404).send({ error: 'لم يتم العثور على ملف متوافق للتنزيل من Modrinth' });
        }

        const dlRes = await fetch(file.url);
        if (!dlRes.ok) {
          return reply.code(502).send({ error: 'فشل تنزيل الملف من Modrinth' });
        }
        const safeName = path.basename(file.filename);
        const buf = Buffer.from(await dlRes.arrayBuffer());
        await fs.writeFile(path.join(targetDir, safeName), buf);

        const actor = request.authUser!;
        recordAuditLog({
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
          action: 'mod_install',
          serverId: id,
          arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتثبيت (${title || safeName}) في مجلد ${folderName} لخادم (${row.name}).`,
        });

        return { ok: true, filename: safeName, folder: folderName };
      } catch (err) {
        return reply.code(500).send({ error: `فشل التثبيت: ${(err as Error).message}` });
      }
    }
  );

  app.delete(
    '/api/servers/:id/mods/:filename',
    { preHandler: [authenticate, requireRoles(['owner', 'admin'])] },
    async (request, reply) => {
      const { id, filename } = request.params as { id: string; filename: string };
      const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as ServerRow | undefined;
      if (!row) return reply.code(404).send({ error: 'الخادم غير موجود' });

      const folderName = getTargetFolder(row.loader);
      const safeName = path.basename(filename);
      const targetFile = path.join(row.directory, folderName, safeName);
      if (fsSync.existsSync(targetFile)) {
        await fs.unlink(targetFile);
      }

      const actor = request.authUser!;
      recordAuditLog({
        userId: actor.userId,
        username: actor.username,
        role: actor.role,
        action: 'mod_delete',
        serverId: id,
        arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بحذف الإضافة/المود (${safeName}) من خادم (${row.name}).`,
      });

      return { ok: true };
    }
  );
}
