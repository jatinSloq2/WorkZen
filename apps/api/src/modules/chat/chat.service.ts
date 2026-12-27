import type { Prisma } from '@prisma/client';
import {
  CHAT_LIMITS,
  RichTextError,
  can,
  sanitizeChatBody,
  type ChatChannelDto,
  type ChatChannelMemberDto,
  type ChatConversationDto,
  type ChatMessageDto,
  type ChatMessagePageDto,
  type CreateChannelInput,
  type RichDoc,
} from '@work/shared';
import { publishChatPush } from '../../jobs/queues';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { OrgContext } from '../../middleware/organization';
import { findMember } from '../members/members.repository';
import { accessOf, type Access } from './chat.access';
import * as repo from './chat.repository';
import { isTopRole } from './chat.repository';

// Nothing here writes to the activity log or the logger with message content.

const FORMER = 'Former member';
const EDIT_MS = CHAT_LIMITS.editMinutes * 60_000;

const notFound = () => new AppError(404, 'CHAT_NOT_FOUND', 'Conversation not found');
const messageNotFound = () => new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
const forbidden = (message: string) => new AppError(403, 'FORBIDDEN', message);
const readOnly = () => forbidden('You can read chats but not write in them');

const viewerOf = (ctx: OrgContext) => ({ id: ctx.membership.id, role: ctx.membership.role });

type Loaded = { row: repo.ConversationRow; access: Access };

async function load(ctx: OrgContext, id: string): Promise<Loaded> {
  const row = await repo.findAccessible(ctx.organization.id, viewerOf(ctx), id);
  const access = row && accessOf(viewerOf(ctx), row);
  if (!row || !access) throw notFound();
  return { row, access };
}

const isChannel = (row: repo.ConversationRow) => row.kind === 'public' || row.kind === 'private';

const canManage = (ctx: OrgContext, { row, access }: Loaded) =>
  isChannel(row) &&
  access.status === 'active' &&
  ((isTopRole(ctx.membership.role) && (row.kind === 'public' || access.isMember)) ||
    (access.isMember && row.createdById === ctx.membership.id));

function titleOf(ctx: OrgContext, row: repo.ConversationRow) {
  if (row.kind === 'team') return row.team?.name ?? row.name ?? 'Team';
  if (row.kind === 'project') return row.project?.name ?? 'Project';
  if (row.kind !== 'direct') return row.name ?? 'Channel';
  const other = row.memberAId === ctx.membership.id ? row.memberB : row.memberA;
  return other?.user.name ?? FORMER;
}

function toConversation(ctx: OrgContext, loaded: Loaded, unread: number): ChatConversationDto {
  const { row, access } = loaded;
  return {
    id: row.id,
    kind: row.kind,
    title: titleOf(ctx, row),
    status: access.status,
    lastSeq: access.cap ?? row.lastSeq,
    lastMessageAt: access.cap === null ? (row.lastMessageAt?.toISOString() ?? null) : null,
    unread,
    muted: row.participants[0]?.muted ?? false,
    canPost: access.status === 'active' && can(ctx.membership.role, 'chat.post'),
    canManage: canManage(ctx, loaded),
    canJoin: row.kind === 'public' && !access.isMember && row.closedAt === null,
    canLeave: isChannel(row) && access.isMember,
  };
}

/** Everything the person can read, with the unread count of what they take part in. */
async function readable(ctx: OrgContext) {
  const viewer = viewerOf(ctx);
  const rows = await repo.listAccessible(ctx.organization.id, viewer);
  const loaded = rows.flatMap((row): Loaded[] => {
    const access = accessOf(viewer, row);
    return access ? [{ row, access }] : [];
  });
  const counts = await repo.unreadCounts(
    ctx.organization.id,
    viewer.id,
    loaded.filter((l) => l.access.isMember).map((l) => l.row.id),
  );
  return { loaded, counts };
}

