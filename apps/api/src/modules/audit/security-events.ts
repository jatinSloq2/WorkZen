import type { Prisma } from '@prisma/client';
import type { ActivityAction } from '@work/shared';
import * as audit from './audit.service';

type Db = Prisma.TransactionClient;

/**
 * Security events belong to a person, not to one workspace, but the audit log is per workspace.
 * So the event is written once for every workspace the person belongs to, as a `member` entry
 * about their own membership. Admins of each workspace can then see "Ada turned on two-factor
 * authentication" without the entry exposing anything about the person's other workspaces.
 *
 * Never put a secret, a code or a token hash in `metadata`. A person with no workspace has
 * nobody to show it to, so nothing is written. Call with the transaction of the change itself.
 */
export async function recordSecurityEvent(
  db: Db,
  userId: string,
  action: ActivityAction,
  metadata?: Record<string, unknown>,
) {
  const memberships = await db.organizationMember.findMany({
    where: { userId },
    select: { id: true, organizationId: true },
  });
  for (const m of memberships) {
    await audit.record(db, {
      organizationId: m.organizationId,
      actorId: userId,
      action,
      resourceType: 'member',
      resourceId: m.id,
      metadata,
    });
  }
}
