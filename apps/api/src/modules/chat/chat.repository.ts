import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { belongsTo, visibleProjects } from '../projects/projects.repository';

export type Viewer = { id: string; role: string };

/** Owners and admins always see team chats and public channels, never private ones. */
export const isTopRole = (role: string) => role === 'owner' || role === 'admin';

/**
 * Which conversations a person may read at all. The service then decides how much of each.
 * Private channels and direct messages are only for the people in them, whatever their role.
 */
export function accessibleTo(viewer: Viewer): Prisma.ChatConversationWhereInput {
  const any: Prisma.ChatConversationWhereInput[] = [
    { kind: 'direct', OR: [{ memberAId: viewer.id }, { memberBId: viewer.id }] },
    { kind: 'team', team: { members: { some: { memberId: viewer.id } } } },
    {
      kind: { in: ['team', 'public', 'private'] },
      participants: {
        some: {
          memberId: viewer.id,
          OR: [{ joinedAt: { not: null } }, { leftSeq: { not: null } }],
        },
      },
    },
    { kind: 'project', project: visibleProjects(viewer.role, viewer.id) },
  ];
  if (isTopRole(viewer.role)) any.push({ kind: { in: ['team', 'public'] } });
  return { OR: any };
}

const include = (memberId: string) =>
  ({
    team: { select: { name: true, members: { where: { memberId }, select: { id: true } } } },
    project: {
      select: {
        name: true,
        visibility: true,
        ownerId: true,
        managerId: true,
        archivedAt: true,
        members: { where: { memberId }, select: { id: true } },
        teams: { where: { team: { members: { some: { memberId } } } }, select: { id: true } },
      },
    },
    memberA: { select: { user: { select: { name: true } } } },
    memberB: { select: { user: { select: { name: true } } } },
    participants: { where: { memberId } },
  }) satisfies Prisma.ChatConversationInclude;

export type ConversationRow = Prisma.ChatConversationGetPayload<{
  include: ReturnType<typeof include>;
}>;

export const findAccessible = (organizationId: string, viewer: Viewer, id: string) =>
  prisma.chatConversation.findFirst({
    where: { id, organizationId, AND: [accessibleTo(viewer)] },
    include: include(viewer.id),
  });

export const listAccessible = (organizationId: string, viewer: Viewer) =>
  prisma.chatConversation.findMany({
    where: {
      organizationId,
      AND: [
        accessibleTo(viewer),
        // An empty direct chat is not listed until somebody writes in it.
        { OR: [{ kind: { not: 'direct' } }, { lastSeq: { gt: 0 } }] },
      ],
    },
    include: include(viewer.id),
    orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

/** Creates any missing chats for the person's teams and projects. Safe to repeat. */
export async function ensureChats(organizationId: string, viewer: Viewer) {
  const [teams, projects] = await Promise.all([
    prisma.team.findMany({
      where: {
        organizationId,
        chat: { is: null },
        ...(isTopRole(viewer.role) ? {} : { members: { some: { memberId: viewer.id } } }),
      },
      select: { id: true },
    }),
    prisma.project.findMany({
      where: { organizationId, archivedAt: null, chat: { is: null }, ...belongsTo(viewer.id) },
      select: { id: true },
    }),
  ]);
  const data = [
    ...teams.map((t) => ({ organizationId, kind: 'team' as const, teamId: t.id })),
    ...projects.map((p) => ({ organizationId, kind: 'project' as const, projectId: p.id })),
  ];
  if (data.length > 0) await prisma.chatConversation.createMany({ data, skipDuplicates: true });
}

export const findTeamChat = (organizationId: string, teamId: string) =>
  prisma.chatConversation.findFirst({ where: { organizationId, teamId }, select: { id: true } });

export async function ensureProjectChat(organizationId: string, viewer: Viewer, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId, AND: [visibleProjects(viewer.role, viewer.id)] },
    select: { id: true },
  });
  if (!project) return null;
  await prisma.chatConversation.createMany({
    data: [{ organizationId, kind: 'project', projectId }],
    skipDuplicates: true,
  });
  return prisma.chatConversation.findFirst({
    where: { organizationId, projectId },
    select: { id: true },
  });
}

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

// ---------- Channels ----------