function toMessage(
  ctx: OrgContext,
  row: repo.MessageRow,
  present: Set<string> | null,
  writable: boolean,
): ChatMessageDto {
  const mine = row.authorId === ctx.membership.id;
  const until = row.createdAt.getTime() + EDIT_MS;
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    seq: row.seq,
    authorName: row.author?.user.name ?? null,
    authorLeft: Boolean(present && row.authorId && !present.has(row.authorId)),
    mine,
    body: deleted ? null : (row.body as unknown as RichDoc),
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deleted,
    editableUntil:
      writable && mine && !deleted && until > Date.now() ? new Date(until).toISOString() : null,
    replyCount: row._count.replies,
  };
}

/** Best effort and not awaited: a missed push is covered by the web app's polling. */
function push(organizationId: string, conversationId: string, onlyUserId?: string) {
  void publishChatPush({ organizationId, conversationId, onlyUserId }).catch((err) =>
    logger.warn({ err }, 'Chat push failed'),
  );
}

function parseBody(input: unknown) {
  try {
    return sanitizeChatBody(input);
  } catch (err) {
    if (err instanceof RichTextError) {
      throw fieldError(422, 'VALIDATION_FAILED', 'body', err.message);
    }
    throw err;
  }
}

// ---------- Reads ----------

export async function list(ctx: OrgContext) {
  await repo.ensureChats(ctx.organization.id, viewerOf(ctx));
  const { loaded, counts } = await readable(ctx);
  return (
    loaded
      // Every public project is readable; only list the ones the person has something to do with.
      .filter(
        ({ row, access }) =>
          row.kind !== 'project' ||
          access.isMember ||
          row.participants.length > 0 ||
          (isTopRole(ctx.membership.role) && row.lastSeq > 0),
      )
      .map((l) => toConversation(ctx, l, counts.get(l.row.id) ?? 0))
  );
}

/**
 * The badge, muted conversations left out. `changes` grows with every new message the person can
 * read, so a client without a live socket needs only this one request to know when to reload.
 */
export async function unreadSummary(ctx: OrgContext) {
  const { loaded, counts } = await readable(ctx);
  let unread = 0;
  let changes = 0;
  for (const { row, access } of loaded) {
    changes += access.cap ?? row.lastSeq;
    if (!row.participants[0]?.muted) unread += counts.get(row.id) ?? 0;
  }
  return { unread, changes };
}

export async function get(ctx: OrgContext, id: string) {
  const loaded = await load(ctx, id);
  const counts = await repo.unreadCounts(
    ctx.organization.id,
    ctx.membership.id,
    loaded.access.isMember ? [loaded.row.id] : [],
  );
  return toConversation(ctx, loaded, counts.get(loaded.row.id) ?? 0);
}

export async function openTeam(ctx: OrgContext, teamId: string) {
  await repo.ensureChats(ctx.organization.id, viewerOf(ctx));
  const chat = await repo.findTeamChat(ctx.organization.id, teamId);
  if (!chat) throw notFound();
  return get(ctx, chat.id);
}

export async function openProject(ctx: OrgContext, projectId: string) {
  const chat = await repo.ensureProjectChat(ctx.organization.id, viewerOf(ctx), projectId);
  if (!chat) throw notFound();
  return get(ctx, chat.id);
}

async function page(
  ctx: OrgContext,
  { row, access }: Loaded,
  parentId: string | null,
  before: number | undefined,
): Promise<ChatMessagePageDto> {
  const rows = await repo.listMessages(
    ctx.organization.id,
    row.id,
    parentId,
    access.cap,
    before,
    CHAT_LIMITS.pageSize + 1,
  );
  const items = rows.slice(0, CHAT_LIMITS.pageSize).reverse();
  const present = await repo.presentMemberIds(ctx.organization.id, row);
  const writable = access.status === 'active' && can(ctx.membership.role, 'chat.post');
  return {
    items: items.map((m) => toMessage(ctx, m, present, writable)),
    nextBefore: rows.length > CHAT_LIMITS.pageSize ? items[0]!.seq : null,
  };
}

