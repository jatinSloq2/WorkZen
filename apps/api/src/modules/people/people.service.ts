import type { Prisma } from '@prisma/client';
import type {
  CapacityDto,
  CapacityEntryDto,
  PeopleListQuery,
  PersonAccessDto,
  PersonDetailDto,
  PersonDto,
  SetCapacityInput,
  UpdateEmployeeProfileInput,
} from '@work/shared';
import { can, maskToWorkingDays, scopeFor, todayIn, workingDaysToMask } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as departments from '../departments/departments.repository';
import { leadsATeamWith } from '../teams/teams.repository';
import * as repo from './people.repository';

const notFound = () => new AppError(404, 'PERSON_NOT_FOUND', 'Person not found');
const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);

// ---------- DTOs ----------

export const toPersonDto = (row: repo.PersonRow, showEmail: boolean): PersonDto => ({
  id: row.id,
  userId: row.userId,
  name: row.user.name,
  email: showEmail ? row.user.email : null,
  role: row.role,
  joinedAt: row.joinedAt.toISOString(),
  designation: row.profile?.designation ?? null,
  department: row.profile?.department ?? null,
  reportingManager: row.profile?.reportingManager
    ? { id: row.profile.reportingManager.id, name: row.profile.reportingManager.user.name }
    : null,
  skills: row.skills.map((s) => s.name),
  teams: row.teamMemberships.map((t) => ({ id: t.team.id, name: t.team.name, role: t.role })),
});

type CapacityRow = Awaited<ReturnType<typeof repo.listCapacity>>[number];

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export const toCapacityEntry = (row: CapacityRow): CapacityEntryDto => ({
  id: row.id,
  hoursPerWeek: row.hoursPerWeek.toNumber(),
  effectiveFrom: dateOnly(row.effectiveFrom),
  workingDays: maskToWorkingDays(row.workingDays),
  createdAt: row.createdAt.toISOString(),
});

// ---------- Who may do what to one person ----------

/**
 * The scopes come from the permission table. A team lead's scope is "people in teams they lead";
 * it never covers the lead's own capacity, which an admin sets.
 */
export async function accessTo(ctx: OrgContext, target: { id: string }): Promise<PersonAccessDto> {
  const { organization, membership } = ctx;
  const isSelf = target.id === membership.id;
  const role = membership.role;

  const editProfile: PersonAccessDto['editProfile'] = can(role, 'people.manage')
    ? 'full'
    : isSelf && role !== 'viewer'
      ? 'own'
      : null;

  const viewScope = scopeFor(role, 'capacity.view');
  const manageScope = scopeFor(role, 'capacity.manage');
  const leadsTarget =
    (viewScope === 'team' || manageScope === 'team') && !isSelf
      ? await leadsATeamWith(organization.id, membership.id, target.id)
      : false;

  const viewCapacity =
    viewScope === 'all' ||
    (viewScope === 'self' && isSelf) ||
    (viewScope === 'team' && (isSelf || leadsTarget));
  const manageCapacity = manageScope === 'all' || (manageScope === 'team' && leadsTarget);

  return { editProfile, viewCapacity, manageCapacity };
}

// ---------- Reads ----------

export async function list(ctx: OrgContext, query: PeopleListQuery) {
  const { organization, membership } = ctx;
  const showEmail = can(membership.role, 'members.manage');

  const search: Prisma.OrganizationMemberWhereInput[] = query.q
    ? [
        { user: { name: { contains: query.q } } },
        { profile: { designation: { contains: query.q } } },
        { skills: { some: { name: { contains: query.q } } } },
        // People who cannot see emails must not be able to search by them either.
        ...(showEmail ? [{ user: { email: { contains: query.q } } }] : []),
      ]
    : [];

  const where: Prisma.OrganizationMemberWhereInput = {
    organizationId: organization.id,
    ...(search.length ? { OR: search } : {}),
    ...(query.departmentId ? { profile: { departmentId: query.departmentId } } : {}),
    ...(query.teamId ? { teamMemberships: { some: { teamId: query.teamId } } } : {}),
    ...(query.skill ? { skills: { some: { name: query.skill } } } : {}),
  };

  const { sort, order } = query;
  const orderBy: Prisma.OrganizationMemberOrderByWithRelationInput[] =
    sort === 'designation'
      ? [{ profile: { designation: order } }, { user: { name: 'asc' } }, { id: 'asc' }]
      : sort === 'role'
        ? [{ role: order }, { user: { name: 'asc' } }, { id: 'asc' }]
        : [{ user: { name: order } }, { id: 'asc' }];

  const { rows, total } = await repo.listPeople(
    where,
    orderBy,
    skipTake(query.page, query.pageSize),
  );
  return pageOf(
    rows.map((r) => toPersonDto(r, showEmail)),
    total,
    query.page,
    query.pageSize,
  );
}

export async function get(ctx: OrgContext, memberId: string): Promise<PersonDetailDto> {
  const row = await repo.findPerson(ctx.organization.id, memberId);
  if (!row) throw notFound();
  return {
    ...toPersonDto(row, can(ctx.membership.role, 'members.manage')),
    access: await accessTo(ctx, row),
  };
}

// ---------- Profile ----------

/** The reporting manager must be in this workspace, not the person themselves, and must not report to them. */
async function assertReportingManager(organizationId: string, personId: string, managerId: string) {
  if (managerId === personId) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'reportingManagerId',
      'Nobody can report to themselves',
    );
  }
  const manager = await repo.findPerson(organizationId, managerId);
  if (!manager) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'reportingManagerId',
      'Choose someone from this workspace',
    );
  }
  const above = await repo.reportingChain(organizationId, managerId);
  if (above.includes(personId)) {
    throw fieldError(
      422,
      'REPORTING_CYCLE',
      'reportingManagerId',
      `${manager.user.name} already reports to this person, directly or through others`,
    );
  }
}

