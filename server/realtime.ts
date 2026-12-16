import crypto from 'crypto';
import type http from 'http';
import type { Duplex } from 'stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { Exam, StudentSubmission, UserProfile, UserRole } from '../src/types/exam.ts';
import { getUserByUid } from './store.ts';

interface WsTicket {
  uid: string;
  tv: number;
  deviceId: string;
  expiresAt: number;
}

interface ClientSession {
  ws: WebSocket;
  uid: string;
  role: UserRole;
  deviceId: string;
  isAlive: boolean;
}

export type RealtimeEvent =
  | {
      type: 'connected';
      payload: { uid: string; activeDevicesForAccount: number };
      timestamp: number;
    }
  | {
      type: 'presence:update';
      payload: { activeDevicesForAccount: number };
      timestamp: number;
    }
  | {
      type: 'exam:created' | 'exam:updated';
      payload: { exam: Exam };
      timestamp: number;
    }
  | {
      type: 'exam:deleted';
      payload: { examId: string; ownerId: string };
      timestamp: number;
    }
  | {
      type: 'submission:created' | 'submission:updated';
      payload: { submission: StudentSubmission };
      timestamp: number;
    }
  | {
      type: 'submission:deleted';
      payload: { examId: string; submissionId: string; ownerId: string };
      timestamp: number;
    }
  | {
      type: 'user:created' | 'user:updated';
      payload: { user: UserProfile };
      timestamp: number;
    }
  | {
      type: 'user:deleted';
      payload: { uid: string };
      timestamp: number;
    };

const TICKET_TTL_MS = 30_000;
const pendingTickets = new Map<string, WsTicket>();
const activeClients = new Set<ClientSession>();

function pruneExpiredTickets() {
  const now = Date.now();
  for (const [key, ticket] of pendingTickets.entries()) {
    if (ticket.expiresAt <= now) {
      pendingTickets.delete(key);
    }
  }
}

export function issueWsTicket(uid: string, tv: number, deviceId = ''): string {
  pruneExpiredTickets();
  const ticket = crypto.randomBytes(24).toString('hex');
  pendingTickets.set(ticket, {
    uid,
    tv,
    deviceId: String(deviceId || '').slice(0, 64),
    expiresAt: Date.now() + TICKET_TTL_MS,
  });
  return ticket;
}

function countAccountDevices(uid: string): number {
  let count = 0;
  for (const client of activeClients) {
    if (client.uid === uid && client.ws.readyState === WebSocket.OPEN) {
      count += 1;
    }
  }
  return count;
}

function sendJson(ws: WebSocket, event: RealtimeEvent) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(event));
  } catch {
    // Ignore socket send errors; cleanup happens on close/heartbeat
  }
}

function notifyAccountPresence(uid: string) {
  const activeDevicesForAccount = countAccountDevices(uid);
  const event: RealtimeEvent = {
    type: 'presence:update',
    payload: { activeDevicesForAccount },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.uid === uid) {
      sendJson(client.ws, event);
    }
  }
}

export function attachWebSocketServer(httpServer: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  const heartbeatInterval = setInterval(() => {
    for (const client of activeClients) {
      if (!client.isAlive) {
        client.ws.terminate();
        activeClients.delete(client);
        notifyAccountPresence(client.uid);
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // Ignore ping errors
      }
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  httpServer.on('upgrade', (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        return;
      }

      const ticketParam = reqUrl.searchParams.get('ticket') || '';
      pruneExpiredTickets();
      const ticket = pendingTickets.get(ticketParam);
      if (!ticket) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      pendingTickets.delete(ticketParam);

      const user = getUserByUid(ticket.uid);
      if (!user || user.status !== 'active' || user.tokenVersion !== ticket.tv) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        const session: ClientSession = {
          ws,
          uid: user.uid,
          role: user.role,
          deviceId: ticket.deviceId,
          isAlive: true,
        };
        activeClients.add(session);

        const deviceCount = countAccountDevices(user.uid);
        sendJson(ws, {
          type: 'connected',
          payload: { uid: user.uid, activeDevicesForAccount: deviceCount },
          timestamp: Date.now(),
        });
        notifyAccountPresence(user.uid);

        ws.on('pong', () => {
          session.isAlive = true;
        });

        ws.on('message', (raw) => {
          session.isAlive = true;
          try {
            const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
            if (text === 'ping') {
              ws.send('pong');
            }
          } catch {
            // Ignore malformed client frames
          }
        });

        ws.on('close', () => {
          activeClients.delete(session);
          notifyAccountPresence(session.uid);
        });

        ws.on('error', () => {
          activeClients.delete(session);
          notifyAccountPresence(session.uid);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  return wss;
}

export function broadcastExamCreatedOrUpdated(
  type: 'exam:created' | 'exam:updated',
  exam: Exam
) {
  const event: RealtimeEvent = {
    type,
    payload: { exam },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.role === 'admin' || client.uid === exam.ownerId) {
      sendJson(client.ws, event);
    }
  }
}

export function broadcastExamDeleted(examId: string, ownerId: string) {
  const event: RealtimeEvent = {
    type: 'exam:deleted',
    payload: { examId, ownerId },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.role === 'admin' || client.uid === ownerId) {
      sendJson(client.ws, event);
    }
  }
}

export function broadcastSubmissionCreatedOrUpdated(
  type: 'submission:created' | 'submission:updated',
  submission: StudentSubmission,
  examOwnerId?: string
) {
  const ownerId = examOwnerId || submission.ownerId;
  const event: RealtimeEvent = {
    type,
    payload: { submission },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (
      client.role === 'admin' ||
      client.uid === ownerId ||
      client.uid === submission.ownerId
    ) {
      sendJson(client.ws, event);
    }
  }
}

export function broadcastSubmissionDeleted(
  examId: string,
  submissionId: string,
  ownerId: string
) {
  const event: RealtimeEvent = {
    type: 'submission:deleted',
    payload: { examId, submissionId, ownerId },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.role === 'admin' || client.uid === ownerId) {
      sendJson(client.ws, event);
    }
  }
}

export function broadcastUserCreatedOrUpdated(
  type: 'user:created' | 'user:updated',
  user: UserProfile
) {
  const event: RealtimeEvent = {
    type,
    payload: { user },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.role === 'admin' || (type === 'user:updated' && client.uid === user.uid)) {
      sendJson(client.ws, event);
    }
  }
}

export function broadcastUserDeleted(uid: string) {
  const event: RealtimeEvent = {
    type: 'user:deleted',
    payload: { uid },
    timestamp: Date.now(),
  };
  for (const client of activeClients) {
    if (client.role === 'admin' || client.uid === uid) {
      sendJson(client.ws, event);
    }
  }
}
