/** What the teams module calls so that chat history survives people leaving and teams going. */
import type { Prisma } from '@prisma/client';
import { publishChatPush } from '../../jobs/queues';
import { logger } from '../../lib/logger';

type Db = Prisma.TransactionClient;
export type Affected = { conversationId: string; userIds: string[] } | null;

async function keepUpTo(
  db: Db,
  organizationId: string,
  conversationId: string,
  memberIds: string[],
  lastSeq: number,
) {
  await db.chatParticipant.createMany({
    data: memberIds.map((memberId) => ({ organizationId, conversationId, memberId })),
    skipDuplicates: true,
  });
  await db.chatParticipant.updateMany({
    where: { organizationId, conversationId, memberId: { in: memberIds } },
    data: { leftAt: new Date(), leftSeq: lastSeq },
  });
}

/** Someone was taken out of a team. */
export async function leaveTeamChat(
  db: Db,
  organizationId: string,
  teamId: string,
  memberId: string,
  userId: string,
): Promise<Affected> {
  const chat = await db.chatConversation.findFirst({
    where: { organizationId, teamId },
    select: { id: true, lastSeq: true },
  });
  if (!chat) return null;
  await keepUpTo(db, organizationId, chat.id, [memberId], chat.lastSeq);
  return { conversationId: chat.id, userIds: [userId] };
}

/** Call before the team row is deleted: detaches the chat so the delete cannot cascade to it. */
export async function closeTeamChat(
  db: Db,
  organizationId: string,
  teamId: string,
  teamName: string,
): Promise<Affected> {
  const chat = await db.chatConversation.findFirst({
    where: { organizationId, teamId },
    select: { id: true, lastSeq: true },
  });
  if (!chat) return null;
  const members = await db.teamMember.findMany({
    where: { organizationId, teamId },
    select: { memberId: true, member: { select: { userId: true } } },
  });
  if (members.length > 0) {
    await keepUpTo(
      db,
      organizationId,
      chat.id,
      members.map((m) => m.memberId),
      chat.lastSeq,
    );
  }
  await db.chatConversation.update({
    where: { id: chat.id },
    data: { teamId: null, name: teamName, closedAt: new Date() },
  });
  return { conversationId: chat.id, userIds: members.map((m) => m.member.userId) };
}

/** Tells the people affected, after the change is committed. Best effort. */
export function announce(organizationId: string, affected: Affected) {
  for (const onlyUserId of affected?.userIds ?? []) {
    void publishChatPush({
      organizationId,
      conversationId: affected!.conversationId,
      onlyUserId,
    }).catch((err) => logger.warn({ err }, 'Chat push failed'));
  }
}
