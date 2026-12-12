import type { FastifyInstance } from 'fastify';
import type { RawData, WebSocket } from 'ws';
import { canExecuteConsoleCommand, verifyToken, type AuthPayload } from '../auth.js';
import { getRoleArabicLabel, recordAuditLog } from '../db.js';
import { processManager } from '../processManager.js';

interface WsMessage {
  event: 'auth' | 'send command' | 'set state';
  data?: {
    token?: string;
    command?: string;
    state?: 'start' | 'stop' | 'restart' | 'kill';
  };
}

export async function wsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/ws/servers/:id', { websocket: true }, (socket: WebSocket, request) => {
    const { id } = request.params as { id: string };
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    let authUser: AuthPayload | null = queryToken ? verifyToken(queryToken) : null;

    if (authUser) {
      socket.send(JSON.stringify({ event: 'auth success', data: { user: authUser } }));
      processManager.attachClient(id, socket);
    }

    socket.on('message', async (rawBuf: RawData) => {
      try {
        const msg = JSON.parse(rawBuf.toString()) as WsMessage;

        if (msg.event === 'auth') {
          const token = msg.data?.token;
          const verified = token ? verifyToken(token) : null;
          if (!verified) {
            socket.send(JSON.stringify({ event: 'error', data: { message: 'فشل التحقق من رمز المصادقة' } }));
            socket.close();
            return;
          }
          authUser = verified;
          socket.send(JSON.stringify({ event: 'auth success', data: { user: authUser } }));
          processManager.attachClient(id, socket);
          return;
        }

        if (!authUser) {
          socket.send(JSON.stringify({ event: 'error', data: { message: 'يرجى المصادقة أولاً' } }));
          return;
        }

        if (msg.event === 'send command') {
          const cmd = msg.data?.command ?? '';
          if (!canExecuteConsoleCommand(authUser.role, cmd)) {
            socket.send(
              JSON.stringify({
                event: 'error',
                data: { message: 'دور المراقب يسمح فقط بأوامر الإشراف المعتمدة (kick, ban, say, list)' },
              })
            );
            return;
          }
          processManager.sendCommand(id, cmd);
          recordAuditLog({
            userId: authUser.userId,
            username: authUser.username,
            role: authUser.role,
            action: 'console_command',
            serverId: id,
            arabicMessage: `نفّذ ${getRoleArabicLabel(authUser.role)} (${authUser.username}) الأمر: ${cmd}`,
            rawDetails: cmd,
          });
        } else if (msg.event === 'set state') {
          if (authUser.role !== 'owner' && authUser.role !== 'admin') {
            socket.send(JSON.stringify({ event: 'error', data: { message: 'لا تملك صلاحية تغيير حالة التشغيل' } }));
            return;
          }
          const state = msg.data?.state;
          if (state === 'start') await processManager.startServer(id);
          else if (state === 'stop') await processManager.stopServer(id, false);
          else if (state === 'kill') await processManager.stopServer(id, true);
          else if (state === 'restart') void processManager.restartServer(id);
        }
      } catch (err) {
        socket.send(JSON.stringify({ event: 'error', data: { message: (err as Error).message } }));
      }
    });

    socket.on('close', () => {
      processManager.detachClient(id, socket);
    });
  });
}
