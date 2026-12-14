import type { Prisma, TeamMemberRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/** What a team card needs: its leads, the viewer's own membership and a head count. */
const summaryInclude = (viewerMemberId: string) =>
  ({
    department: { select: { id: true, name: true } },
    members: {
      where: { OR: [{ role: 'lead' as const }, { memberId: viewerMemberId }] },
      select: {
        memberId: true,
        role: true,
        member: { select: { user: { select: { name: true } } } },
      },
    },
    _count: { select: { members: true } },
  }) satisfies Prisma.TeamInclude;

export type TeamRow = Prisma.TeamGetPayload<{ include: ReturnType<typeof summaryInclude> }>;

export const findTeam = (organizationId: string, id: string, viewerMemberId: string) =>
  prisma.team.findFirst({
    where: { id, organizationId },
    include: summaryInclude(viewerMemberId),
  });

export const findTeamPlain = (organizationId: string, id: string, db: Db = prisma) =>
  db.team.findFirst({ where: { id, organizationId } });

export async function listTeams(
  where: Prisma.TeamWhereInput,
  orderBy: Prisma.TeamOrderByWithRelationInput[],
  paging: { skip: number; take: number },
  viewerMemberId: string,
) {
  const [rows, total] = await Promise.all([
    prisma.team.findMany({ where, orderBy, include: summaryInclude(viewerMemberId), ...paging }),
    prisma.team.count({ where }),
  ]);
  return { rows, total };
}

export const listTeamMembers = (organizationId: string, teamId: string) =>
  prisma.teamMember.findMany({
    where: { organizationId, teamId },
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
    orderBy: [{ role: 'asc' }, { member: { user: { name: 'asc' } } }, { id: 'asc' }],
  });

export const findTeamMember = (
  organizationId: string,
  teamId: string,
  memberId: string,
  db: Db = prisma,
) =>
  db.teamMember.findFirst({
    where: { organizationId, teamId, memberId },
    include: {
      member: { select: { id: true, userId: true, role: true, user: { select: { name: true } } } },
    },
  });

export const countLeads = (teamId: string, db: Db = prisma) =>
  db.teamMember.count({ where: { teamId, role: 'lead' } });

/** True when `leaderMemberId` leads at least one team that `memberId` belongs to. */
export const leadsATeamWith = async (
  organizationId: string,
  leaderMemberId: string,
  memberId: string,
  db: Db = prisma,
) =>
  (await db.teamMember.count({
    where: {
      organizationId,
      memberId,
      team: { members: { some: { memberId: leaderMemberId, role: 'lead' } } },
    },
  })) > 0;

export const isLeadOf = async (
  organizationId: string,
  teamId: string,
  memberId: string,
  db: Db = prisma,
) => (await db.teamMember.count({ where: { organizationId, teamId, memberId, role: 'lead' } })) > 0;

export const createTeam = (data: Prisma.TeamUncheckedCreateInput, db: Db = prisma) =>
  db.team.create({ data });

export const updateTeam = (id: string, data: Prisma.TeamUncheckedUpdateInput, db: Db = prisma) =>
  db.team.update({ where: { id }, data });

export const deleteTeam = (id: string, db: Db = prisma) => db.team.delete({ where: { id } });

export const addTeamMember = (
  data: { organizationId: string; teamId: string; memberId: string; role: TeamMemberRole },
  db: Db = prisma,
) => db.teamMember.create({ data });

export const setTeamMemberRole = async (
  id: string,
  from: TeamMemberRole,
  to: TeamMemberRole,
  db: Db = prisma,
) => (await db.teamMember.updateMany({ where: { id, role: from }, data: { role: to } })).count;

export const removeTeamMember = async (id: string, role: TeamMemberRole, db: Db = prisma) =>
  (await db.teamMember.deleteMany({ where: { id, role } })).count;
