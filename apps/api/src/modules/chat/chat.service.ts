import type { Prisma } from '@prisma/client';
import {
  CHAT_LIMITS,
  RichTextError,
  can,
  sanitizeChatBody,
  sanitizeRichText,
  type ChatFileQuery,
  type ChatReactionInput,
  type ReactionEmoji,
  type ReactionSummaryDto,
  type ChatChannelDto,
  type ChatChannelMemberDto,
  type ChatConversationDto,
  type ChatLastMessageDto,
  type ChatMessageDto,
  type ChatMessageInput,
  type ChatMessagePageDto,
  type CreateChannelInput,
  type RichDoc,
} from '@work/shared';
import { randomUUID } from 'node:crypto';
import { publishChatPush } from '../../jobs/queues';
import { prisma } from '../../lib/prisma';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { getStorage } from '../../lib/storage';
import type { OrgContext } from '../../middleware/organization';
import { findMember } from '../members/members.repository';
import { accessOf, type Access } from './chat.access';
import { withCards } from './chat.cards';
import { checkFile, isImage } from './chat.files';
import { notifyMessage } from './chat.notify';
import { presenceOf, receiptsFor } from './chat.receipts';
import * as repo from './chat.repository';
import { isTopRole } from './chat.repository';

// Nothing here writes to the activity log or the logger with message content.

const FORMER = 'Former member';
const EDIT_MS = CHAT_LIMITS.editMinutes * 60_000;

const notFound = () => new AppError(404, 'CHAT_NOT_FOUND', 'Conversation not found');
export const messageNotFound = () => new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
const forbidden = (message: string) => new AppError(403, 'FORBIDDEN', message);
const readOnly = () => forbidden('You can read chats but not write in them');
const idTaken = () => new AppError(409, 'MESSAGE_ID_TAKEN', 'Send the message again');

const viewerOf = (ctx: OrgContext) => ({ id: ctx.membership.id, role: ctx.membership.role });

type Loaded = { row: repo.ConversationRow; access: Access };

