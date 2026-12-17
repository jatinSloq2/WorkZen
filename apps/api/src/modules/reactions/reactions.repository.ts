import type { Prisma } from '@prisma/client';
import { REACTION_EMOJIS, type ReactionEmoji, type ReactionSummaryDto } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/** Every reaction on these targets (comment ids, or an issue id), with who made it. */
export const forTargets = (organizationId: string, targetIds: string[], db: Db = prisma) =>
  targetIds.length === 0
    ? Promise.resolve([])
    : db.reaction.findMany({
        where: { organizationId, targetId: { in: targetIds } },
        select: {
          targetId: true,
          emoji: true,
          memberId: true,
          createdAt: true,
          member: { select: { user: { select: { name: true } } } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

export type ReactionRow = Awaited<ReturnType<typeof forTargets>>[number];

/** Groups rows into one summary per emoji per target, in the order of the picker. */
export function summarize(
  rows: ReactionRow[],
  me: string,
): Map<string, ReactionSummaryDto[]> {
  const byTarget = new Map<string, Map<ReactionEmoji, ReactionSummaryDto>>();
  for (const r of rows) {
    if (!(REACTION_EMOJIS as readonly string[]).includes(r.emoji)) continue;
    const emoji = r.emoji as ReactionEmoji;
    const perTarget = byTarget.get(r.targetId) ?? new Map<ReactionEmoji, ReactionSummaryDto>();
    const entry = perTarget.get(emoji) ?? { emoji, count: 0, mine: false, people: [] };
    entry.count += 1;
    if (r.memberId === me) entry.mine = true;
    if (entry.people.length < 5) entry.people.push(r.member.user.name);
    perTarget.set(emoji, entry);
    byTarget.set(r.targetId, perTarget);
  }
  const out = new Map<string, ReactionSummaryDto[]>();
  for (const [target, perTarget] of byTarget) {
    out.set(
      target,
      REACTION_EMOJIS.flatMap((e) => (perTarget.has(e) ? [perTarget.get(e)!] : [])),
    );
  }
  return out;
}

/** Idempotent: reacting twice with the same emoji leaves one reaction. */
export const add = (
  data: {
    organizationId: string;
    issueId: string;
    commentId: string | null;
    memberId: string;
    emoji: string;
  },
) =>
  prisma.reaction.createMany({
    data: [{ ...data, targetId: data.commentId ?? data.issueId }],
    skipDuplicates: true,
  });

export const remove = (organizationId: string, targetId: string, memberId: string, emoji: string) =>
  prisma.reaction.deleteMany({ where: { organizationId, targetId, memberId, emoji } });
