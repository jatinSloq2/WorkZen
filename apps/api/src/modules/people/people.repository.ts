import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const personInclude = {
  user: { select: { id: true, name: true, email: true } },
  profile: {
    select: {
      designation: true,
      department: { select: { id: true, name: true } },
      reportingManager: { select: { id: true, user: { select: { name: true } } } },
    },
  },
  skills: { select: { name: true }, orderBy: { name: 'asc' as const } },
  teamMemberships: {
    select: { role: true, team: { select: { id: true, name: true } } },
    orderBy: { team: { name: 'asc' as const } },
  },
} satisfies Prisma.OrganizationMemberInclude;

export type PersonRow = Prisma.OrganizationMemberGetPayload<{ include: typeof personInclude }>;

/** Every query takes the organization id, so a membership id from another tenant matches nothing. */
export const findPerson = (organizationId: string, id: string, db: Db = prisma) =>
  db.organizationMember.findFirst({ where: { id, organizationId }, include: personInclude });

export async function listPeople(
  where: Prisma.OrganizationMemberWhereInput,
  orderBy: Prisma.OrganizationMemberOrderByWithRelationInput[],
  paging: { skip: number; take: number },
) {
  const [rows, total] = await Promise.all([
    prisma.organizationMember.findMany({ where, orderBy, include: personInclude, ...paging }),
    prisma.organizationMember.count({ where }),
  ]);
  return { rows, total };
}

// ---------- Profile ----------

export const getProfileLinks = (organizationId: string, memberId: string, db: Db = prisma) =>
  db.employeeProfile.findUnique({
    where: { organizationId_memberId: { organizationId, memberId } },
    select: { designation: true, departmentId: true, reportingManagerId: true },
  });

export const upsertProfile = (
  organizationId: string,
  memberId: string,
  data: {
    designation?: string | null;
    departmentId?: string | null;
    reportingManagerId?: string | null;
  },
  db: Db = prisma,
) =>
  db.employeeProfile.upsert({
    where: { organizationId_memberId: { organizationId, memberId } },
    create: { organizationId, memberId, ...data },
    update: data,
  });

export const listSkillNames = async (memberId: string, db: Db = prisma) =>
  (await db.employeeSkill.findMany({ where: { memberId }, select: { name: true } })).map(
    (s) => s.name,
  );

/** Replaces the whole set. Callers pass names that are already trimmed and free of case-only repeats. */
export async function replaceSkills(
  organizationId: string,
  memberId: string,
  names: string[],
  db: Db,
) {
  await db.employeeSkill.deleteMany({ where: { organizationId, memberId } });
  if (names.length > 0) {
    await db.employeeSkill.createMany({
      data: names.map((name) => ({ organizationId, memberId, name })),
    });
  }
}

/** Walks up the reporting line from `startMemberId`, newest manager first. Stops at a loop or after `limit` steps. */
export async function reportingChain(
  organizationId: string,
  startMemberId: string,
  limit = 100,
  db: Db = prisma,
): Promise<string[]> {
  const chain: string[] = [];
  let current: string | null = startMemberId;
  while (current && chain.length < limit) {
    const link: { reportingManagerId: string | null } | null = await db.employeeProfile.findUnique({
      where: { organizationId_memberId: { organizationId, memberId: current } },
      select: { reportingManagerId: true },
    });
    current = link?.reportingManagerId ?? null;
    if (!current || chain.includes(current)) break;
    chain.push(current);
  }
  return chain;
}

// ---------- Capacity ----------

export const listCapacity = (organizationId: string, memberId: string) =>
  prisma.employeeCapacity.findMany({
    where: { organizationId, memberId },
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
  });

export const findCapacity = (
  organizationId: string,
  memberId: string,
  id: string,
  db: Db = prisma,
) => db.employeeCapacity.findFirst({ where: { id, organizationId, memberId } });

export const upsertCapacity = (
  data: {
    organizationId: string;
    memberId: string;
    hoursPerWeek: number;
    effectiveFrom: Date;
    createdById: string;
    /** Bit mask of ISO weekdays. Left out, a new entry is Monday to Friday and an existing one keeps its days. */
    workingDays?: number;
  },
  db: Db = prisma,
) =>
  db.employeeCapacity.upsert({
    where: {
      memberId_effectiveFrom: { memberId: data.memberId, effectiveFrom: data.effectiveFrom },
    },
    create: data,
    update: {
      hoursPerWeek: data.hoursPerWeek,
      createdById: data.createdById,
      ...(data.workingDays !== undefined ? { workingDays: data.workingDays } : {}),
    },
  });

export const deleteCapacity = (id: string, db: Db = prisma) =>
  db.employeeCapacity.delete({ where: { id } });