export async function load(ctx: OrgContext, id: string): Promise<Loaded> {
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

const preview = (text: string) => text.slice(0, CHAT_LIMITS.previewChars);

const toLastMessage = (ctx: OrgContext, m: repo.EndRow): ChatLastMessageDto => ({
  authorName: m.author?.user.name ?? null,
  mine: m.authorId === ctx.membership.id,
  text: m.deletedAt ? null : preview(m.bodyText),
  createdAt: m.createdAt.toISOString(),
});

/** The newest message of each conversation that this person may read, by conversation id. */
async function lastMessages(ctx: OrgContext, loaded: Loaded[]) {
  const ends = loaded
    .map(({ row, access }) => ({ conversationId: row.id, seq: access.cap ?? row.lastSeq }))
    .filter((end) => end.seq > 0);
  const rows = await repo.messagesAt(ctx.organization.id, ends);
  return new Map(rows.map((m) => [m.conversationId, toLastMessage(ctx, m)]));
}

function toConversation(
  ctx: OrgContext,
  loaded: Loaded,
  unread: number,
  lastMessage: ChatLastMessageDto | null,
): ChatConversationDto {
  const { row, access } = loaded;
  return {
    id: row.id,
    kind: row.kind,
    title: titleOf(ctx, row),
    status: access.status,
    lastSeq: access.cap ?? row.lastSeq,
    lastMessageAt: lastMessage?.createdAt ?? null,
    lastMessage,
    unread,
    muted: row.participants[0]?.muted ?? false,
    canPost: access.status === 'active' && can(ctx.membership.role, 'chat.post'),
    canManage: canManage(ctx, loaded),
    canJoin: row.kind === 'public' && !access.isMember && row.closedAt === null,
    canLeave: isChannel(row) && access.isMember,
  };
}

/** Everything the person can read, with the unread count of what they take part in. */
export async function readable(ctx: OrgContext) {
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

function toQuote(viewerId: string, q: repo.MessageRow['parent']) {
  if (!q) return null;
  const deleted = q.deletedAt !== null;
  return {
    id: q.id,
    seq: q.seq,
    authorName: q.author?.user.name ?? null,
    mine: q.authorId === viewerId,
    // The text of a deleted message is never sent, in a quote or anywhere else.
    text: deleted ? null : preview(q.bodyText),
    deleted,
  };
}

function toReactions(viewerId: string, rows: repo.MessageRow['reactions']): ReactionSummaryDto[] {
  const byEmoji = new Map<string, ReactionSummaryDto>();
  for (const r of rows) {
    const found = byEmoji.get(r.emoji) ?? {
      emoji: r.emoji as ReactionEmoji,
      count: 0,
      mine: false,
      people: [],
    };
    found.count += 1;
    found.mine = found.mine || r.memberId === viewerId;
    if (found.people.length < 10) found.people.push(r.member.user.name);
    byEmoji.set(r.emoji, found);
  }
  return [...byEmoji.values()];
}

export function toMessage(
  viewerId: string,
  row: repo.MessageRow,
  present: Set<string> | null,
  writable: boolean,
): ChatMessageDto {
  const mine = row.authorId === viewerId;
  const until = row.createdAt.getTime() + EDIT_MS;
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    seq: row.seq,
    authorId: row.authorId,
    authorName: row.author?.user.name ?? null,
    authorLeft: Boolean(present && row.authorId && !present.has(row.authorId)),
    mine,
    body: deleted ? null : (row.body as unknown as RichDoc),
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deleted,
    editableUntil:
      writable && mine && !deleted && until > Date.now() ? new Date(until).toISOString() : null,
    replyTo: deleted ? null : toQuote(viewerId, row.parent),
    // A deleted message shows nothing it carried.
    reactions: deleted ? [] : toReactions(viewerId, row.reactions),
    file:
      !deleted && row.storageKey && row.fileName && row.fileType
        ? {
            name: row.fileName,
            type: row.fileType,
            size: row.fileSize ?? 0,
            isImage: isImage(row.fileType),
          }
        : null,
  };
}

/** Best effort and not awaited: a missed push is covered by the web app's polling. */
function push(
  organizationId: string,
  conversationId: string,
  only: {
    onlyUserId?: string;
    seq?: number;
    messageId?: string;
    created?: boolean;
    receipts?: boolean;
  } = {},
) {
  void publishChatPush({ organizationId, conversationId, ...only }).catch((err) =>
    logger.warn({ err }, 'Chat push failed'),
  );
}

function parseBody(input: unknown, mentionable?: ReadonlySet<string>) {
  try {
    return sanitizeChatBody(input, mentionable);
  } catch (err) {
    if (err instanceof RichTextError) {
      throw fieldError(422, 'VALIDATION_FAILED', 'body', err.message);
    }
    throw err;
  }
}

/** Of the people named, those who can read this conversation. */
async function mentioned(ctx: OrgContext, conversationId: string, input: unknown) {
  let named: string[] = [];
  try {
    named = sanitizeRichText(input).mentionIds;
  } catch {
    // parseBody reports what is wrong with the text.
  }
  if (named.length === 0) return new Set<string>();
  const readers = await repo.audience(ctx.organization.id, conversationId);
  const can = new Set(readers.map((r) => r.memberId));
  return new Set(named.filter((id) => can.has(id)));
}

/** One message as the person asking sees it, with the issue cards they may see. */
async function shown(ctx: OrgContext, row: repo.MessageRow) {
  const [message] = await withCards(
    ctx.organization.id,
    viewerOf(ctx),
    [toMessage(ctx.membership.id, row, null, true)],
    new Map([[row.id, row.bodyText]]),
  );
  return message!;
}

/** Loading the app or a chat means the messages have reached this person. */
async function noteDelivered(ctx: OrgContext, loaded: Loaded[]) {
  const behind = loaded.filter(
    ({ row, access }) =>
      access.isMember &&
      access.cap === null &&
      row.lastSeq > (row.participants[0]?.deliveredSeq ?? 0),
  );
  // Together: one after another cost a round trip each on a database far away.
  await Promise.all(
    behind.map(async ({ row }) => {
      const moved = await repo.markDelivered(
        ctx.organization.id,
        row.id,
        ctx.membership.id,
        row.lastSeq,
      );
      if (moved) push(ctx.organization.id, row.id, { receipts: true });
    }),
  );
}

// ---------- Reads ----------

export async function list(ctx: OrgContext) {
  await repo.ensureChats(ctx.organization.id, viewerOf(ctx));
  const { loaded, counts } = await readable(ctx);
  // Every public project is readable; only list the ones the person has something to do with.
  const listed = loaded.filter(
    ({ row, access }) =>
      row.kind !== 'project' ||
      access.isMember ||
      row.participants.length > 0 ||
      (isTopRole(ctx.membership.role) && row.lastSeq > 0),
  );
  await noteDelivered(ctx, listed);
  const last = await lastMessages(ctx, listed);
  return (
    listed
      .map((l) => toConversation(ctx, l, counts.get(l.row.id) ?? 0, last.get(l.row.id) ?? null))
      // By what this person can see, so the order says nothing about what happened after they left.
      .sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))
  );
}

