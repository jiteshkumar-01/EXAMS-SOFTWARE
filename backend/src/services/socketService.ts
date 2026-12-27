import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { env } from '../config/env.js';
import { verifyToken } from '../utils/auth.js';
import { Session } from '../models/Session.js';

let io: SocketIOServer | null = null;

function parseCookieHeader(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      return decodeURIComponent(v.join('='));
    }
  }
  return undefined;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.frontendUrl,
      credentials: true
    }
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string | undefined) ||
        parseCookieHeader(socket.handshake.headers.cookie, env.cookieName);

      if (!token) {
        return next(new Error('Unauthorized'));
      }

      const payload = verifyToken(token);
      const session = await Session.findOne({
        sessionId: payload.sessionId,
        revokedAt: { $exists: false },
        expiresAt: { $gt: new Date() }
      });

      if (!session) {
        return next(new Error('Session expired'));
      }

      socket.data.userId = payload.userId;
      socket.data.role = payload.role;
      socket.data.sessionId = payload.sessionId;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const { role, userId } = socket.data;
    if (role === 'admin') {
      socket.join('admin:monitor');
    } else if (role === 'student') {
      socket.join(`student:${userId}`);
    }
  });

  return io;
}

export function emitToAdmins(event: string, payload: unknown): void {
  if (io) {
    io.to('admin:monitor').emit(event, payload);
  }
}

export function emitToStudent(studentId: string, event: string, payload: unknown): void {
  if (io) {
    io.to(`student:${studentId}`).emit(event, payload);
  }
}