export async function messages(ctx: OrgContext, id: string, before: number | undefined) {
  return page(ctx, await load(ctx, id), null, before);
}

export async function replies(
  ctx: OrgContext,
  id: string,
  messageId: string,
  before: number | undefined,
) {
  const loaded = await load(ctx, id);
  const parent = await repo.findMessage(ctx.organization.id, loaded.row.id, messageId);
  const { cap } = loaded.access;
  if (!parent || parent.parentId || (cap !== null && parent.seq > cap)) throw messageNotFound();
  return page(ctx, loaded, parent.id, before);
}

// ---------- Messages ----------

export async function startDirect(ctx: OrgContext, memberId: string) {
  const { organization, membership } = ctx;
  if (!can(membership.role, 'chat.post')) throw readOnly();
  if (memberId === membership.id || !(await findMember(organization.id, memberId))) {
    throw fieldError(422, 'VALIDATION_FAILED', 'memberId', 'Choose someone else in this workspace');
  }
  const chat = await repo.ensureDirect(organization.id, membership.id, memberId);
  return get(ctx, chat.id);
}

async function loadForWrite(ctx: OrgContext, id: string) {
  const loaded = await load(ctx, id);
  if (!can(ctx.membership.role, 'chat.post')) throw readOnly();
  if (loaded.access.status !== 'active') {
    throw new AppError(409, 'CHAT_CLOSED', 'You can no longer write in this conversation');
  }
  return loaded;
}

export async function post(ctx: OrgContext, id: string, input: unknown, parentId?: string) {
  const { row } = await loadForWrite(ctx, id);
  if (parentId) {
    const parent = await repo.findMessage(ctx.organization.id, row.id, parentId);
    // One level only.
    if (!parent || parent.parentId || parent.deletedAt) throw messageNotFound();
  }
  const { doc, text } = parseBody(input);
  const message = await repo.createMessage({
    organizationId: ctx.organization.id,
    conversationId: row.id,
    authorId: ctx.membership.id,
    parentId: parentId ?? null,
    body: doc as unknown as Prisma.InputJsonValue,
    bodyText: text,
  });
  push(ctx.organization.id, row.id);
  return toMessage(ctx, message, null, true);
}

/** Editing and deleting: the author only, and only for a while. Nobody moderates, not even owners. */
async function loadOwnMessage(ctx: OrgContext, id: string, messageId: string) {
  const { row } = await loadForWrite(ctx, id);
  const message = await repo.findMessage(ctx.organization.id, row.id, messageId);
  if (!message || message.deletedAt) throw messageNotFound();
  if (message.authorId !== ctx.membership.id) {
    throw forbidden('You can only change your own messages');
  }
  if (Date.now() - message.createdAt.getTime() > EDIT_MS) {
    throw new AppError(
      403,
      'EDIT_WINDOW_CLOSED',
      `A message can be edited or deleted for ${CHAT_LIMITS.editMinutes} minutes`,
    );
  }
  return { row, message };
}

export async function edit(ctx: OrgContext, id: string, messageId: string, input: unknown) {
  const { row, message } = await loadOwnMessage(ctx, id, messageId);
  const { doc, text } = parseBody(input);
  const changed = await repo.updateMessage(message.id, {
    body: doc as unknown as Prisma.InputJsonValue,
    bodyText: text,
    editedAt: new Date(),
  });
  if (changed.count !== 1) throw messageNotFound();
  push(ctx.organization.id, row.id);
  const next = await repo.findMessage(ctx.organization.id, row.id, message.id);
  return toMessage(ctx, next!, null, true);
}

/**
 * Shows as "This message was deleted". The text stays stored, because chat is never destroyed,
 * but the API does not return it to anyone.
 */
export async function remove(ctx: OrgContext, id: string, messageId: string) {
  const { row, message } = await loadOwnMessage(ctx, id, messageId);
  await repo.updateMessage(message.id, { deletedAt: new Date() });
  push(ctx.organization.id, row.id);
}

