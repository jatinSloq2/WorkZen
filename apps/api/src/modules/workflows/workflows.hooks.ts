import type { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

/**
 * HOOK: is this issue held up by an open blocker?
 *
 * Phase 9: true while the issue has at least one unresolved row in `blockers`. The "blocked" flag
 * is always derived from these rows, never stored as a status. `assertMoveAllowed` calls this for
 * every FORWARD move, so a blocked issue cannot move forward but may still move backward.
 * Note: a "blocked by" LINK between two issues is not a blocker. Links stay informative.
 */
export async function hasOpenBlocker(
  organizationId: string,
  issueId: string,
  db: Db,
): Promise<boolean> {
  return (await db.blocker.count({ where: { organizationId, issueId, resolvedAt: null } })) > 0;
}
