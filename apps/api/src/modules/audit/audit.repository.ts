import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

export const createActivity = (data: Prisma.ActivityLogUncheckedCreateInput, db: Db = prisma) =>
  db.activityLog.create({ data });

export async function listActivity(
  organizationId: string,
  filter: { action?: string },
  paging: { skip: number; take: number },
) {
  const where: Prisma.ActivityLogWhereInput = {
    organizationId,
    ...(filter.action ? { action: filter.action } : {}),
  };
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
