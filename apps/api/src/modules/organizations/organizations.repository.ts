import type { OrganizationRole, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

export const listMembershipsForUser = (userId: string) =>
  prisma.organizationMember.findMany({
    where: { userId },
    include: { organization: true },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
  });

export const findMembership = (organizationId: string, userId: string) =>
  prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { organization: true },
  });

export const createOrganization = (
  data: { name: string; slug: string; timezone: string },
  db: Db = prisma,
) => db.organization.create({ data });

export const createMember = (
  data: { organizationId: string; userId: string; role: OrganizationRole },
  db: Db = prisma,
) => db.organizationMember.create({ data });

export const updateOrganization = (
  id: string,
  data: { name?: string; timezone?: string },
  db: Db = prisma,
) => db.organization.update({ where: { id }, data });

export const countMembers = (organizationId: string) =>
  prisma.organizationMember.count({ where: { organizationId } });

export const countMembersByRole = (organizationId: string) =>
  prisma.organizationMember.groupBy({
    by: ['role'],
    where: { organizationId },
    _count: { _all: true },
  });