export const createChannel = (
  organizationId: string,
  creatorId: string,
  name: string,
  kind: 'public' | 'private',
) =>
  prisma.$transaction(async (tx) => {
    const chat = await tx.chatConversation.create({
      data: {
        organizationId,
        kind,
        name,
        // Only public names must be unique: a clash on a private name would reveal the channel.
        channelKey: kind === 'public' ? name.toLowerCase() : null,
        createdById: creatorId,
      },
      select: { id: true },
    });
    await tx.chatParticipant.create({
      data: { organizationId, conversationId: chat.id, memberId: creatorId, joinedAt: new Date() },
    });
    return chat;
  });

export const listPublicChannels = (organizationId: string, memberId: string) =>
  prisma.chatConversation.findMany({
    where: { organizationId, kind: 'public', closedAt: null },
    select: {
      id: true,
      name: true,
      participants: {
        where: { joinedAt: { not: null }, leftAt: null },
        select: { memberId: true },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

export const findOpenPublic = (organizationId: string, id: string) =>
  prisma.chatConversation.findFirst({
    where: { id, organizationId, kind: 'public', closedAt: null },
    select: { id: true },
  });

export async function joinChannel(
  organizationId: string,
  conversationId: string,
  memberId: string,
) {
  await ensureParticipant(organizationId, conversationId, memberId);
  // Someone already in keeps their original join time.
  await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId, OR: [{ joinedAt: null }, { leftAt: { not: null } }] },
    data: { joinedAt: new Date(), leftAt: null, leftSeq: null },
  });
}

/** Returns false when the person was not in the channel. */
export async function leaveChannel(conversationId: string, memberId: string, lastSeq: number) {
  const { count } = await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId, joinedAt: { not: null }, leftAt: null },
    data: { leftAt: new Date(), leftSeq: lastSeq },
  });
  return count > 0;
}

export const channelMembers = (organizationId: string, conversationId: string) =>
  prisma.chatParticipant.findMany({
    where: { organizationId, conversationId, joinedAt: { not: null }, leftAt: null },
    select: { memberId: true, member: { select: { user: { select: { name: true } } } } },
    orderBy: { member: { user: { name: 'asc' } } },
  });

export const archiveChannel = (id: string) =>
  prisma.chatConversation.update({
    where: { id },
    data: { closedAt: new Date(), channelKey: null },
  });

/** The people in a conversation now, by name. */
export async function conversationMembers(organizationId: string, row: ConversationRow) {
  if (row.kind === 'public' || row.kind === 'private') {
    const rows = await channelMembers(organizationId, row.id);
    return rows.map((r) => ({ memberId: r.memberId, name: r.member.user.name }));
  }

  let where: Prisma.OrganizationMemberWhereInput;
  if (row.kind === 'direct') {
    where = { id: { in: [row.memberAId, row.memberBId].filter((id): id is string => !!id) } };
  } else if (row.kind === 'team') {
    if (!row.teamId) return [];
    const inTeam = await prisma.teamMember.findMany({
      where: { organizationId, teamId: row.teamId },
      select: { memberId: true },
    });
    where = { id: { in: inTeam.map((m) => m.memberId) } };
  } else {
    const project = await prisma.project.findFirst({
      where: { id: row.projectId!, organizationId },
      select: {
        ownerId: true,
        managerId: true,
        members: { select: { memberId: true } },
        teams: { select: { team: { select: { members: { select: { memberId: true } } } } } },
      },
    });
    if (!project) return [];
    const ids = [
      project.ownerId,
      project.managerId,
      ...project.members.map((m) => m.memberId),
      ...project.teams.flatMap((t) => t.team.members.map((m) => m.memberId)),
    ].filter((id): id is string => !!id);
    where = { id: { in: ids } };
  }

  const people = await prisma.organizationMember.findMany({
    where: { organizationId, AND: [where] },
    select: { id: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } },
  });
  return people.map((p) => ({ memberId: p.id, name: p.user.name }));
}

/** Who is in the team or channel now, plus those who always have access. Others are shown as having left. */
export async function presentMemberIds(organizationId: string, row: ConversationRow) {
  if (row.kind === 'direct' || row.kind === 'project' || row.closedAt) return null;
  const [current, top] = await Promise.all([
    row.kind === 'team'
      ? prisma.teamMember.findMany({
          where: { organizationId, teamId: row.teamId! },
          select: { memberId: true },
        })
      : channelMembers(organizationId, row.id),
    row.kind === 'private'
      ? []
      : prisma.organizationMember.findMany({
          where: { organizationId, role: { in: ['owner', 'admin'] } },
          select: { id: true },
        }),
  ]);
  return new Set([...current.map((m) => m.memberId), ...top.map((o) => o.id)]);
}

