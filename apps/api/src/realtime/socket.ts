import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import {
  CHAT_PUSH_CHANNEL,
  NOTIFICATION_PUSH_CHANNEL,
  type ChatPush,
  type NotificationPush,
} from '../jobs/queues';
import { deliverChatPush } from '../modules/chat/chat.realtime';
import { env } from '../config/env';
import { authenticateSocket } from './socket-auth';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { deliverPush, roomOf } from '../modules/notifications/notifications.realtime';

/**
 * Live updates (Phase 8B). The socket is only a courier for "something new arrived":
 *  - the connection must come from the web app's origin and carry a live session cookie, or it
 *    is refused before it is established;
 *  - the only room a socket joins is its own person's (`user:<id>`), never a project's;
 *  - what is sent is rebuilt from the database through the access check at push time.
 * The web app still polls on refocus, so a missed push costs nothing.
 */

export function attachSocketServer(server: HttpServer) {
  const io = new Server(server, {
    path: '/socket.io',
    serveClient: false,
    cors: { origin: env.WEB_ORIGIN, credentials: true },
    allowRequest: (req, callback) => {
      void authenticateSocket(req.headers.cookie, req.headers.origin).then(
        (who) => callback(null, who !== null),
        () => callback(null, false),
      );
    },
  });

  io.on('connection', async (socket) => {
    // Checked again here: the session may have ended between the handshake and now.
    const who = await authenticateSocket(socket.handshake.headers.cookie, socket.handshake.headers.origin);
    if (!who) return void socket.disconnect(true);
    await socket.join(roomOf(who.userId));
  });

  const subscriber = createRedis();
  void subscriber.subscribe(NOTIFICATION_PUSH_CHANNEL, CHAT_PUSH_CHANNEL).catch((err) => logger.error({ err }, 'Push subscribe failed'));
  subscriber.on('message', (channel, message) => {
    try {
      if (channel === CHAT_PUSH_CHANNEL) {
        void deliverChatPush(io, JSON.parse(message) as ChatPush).catch((err) =>
          logger.warn({ err }, 'Could not deliver chat push'),
        );
        return;
      }
      const push = JSON.parse(message) as NotificationPush;
      void deliverPush(io, push).catch((err) => logger.warn({ err }, 'Could not deliver push'));
    } catch (err) {
      logger.warn({ err }, 'Ignored a malformed push');
    }
  });

  return {
    io,
    close: async () => {
      subscriber.disconnect();
      await io.close();
    },
  };
}
