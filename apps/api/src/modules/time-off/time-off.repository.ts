import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  member: { select: { id: true, user: { select: { name: true } } } },
  approver: { select: { id: true, user: { select: { name: true } } } },
} as const;

export type TimeOffRow = Prisma.TimeOffEntryGetPayload<{ include: typeof include }>;

export const findEntry = (organizationId: string, id: string, db: Db = prisma) =>
  db.timeOffEntry.findFirst({ where: { id, organizationId }, include });

export const listEntries = (where: Prisma.TimeOffEntryWhereInput, take: number) =>
  prisma.timeOffEntry.findMany({
    where,
    include,
    orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
    take,
  });

/** A pending or approved entry of the same person that shares at least one day. */
export const findOverlap = (
  organizationId: string,
  memberId: string,
  start: Date,
  end: Date,
  db: Db = prisma,
) =>
  db.timeOffEntry.findFirst({
    where: {
      organizationId,
      memberId,
      status: { in: ['pending', 'approved'] },
      startDate: { lte: end },
      endDate: { gte: start },
    },
  });

export const createEntry = (data: Prisma.TimeOffEntryUncheckedCreateInput, db: Db = prisma) =>
  db.timeOffEntry.create({ data, include });

export const decideEntry = (
  id: string,
  data: Prisma.TimeOffEntryUncheckedUpdateInput,
  db: Db = prisma,
) => db.timeOffEntry.update({ where: { id }, data, include });

export const deleteEntry = (id: string, db: Db = prisma) =>
  db.timeOffEntry.delete({ where: { id } });

/** People whose profile names this member as their reporting manager. */
export async function reportIds(organizationId: string, managerId: string): Promise<string[]> {
  const rows = await prisma.employeeProfile.findMany({
    where: { organizationId, reportingManagerId: managerId },
    select: { memberId: true },
  });
  return rows.map((r) => r.memberId);
}

/** People in teams this member leads. */
export async function ledMemberIds(organizationId: string, leadId: string): Promise<string[]> {
  const rows = await prisma.teamMember.findMany({
    where: {
      organizationId,
      team: { members: { some: { memberId: leadId, role: 'lead' } } },
    },
    select: { memberId: true },
  });
  return [...new Set(rows.map((r) => r.memberId))];
}

/**
 * Approved entries that touch a date range, for the workload calculation. Only approved leave
 * reduces available hours; pending and rejected entries never do.
 */
export const listApprovedForMembers = (
  organizationId: string,
  memberIds: string[],
  from: Date,
  to: Date,
) =>
  prisma.timeOffEntry.findMany({
    where: {
      organizationId,
      memberId: { in: memberIds },
      status: 'approved',
      startDate: { lte: to },
      endDate: { gte: from },
    },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
  });
