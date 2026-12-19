import { Queue, Worker } from 'bullmq';
import { retentionCutoff } from '@work/shared';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';

// Phase 13A: deletes audit entries older than each workspace's retention setting. Lives in its
// own file and its own queue so it never touches the other worker jobs.

const QUEUE_NAME = 'audit-retention';
const JOB_NAME = 'purge-audit-log';
const EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * For every workspace that chose a number of days: deletes entries created before now minus that
 * many days, a batch at a time (so no long transaction), and logs one `audit.purged` entry per
 * workspace with the count. That entry is new, so it is never inside the range it reports.
 * Workspaces set to "keep forever" (null) are never read. Nothing newer than the cutoff is touched.
 */
export async function purgeExpiredAuditEntries(now = new Date(), batchSize = 1000) {
  const workspaces = await prisma.organization.findMany({
    where: { auditRetentionDays: { not: null } },
    select: { id: true, auditRetentionDays: true },
  });

  let deletedTotal = 0;
  for (const org of workspaces) {
    const cutoff = retentionCutoff(org.auditRetentionDays, now);
    if (!cutoff) continue;

    let deleted = 0;
    for (;;) {
      const batch = await prisma.activityLog.findMany({
        where: { organizationId: org.id, createdAt: { lt: cutoff } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
        select: { id: true },
      });
      if (batch.length === 0) break;
      const result = await prisma.activityLog.deleteMany({
        where: {
          organizationId: org.id,
          id: { in: batch.map((row) => row.id) },
          createdAt: { lt: cutoff },
        },
      });
      deleted += result.count;
      if (batch.length < batchSize) break;
    }

    if (deleted > 0) {
      await prisma.activityLog.create({
        data: {
          organizationId: org.id,
          actorId: null,
          action: 'audit.purged',
          resourceType: 'organization',
          resourceId: org.id,
          metadata: {
            deleted,
            olderThan: cutoff.toISOString(),
            retentionDays: org.auditRetentionDays,
          },
        },
      });
    }
    deletedTotal += deleted;
  }
  return { workspaces: workspaces.length, deleted: deletedTotal };
}

/** Schedules the job and starts its worker. Closes itself on SIGINT and SIGTERM. */
export async function startAuditRetentionJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler(JOB_NAME, { every: EVERY_MS });
  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      logger.info(await purgeExpiredAuditEntries(), 'Purged audit entries past retention');
    },
    { connection: createRedis() },
  );
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'Audit retention job failed'),
  );
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
