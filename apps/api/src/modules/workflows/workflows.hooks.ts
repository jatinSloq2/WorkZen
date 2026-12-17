import type { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

/**
 * HOOK: is this issue held up by an open blocker?
 *
 * The blockers table arrives in Phase 9 (accountability). Until then nothing can block an issue,
 * so this answers false. When Phase 9 adds `blockers`, replace the body with a lookup of an
 * unresolved blocker on the issue:
 *
 *   return (await db.blocker.count({ where: { organizationId, issueId, resolvedAt: null } })) > 0;
 *
 * `assertMoveAllowed` already calls it for every move toward Done, so nothing else changes.
 * Note: a "blocked by" LINK between two issues is not a blocker. Links stay informative.
 */
export async function hasOpenBlocker(
  _organizationId: string,
  _issueId: string,
  _db: Db,
): Promise<boolean> {
  return false;
}
