import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const counts = { _count: { select: { teams: true, profiles: true } } } as const;

export const findDepartment = (organizationId: string, id: string, db: Db = prisma) =>
  db.department.findFirst({ where: { id, organizationId }, include: counts });

export const countDepartments = (organizationId: string, db: Db = prisma) =>
  db.department.count({ where: { organizationId } });

export async function listDepartments(
  organizationId: string,
  q: string | undefined,
  paging: { skip: number; take: number },
) {
  const where: Prisma.DepartmentWhereInput = {
    organizationId,
    ...(q ? { name: { contains: q } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.department.findMany({
      where,
      include: counts,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...paging,
    }),
    prisma.department.count({ where }),
  ]);
  return { rows, total };
}

export const createDepartment = (data: Prisma.DepartmentUncheckedCreateInput, db: Db = prisma) =>
  db.department.create({ data, include: counts });

export const updateDepartment = (
  id: string,
  data: Prisma.DepartmentUncheckedUpdateInput,
  db: Db = prisma,
) => db.department.update({ where: { id }, data, include: counts });

/** Teams and profiles that name the department are detached by the database (ON DELETE SET NULL). */
export const deleteDepartment = (id: string, db: Db = prisma) =>
  db.department.delete({ where: { id } });
