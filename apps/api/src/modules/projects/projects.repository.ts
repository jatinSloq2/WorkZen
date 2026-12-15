import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/**
 * Who may see a project. Every query that reads projects, now or in a later phase (issues,
 * search, reports, notifications), must put this in its `where`. It is the one definition of
 * "visible", so a private project cannot leak through a screen that forgot to check.
 *
 * Owners and admins see everything. Everyone else sees public projects, plus private ones they
 * own, manage, were added to, or reach through an assigned team.
 */
export function visibleProjects(role: string, membershipId: string): Prisma.ProjectWhereInput {
  if (role === 'owner' || role === 'admin') return {};
  return {
    OR: [
      { visibility: 'public' },
      { ownerId: membershipId },
      { managerId: membershipId },
      { members: { some: { memberId: membershipId } } },
      { teams: { some: { team: { members: { some: { memberId: membershipId } } } } } },
    ],
  };
}

/** The projects a person belongs to, whatever their visibility. For the "mine" filter. */
export const belongsTo = (membershipId: string): Prisma.ProjectWhereInput => ({
  OR: [
    { ownerId: membershipId },
    { managerId: membershipId },
    { members: { some: { memberId: membershipId } } },
    { teams: { some: { team: { members: { some: { memberId: membershipId } } } } } },
  ],
});

const person = { select: { id: true, user: { select: { name: true } } } } as const;

const summaryInclude = {
  owner: person,
  manager: person,
  _count: { select: { members: true, teams: true, milestones: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof summaryInclude }>;

export const findVisible = (
  organizationId: string,
  id: string,
  visible: Prisma.ProjectWhereInput,
  db: Db = prisma,
) =>
  db.project.findFirst({
    where: { AND: [{ id, organizationId }, visible] },
    include: summaryInclude,
  });

export async function listProjects(
  where: Prisma.ProjectWhereInput,
  orderBy: Prisma.ProjectOrderByWithRelationInput[],
  paging: { skip: number; take: number },
) {
  const [rows, total] = await Promise.all([
    prisma.project.findMany({ where, orderBy, include: summaryInclude, ...paging }),
    prisma.project.count({ where }),
  ]);
  return { rows, total };
}

/** Counts of done milestones for a set of projects, in one query. */
export async function doneMilestones(projectIds: string[]) {
  if (projectIds.length === 0) return new Map<string, number>();
  const rows = await prisma.milestone.groupBy({
    by: ['projectId'],
    where: { projectId: { in: projectIds }, completedAt: { not: null } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.projectId, r._count._all]));
}

/** Which of these projects the person belongs to as a direct member or through an assigned team. */
export async function belongingVia(
  organizationId: string,
  membershipId: string,
  projectIds: string[],
) {
  if (projectIds.length === 0) return new Set<string>();
  const [direct, viaTeam] = await Promise.all([
    prisma.projectMember.findMany({
      where: { organizationId, memberId: membershipId, projectId: { in: projectIds } },
      select: { projectId: true },
    }),
    prisma.projectTeam.findMany({
      where: {
        organizationId,
        projectId: { in: projectIds },
        team: { members: { some: { memberId: membershipId } } },
      },
      select: { projectId: true },
    }),
  ]);
  return new Set([...direct, ...viaTeam].map((r) => r.projectId));
}

export const createProject = (data: Prisma.ProjectUncheckedCreateInput, db: Db = prisma) =>
  db.project.create({ data, include: summaryInclude });

export const updateProject = (
  id: string,
  data: Prisma.ProjectUncheckedUpdateInput,
  db: Db = prisma,
) => db.project.update({ where: { id }, data, include: summaryInclude });

/** Counts the live projects a person owns or manages, so they cannot be removed with work orphaned. */
export const countLiveProjectsRunBy = (
  organizationId: string,
  membershipId: string,
  db: Db = prisma,
) =>
  db.project.count({
    where: {
      organizationId,
      archivedAt: null,
      OR: [{ ownerId: membershipId }, { managerId: membershipId }],
    },
  });

// ---------- Members and teams ----------

export const listProjectMembers = (organizationId: string, projectId: string) =>
  prisma.projectMember.findMany({
    where: { organizationId, projectId },
    include: {
      member: {
        select: {
          id: true,
          userId: true,
          role: true,
          user: { select: { name: true, email: true } },
          profile: { select: { designation: true } },
        },
      },
    },
    orderBy: [{ member: { user: { name: 'asc' } } }, { id: 'asc' }],
  });

export const findProjectMember = (
  organizationId: string,
  projectId: string,
  memberId: string,
  db: Db = prisma,
) =>
  db.projectMember.findFirst({
    where: { organizationId, projectId, memberId },
    include: { member: { select: { user: { select: { name: true } } } } },
  });

export const addProjectMember = (
  data: { organizationId: string; projectId: string; memberId: string },
  db: Db = prisma,
) => db.projectMember.create({ data });

export const removeProjectMember = async (id: string, db: Db = prisma) =>
  (await db.projectMember.deleteMany({ where: { id } })).count;

export const listProjectTeams = (organizationId: string, projectId: string) =>
  prisma.projectTeam.findMany({
    where: { organizationId, projectId },
    include: { team: { select: { id: true, name: true, _count: { select: { members: true } } } } },
    orderBy: [{ team: { name: 'asc' } }, { id: 'asc' }],
  });

export const findProjectTeam = (
  organizationId: string,
  projectId: string,
  teamId: string,
  db: Db = prisma,
) =>
  db.projectTeam.findFirst({
    where: { organizationId, projectId, teamId },
    include: { team: { select: { name: true } } },
  });

export const addProjectTeam = (
  data: { organizationId: string; projectId: string; teamId: string },
  db: Db = prisma,
) => db.projectTeam.create({ data });

export const removeProjectTeam = async (id: string, db: Db = prisma) =>
  (await db.projectTeam.deleteMany({ where: { id } })).count;

// ---------- Milestones ----------

export const listMilestones = (organizationId: string, projectId: string) =>
  prisma.milestone.findMany({
    where: { organizationId, projectId },
    // The service moves undated milestones to the end; databases disagree on where NULL sorts.
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

export const countMilestones = (projectId: string, db: Db = prisma) =>
  db.milestone.count({ where: { projectId } });

export const findMilestone = (
  organizationId: string,
  projectId: string,
  id: string,
  db: Db = prisma,
) => db.milestone.findFirst({ where: { id, organizationId, projectId } });

export const createMilestone = (data: Prisma.MilestoneUncheckedCreateInput, db: Db = prisma) =>
  db.milestone.create({ data });

export const updateMilestone = (
  id: string,
  data: Prisma.MilestoneUncheckedUpdateInput,
  db: Db = prisma,
) => db.milestone.update({ where: { id }, data });

export const deleteMilestone = (id: string, db: Db = prisma) =>
  db.milestone.delete({ where: { id } });
