import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

export const createActivity = (data: Prisma.ActivityLogUncheckedCreateInput, db: Db = prisma) =>
  db.activityLog.create({ data });

/** The filters the audit screen and the export share. `start` is included, `end` is not. */
export type AuditFilter = {
  action?: string;
  actorId?: string;
  resourceType?: string;
  start?: Date | null;
  end?: Date | null;
  /** One entry to leave out: an export's own record. */
  excludeId?: string;
};

export function auditWhere(organizationId: string, filter: AuditFilter): Prisma.ActivityLogWhereInput {
  const createdAt: Prisma.DateTimeFilter = {};
  if (filter.start) createdAt.gte = filter.start;
  if (filter.end) createdAt.lt = filter.end;
  return {
    organizationId,
    ...(filter.action ? { action: filter.action } : {}),
    ...(filter.actorId ? { actorId: filter.actorId } : {}),
    ...(filter.resourceType ? { resourceType: filter.resourceType } : {}),
    ...(filter.excludeId ? { id: { not: filter.excludeId } } : {}),
    ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
  };
}

export async function listActivity(
  organizationId: string,
  filter: AuditFilter,
  paging: { skip: number; take: number },
) {
  const where = auditWhere(organizationId, filter);
  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({
      where,
      include: { actor: { select: { id: true, name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paging,
    }),
    prisma.activityLog.count({ where }),
  ]);
  return { rows, total };
}

export const countActivity = (organizationId: string, filter: AuditFilter) =>
  prisma.activityLog.count({ where: auditWhere(organizationId, filter) });

/**
 * The next batch for an export, newest first, after `cursor`. Keyset paging (not skip) so a
 * 100,000-row export does not get slower with every batch.
 */
export function activityBatch(
  where: Prisma.ActivityLogWhereInput,
  cursor: { createdAt: Date; id: string } | null,
  take: number,
) {
  return prisma.activityLog.findMany({
    where: cursor
      ? {
          AND: [
            where,
            {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : where,
    include: { actor: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
  });
}

export const getRetentionDays = async (organizationId: string) =>
  (
    await prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { auditRetentionDays: true },
    })
  ).auditRetentionDays;

export const setRetentionDays = (organizationId: string, days: number | null, db: Db = prisma) =>
  db.organization.update({ where: { id: organizationId }, data: { auditRetentionDays: days } });
