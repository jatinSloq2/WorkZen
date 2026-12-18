import type { Prisma } from '@prisma/client';
import { MAX_TIMESHEET_LOGS, MAX_WORK_LOG_LIST } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const person = { select: { id: true, user: { select: { name: true } } } } as const;

const include = {
  member: person,
  _count: { select: { edits: true } },
} satisfies Prisma.WorkLogInclude;

export type WorkLogRow = Prisma.WorkLogGetPayload<{ include: typeof include }>;

/** `deletedAt: null` is part of every read: a deleted entry only lives on in its history. */
const live = { deletedAt: null } as const;

export const findLog = (organizationId: string, id: string, db: Db = prisma) =>
  db.workLog.findFirst({ where: { id, organizationId }, include });

export const listForIssue = (organizationId: string, issueId: string, memberIds: string[] | 'all') =>
  prisma.workLog.findMany({
    where: {
      organizationId,
      issueId,
      ...live,
      ...(memberIds === 'all' ? {} : { memberId: { in: memberIds } }),
    },
    include,
    orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
    take: MAX_WORK_LOG_LIST,
  });

export async function sumForIssue(organizationId: string, issueId: string, memberId?: string) {
  const r = await prisma.workLog.aggregate({
    where: { organizationId, issueId, ...live, ...(memberId ? { memberId } : {}) },
    _sum: { minutes: true },
  });
  return r._sum.minutes ?? 0;
}

/** What a person already logged on one day, so a day cannot pass 24 hours. */
export async function sumForDay(
  organizationId: string,
  memberId: string,
  workDate: Date,
  exceptId: string | null,
  db: Db = prisma,
) {
  const r = await db.workLog.aggregate({
    where: { organizationId, memberId, workDate, ...live, ...(exceptId ? { id: { not: exceptId } } : {}) },
    _sum: { minutes: true },
  });
  return r._sum.minutes ?? 0;
}

export const createLog = (data: Prisma.WorkLogUncheckedCreateInput, db: Db = prisma) =>
  db.workLog.create({ data, include });

export const updateLog = (id: string, data: Prisma.WorkLogUncheckedUpdateInput, db: Db) =>
  db.workLog.update({ where: { id }, data, include });

export const insertEdit = (data: Prisma.WorkLogEditUncheckedCreateInput, db: Db) =>
  db.workLogEdit.create({ data, select: { id: true } });

export const listEdits = (organizationId: string, workLogId: string) =>
  prisma.workLogEdit.findMany({
    where: { organizationId, workLogId },
    include: { editor: person },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 200,
  });

export const countNeedsReview = (organizationId: string, memberId: string) =>
  prisma.workLog.count({ where: { organizationId, memberId, needsReview: true, ...live } });

/** One person's entries in a date range, with the issue they were booked on. */
export const listForTimesheet = (organizationId: string, memberId: string, from: Date, to: Date) =>
  prisma.workLog.findMany({
    where: { organizationId, memberId, workDate: { gte: from, lte: to }, ...live },
    select: {
      id: true,
      issueId: true,
      workDate: true,
      minutes: true,
      needsReview: true,
      issue: {
        select: {
          id: true,
          number: true,
          title: true,
          project: { select: { id: true, key: true, name: true } },
        },
      },
    },
    orderBy: [{ workDate: 'asc' }, { id: 'asc' }],
    take: MAX_TIMESHEET_LOGS,
  });
