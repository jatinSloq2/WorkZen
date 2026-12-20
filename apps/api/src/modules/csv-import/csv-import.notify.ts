import { importFinishedEventSchema } from '@work/shared';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { createNotifications } from '../notifications/notifications.fanout';

/**
 * Worker side of `import.finished` (one line in the 8B handler table). The person who confirmed the
 * import is told how it ended. The notification carries the project id, so if they have lost access
 * to a private project it is hidden from them like any other notification. The workspace of the
 * outbox row is the authority: the job must belong to it. Safe to run twice (dedupe key).
 */
export async function notifyImportFinished(
  ctx: { eventId: string; organizationId: string },
  event: { id: string; organizationId: string; type: string; payload: unknown },
) {
  const parsed = importFinishedEventSchema.safeParse(event.payload);
  if (!parsed.success) {
    logger.warn({ outboxEventId: event.id }, 'Import event payload is not valid');
    return;
  }
  const job = await prisma.importJob.findFirst({
    where: { id: parsed.data.importJobId, organizationId: ctx.organizationId },
    select: { projectId: true, confirmedById: true },
  });
  if (!job?.confirmedById) return;
  await createNotifications(ctx.organizationId, [
    {
      memberId: job.confirmedById,
      kind: 'import',
      projectId: job.projectId,
      actorId: null,
      data: { event: parsed.data.outcome },
      dedupeKey: `ev:${ctx.eventId}`,
    },
  ]);
}
