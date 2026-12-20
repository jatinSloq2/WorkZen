import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/**
 * Which of these issues are blocked, in ONE query. The same rule as `hasOpenBlocker` in
 * workflows.hooks (an issue is blocked while it has an unresolved row in `blockers`), asked for a
 * whole page at once so a list or a board never costs a query per issue. It lives in its own file so
 * the hook stays the single place a test can swap, and so this read adds no import cycle.
 *
 * It answers only for the ids it is given. The caller has already limited those to issues the
 * viewer may open (the list and the detail do), so the flag never says anything about an issue the
 * person cannot see. Nothing is stored: a resolved blocker makes the issue unblocked at once.
 */
export async function openBlockerIssueIds(
  organizationId: string,
  issueIds: string[],
  db: Db = prisma,
): Promise<Set<string>> {
  if (issueIds.length === 0) return new Set();
  const rows = await db.blocker.findMany({
    where: { organizationId, issueId: { in: issueIds }, resolvedAt: null },
    select: { issueId: true },
    distinct: ['issueId'],
  });
  return new Set(rows.map((r) => r.issueId));
}
