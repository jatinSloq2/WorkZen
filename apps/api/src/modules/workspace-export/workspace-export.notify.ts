import { dataExportFailedEventSchema } from '@work/shared';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { createNotifications } from '../notifications/notifications.fanout';

/**
 * Worker side of `data_export.failed` (called from the 8B outbox handler table, one line there).
 * The owner is told: an in-app notice, and an email by default. Only owners can ask for an export,
 * and the workspace has one owner, so the recipient is the current owner even if the person who
 * asked has since handed ownership over or left. The notification holds no error text: the page
 * shows the reason. Safe to run twice: the dedupe key is the outbox event id.
 */
export async function notifyDataExportFailed(
  ctx: { eventId: string; organizationId: string },
  event: { id: string; organizationId: string; type: string; payload: unknown },
) {
  const parsed = dataExportFailedEventSchema.safeParse(event.payload);
  if (!parsed.success) {
    logger.warn({ outboxEventId: event.id }, 'Data export event payload is not valid');
    return;
  }
  // The outbox row's workspace is the authority: the export must belong to it.
  const exportRow = await prisma.dataExport.findFirst({
    where: { id: parsed.data.exportId, organizationId: ctx.organizationId },
    select: { id: true },
  });
  if (!exportRow) return;
  const owners = await prisma.organizationMember.findMany({
    where: { organizationId: ctx.organizationId, role: 'owner' },
    select: { id: true },
  });
  await createNotifications(
    ctx.organizationId,
    owners.map((o) => ({
      memberId: o.id,
      kind: 'data_export' as const,
      actorId: null,
      data: { event: 'failed' },
      dedupeKey: `ev:${ctx.eventId}`,
    })),
  );
}