export async function markRead(ctx: OrgContext, id: string, seq: number) {
  const { row, access } = await load(ctx, id);
  await repo.markRead(
    ctx.organization.id,
    row.id,
    ctx.membership.id,
    Math.min(seq, access.cap ?? row.lastSeq),
  );
}

export async function mute(ctx: OrgContext, id: string, muted: boolean) {
  const { row } = await load(ctx, id);
  await repo.setMuted(ctx.organization.id, row.id, ctx.membership.id, muted);
  push(ctx.organization.id, row.id, ctx.user.id);
}

// ---------- Channels ----------

export async function publicChannels(ctx: OrgContext): Promise<ChatChannelDto[]> {
  const rows = await repo.listPublicChannels(ctx.organization.id, ctx.membership.id);
  return rows.map((r) => ({
    id: r.id,
    name: r.name ?? 'Channel',
    memberCount: r.participants.length,
    joined: r.participants.some((p) => p.memberId === ctx.membership.id),
  }));
}

export async function createChannel(ctx: OrgContext, input: CreateChannelInput) {
  try {
    const chat = await repo.createChannel(
      ctx.organization.id,
      ctx.membership.id,
      input.name,
      input.visibility,
    );
    return await get(ctx, chat.id);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(409, 'CHANNEL_EXISTS', 'name', 'A public channel has this name already');
    }
    throw err;
  }
}

/** Viewers may join too: joining lets them read. */
export async function join(ctx: OrgContext, id: string) {
  if (!(await repo.findOpenPublic(ctx.organization.id, id))) throw notFound();
  await repo.joinChannel(ctx.organization.id, id, ctx.membership.id);
  push(ctx.organization.id, id);
  return get(ctx, id);
}

export async function leave(ctx: OrgContext, id: string) {
  const { row } = await load(ctx, id);
  if (!isChannel(row)) throw forbidden('Only channels can be left');
  if (!(await repo.leaveChannel(row.id, ctx.membership.id, row.lastSeq))) throw notFound();
  push(ctx.organization.id, row.id);
  push(ctx.organization.id, row.id, ctx.user.id);
}

async function loadManaged(ctx: OrgContext, id: string) {
  const loaded = await load(ctx, id);
  if (!canManage(ctx, loaded)) {
    throw forbidden('Only the person who created the channel, an owner or an admin can do this');
  }
  return loaded;
}

export async function members(ctx: OrgContext, id: string): Promise<ChatChannelMemberDto[]> {
  const { row, access } = await load(ctx, id);
  if (!isChannel(row) || access.cap !== null) throw notFound();
  const rows = await repo.channelMembers(ctx.organization.id, row.id);
  return rows.map((r) => ({ memberId: r.memberId, name: r.member.user.name }));
}

export async function addChannelMember(ctx: OrgContext, id: string, memberId: string) {
  const { row } = await loadManaged(ctx, id);
  if (!(await findMember(ctx.organization.id, memberId))) {
    throw fieldError(422, 'VALIDATION_FAILED', 'memberId', 'Choose someone from this workspace');
  }
  await repo.joinChannel(ctx.organization.id, row.id, memberId);
  push(ctx.organization.id, row.id);
}

export async function removeChannelMember(ctx: OrgContext, id: string, memberId: string) {
  const { row } = await loadManaged(ctx, id);
  const target = await findMember(ctx.organization.id, memberId);
  if (!target || !(await repo.leaveChannel(row.id, memberId, row.lastSeq))) {
    throw new AppError(404, 'MEMBER_NOT_FOUND', 'That person is not in this channel');
  }
  push(ctx.organization.id, row.id);
  push(ctx.organization.id, row.id, target.userId);
}

export async function archive(ctx: OrgContext, id: string) {
  const { row } = await loadManaged(ctx, id);
  await repo.archiveChannel(row.id);
  push(ctx.organization.id, row.id);
}
