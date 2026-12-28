import { SOCKET_EVENT_CHAT, can, type SocketChatPush } from '@work/shared';
import { publishChatPush, type ChatPush } from '../../jobs/queues';
import { roomOf, type Emitter } from '../notifications/notifications.realtime';
import { withCards } from './chat.cards';
import { receiptsFor } from './chat.receipts';
import * as repo from './chat.repository';
import { toMessage } from './chat.service';

/**
 * Tells people that a conversation changed. Who may hear is decided now, at delivery. A changed
 * message is read once and shaped for each reader, so their screen needs no request.
 * `onlyUserId` is chosen by the server, for one person's own mute or for someone who has just lost
 * access and needs their screen refreshed; it never carries content.
 */
export async function deliverChatPush(
  io: Emitter & { online?: (userId: string) => boolean },
  push: ChatPush,
) {
  const { organizationId, conversationId, onlyUserId, seq, messageId, created } = push;
  const base: SocketChatPush = { organizationId, conversationId, ...(seq ? { seq } : {}) };
  if (onlyUserId) {
    const own = push.presence ? { ...base, presence: push.presence } : base;
    io.to(roomOf(onlyUserId)).emit(SOCKET_EVENT_CHAT, own);
    return;
  }
  if (push.typing) {
    const readers = await repo.audience(organizationId, conversationId);
    for (const reader of readers) {
      if (reader.memberId === push.typing.memberId) continue;
      io.to(roomOf(reader.userId)).emit(SOCKET_EVENT_CHAT, { ...base, typing: push.typing });
    }
    return;
  }
  if (push.receipts) {
    const [readers, positions] = await Promise.all([
      repo.audience(organizationId, conversationId),
      repo.receiptRows(organizationId, conversationId),
    ]);
    for (const reader of readers) {
      const receipts = receiptsFor(readers, positions, reader.memberId);
      io.to(roomOf(reader.userId)).emit(SOCKET_EVENT_CHAT, { ...base, receipts });
    }
    return;
  }

  const [readers, row] = await Promise.all([
    repo.audience(organizationId, conversationId),
    messageId ? repo.findMessage(organizationId, conversationId, messageId) : null,
  ]);
  for (const reader of readers) {
    const [message] = row
      ? await withCards(
          organizationId,
          { id: reader.memberId, role: reader.role },
          [toMessage(reader.memberId, row, null, can(reader.role as Parameters<typeof can>[0], 'chat.post'))],
          new Map([[row.id, row.bodyText]]),
        )
      : [];
    const payload: SocketChatPush = message
      ? {
          ...base,
          message,
          created: Boolean(created),
          counts: reader.takesPart,
          muted: reader.muted,
        }
      : base;
    io.to(roomOf(reader.userId)).emit(SOCKET_EVENT_CHAT, payload);
  }

  // A new message that went down an open stream has been delivered.
  if (!row || !created) return;
  let moved = false;
  for (const reader of readers) {
    if (!reader.takesPart || reader.memberId === row.authorId || !io.online?.(reader.userId)) {
      continue;
    }
    moved =
      (await repo.markDelivered(organizationId, conversationId, reader.memberId, row.seq)) || moved;
  }
  // Through Redis, so the author hears it on whichever server holds their stream.
  if (moved) await publishChatPush({ organizationId, conversationId, receipts: true });
}
