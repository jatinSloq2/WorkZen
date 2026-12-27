/**
 * Carries pushes published over Redis (by the API and the worker) to the event streams open on
 * this server. A push only says which thing changed; the deliver functions check access again.
 */
import {
  CHAT_PUSH_CHANNEL,
  NOTIFICATION_PUSH_CHANNEL,
  type ChatPush,
  type NotificationPush,
} from '../jobs/queues';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { deliverChatPush } from '../modules/chat/chat.realtime';
import { deliverPush } from '../modules/notifications/notifications.realtime';
import { sseHub } from './sse';

export function startPushRelay() {
  const subscriber = createRedis();
  void subscriber
    .subscribe(NOTIFICATION_PUSH_CHANNEL, CHAT_PUSH_CHANNEL)
    .catch((err) => logger.error({ err }, 'Push subscribe failed'));
  subscriber.on('message', (channel, message) => {
    try {
      const delivery =
        channel === CHAT_PUSH_CHANNEL
          ? deliverChatPush(sseHub, JSON.parse(message) as ChatPush)
          : deliverPush(sseHub, JSON.parse(message) as NotificationPush);
      void delivery.catch((err) => logger.warn({ err, channel }, 'Could not deliver push'));
    } catch (err) {
      logger.warn({ err }, 'Ignored a malformed push');
    }
  });

  return {
    close: () => {
      subscriber.disconnect();
      // Open streams would otherwise hold the server open on shutdown.
      sseHub.closeAll();
    },
  };
}
