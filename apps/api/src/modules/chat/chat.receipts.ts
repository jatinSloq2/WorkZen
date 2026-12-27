import type { ChatPresenceDto, ChatReceiptsDto } from '@work/shared';
import type * as repo from './chat.repository';

/** A stream touches the time every minute, so anything older than this is no longer online. */
const ONLINE_MS = 90_000;

export const presenceOf = (user: { online: boolean; lastSeenAt: Date | null }): ChatPresenceDto => ({
  online: user.online && Date.now() - (user.lastSeenAt?.getTime() ?? 0) < ONLINE_MS,
  lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
});

/**
 * How far EVERY other person taking part has received and read, as one viewer sees it. Nobody is
 * named: in a group, a message counts as read once all the others have read it.
 */
export function receiptsFor(
  readers: repo.Reader[],
  rows: { memberId: string; deliveredSeq: number; lastReadSeq: number }[],
  viewerMemberId: string,
): ChatReceiptsDto {
  const others = readers.filter((r) => r.takesPart && r.memberId !== viewerMemberId);
  if (others.length === 0) return { deliveredSeq: 0, readSeq: 0 };
  const by = new Map(rows.map((r) => [r.memberId, r]));
  return {
    deliveredSeq: Math.min(
      ...others.map((r) => {
        const row = by.get(r.memberId);
        return row ? Math.max(row.deliveredSeq, row.lastReadSeq) : 0;
      }),
    ),
    readSeq: Math.min(...others.map((r) => by.get(r.memberId)?.lastReadSeq ?? 0)),
  };
}