export async function updateProfile(
  ctx: OrgContext,
  memberId: string,
  input: UpdateEmployeeProfileInput,
) {
  const { organization, user } = ctx;
  const row = await repo.findPerson(organization.id, memberId);
  if (!row) throw notFound();

  const access = await accessTo(ctx, row);
  if (access.editProfile === null) throw forbidden();
  if (
    access.editProfile === 'own' &&
    (input.departmentId !== undefined || input.reportingManagerId !== undefined)
  ) {
    throw new AppError(
      403,
      'FIELD_NOT_ALLOWED',
      'Only an owner or admin can change a department or reporting manager',
    );
  }

  if (input.departmentId) {
    if (!(await departments.findDepartment(organization.id, input.departmentId))) {
      throw fieldError(
        422,
        'VALIDATION_FAILED',
        'departmentId',
        'Choose a department from this workspace',
      );
    }
  }
  if (input.reportingManagerId) {
    await assertReportingManager(organization.id, row.id, input.reportingManagerId);
  }

  const before = toPersonDto(row, false);
  const changed: string[] = [];
  const data: Parameters<typeof repo.upsertProfile>[2] = {};
  if (input.designation !== undefined && input.designation !== before.designation) {
    data.designation = input.designation;
    changed.push('designation');
  }
  if (input.departmentId !== undefined && input.departmentId !== (before.department?.id ?? null)) {
    data.departmentId = input.departmentId;
    changed.push('department');
  }
  if (
    input.reportingManagerId !== undefined &&
    input.reportingManagerId !== (before.reportingManager?.id ?? null)
  ) {
    data.reportingManagerId = input.reportingManagerId;
    changed.push('reporting manager');
  }
  const skillsChanged =
    input.skills !== undefined &&
    JSON.stringify([...input.skills].map((s) => s.toLowerCase()).sort()) !==
      JSON.stringify(before.skills.map((s) => s.toLowerCase()).sort());
  if (skillsChanged) changed.push('skills');

  if (changed.length > 0) {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) await repo.upsertProfile(organization.id, row.id, data, tx);
      if (skillsChanged) await repo.replaceSkills(organization.id, row.id, input.skills!, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'profile.updated',
        resourceType: 'profile',
        resourceId: row.id,
        metadata: { name: row.user.name, memberId: row.id, fields: changed },
      });
    });
  }
  return get(ctx, row.id);
}

// ---------- Capacity ----------

function toCapacityDto(rows: CapacityRow[], timezone: string, canManage: boolean): CapacityDto {
  const today = todayIn(timezone);
  const entries = rows.map(toCapacityEntry); // already newest first
  const started = entries.filter((e) => e.effectiveFrom <= today);
  const upcoming = entries.filter((e) => e.effectiveFrom > today);
  return {
    current: started[0] ?? null,
    next: upcoming.length ? upcoming[upcoming.length - 1]! : null,
    entries,
    canManage,
  };
}

async function capacityTarget(ctx: OrgContext, memberId: string) {
  const row = await repo.findPerson(ctx.organization.id, memberId);
  if (!row) throw notFound();
  return { row, access: await accessTo(ctx, row) };
}

export async function getCapacity(ctx: OrgContext, memberId: string) {
  const { row, access } = await capacityTarget(ctx, memberId);
  if (!access.viewCapacity) throw forbidden('You cannot see this person’s capacity');
  const rows = await repo.listCapacity(ctx.organization.id, row.id);
  return toCapacityDto(rows, ctx.organization.timezone, access.manageCapacity);
}

export async function setCapacity(ctx: OrgContext, memberId: string, input: SetCapacityInput) {
  const { organization, user } = ctx;
  const { row, access } = await capacityTarget(ctx, memberId);
  if (!access.manageCapacity) throw forbidden('You cannot set this person’s capacity');

  await prisma.$transaction(async (tx) => {
    await repo.upsertCapacity(
      {
        organizationId: organization.id,
        memberId: row.id,
        hoursPerWeek: input.hoursPerWeek,
        effectiveFrom: new Date(`${input.effectiveFrom}T00:00:00.000Z`),
        createdById: user.id,
        workingDays: input.workingDays ? workingDaysToMask(input.workingDays) : undefined,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'capacity.set',
      resourceType: 'capacity',
      resourceId: row.id,
      metadata: {
        name: row.user.name,
        memberId: row.id,
        hoursPerWeek: input.hoursPerWeek,
        effectiveFrom: input.effectiveFrom,
        ...(input.workingDays ? { workingDays: input.workingDays } : {}),
      },
    });
  });
  return toCapacityDto(
    await repo.listCapacity(organization.id, row.id),
    organization.timezone,
    true,
  );
}

export async function removeCapacity(ctx: OrgContext, memberId: string, capacityId: string) {
  const { organization, user } = ctx;
  const { row, access } = await capacityTarget(ctx, memberId);
  if (!access.manageCapacity) throw forbidden('You cannot change this person’s capacity');
  const entry = await repo.findCapacity(organization.id, row.id, capacityId);
  if (!entry) throw new AppError(404, 'CAPACITY_NOT_FOUND', 'Capacity entry not found');

  await prisma.$transaction(async (tx) => {
    await repo.deleteCapacity(entry.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'capacity.removed',
      resourceType: 'capacity',
      resourceId: row.id,
      metadata: {
        name: row.user.name,
        memberId: row.id,
        hoursPerWeek: entry.hoursPerWeek.toNumber(),
        effectiveFrom: dateOnly(entry.effectiveFrom),
      },
    });
  });
  return toCapacityDto(
    await repo.listCapacity(organization.id, row.id),
    organization.timezone,
    true,
  );
}
