/**
 * Live updates over Server-Sent Events. It is a plain HTTP response that stays open, so it travels
 * through the web app's /api path with the ordinary first-party session cookie, which a WebSocket
 * to another domain cannot. Events only say that something changed; see the deliver functions.
 */
import type { Request, Response } from 'express';
import { logger } from '../lib/logger';
import { roomOf, type Emitter } from '../modules/notifications/notifications.realtime';
import { resolveSession } from '../modules/auth/session.service';
import { userOffline, userOnline } from '../modules/chat/chat.presence';

/** Keeps proxies from closing a quiet connection. */
const HEARTBEAT_MS = 20_000;
/** A signed-out or revoked session stops receiving within this long. */
const SESSION_CHECK_MS = 60_000;
/** Open tabs per person on one server. The oldest is closed beyond this. */
const MAX_PER_USER = 8;

export function createSseHub() {
  const rooms = new Map<string, Set<Response>>();

  function add(userId: string, res: Response) {
    const room = roomOf(userId);
    const open = rooms.get(room) ?? new Set<Response>();
    rooms.set(room, open);
    open.add(res);
    if (open.size > MAX_PER_USER) {
      const [oldest] = open;
      open.delete(oldest!);
      oldest!.end();
    }
    return () => {
      open.delete(res);
      if (open.size === 0 && rooms.get(room) === open) rooms.delete(room);
    };
  }

  const emitter: Emitter = {
    to: (room) => ({
      emit(event, payload) {
        const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
        for (const res of rooms.get(room) ?? []) {
          if (!res.writableEnded) res.write(frame);
        }
      },
    }),
  };

  function closeAll() {
    for (const open of rooms.values()) for (const res of open) res.end();
    rooms.clear();
  }

  const online = (userId: string) => rooms.has(roomOf(userId));

  return { ...emitter, add, online, closeAll };
}

export const sseHub = createSseHub();

/** GET /api/v1/events. */
export async function eventsHandler(req: Request, res: Response) {
  const session = await resolveSession(req);
  if (!session) {
    res.status(401).end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 5000\n\n');
  const userId = session.user.id;
  const remove = sseHub.add(userId, res);
  const presence = (change: Promise<unknown>) =>
    void change.catch((err) => logger.warn({ err }, 'Could not update presence'));
  presence(userOnline(userId));

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, HEARTBEAT_MS);
  const check = setInterval(() => {
    void resolveSession(req)
      .then((still) => {
        if (!still) res.end();
        else presence(userOnline(userId));
      })
      .catch((err) => logger.warn({ err }, 'Could not re-check an event stream session'));
  }, SESSION_CHECK_MS);

  res.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(check);
    remove();
    if (!sseHub.online(userId)) presence(userOffline(userId));
  });
}