// ---------- Unread ----------

/**
 * Unread counts for the chats the person takes part in. A message counts when it is after their
 * read position, not their own, not deleted and not from before they joined.
 */
export async function unreadCounts(
  organizationId: string,
  memberId: string,
  conversationIds: string[],
): Promise<Map<string, number>> {
  if (conversationIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; unread: bigint | number }[]>`
    SELECT c.id AS id, COUNT(m.id) AS unread
    FROM chat_conversations c
    LEFT JOIN team_members tm
      ON tm.organization_id = c.organization_id AND tm.team_id = c.team_id AND tm.member_id = ${memberId}
    LEFT JOIN project_members pm
      ON pm.organization_id = c.organization_id AND pm.project_id = c.project_id AND pm.member_id = ${memberId}
    LEFT JOIN chat_participants p ON p.conversation_id = c.id AND p.member_id = ${memberId}
    LEFT JOIN chat_messages m
      ON m.organization_id = c.organization_id AND m.conversation_id = c.id
      AND m.seq > COALESCE(p.last_read_seq, 0)
      AND m.deleted_at IS NULL
      AND (m.author_id IS NULL OR m.author_id <> ${memberId})
      AND (c.kind = 'direct'
           OR m.created_at >= COALESCE(tm.added_at, pm.added_at, p.joined_at, c.created_at))
    WHERE c.organization_id = ${organizationId} AND c.id IN (${Prisma.join(conversationIds)})
    GROUP BY c.id`;
  return new Map(rows.map((r) => [r.id, Number(r.unread)]));
}

// ---------- Messages ----------

const authorName = { select: { user: { select: { name: true } } } } as const;

/** `parent` is the quoted message. Its foreign key keeps it in the same conversation. */
const messageInclude = {
  author: authorName,
  reactions: {
    select: { emoji: true, memberId: true, member: { select: { user: { select: { name: true } } } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  parent: {
    select: {
      id: true,
      seq: true,
      authorId: true,
      bodyText: true,
      deletedAt: true,
      author: authorName,
    },
  },
} satisfies Prisma.ChatMessageInclude;

export type MessageRow = Prisma.ChatMessageGetPayload<{ include: typeof messageInclude }>;

/** `cap` is the last sequence number a person who left may read. */
export const listMessages = (
  organizationId: string,
  conversationId: string,
  cap: number | null,
  before: number | undefined,
  take: number,
) =>
  prisma.chatMessage.findMany({
    where: {
      organizationId,
      conversationId,
      AND: [before ? { seq: { lt: before } } : {}, cap === null ? {} : { seq: { lte: cap } }],
    },
    include: messageInclude,
    orderBy: { seq: 'desc' },
    take,
  });

export const findMessage = (organizationId: string, conversationId: string, id: string) =>
  prisma.chatMessage.findFirst({
    where: { id, organizationId, conversationId },
    include: messageInclude,
  });

/**
 * One message per conversation, at the given sequence number: the newest one the person may read.
 * Sequence numbers have no holes, because nothing is ever removed.
 */
export const messagesAt = async (
  organizationId: string,
  ends: { conversationId: string; seq: number }[],
) =>
  ends.length === 0
    ? []
    : prisma.chatMessage.findMany({
        where: { organizationId, OR: ends },
        select: {
          conversationId: true,
          authorId: true,
          bodyText: true,
          deletedAt: true,
          createdAt: true,
          author: authorName,
        },
      });

export type EndRow = Awaited<ReturnType<typeof messagesAt>>[number];

/** The counter update locks the conversation row, so sequence numbers follow commit order. */
export const createMessage = (input: {
  id?: string;
  organizationId: string;
  conversationId: string;
  authorId: string;
  parentId: string | null;
  body: Prisma.InputJsonValue;
  bodyText: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  storageKey?: string;
}) =>
  prisma.$transaction(async (tx) => {
    const now = new Date();
    const { lastSeq } = await tx.chatConversation.update({
      where: { id: input.conversationId },
      data: { lastSeq: { increment: 1 }, lastMessageAt: now },
      select: { lastSeq: true },
    });
    return tx.chatMessage.create({
      data: { ...input, seq: lastSeq, createdAt: now },
      include: messageInclude,
    });
  });

export const updateMessage = (id: string, data: Prisma.ChatMessageUpdateManyMutationInput) =>
  prisma.chatMessage.updateMany({ where: { id, deletedAt: null }, data });

// ---------- Read position and mute ----------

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
  const changed = await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId, lastReadSeq: { lt: seq } },
    data: { lastReadSeq: seq },
  });
  return changed.count > 0;
}

