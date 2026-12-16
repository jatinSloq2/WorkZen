import { TRASH_RETENTION_DAYS } from '@work/shared';
import { prisma } from '../lib/prisma';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Deletes sessions, one-time tokens and invitations that have been dead for a week. */
export async function purgeExpiredAuthRecords(now = new Date()) {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  const dead = { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] };

  const [sessions, verifications, resets, invitations] = await Promise.all([
    prisma.session.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    }),
    prisma.emailVerification.deleteMany({ where: dead }),
    prisma.passwordReset.deleteMany({ where: dead }),
    // Accepted, revoked or expired for a week. The activity log keeps the history.
    prisma.invitation.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    }),
  ]);
  return {
    sessions: sessions.count,
    verifications: verifications.count,
    resets: resets.count,
    invitations: invitations.count,
  };
}

/**
 * Deletes issues that have been in the trash longer than the retention period, for good. Their
 * comments, links, labels and custom values go with them; issues merged into one of them go too.
 * Each issue is logged as `issue.purged` (no actor: it is the system). Runs in batches, so a big
 * backlog never holds one long transaction.
 */
export async function purgeTrashedIssues(now = new Date(), batchSize = 200) {
  const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let purged = 0;
  for (;;) {
    const batch = await prisma.issue.findMany({
      where: { deletedAt: { lt: cutoff } },
      orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
      take: batchSize,
      select: {
        id: true,
        organizationId: true,
        number: true,
        title: true,
        project: { select: { key: true } },
      },
    });
    if (batch.length === 0) break;
    await prisma.$transaction(async (tx) => {
      for (const i of batch) {
        await tx.activityLog.create({
          data: {
            organizationId: i.organizationId,
            actorId: null,
            action: 'issue.purged',
            resourceType: 'issue',
            resourceId: i.id,
            metadata: { key: `${i.project.key}-${i.number}`, title: i.title },
          },
        });
      }
      await tx.issue.deleteMany({ where: { id: { in: batch.map((i) => i.id) } } });
    });
    purged += batch.length;
    if (batch.length < batchSize) break;
  }
  return { issues: purged };
}
