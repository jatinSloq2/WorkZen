import {
  SOCKET_EVENT_NEW_NOTIFICATION,
  SOCKET_EVENT_UNREAD_COUNT,
  type SocketNewNotification,
  type SocketUnreadCount,
} from '@work/shared';
import type { NotificationPush } from '../../jobs/queues';
import { prisma } from '../../lib/prisma';
import { toDto } from './notifications.dto';
import * as repo from './notifications.repository';

/** One room per person (never per project): `user:<user id>`. */
export const roomOf = (userId: string) => `user:${userId}`;

export type Emitter = { to(room: string): { emit(event: string, payload: unknown): unknown } };

/**
 * A push from the worker becomes a socket message. The worker only says WHICH notification; the
 * content is read here, through the same access check as the inbox, at the moment of the push.
 * A person who lost the project since gets neither the notification nor a count that includes it.
 */
export async function deliverPush(io: Emitter, push: NotificationPush) {
  const member = await prisma.organizationMember.findFirst({
    where: { id: push.memberId, organizationId: push.organizationId, userId: push.userId },
    select: { id: true, role: true, organization: { select: { slug: true } } },
  });
  if (!member) return;
  const [row, unread] = await Promise.all([
    repo.findReadable(push.organizationId, member, push.notificationId),
    repo.countUnread(push.organizationId, member),
  ]);
  const room = io.to(roomOf(push.userId));
  if (row) {
    const payload: SocketNewNotification = {
      organizationId: push.organizationId,
      notification: toDto(member.organization.slug, row),
    };
    room.emit(SOCKET_EVENT_NEW_NOTIFICATION, payload);
  }
  const count: SocketUnreadCount = { organizationId: push.organizationId, unread };
  io.to(roomOf(push.userId)).emit(SOCKET_EVENT_UNREAD_COUNT, count);
}
