/** Notifications for direct messages, mentions and replies. They never carry message text. */
import { logger } from '../../lib/logger';
import { createNotifications, type NotifyInput } from '../notifications/notifications.fanout';
import * as repo from './chat.repository';

export async function notifyMessage(input: {
  organizationId: string;
  conversation: { id: string; kind: string; projectId: string | null };
  messageId: string;
  authorId: string;
  quotedAuthorId: string | null;
  mentionIds: string[];
}) {
  const { organizationId, conversation, messageId, authorId } = input;
  try {
    const [readers, positions] = await Promise.all([
      repo.audience(organizationId, conversation.id),
      repo.receiptRows(organizationId, conversation.id),
    ]);
    const read = new Map(positions.map((p) => [p.memberId, p.lastReadSeq]));
    const inputs: NotifyInput[] = [];
    for (const reader of readers) {
      if (reader.memberId === authorId || reader.muted) continue;
      const event = input.mentionIds.includes(reader.memberId)
        ? 'mention'
        : reader.memberId === input.quotedAuthorId
          ? 'reply'
          : conversation.kind === 'direct' && reader.takesPart
            ? 'direct'
            : null;
      if (!event) continue;
      inputs.push({
        memberId: reader.memberId,
        kind: 'chat',
        actorId: authorId,
        projectId: conversation.projectId,
        data: { event, conversationId: conversation.id },
        // One per unread stretch of a direct chat, not one per message.
        dedupeKey:
          event === 'direct'
            ? `chat:${conversation.id}:${read.get(reader.memberId) ?? 0}`
            : `chat:${conversation.id}:${messageId}`,
      });
    }
    await createNotifications(organizationId, inputs);
  } catch (err) {
    // The message is already posted; a missed notification must not turn that into an error.
    logger.warn({ err, conversationId: conversation.id }, 'Could not create chat notifications');
  }
}
