import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

export const listLabels = (organizationId: string) =>
  prisma.label.findMany({
    where: { organizationId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    include: { _count: { select: { issues: true } } },
  });

export const findLabel = (organizationId: string, id: string, db: Db = prisma) =>
  db.label.findFirst({ where: { id, organizationId } });

export const countLabels = (organizationId: string, db: Db = prisma) =>
  db.label.count({ where: { organizationId } });

export const createLabel = (
  data: { organizationId: string; name: string; color: string },
  db: Db = prisma,
) => db.label.create({ data });

export const updateLabel = (id: string, data: Prisma.LabelUncheckedUpdateInput, db: Db = prisma) =>
  db.label.update({ where: { id }, data });

export const deleteLabel = (id: string, db: Db = prisma) => db.label.delete({ where: { id } });
