import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/** The one rule of who may read a conversation. Workspace owners and admins get no exception. */
export const accessibleTo = (memberId: string): Prisma.ChatConversationWhereInput => ({
  OR: [
    { kind: 'team', team: { members: { some: { memberId } } } },
    { kind: 'direct', OR: [{ memberAId: memberId }, { memberBId: memberId }] },
  ],
});

const include = {
  team: { select: { name: true } },
  memberA: { select: { user: { select: { name: true } } } },
  memberB: { select: { user: { select: { name: true } } } },
} satisfies Prisma.ChatConversationInclude;

export type ConversationRow = Prisma.ChatConversationGetPayload<{ include: typeof include }>;

export const findAccessible = (organizationId: string, memberId: string, id: string) =>
  prisma.chatConversation.findFirst({
    where: { id, organizationId, ...accessibleTo(memberId) },
    include,
  });

export const listAccessible = (organizationId: string, memberId: string) =>
  prisma.chatConversation.findMany({
    where: {
      organizationId,
      AND: [
        accessibleTo(memberId),
        // An empty direct chat is not listed until somebody writes in it.
        { OR: [{ kind: 'team' }, { lastSeq: { gt: 0 } }] },
      ],
    },
    include,
    orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

/** Creates the chat of any of the person's teams that does not have one yet. Safe to repeat. */
export async function ensureTeamChats(organizationId: string, memberId: string) {
  const missing = await prisma.teamMember.findMany({
    where: { organizationId, memberId, team: { chat: { is: null } } },
    select: { teamId: true },
  });
  if (missing.length === 0) return;
  await prisma.chatConversation.createMany({
    data: missing.map((m) => ({ organizationId, kind: 'team' as const, teamId: m.teamId })),
    skipDuplicates: true,
  });
}

export const findTeamChat = (organizationId: string, teamId: string) =>
  prisma.chatConversation.findFirst({ where: { organizationId, teamId }, select: { id: true } });

export async function ensureDirect(organizationId: string, one: string, two: string) {
  const [memberAId, memberBId] = [one, two].sort() as [string, string];
  const directKey = `${memberAId}:${memberBId}`;
  await prisma.chatConversation.createMany({
    data: [{ organizationId, kind: 'direct', memberAId, memberBId, directKey }],
    skipDuplicates: true,
  });
  return prisma.chatConversation.findFirstOrThrow({
    where: { organizationId, directKey },
    select: { id: true },
  });
}

export type ViewerState = { unread: number; muted: boolean };

/**
 * Unread and mute for every conversation the person can read (or just one). A message counts when
 * it is after their read position, not their own and not deleted. In a team chat, messages from
 * before they joined the team do not count.
 */
export async function viewerState(
  organizationId: string,
  memberId: string,
  conversationId?: string,
): Promise<Map<string, ViewerState>> {
  const only = conversationId ? Prisma.sql`AND c.id = ${conversationId}` : Prisma.empty;
  const rows = await prisma.$queryRaw<
    { id: string; unread: bigint | number; muted: number | boolean | null }[]
  >`
    SELECT c.id AS id, COUNT(m.id) AS unread, MAX(p.muted) AS muted
    FROM chat_conversations c
    LEFT JOIN team_members tm
      ON tm.organization_id = c.organization_id AND tm.team_id = c.team_id AND tm.member_id = ${memberId}
    LEFT JOIN chat_participants p ON p.conversation_id = c.id AND p.member_id = ${memberId}
    LEFT JOIN chat_messages m
      ON m.organization_id = c.organization_id AND m.conversation_id = c.id
      AND m.seq > COALESCE(p.last_read_seq, 0)
      AND m.deleted_at IS NULL
      AND (m.author_id IS NULL OR m.author_id <> ${memberId})
      AND (c.kind = 'direct' OR m.created_at >= tm.added_at)
    WHERE c.organization_id = ${organizationId}
      AND (tm.id IS NOT NULL OR c.member_a_id = ${memberId} OR c.member_b_id = ${memberId})
      ${only}
    GROUP BY c.id`;
  return new Map(
    rows.map((r) => [r.id, { unread: Number(r.unread), muted: Boolean(Number(r.muted ?? 0)) }]),
  );
}

const authorInclude = {
  author: { select: { user: { select: { name: true } } } },
} satisfies Prisma.ChatMessageInclude;

export type MessageRow = Prisma.ChatMessageGetPayload<{ include: typeof authorInclude }>;

export const listMessages = (
  organizationId: string,
  conversationId: string,
  before: number | undefined,
  take: number,
) =>
  prisma.chatMessage.findMany({
    where: { organizationId, conversationId, ...(before ? { seq: { lt: before } } : {}) },
    include: authorInclude,
    orderBy: { seq: 'desc' },
    take,
  });

export const findMessage = (organizationId: string, conversationId: string, id: string) =>
  prisma.chatMessage.findFirst({
    where: { id, organizationId, conversationId },
    include: authorInclude,
  });

/** The counter update locks the conversation row, so sequence numbers follow commit order. */
export const createMessage = (
  organizationId: string,
  conversationId: string,
  authorId: string,
  body: Prisma.InputJsonValue,
  bodyText: string,
) =>
  prisma.$transaction(async (tx) => {
    const now = new Date();
    const { lastSeq } = await tx.chatConversation.update({
      where: { id: conversationId },
      data: { lastSeq: { increment: 1 }, lastMessageAt: now },
      select: { lastSeq: true },
    });
    return tx.chatMessage.create({
      data: {
        organizationId,
        conversationId,
        seq: lastSeq,
        authorId,
        body,
        bodyText,
        createdAt: now,
      },
      include: authorInclude,
    });
  });

export const updateMessage = (id: string, data: Prisma.ChatMessageUpdateManyMutationInput) =>
  prisma.chatMessage.updateMany({ where: { id, deletedAt: null }, data });

async function ensureParticipant(organizationId: string, conversationId: string, memberId: string) {
  await prisma.chatParticipant.createMany({
    data: [{ organizationId, conversationId, memberId }],
    skipDuplicates: true,
  });
}

/** The read position only moves forward. */
export async function markRead(
  organizationId: string,
  conversationId: string,
  memberId: string,
  seq: number,
) {
  await ensureParticipant(organizationId, conversationId, memberId);
  await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId, lastReadSeq: { lt: seq } },
    data: { lastReadSeq: seq },
  });
}

export async function setMuted(
  organizationId: string,
  conversationId: string,
  memberId: string,
  muted: boolean,
) {
  await ensureParticipant(organizationId, conversationId, memberId);
  await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId },
    data: { muted },
  });
}

/** Who should hear about a change, worked out at the moment of the push. */
export async function audienceUserIds(organizationId: string, conversationId: string) {
  const row = await prisma.chatConversation.findFirst({
    where: { id: conversationId, organizationId },
    select: {
      memberA: { select: { userId: true } },
      memberB: { select: { userId: true } },
      team: { select: { members: { select: { member: { select: { userId: true } } } } } },
    },
  });
  if (!row) return [];
  if (row.team) return row.team.members.map((m) => m.member.userId);
  return [row.memberA?.userId, row.memberB?.userId].filter((id): id is string => Boolean(id));
}
