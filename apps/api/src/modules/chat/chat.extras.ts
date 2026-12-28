/** Search, typing, "read by" and the daily unread email setting. */
import type { ChatReadByDto, ChatSearchHitDto } from '@work/shared';
import { publishChatPush } from '../../jobs/queues';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as repo from './chat.repository';
import * as chat from './chat.service';

const HITS = 30;

/** Only conversations this person can read, up to where they left, never deleted messages. */
export async function search(ctx: OrgContext, q: string): Promise<ChatSearchHitDto[]> {
  const organizationId = ctx.organization.id;
  const [titles, loaded] = await Promise.all([chat.list(ctx), chat.readable(ctx)]);
  const title = new Map(titles.map((c) => [c.id, c.title]));
  const mine = loaded.loaded.filter(({ row }) => title.has(row.id));
  const open = mine.filter((l) => l.access.cap === null).map((l) => l.row.id);
  const capped = mine.filter((l) => l.access.cap !== null);
  if (open.length === 0 && capped.length === 0) return [];

  const rows = await prisma.chatMessage.findMany({
    where: {
      organizationId,
      deletedAt: null,
      bodyText: { contains: q },
      OR: [
        { conversationId: { in: open } },
        ...capped.map((l) => ({ conversationId: l.row.id, seq: { lte: l.access.cap! } })),
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: HITS,
    select: {
      id: true,
      conversationId: true,
      bodyText: true,
      createdAt: true,
      author: { select: { user: { select: { name: true } } } },
    },
  });
  return rows.map((r) => {
    const at = Math.max(0, r.bodyText.toLowerCase().indexOf(q.toLowerCase()) - 40);
    return {
      conversationId: r.conversationId,
      title: title.get(r.conversationId)!,
      messageId: r.id,
      authorName: r.author?.user.name ?? null,
      text: `${at > 0 ? '…' : ''}${r.bodyText.slice(at, at + 140)}`,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/** One push per person and conversation every few seconds, however often the browser asks. */
const typed = new Map<string, number>();

export async function typing(ctx: OrgContext, id: string) {
  const { row } = await chat.loadForWrite(ctx, id);
  const key = `${ctx.membership.id}:${row.id}`;
  const now = Date.now();
  if (now - (typed.get(key) ?? 0) < 2_500) return;
  if (typed.size > 5_000) typed.clear();
  typed.set(key, now);
  await publishChatPush({
    organizationId: ctx.organization.id,
    conversationId: row.id,
    typing: { memberId: ctx.membership.id, name: ctx.user.name },
  }).catch((err) => logger.debug({ err }, 'Could not push typing'));
}

/** Who has read or received one of your own messages. Only its author may ask. */
export async function readBy(
  ctx: OrgContext,
  id: string,
  messageId: string,
): Promise<ChatReadByDto> {
  const organizationId = ctx.organization.id;
  const { row, access } = await chat.load(ctx, id);
  const message = await repo.findMessage(organizationId, row.id, messageId);
  if (!message || message.deletedAt || message.authorId !== ctx.membership.id || access.cap !== null) {
    throw chat.messageNotFound();
  }
  const [readers, positions] = await Promise.all([
    repo.audience(organizationId, row.id),
    repo.receiptRows(organizationId, row.id),
  ]);
  const others = readers.filter((r) => r.takesPart && r.memberId !== ctx.membership.id);
  const names = new Map(
    (
      await prisma.organizationMember.findMany({
        where: { organizationId, id: { in: others.map((r) => r.memberId) } },
        select: { id: true, user: { select: { name: true } } },
      })
    ).map((m) => [m.id, m.user.name]),
  );
  const at = new Map(positions.map((p) => [p.memberId, p]));
  const result: ChatReadByDto = { read: [], delivered: [], waiting: [] };
  for (const other of others) {
    const p = at.get(other.memberId);
    const group =
      p && p.lastReadSeq >= message.seq
        ? result.read
        : p && p.deliveredSeq >= message.seq
          ? result.delivered
          : result.waiting;
    group.push(names.get(other.memberId) ?? 'Former member');
  }
  return result;
}

export async function getDigest(ctx: OrgContext) {
  const row = await prisma.chatDigest.findUnique({
    where: {
      organizationId_memberId: {
        organizationId: ctx.organization.id,
        memberId: ctx.membership.id,
      },
    },
  });
  return { enabled: Boolean(row) };
}

export async function setDigest(ctx: OrgContext, enabled: boolean) {
  const key = { organizationId: ctx.organization.id, memberId: ctx.membership.id };
  if (enabled) await prisma.chatDigest.createMany({ data: [key], skipDuplicates: true });
  else await prisma.chatDigest.deleteMany({ where: key });
  return { enabled };
}
