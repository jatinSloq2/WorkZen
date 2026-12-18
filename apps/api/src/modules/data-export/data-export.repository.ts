import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { visibleIssues } from '../issues/issues.repository';

type Db = Prisma.TransactionClient;

/** Each list in the export stops here, and says so, so one huge account cannot exhaust memory. */
export const EXPORT_LIST_LIMIT = 10_000;

export const findUserWithMemberships = (userId: string, db: Db = prisma) =>
  db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      emailVerifiedAt: true,
      lastLoginAt: true,
      memberships: {
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          role: true,
          joinedAt: true,
          organization: { select: { id: true, name: true, slug: true, timezone: true } },
          profile: { select: { designation: true, department: { select: { name: true } } } },
          skills: { select: { name: true }, orderBy: { name: 'asc' } },
          capacities: {
            orderBy: { effectiveFrom: 'asc' },
            select: { hoursPerWeek: true, effectiveFrom: true, workingDays: true },
          },
          teamMemberships: {
            orderBy: { addedAt: 'asc' },
            select: { role: true, addedAt: true, team: { select: { name: true } } },
          },
          timeOffEntries: {
            orderBy: { startDate: 'asc' },
            select: {
              startDate: true,
              endDate: true,
              halfDay: true,
              type: true,
              status: true,
              reason: true,
              decidedAt: true,
              decisionNote: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });

const issueSelect = {
  number: true,
  title: true,
  priority: true,
  dueDate: true,
  createdAt: true,
  project: { select: { key: true } },
  status: { select: { name: true } },
} satisfies Prisma.IssueSelect;

/**
 * Issues the person reported or is assigned, limited to ones they can still see. The same
 * `visibleIssues` filter every issue query uses, so a private project they lost access to, and
 * issues in the trash, stay out.
 */
export const listOwnIssues = (
  organizationId: string,
  role: string,
  memberId: string,
  which: 'reporter' | 'assignee',
  db: Db = prisma,
) =>
  db.issue.findMany({
    where: {
      AND: [
        { organizationId, ...(which === 'reporter' ? { reporterId: memberId } : { assigneeId: memberId }) },
        visibleIssues(role, memberId),
      ],
    },
    select: issueSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: EXPORT_LIST_LIMIT + 1,
  });

/** Comments the person wrote, on issues they can still see. Deleted comments are not theirs to export. */
export const listOwnComments = (
  organizationId: string,
  role: string,
  memberId: string,
  db: Db = prisma,
) =>
  db.comment.findMany({
    where: {
      organizationId,
      authorId: memberId,
      deletedAt: null,
      issue: visibleIssues(role, memberId),
    },
    select: {
      bodyText: true,
      createdAt: true,
      editedAt: true,
      parentId: true,
      issue: { select: { number: true, project: { select: { key: true } } } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: EXPORT_LIST_LIMIT + 1,
  });
