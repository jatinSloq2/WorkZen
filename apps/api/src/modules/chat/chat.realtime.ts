import { SOCKET_EVENT_CHAT, type SocketChatPush } from '@work/shared';
import type { ChatPush } from '../../jobs/queues';
import { roomOf, type Emitter } from '../notifications/notifications.realtime';
import * as repo from './chat.repository';

/**
 * Tells people that a conversation changed. Ids only, never text: what they may see is decided
 * again when they ask the API. `onlyUserId` is chosen by the server, for one person's own read
 * position or for someone who has just lost access and needs their screen refreshed.
 */
export async function deliverChatPush(io: Emitter, push: ChatPush) {
  const { organizationId, conversationId, onlyUserId, seq } = push;
  const audience = onlyUserId
    ? [onlyUserId]
    : await repo.audienceUserIds(organizationId, conversationId);
  const payload: SocketChatPush = { organizationId, conversationId, ...(seq ? { seq } : {}) };
  for (const userId of audience) io.to(roomOf(userId)).emit(SOCKET_EVENT_CHAT, payload);
}
