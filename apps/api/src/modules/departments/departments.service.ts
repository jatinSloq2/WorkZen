import type {
  CreateDepartmentInput,
  DepartmentDto,
  DepartmentListQuery,
  UpdateDepartmentInput,
} from '@work/shared';
import { MAX_DEPARTMENTS } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as repo from './departments.repository';

type Row = NonNullable<Awaited<ReturnType<typeof repo.findDepartment>>>;

const notFound = () => new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
const nameTaken = () =>
  fieldError(409, 'DEPARTMENT_EXISTS', 'name', 'A department with this name already exists');

export const toDepartmentDto = (row: Row): DepartmentDto => ({
  id: row.id,
  name: row.name,
  description: row.description,
  teamCount: row._count.teams,
  peopleCount: row._count.profiles,
  createdAt: row.createdAt.toISOString(),
});

export async function list(ctx: OrgContext, query: DepartmentListQuery) {
  const { rows, total } = await repo.listDepartments(
    ctx.organization.id,
    query.q,
    skipTake(query.page, query.pageSize),
  );
  return pageOf(rows.map(toDepartmentDto), total, query.page, query.pageSize);
}

export async function create(ctx: OrgContext, input: CreateDepartmentInput) {
  const { organization, user } = ctx;
  if ((await repo.countDepartments(organization.id)) >= MAX_DEPARTMENTS) {
    throw new AppError(
      409,
      'DEPARTMENT_LIMIT',
      `A workspace can have up to ${MAX_DEPARTMENTS} departments`,
    );
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await repo.createDepartment(
        {
          organizationId: organization.id,
          name: input.name,
          description: input.description ?? null,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'department.created',
        resourceType: 'department',
        resourceId: row.id,
        metadata: { name: row.name },
      });
      return toDepartmentDto(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

export async function update(ctx: OrgContext, id: string, input: UpdateDepartmentInput) {
  const { organization, user } = ctx;
  const current = await repo.findDepartment(organization.id, id);
  if (!current) throw notFound();

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  if (input.name !== undefined && input.name !== current.name) {
    changes.name = { from: current.name, to: input.name };
  }
  if (input.description !== undefined && input.description !== current.description) {
    changes.description = { from: current.description, to: input.description };
  }
  if (Object.keys(changes).length === 0) return toDepartmentDto(current);

  try {
    return await prisma.$transaction(async (tx) => {
      const row = await repo.updateDepartment(
        current.id,
        { name: input.name, description: input.description },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'department.updated',
        resourceType: 'department',
        resourceId: current.id,
        metadata: { name: row.name, changes },
      });
      return toDepartmentDto(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

/** Deleting a department keeps its teams and people; they just have no department any more. */
export async function remove(ctx: OrgContext, id: string) {
  const { organization, user } = ctx;
  const current = await repo.findDepartment(organization.id, id);
  if (!current) throw notFound();
  await prisma.$transaction(async (tx) => {
    await repo.deleteDepartment(current.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'department.deleted',
      resourceType: 'department',
      resourceId: current.id,
      metadata: {
        name: current.name,
        teamsDetached: current._count.teams,
        peopleDetached: current._count.profiles,
      },
    });
  });
}
