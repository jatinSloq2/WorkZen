import type { OrganizationRole, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const withUser = { user: { select: { id: true, name: true, email: true } } } as const;

/** Every query here takes the organization id, so a membership id from another tenant matches nothing. */
export const findMember = (organizationId: string, id: string, db: Db = prisma) =>
  db.organizationMember.findFirst({ where: { id, organizationId }, include: withUser });

export const findMemberByEmail = (organizationId: string, email: string, db: Db = prisma) =>
  db.organizationMember.findFirst({ where: { organizationId, user: { email } } });

export async function listMembers(
  where: Prisma.OrganizationMemberWhereInput,
  orderBy: Prisma.OrganizationMemberOrderByWithRelationInput[],
  paging: { skip: number; take: number },
) {
  const [rows, total] = await Promise.all([
    prisma.organizationMember.findMany({ where, orderBy, include: withUser, ...paging }),
    prisma.organizationMember.count({ where }),
  ]);
  return { rows, total };
}

/** Changes the role only if it is still `from`. Returns 1 when this caller won, 0 when it lost a race. */
export const compareAndSetRole = async (
  organizationId: string,
  id: string,
  from: OrganizationRole,
  to: OrganizationRole,
  db: Db = prisma,
) =>
  (
    await db.organizationMember.updateMany({
      where: { id, organizationId, role: from },
      data: { role: to },
    })
  ).count;

export const deleteMember = async (
  organizationId: string,
  id: string,
  role: OrganizationRole,
  db: Db = prisma,
) => (await db.organizationMember.deleteMany({ where: { id, organizationId, role } })).count;

/** Turns every team-lead row of a member into a plain team membership. */
export const demoteTeamLeads = (organizationId: string, memberId: string, db: Db = prisma) =>
  db.teamMember.updateMany({
    where: { organizationId, memberId, role: 'lead' },
    data: { role: 'member' },
  });
