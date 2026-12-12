import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import {
  db,
  getRoleArabicLabel,
  isSetupNeeded,
  markSetupCompleted,
  recordAuditLog,
  type UserRole,
  type UserRow,
} from '../db.js';
import { authenticate, requireRoles, signToken } from '../auth.js';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const createUserSchema = z.object({
  username: z.string().min(2).max(32),
  password: z.string().min(4).max(128),
  role: z.enum(['owner', 'admin', 'moderator']),
});

const updateUserSchema = z.object({
  role: z.enum(['owner', 'admin', 'moderator']).optional(),
  password: z.string().min(4).max(128).optional(),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/auth/setup-status', async () => {
    return { needsSetup: isSetupNeeded() };
  });

  app.post('/api/auth/setup', async (request, reply) => {
    if (!isSetupNeeded()) {
      return reply.code(403).send({ error: 'تم إكمال إعداد حساب المالك مسبقاً' });
    }

    const parsed = createUserSchema.pick({ username: true, password: true }).safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'يرجى إدخال اسم مستخدم (حرفين على الأقل) وكلمة مرور (4 أحرف على الأقل)',
      });
    }

    const { username, password } = parsed.data;
    const hash = bcrypt.hashSync(password, 10);

    const users = db.prepare('SELECT id, username FROM users').all() as Array<{
      id: number;
      username: string;
    }>;

    let ownerId: number;
    if (users.length === 1 && users[0].username === 'admin') {
      db.prepare('UPDATE users SET username = ?, password_hash = ?, role = ? WHERE id = ?').run(
        username,
        hash,
        'owner',
        users[0].id
      );
      ownerId = users[0].id;
    } else {
      const result = db
        .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
        .run(username, hash, 'owner');
      ownerId = Number(result.lastInsertRowid);
    }

    markSetupCompleted();

    const token = signToken({
      userId: ownerId,
      username,
      role: 'owner',
    });

    recordAuditLog({
      userId: ownerId,
      username,
      role: 'owner',
      action: 'owner_setup',
      arabicMessage: `قام المالك (${username}) بإعداد حساب المالك الأول للوحة التحكم.`,
    });

    return reply.code(201).send({
      token,
      user: {
        id: ownerId,
        username,
        role: 'owner',
      },
    });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'بيانات تسجيل الدخول غير صالحة' });
    }

    const { username, password } = parsed.data;
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return reply.code(401).send({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    const token = signToken({
      userId: user.id,
      username: user.username,
      role: user.role,
    });

    recordAuditLog({
      userId: user.id,
      username: user.username,
      role: user.role,
      action: 'login',
      arabicMessage: `قام ${getRoleArabicLabel(user.role)} (${user.username}) بتسجيل الدخول إلى لوحة التحكم.`,
    });

    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    };
  });

  app.get('/api/auth/me', { preHandler: [authenticate] }, async (request) => {
    return { user: request.authUser };
  });

  app.get('/api/users', { preHandler: [authenticate, requireRoles(['owner'])] }, async () => {
    const users = db.prepare('SELECT id, username, role, created_at FROM users ORDER BY id ASC').all() as Array<{
      id: number;
      username: string;
      role: UserRole;
      created_at: string;
    }>;
    return { users };
  });

  app.post('/api/users', { preHandler: [authenticate, requireRoles(['owner'])] }, async (request, reply) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'بيانات المستخدم الجديد غير صالحة' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(parsed.data.username);
    if (existing) {
      return reply.code(409).send({ error: 'اسم المستخدم مسجل مسبقاً' });
    }

    const hash = bcrypt.hashSync(parsed.data.password, 10);
    const result = db
      .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run(parsed.data.username, hash, parsed.data.role);

    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'user_create',
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بإضافة المستخدم (${parsed.data.username}) بدور ${getRoleArabicLabel(parsed.data.role)}.`,
    });

    return reply.code(201).send({
      user: {
        id: Number(result.lastInsertRowid),
        username: parsed.data.username,
        role: parsed.data.role,
      },
    });
  });

  app.patch('/api/users/:id', { preHandler: [authenticate, requireRoles(['owner'])] }, async (request, reply) => {
    const userId = Number((request.params as { id: string }).id);
    const parsed = updateUserSchema.safeParse(request.body);
    if (!parsed.success || Number.isNaN(userId)) {
      return reply.code(400).send({ error: 'بيانات التحديث غير صالحة' });
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!target) {
      return reply.code(404).send({ error: 'المستخدم غير موجود' });
    }

    if (parsed.data.role) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(parsed.data.role, userId);
    }
    if (parsed.data.password) {
      const hash = bcrypt.hashSync(parsed.data.password, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
    }

    const actor = request.authUser!;
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'user_update',
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بتحديث صلاحيات أو بيانات المستخدم (${target.username}).`,
    });

    return { ok: true };
  });

  app.delete('/api/users/:id', { preHandler: [authenticate, requireRoles(['owner'])] }, async (request, reply) => {
    const userId = Number((request.params as { id: string }).id);
    const actor = request.authUser!;
    if (userId === actor.userId) {
      return reply.code(400).send({ error: 'لا يمكنك حذف حسابك الشخصي أثناء تسجيل الدخول' });
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!target) {
      return reply.code(404).send({ error: 'المستخدم غير موجود' });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    recordAuditLog({
      userId: actor.userId,
      username: actor.username,
      role: actor.role,
      action: 'user_delete',
      arabicMessage: `قام ${getRoleArabicLabel(actor.role)} (${actor.username}) بحذف المستخدم (${target.username}).`,
    });

    return { ok: true };
  });
}
