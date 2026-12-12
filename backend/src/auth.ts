import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { db, type UserRole, type UserRow } from './db.js';

export interface AuthPayload {
  userId: number;
  username: string;
  role: UserRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthPayload;
  }
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '24h' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as AuthPayload;
    const user = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(decoded.userId) as
      | Pick<UserRow, 'id' | 'username' | 'role'>
      | undefined;
    if (!user) return null;
    return {
      userId: user.id,
      username: user.username,
      role: user.role,
    };
  } catch {
    return null;
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization;
  const queryToken = (request.query as { token?: string } | undefined)?.token;
  const rawToken = header?.startsWith('Bearer ') ? header.slice(7).trim() : queryToken;

  if (!rawToken) {
    reply.code(401).send({ error: 'غير مصرح: رمز المصادقة مفقود' });
    return;
  }

  const user = verifyToken(rawToken);
  if (!user) {
    reply.code(401).send({ error: 'غير مصرح: رمز المصادقة غير صالح أو منتهي الصلاحية' });
    return;
  }

  request.authUser = user;
}

export function requireRoles(allowed: UserRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!request.authUser) {
      reply.code(401).send({ error: 'غير مصرح: يرجى تسجيل الدخول أولاً' });
      return;
    }
    if (!allowed.includes(request.authUser.role)) {
      reply.code(403).send({ error: 'ممنوع: لا تملك الصلاحية الكافية لتنفيذ هذا الإجراء' });
      return;
    }
  };
}

const MODERATOR_WHITELIST = new Set(['kick', 'ban', 'pardon', 'say', 'list', 'whitelist', 'tell', 'msg']);

export function canExecuteConsoleCommand(role: UserRole, command: string): boolean {
  if (role === 'owner' || role === 'admin') {
    return true;
  }
  const normalized = command.trim().replace(/^\//, '').split(/\s+/)[0]?.toLowerCase() ?? '';
  return MODERATOR_WHITELIST.has(normalized);
}
