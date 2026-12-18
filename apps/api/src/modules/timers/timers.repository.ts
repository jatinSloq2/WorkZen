import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  issue: { select: { id: true, number: true, title: true, project: { select: { key: true } } } },
} satisfies Prisma.TimerInclude;

export type TimerRow = Prisma.TimerGetPayload<{ include: typeof include }>;

export const findMine = (organizationId: string, memberId: string, db: Db = prisma) =>
  db.timer.findFirst({ where: { organizationId, memberId }, include });

export const create = (data: Prisma.TimerUncheckedCreateInput, db: Db = prisma) =>
  db.timer.create({ data, select: { id: true } });

/** Returns how many rows went: 0 means the timer was already stopped. */
export const remove = async (id: string, memberId: string, db: Db = prisma) =>
  (await db.timer.deleteMany({ where: { id, memberId } })).count;