/** Also only forward. True when it moved. */
export async function markDelivered(
  organizationId: string,
  conversationId: string,
  memberId: string,
  seq: number,
) {
  await ensureParticipant(organizationId, conversationId, memberId);
  const changed = await prisma.chatParticipant.updateMany({
    where: { conversationId, memberId, deliveredSeq: { lt: seq } },
    data: { deliveredSeq: seq },
  });
  return changed.count > 0;
}

export const receiptRows = (organizationId: string, conversationId: string) =>
  prisma.chatParticipant.findMany({
    where: { organizationId, conversationId },
    select: { memberId: true, deliveredSeq: true, lastReadSeq: true },
  });

export const userPresence = (organizationId: string, memberId: string) =>
  prisma.organizationMember.findFirst({
    where: { id: memberId, organizationId },
    select: { user: { select: { online: true, lastSeenAt: true } } },
  });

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

// ---------- Realtime ----------

export type Reader = {
  userId: string;
  memberId: string;
  role: string;
  /** Takes part, as opposed to an owner or admin who may only look. Only they have unread counts. */
  takesPart: boolean;
  muted: boolean;
};

const person = { id: true, userId: true, role: true } as const;

/** Who may hear about a change, worked out at the moment of the push. */
export async function audience(organizationId: string, conversationId: string): Promise<Reader[]> {
  const row = await prisma.chatConversation.findFirst({
    where: { id: conversationId, organizationId },
    include: {
      project: {
        select: {
          visibility: true,
          ownerId: true,
          managerId: true,
          members: { select: { memberId: true } },
          teams: { select: { team: { select: { members: { select: { memberId: true } } } } } },
        },
      },
    },
  });
  if (!row) return [];

  let ids: string[] = [];
  let roles: ('owner' | 'admin')[] = ['owner', 'admin'];
  if (row.kind === 'direct') {
    ids = [row.memberAId, row.memberBId].filter((id): id is string => Boolean(id));
    roles = [];
  } else if (row.kind === 'team' && row.teamId) {
    const members = await prisma.teamMember.findMany({
      where: { organizationId, teamId: row.teamId },
      select: { memberId: true },
    });
    ids = members.map((m) => m.memberId);
  } else if (row.kind === 'project' && row.project) {
    const p = row.project;
    if (p.visibility === 'public') {
      const all = await prisma.organizationMember.findMany({
        where: { organizationId },
        select: person,
      });
      const inProject = new Set([
        p.ownerId,
        p.managerId,
        ...p.members.map((m) => m.memberId),
        ...p.teams.flatMap((t) => t.team.members.map((m) => m.memberId)),
      ]);
      return readers(organizationId, conversationId, all, inProject);
    }
    ids = [
      p.ownerId,
      p.managerId,
      ...p.members.map((m) => m.memberId),
      ...p.teams.flatMap((t) => t.team.members.map((m) => m.memberId)),
    ].filter((id): id is string => Boolean(id));
  } else if (row.kind === 'public' || row.kind === 'private') {
    if (row.kind === 'private') roles = [];
    ids = (await channelMembers(organizationId, row.id)).map((m) => m.memberId);
  }

  const people = await prisma.organizationMember.findMany({
    where: { organizationId, OR: [{ id: { in: ids } }, { role: { in: roles } }] },
    select: person,
  });
  return readers(organizationId, conversationId, people, new Set(ids));
}

async function readers(
  organizationId: string,
  conversationId: string,
  people: { id: string; userId: string; role: string }[],
  takingPart: Set<string | null>,
): Promise<Reader[]> {
  const muted = await prisma.chatParticipant.findMany({
    where: { organizationId, conversationId, muted: true },
    select: { memberId: true },
  });
  const silent = new Set(muted.map((m) => m.memberId));
  return people.map((m) => ({
    userId: m.userId,
    memberId: m.id,
    role: m.role,
    takesPart: takingPart.has(m.id),
    muted: silent.has(m.id),
  }));
}

export async function setReaction(
  key: { organizationId: string; conversationId: string; messageId: string; memberId: string },
  emoji: string,
  on: boolean,
) {
  if (on) await prisma.chatReaction.createMany({ data: [{ ...key, emoji }], skipDuplicates: true });
  else await prisma.chatReaction.deleteMany({ where: { ...key, emoji } });
}