/**
 * The badge, muted conversations left out. `changes` grows with every new message the person can
 * read, so a client without a live socket needs only this one request to know when to reload.
 */
export async function unreadSummary(ctx: OrgContext) {
  const { loaded, counts } = await readable(ctx);
  await noteDelivered(ctx, loaded);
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
  const last = await lastMessages(ctx, [loaded]);
  return toConversation(ctx, loaded, counts.get(loaded.row.id) ?? 0, last.get(id) ?? null);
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

export async function messages(
  ctx: OrgContext,
  id: string,
  before: number | undefined,
): Promise<ChatMessagePageDto> {
  const { row, access } = await load(ctx, id);
  const rows = await repo.listMessages(
    ctx.organization.id,
    row.id,
    access.cap,
    before,
    CHAT_LIMITS.pageSize + 1,
  );
  const items = rows.slice(0, CHAT_LIMITS.pageSize).reverse();
  const present = await repo.presentMemberIds(ctx.organization.id, row);
  const writable = access.status === 'active' && can(ctx.membership.role, 'chat.post');

  // Status and presence belong to the newest page, and not to someone who has left.
  let live: Pick<ChatMessagePageDto, 'receipts' | 'presence'> = {};
  if (before === undefined && access.cap === null) {
    await noteDelivered(ctx, [{ row, access }]);
    const [readers, positions] = await Promise.all([
      repo.audience(ctx.organization.id, row.id),
      repo.receiptRows(ctx.organization.id, row.id),
    ]);
    live = { receipts: receiptsFor(readers, positions, ctx.membership.id) };
    const otherId = row.memberAId === ctx.membership.id ? row.memberBId : row.memberAId;
    if (row.kind === 'direct' && otherId) {
      const other = await repo.userPresence(ctx.organization.id, otherId);
      if (other) live.presence = presenceOf(other.user);
    }
  }
  let shownItems = items.map((m) => toMessage(ctx.membership.id, m, present, writable));
  if (access.cap === null) {
    shownItems = await withCards(
      ctx.organization.id,
      viewerOf(ctx),
      shownItems,
      new Map(items.map((m) => [m.id, m.bodyText])),
    );
  } else {
    // Reactions and cards show how things are now, which someone who left does not see.
    shownItems = shownItems.map((m) => ({ ...m, reactions: [] }));
  }
  return {
    ...live,
    items: shownItems,
    nextBefore: rows.length > CHAT_LIMITS.pageSize ? items[0]!.seq : null,
  };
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

export async function loadForWrite(ctx: OrgContext, id: string) {
  const loaded = await load(ctx, id);
  if (!can(ctx.membership.role, 'chat.post')) throw readOnly();
  if (loaded.access.status !== 'active') {
    throw new AppError(409, 'CHAT_CLOSED', 'You can no longer write in this conversation');
  }
  return loaded;
}

export async function post(ctx: OrgContext, id: string, input: ChatMessageInput) {
  const { row } = await loadForWrite(ctx, id);
  const { clientId, replyToId } = input;

  // A second try of a message that did arrive: give that one back.
  const sent = async () => {
    const found = clientId && (await repo.findMessage(ctx.organization.id, row.id, clientId));
    if (!found) return null;
    if (found.authorId !== ctx.membership.id) throw idTaken();
    return shown(ctx, found);
  };
  const before = await sent();
  if (before) return before;

  if (replyToId) {
    // Looked up in this conversation only, so a quote cannot reach into another one.
    const quoted = await repo.findMessage(ctx.organization.id, row.id, replyToId);
    if (!quoted || quoted.deletedAt) throw messageNotFound();
  }
  const mentions = await mentioned(ctx, row.id, input.body);
  const { doc, text } = parseBody(input.body, mentions);
  let quotedAuthorId: string | null = null;
  if (replyToId) {
    quotedAuthorId =
      (await repo.findMessage(ctx.organization.id, row.id, replyToId))?.authorId ?? null;
  }
  try {
    const message = await repo.createMessage({
      id: clientId,
      organizationId: ctx.organization.id,
      conversationId: row.id,
      authorId: ctx.membership.id,
      parentId: replyToId ?? null,
      body: doc as unknown as Prisma.InputJsonValue,
      bodyText: text,
    });
    push(ctx.organization.id, row.id, { messageId: message.id, created: true });
    await notifyMessage({
      organizationId: ctx.organization.id,
      conversation: row,
      messageId: message.id,
      authorId: ctx.membership.id,
      quotedAuthorId,
      mentionIds: [...mentions],
    });
    return shown(ctx, message);
  } catch (err) {
    if (!clientId || !isUniqueViolation(err)) throw err;
    // Two tries at the same moment, or an id that belongs to a message somewhere else.
    const winner = await sent();
    if (winner) return winner;
    throw idTaken();
  }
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
  if (message.storageKey) throw forbidden('A file cannot be edited');
  const { doc, text } = parseBody(input, await mentioned(ctx, row.id, input));
  const changed = await repo.updateMessage(message.id, {
    body: doc as unknown as Prisma.InputJsonValue,
    bodyText: text,
    editedAt: new Date(),
  });
  if (changed.count !== 1) throw messageNotFound();
  push(ctx.organization.id, row.id, { seq: message.seq, messageId: message.id });
  const next = await repo.findMessage(ctx.organization.id, row.id, message.id);
  return shown(ctx, next!);
}

/** A file is a message of its own, checked like an issue attachment. */
export async function postFile(
  ctx: OrgContext,
  id: string,
  query: ChatFileQuery,
  upload: { contentType: string | undefined; body: unknown },
) {
  const { row } = await loadForWrite(ctx, id);
  const { type, filename, body } = checkFile({ filename: query.filename, ...upload });
  let quotedAuthorId: string | null = null;
  if (query.replyToId) {
    const quoted = await repo.findMessage(ctx.organization.id, row.id, query.replyToId);
    if (!quoted || quoted.deletedAt) throw messageNotFound();
    quotedAuthorId = quoted.authorId;
  }

  // The key holds no user input. It is outside `issues/`, so the attachment sweep leaves it alone.
  const storageKey = `orgs/${ctx.organization.id}/chat/${row.id}/${randomUUID()}`;
  const storage = getStorage();
  await storage.put(storageKey, body, type);
  let message: repo.MessageRow;
  try {
    message = await repo.createMessage({
      organizationId: ctx.organization.id,
      conversationId: row.id,
      authorId: ctx.membership.id,
      parentId: query.replyToId ?? null,
      body: { type: 'doc', content: [] },
      bodyText: filename,
      fileName: filename,
      fileType: type,
      fileSize: body.length,
      storageKey,
    });
  } catch (err) {
    await storage.remove(storageKey).catch(() => undefined);
    throw err;
  }
  push(ctx.organization.id, row.id, { messageId: message.id, created: true });
  await notifyMessage({
    organizationId: ctx.organization.id,
    conversation: row,
    messageId: message.id,
    authorId: ctx.membership.id,
    quotedAuthorId,
    mentionIds: [],
  });
  return shown(ctx, message);
}

/** A short-lived link, made only for someone who can read the message now. */
export async function fileLink(ctx: OrgContext, id: string, messageId: string) {
  const { row, access } = await load(ctx, id);
  const message = await repo.findMessage(ctx.organization.id, row.id, messageId);
  if (
    !message?.storageKey ||
    message.deletedAt ||
    (access.cap !== null && message.seq > access.cap)
  ) {
    throw messageNotFound();
  }
  return getStorage().signedGetUrl(message.storageKey, {
    filename: message.fileName ?? 'file',
    contentType: message.fileType ?? 'application/octet-stream',
    inline: isImage(message.fileType ?? ''),
    expiresInSeconds: 300,
  });
}

export async function react(
  ctx: OrgContext,
  id: string,
  messageId: string,
  input: ChatReactionInput,
) {
  const { row } = await loadForWrite(ctx, id);
  const message = await repo.findMessage(ctx.organization.id, row.id, messageId);
  if (!message || message.deletedAt) throw messageNotFound();
  await repo.setReaction(
    {
      organizationId: ctx.organization.id,
      conversationId: row.id,
      messageId: message.id,
      memberId: ctx.membership.id,
    },
    input.emoji,
    input.on,
  );
  push(ctx.organization.id, row.id, { seq: message.seq, messageId: message.id });
  const next = await repo.findMessage(ctx.organization.id, row.id, message.id);
  return shown(ctx, next!);
}

/**
 * Shows as "This message was deleted". The text stays stored, because chat is never destroyed,
 * but the API does not return it to anyone.
 */
export async function remove(ctx: OrgContext, id: string, messageId: string) {
  const { row, message } = await loadOwnMessage(ctx, id, messageId);
  await repo.updateMessage(message.id, { deletedAt: new Date() });
  push(ctx.organization.id, row.id, { seq: message.seq, messageId: message.id });
}

export async function markRead(ctx: OrgContext, id: string, seq: number) {
  const { row, access } = await load(ctx, id);
  const upTo = Math.min(seq, access.cap ?? row.lastSeq);
  const moved = await repo.markRead(ctx.organization.id, row.id, ctx.membership.id, upTo);
  if (moved && access.cap === null) {
    await repo.markDelivered(ctx.organization.id, row.id, ctx.membership.id, upTo);
    push(ctx.organization.id, row.id, { receipts: true });
  }
  // Opening a chat reads its notifications too.
  const cleared = await prisma.notification.updateMany({
    where: {
      organizationId: ctx.organization.id,
      memberId: ctx.membership.id,
      kind: 'chat',
      readAt: null,
      dedupeKey: { startsWith: `chat:${row.id}:` },
    },
    data: { readAt: new Date() },
  });
  return { cleared: cleared.count };
}

export async function mute(ctx: OrgContext, id: string, muted: boolean) {
  const { row } = await load(ctx, id);
  await repo.setMuted(ctx.organization.id, row.id, ctx.membership.id, muted);
  push(ctx.organization.id, row.id, { onlyUserId: ctx.user.id });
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
  push(ctx.organization.id, row.id, { onlyUserId: ctx.user.id });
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
  // Someone who left does not see who is there now.
  if (access.cap !== null) throw notFound();
  return repo.conversationMembers(ctx.organization.id, row);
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
  push(ctx.organization.id, row.id, { onlyUserId: target.userId });
}

export async function archive(ctx: OrgContext, id: string) {
  const { row } = await loadManaged(ctx, id);
  await repo.archiveChannel(row.id);
  push(ctx.organization.id, row.id);
}
