import type { Prisma } from '@prisma/client';
import { MAX_FEED_UPDATES } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  member: { select: { id: true, user: { select: { name: true } } } },
  issues: {
    select: {
      issue: {
        select: {
          id: true,
          number: true,
          title: true,
          project: { select: { key: true } },
          status: { select: { id: true, name: true, category: true } },
        },
      },
    },
  },
} satisfies Prisma.DailyUpdateInclude;

export type DailyUpdateRow = Prisma.DailyUpdateGetPayload<{ include: typeof include }>;

export const findOne = (organizationId: string, memberId: string, date: Date, db: Db = prisma) =>
  db.dailyUpdate.findFirst({ where: { organizationId, memberId, updateDate: date }, include });

export const listForDay = (organizationId: string, memberIds: string[], date: Date) =>
  prisma.dailyUpdate.findMany({
    where: { organizationId, memberId: { in: memberIds }, updateDate: date },
    include,
    orderBy: [{ id: 'asc' }],
    take: MAX_FEED_UPDATES,
  });

export const findForMember = (organizationId: string, memberId: string, date: Date, db: Db) =>
  db.dailyUpdate.findFirst({ where: { organizationId, memberId, updateDate: date }, select: { id: true } });

export const create = (data: Prisma.DailyUpdateUncheckedCreateInput, db: Db) =>
  db.dailyUpdate.create({ data, select: { id: true } });

export const update = (id: string, data: Prisma.DailyUpdateUncheckedUpdateInput, db: Db) =>
  db.dailyUpdate.update({ where: { id }, data, select: { id: true } });

/** Replaces the linked issues of an update. */
export async function replaceIssues(
  organizationId: string,
  dailyUpdateId: string,
  issueIds: string[],
  db: Db,
) {
  await db.dailyUpdateIssue.deleteMany({ where: { organizationId, dailyUpdateId } });
  if (issueIds.length > 0) {
    await db.dailyUpdateIssue.createMany({
      data: issueIds.map((issueId) => ({ organizationId, dailyUpdateId, issueId })),
    });
  }
}

/** Every team (owners and admins) or the teams the person belongs to. */
export const listTeams = (organizationId: string, memberId: string | null) =>
  prisma.team.findMany({
    where: { organizationId, ...(memberId ? { members: { some: { memberId } } } : {}) },
    select: { id: true, name: true, members: { select: { memberId: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
