import { SOCKET_EVENT_CHAT, can, type SocketChatPush } from '@work/shared';
import type { ChatPush } from '../../jobs/queues';
import { roomOf, type Emitter } from '../notifications/notifications.realtime';
import * as repo from './chat.repository';
import { toMessage } from './chat.service';

/**
 * Tells people that a conversation changed. Who may hear is decided now, at delivery. A changed
 * message is read once and shaped for each reader, so their screen needs no request.
 * `onlyUserId` is chosen by the server, for one person's own mute or for someone who has just lost
 * access and needs their screen refreshed; it never carries content.
 */
export async function deliverChatPush(io: Emitter, push: ChatPush) {
  const { organizationId, conversationId, onlyUserId, seq, messageId, created } = push;
  const base: SocketChatPush = { organizationId, conversationId, ...(seq ? { seq } : {}) };
  if (onlyUserId) {
    io.to(roomOf(onlyUserId)).emit(SOCKET_EVENT_CHAT, base);
    return;
  }

  const [readers, row] = await Promise.all([
    repo.audience(organizationId, conversationId),
    messageId ? repo.findMessage(organizationId, conversationId, messageId) : null,
  ]);
  for (const reader of readers) {
    const payload: SocketChatPush = row
      ? {
          ...base,
          message: toMessage(reader.memberId, row, null, can(reader.role as Parameters<typeof can>[0], 'chat.post')),
          created: Boolean(created),
          counts: reader.takesPart && !reader.muted,
        }
      : base;
    io.to(roomOf(reader.userId)).emit(SOCKET_EVENT_CHAT, payload);
  }
}
