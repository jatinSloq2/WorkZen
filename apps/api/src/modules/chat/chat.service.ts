import type { Prisma } from '@prisma/client';
import {
  CHAT_LIMITS,
  RichTextError,
  can,
  sanitizeChatBody,
  type ChatConversationDto,
  type ChatMessageDto,
  type ChatMessagePageDto,
  type RichDoc,
} from '@work/shared';
import { publishChatPush } from '../../jobs/queues';
import { AppError, fieldError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { OrgContext } from '../../middleware/organization';
import { findMember } from '../members/members.repository';
import * as repo from './chat.repository';

// Nothing here writes to the activity log or the logger with message content.

const FORMER = 'Former member';
const EDIT_MS = CHAT_LIMITS.editMinutes * 60_000;

const notFound = () => new AppError(404, 'CHAT_NOT_FOUND', 'Conversation not found');
const messageNotFound = () => new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
const readOnly = () => new AppError(403, 'FORBIDDEN', 'You can read chats but not write in them');

async function load(ctx: OrgContext, id: string) {
  const row = await repo.findAccessible(ctx.organization.id, ctx.membership.id, id);
  if (!row) throw notFound();
  return row;
}

/** A direct chat whose other person left is closed for writing. */
const isOpen = (row: repo.ConversationRow) =>
  row.kind === 'team' || (row.memberAId !== null && row.memberBId !== null);

function toConversation(
  ctx: OrgContext,
  row: repo.ConversationRow,
  state: repo.ViewerState | undefined,
): ChatConversationDto {
  const other = row.memberAId === ctx.membership.id ? row.memberB : row.memberA;
  return {
    id: row.id,
    kind: row.kind,
    title: row.kind === 'team' ? (row.team?.name ?? 'Team') : (other?.user.name ?? FORMER),
    teamId: row.teamId,
    lastSeq: row.lastSeq,
    lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
    unread: state?.unread ?? 0,
    muted: state?.muted ?? false,
    canPost: can(ctx.membership.role, 'chat.post') && isOpen(row),
  };
}

function toMessage(ctx: OrgContext, row: repo.MessageRow): ChatMessageDto {
  const mine = row.authorId === ctx.membership.id;
  const until = row.createdAt.getTime() + EDIT_MS;
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    seq: row.seq,
    authorName: row.author?.user.name ?? null,
    mine,
    body: deleted ? null : (row.body as unknown as RichDoc),
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deleted,
    editableUntil:
      mine && !deleted && until > Date.now() && can(ctx.membership.role, 'chat.post')
        ? new Date(until).toISOString()
        : null,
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
  const { organization, membership } = ctx;
  await repo.ensureTeamChats(organization.id, membership.id);
  const [rows, state] = await Promise.all([
    repo.listAccessible(organization.id, membership.id),
    repo.viewerState(organization.id, membership.id),
  ]);
  return rows.map((r) => toConversation(ctx, r, state.get(r.id)));
}

/** The badge. Muted conversations are left out. */
export async function unreadTotal(ctx: OrgContext) {
  const state = await repo.viewerState(ctx.organization.id, ctx.membership.id);
  let total = 0;
  for (const s of state.values()) if (!s.muted) total += s.unread;
  return total;
}

export async function get(ctx: OrgContext, id: string) {
  const row = await load(ctx, id);
  const state = await repo.viewerState(ctx.organization.id, ctx.membership.id, row.id);
  return toConversation(ctx, row, state.get(row.id));
}

export async function openTeam(ctx: OrgContext, teamId: string) {
  await repo.ensureTeamChats(ctx.organization.id, ctx.membership.id);
  const chat = await repo.findTeamChat(ctx.organization.id, teamId);
  if (!chat) throw notFound();
  return get(ctx, chat.id);
}

export async function messages(
  ctx: OrgContext,
  id: string,
  before: number | undefined,
): Promise<ChatMessagePageDto> {
  const conversation = await load(ctx, id);
  const rows = await repo.listMessages(
    ctx.organization.id,
    conversation.id,
    before,
    CHAT_LIMITS.pageSize + 1,
  );
  const page = rows.slice(0, CHAT_LIMITS.pageSize).reverse();
  return {
    items: page.map((r) => toMessage(ctx, r)),
    nextBefore: rows.length > CHAT_LIMITS.pageSize ? page[0]!.seq : null,
  };
}

// ---------- Writes ----------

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
  const conversation = await load(ctx, id);
  if (!can(ctx.membership.role, 'chat.post')) throw readOnly();
  return conversation;
}

export async function post(ctx: OrgContext, id: string, input: unknown) {
  const conversation = await loadForWrite(ctx, id);
  if (!isOpen(conversation)) {
    throw new AppError(409, 'CHAT_CLOSED', 'That person has left the workspace');
  }
  const { doc, text } = parseBody(input);
  const row = await repo.createMessage(
    ctx.organization.id,
    conversation.id,
    ctx.membership.id,
    doc as unknown as Prisma.InputJsonValue,
    text,
  );
  push(ctx.organization.id, conversation.id);
  return toMessage(ctx, row);
}

async function loadOwnMessage(ctx: OrgContext, id: string, messageId: string) {
  const conversation = await loadForWrite(ctx, id);
  const message = await repo.findMessage(ctx.organization.id, conversation.id, messageId);
  if (!message || message.deletedAt) throw messageNotFound();
  if (message.authorId !== ctx.membership.id) {
    throw new AppError(403, 'FORBIDDEN', 'You can only change your own messages');
  }
  return { conversation, message };
}

export async function edit(ctx: OrgContext, id: string, messageId: string, input: unknown) {
  const { conversation, message } = await loadOwnMessage(ctx, id, messageId);
  if (Date.now() - message.createdAt.getTime() > EDIT_MS) {
    throw new AppError(
      403,
      'EDIT_WINDOW_CLOSED',
      `A message can be edited for ${CHAT_LIMITS.editMinutes} minutes`,
    );
  }
  const { doc, text } = parseBody(input);
  const changed = await repo.updateMessage(message.id, {
    body: doc as unknown as Prisma.InputJsonValue,
    bodyText: text,
    editedAt: new Date(),
  });
  if (changed.count !== 1) throw messageNotFound();
  push(ctx.organization.id, conversation.id);
  const row = await repo.findMessage(ctx.organization.id, conversation.id, message.id);
  return toMessage(ctx, row!);
}

/** The text is removed for good; a marker stays in its place. */
export async function remove(ctx: OrgContext, id: string, messageId: string) {
  const { conversation, message } = await loadOwnMessage(ctx, id, messageId);
  await repo.updateMessage(message.id, {
    body: { type: 'doc', content: [] },
    bodyText: '',
    deletedAt: new Date(),
  });
  push(ctx.organization.id, conversation.id);
}

export async function markRead(ctx: OrgContext, id: string, seq: number) {
  const conversation = await load(ctx, id);
  await repo.markRead(
    ctx.organization.id,
    conversation.id,
    ctx.membership.id,
    Math.min(seq, conversation.lastSeq),
  );
  // Only the person's own other tabs and devices: there are no read receipts.
  push(ctx.organization.id, conversation.id, ctx.user.id);
}

export async function mute(ctx: OrgContext, id: string, muted: boolean) {
  const conversation = await load(ctx, id);
  await repo.setMuted(ctx.organization.id, conversation.id, ctx.membership.id, muted);
  push(ctx.organization.id, conversation.id, ctx.user.id);
}
