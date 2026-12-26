import { SOCKET_EVENT_CHAT, type SocketChatPush } from '@work/shared';
import type { ChatPush } from '../../jobs/queues';
import { roomOf, type Emitter } from '../notifications/notifications.realtime';
import * as repo from './chat.repository';

/**
 * Tells each person who can read a conversation that it changed. Ids only, never text: what they
 * may see is decided again when they ask the API.
 */
export async function deliverChatPush(io: Emitter, push: ChatPush) {
  const { organizationId, conversationId, onlyUserId } = push;
  const audience = await repo.audienceUserIds(organizationId, conversationId);
  const payload: SocketChatPush = { organizationId, conversationId };
  for (const userId of onlyUserId ? audience.filter((id) => id === onlyUserId) : audience) {
    io.to(roomOf(userId)).emit(SOCKET_EVENT_CHAT, payload);
  }
}
