import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { suspendedOrgIds } from '../../lib/suspension';

type Db = Prisma.TransactionClient;

const include = {
  project: { select: { id: true, key: true, name: true, archivedAt: true } },
  template: { select: { id: true, name: true, deletedAt: true } },
  createdBy: { select: { id: true, userId: true, user: { select: { name: true } } } },
} satisfies Prisma.RecurringRuleInclude;

export type RuleRow = Prisma.RecurringRuleGetPayload<{ include: typeof include }>;
export type RunRow = Prisma.RecurringRunGetPayload<object>;

export const listLive = (organizationId: string, where: Prisma.RecurringRuleWhereInput = {}, db: Db = prisma) =>
  db.recurringRule.findMany({
    where: { AND: [{ organizationId, deletedAt: null }, where] },
    include,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

export const findLive = (organizationId: string, id: string, db: Db = prisma) =>
  db.recurringRule.findFirst({ where: { organizationId, id, deletedAt: null }, include });

export const countLive = (organizationId: string, db: Db = prisma) =>
  db.recurringRule.count({ where: { organizationId, deletedAt: null } });

export const createRule = (data: Prisma.RecurringRuleUncheckedCreateInput, db: Db) =>
  db.recurringRule.create({ data, select: { id: true } });

export const updateRule = (
  organizationId: string,
  id: string,
  data: Prisma.RecurringRuleUncheckedUpdateInput,
  db: Db,
) => db.recurringRule.updateMany({ where: { organizationId, id, deletedAt: null }, data });

export const listRuns = async (organizationId: string, ruleId: string, skip: number, take: number) => {
  const where = { organizationId, ruleId };
  const [rows, total] = await Promise.all([
    prisma.recurringRun.findMany({ where, orderBy: [{ dueAt: 'desc' }, { id: 'desc' }], skip, take }),
    prisma.recurringRun.count({ where }),
  ]);
  return { rows, total };
};

export const findRun = (ruleId: string, periodKey: string, db: Db = prisma) =>
  db.recurringRun.findUnique({ where: { ruleId_periodKey: { ruleId, periodKey } } });

/** Ids of rules that are due. `exclude` keeps one pass from picking the same rule twice. */
/**
 * Rules that are due. Rules of a suspended workspace are left out: nothing is created, failed or
 * paused for them, and their due date stays, so they are picked up again after reactivation.
 */
export const dueRuleIds = async (now: Date, take: number, exclude: string[]) => {
  const suspended = await suspendedOrgIds();
  return prisma.recurringRule.findMany({
    where: {
      deletedAt: null,
      paused: false,
      nextDueAt: { lte: now },
      ...(exclude.length > 0 ? { id: { notIn: exclude } } : {}),
      ...(suspended.length > 0 ? { organizationId: { notIn: suspended } } : {}),
    },
    orderBy: [{ nextDueAt: 'asc' }, { id: 'asc' }],
    take,
    select: { id: true, organizationId: true },
  });
};
