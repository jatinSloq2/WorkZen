import { assertWithinLimit } from '../billing/billing.service';
import type { Prisma } from '@prisma/client';
import type {
  AddProjectMemberInput,
  AddProjectTeamInput,
  CreateMilestoneInput,
  CreateProjectInput,
  MilestoneDto,
  ProjectAccessDto,
  ProjectDetailDto,
  ProjectListQuery,
  ProjectSummaryDto,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from '@work/shared';
import { MAX_MILESTONES, can, canOwnProject, scopeFor, todayIn } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as issuesRepo from '../issues/issues.repository';
import { findMember } from '../members/members.repository';
import { findTeamPlain } from '../teams/teams.repository';
import * as repo from './projects.repository';

const notFound = () => new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);
const archivedError = () =>
  new AppError(409, 'PROJECT_ARCHIVED', 'This project is archived. Restore it to change it');

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (v: string | null | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : null);

// ---------- Access ----------

/** The viewer's visibility filter. Reuse this in every later module that reads projects. */
export const visibleTo = (ctx: OrgContext) =>
  repo.visibleProjects(ctx.membership.role, ctx.membership.id);

const isOrgAdmin = (ctx: OrgContext) =>
  ctx.membership.role === 'owner' || ctx.membership.role === 'admin';

function runsProject(ctx: OrgContext, p: { ownerId: string | null; managerId: string | null }) {
  return p.ownerId === ctx.membership.id || p.managerId === ctx.membership.id;
}

export function accessTo(
  ctx: OrgContext,
  p: { ownerId: string | null; managerId: string | null },
): ProjectAccessDto {
  const reaches = (permission: 'projects.manage' | 'projects.archive') => {
    const scope = scopeFor(ctx.membership.role, permission);
    return scope === 'all' || (scope === 'own' && runsProject(ctx, p));
  };
  return {
    canManage: reaches('projects.manage'),
    canArchive: reaches('projects.archive'),
    canChangeOwner: isOrgAdmin(ctx),
  };
}

// ---------- DTOs ----------

function toSummary(
  row: repo.ProjectRow,
  ctx: OrgContext,
  done: number,
  belongs: boolean,
  issues: { total: number; done: number },
): ProjectSummaryDto {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    status: row.status,
    priority: row.priority,
    visibility: row.visibility,
    owner: row.owner ? { id: row.owner.id, name: row.owner.user.name } : null,
    manager: row.manager ? { id: row.manager.id, name: row.manager.user.name } : null,
    startDate: dateOnly(row.startDate),
    targetDate: dateOnly(row.targetDate),
    memberCount: row._count.members,
    teamCount: row._count.teams,
    milestoneCount: row._count.milestones,
    milestonesDone: done,
    issueCount: issues.total,
    issuesDone: issues.done,
    allowDoneWithOpenChildren: row.allowDoneWithOpenChildren,
    reviewRequired: row.reviewRequired,
    testingRequired: row.testingRequired,
    allowSelfApproval: row.allowSelfApproval,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    isMember: belongs || runsProject(ctx, row),
  };
}

type MilestoneRow = Awaited<ReturnType<typeof repo.listMilestones>>[number];

function toMilestone(row: MilestoneRow, today: string): MilestoneDto {
  const due = dateOnly(row.dueDate);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    dueDate: due,
    completedAt: row.completedAt?.toISOString() ?? null,
    overdue: row.completedAt === null && due !== null && due < today,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Dated milestones soonest first, then the undated ones in the order they were added. */
function sortMilestones(rows: MilestoneDto[]): MilestoneDto[] {
  return [...rows].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

async function buildDetail(ctx: OrgContext, row: repo.ProjectRow): Promise<ProjectDetailDto> {
  const { organization, membership } = ctx;
  const showEmail = can(membership.role, 'members.manage');
  const today = todayIn(organization.timezone);
  const [members, teams, milestones, belonging, issueTotals] = await Promise.all([
    repo.listProjectMembers(organization.id, row.id),
    repo.listProjectTeams(organization.id, row.id),
    repo.listMilestones(organization.id, row.id),
    repo.belongingVia(organization.id, membership.id, [row.id]),
    issuesRepo.issueTotals([row.id]),
  ]);
  const ms = sortMilestones(milestones.map((m) => toMilestone(m, today)));
  return {
    ...toSummary(
      row,
      ctx,
      ms.filter((m) => m.completedAt).length,
      belonging.has(row.id),
      issueTotals.get(row.id) ?? { total: 0, done: 0 },
    ),
    members: members.map((m) => ({
      memberId: m.member.id,
      userId: m.member.userId,
      name: m.member.user.name,
      email: showEmail ? m.member.user.email : null,
      role: m.member.role,
      designation: m.member.profile?.designation ?? null,
      addedAt: m.addedAt.toISOString(),
    })),
    teams: teams.map((t) => ({
      id: t.team.id,
      name: t.team.name,
      memberCount: t.team._count.members,
    })),
    milestones: ms,
    access: accessTo(ctx, row),
  };
}

// ---------- Reads ----------

function orderFor(query: ProjectListQuery): Prisma.ProjectOrderByWithRelationInput[] {
  const { sort, order } = query;
  if (sort === 'key') return [{ key: order }, { id: 'asc' }];
  if (sort === 'target') return [{ targetDate: order }, { name: 'asc' }, { id: 'asc' }];
  if (sort === 'updated') return [{ updatedAt: order }, { id: 'asc' }];
  if (sort === 'created') return [{ createdAt: order }, { id: 'asc' }];
  return [{ name: order }, { id: 'asc' }];
}

export async function list(ctx: OrgContext, query: ProjectListQuery) {
  const { organization, membership } = ctx;
  const where: Prisma.ProjectWhereInput = {
    AND: [
      { organizationId: organization.id },
      query.archived === '1' ? { archivedAt: { not: null } } : { archivedAt: null },
      visibleTo(ctx),
      ...(query.q
        ? [{ OR: [{ name: { contains: query.q } }, { key: { contains: query.q } }] }]
        : []),
      ...(query.status ? [{ status: query.status }] : []),
      ...(query.priority ? [{ priority: query.priority }] : []),
      ...(query.visibility ? [{ visibility: query.visibility }] : []),
      ...(query.mine === '1' ? [repo.belongsTo(membership.id)] : []),
    ],
  };
  const { rows, total } = await repo.listProjects(
    where,
    orderFor(query),
    skipTake(query.page, query.pageSize),
  );
  const ids = rows.map((r) => r.id);
  const [done, belonging, issueTotals] = await Promise.all([
    repo.doneMilestones(ids),
    repo.belongingVia(organization.id, membership.id, ids),
    issuesRepo.issueTotals(ids),
  ]);
  return pageOf(
    rows.map((r) =>
      toSummary(
        r,
        ctx,
        done.get(r.id) ?? 0,
        belonging.has(r.id),
        issueTotals.get(r.id) ?? { total: 0, done: 0 },
      ),
    ),
    total,
    query.page,
    query.pageSize,
  );
}

/** A project the viewer cannot see answers exactly like one that does not exist. */
async function loadVisible(ctx: OrgContext, projectId: string) {
  const row = await repo.findVisible(ctx.organization.id, projectId, visibleTo(ctx));
  if (!row) throw notFound();
  return row;
}

export async function get(ctx: OrgContext, projectId: string) {
  return buildDetail(ctx, await loadVisible(ctx, projectId));
}

// ---------- Checks shared by the writes ----------

/** An owner or manager must be in this workspace and in a role that can run projects. */
async function resolveRunner(organizationId: string, memberId: string, field: string) {
  const member = await findMember(organizationId, memberId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', field, 'Choose someone from this workspace');
  }
  if (!canOwnProject(member.role)) {
    throw fieldError(
      422,
      'PROJECT_RUNNER_NOT_ELIGIBLE',
      field,
      `${member.user.name} cannot run projects. Make them a Manager first`,
    );
  }
  return member;
}

const keyTaken = () =>
  fieldError(409, 'PROJECT_KEY_TAKEN', 'key', 'Another project in this workspace uses this key');

// ---------- Project writes ----------

export async function create(ctx: OrgContext, input: CreateProjectInput) {
  const { organization, membership, user } = ctx;

  let ownerId = membership.id;
  if (input.ownerId && input.ownerId !== membership.id) {
    if (!isOrgAdmin(ctx)) {
      throw forbidden('Only owners and admins can make someone else the project owner');
    }
    ownerId = (await resolveRunner(organization.id, input.ownerId, 'ownerId')).id;
  }
  const manager = input.managerId
    ? await resolveRunner(organization.id, input.managerId, 'managerId')
    : null;

  await assertWithinLimit(organization.id, 'projects');

  try {
    const id = await prisma.$transaction(async (tx) => {
      const row = await repo.createProject(
        {
          organizationId: organization.id,
          key: input.key,
          name: input.name,
          description: input.description ?? null,
          status: input.status,
          priority: input.priority,
          visibility: input.visibility,
          ownerId,
          managerId: manager?.id ?? null,
          startDate: toDate(input.startDate),
          targetDate: toDate(input.targetDate),
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project.created',
        resourceType: 'project',
        resourceId: row.id,
        metadata: { key: row.key, name: row.name, visibility: row.visibility },
      });
      return row.id;
    });
    return await get(ctx, id);
  } catch (err) {
    if (isUniqueViolation(err)) throw keyTaken();
    throw err;
  }
}

export async function update(ctx: OrgContext, projectId: string, input: UpdateProjectInput) {
  const { organization, user } = ctx;
  const row = await loadVisible(ctx, projectId);
  const access = accessTo(ctx, row);
  if (!access.canManage) throw forbidden();
  if (row.archivedAt) throw archivedError();

  if (input.ownerId !== undefined && input.ownerId !== row.ownerId && !access.canChangeOwner) {
    throw forbidden('Only owners and admins can change the project owner');
  }
  if (
    input.allowDoneWithOpenChildren !== undefined &&
    input.allowDoneWithOpenChildren !== row.allowDoneWithOpenChildren &&
    !access.canChangeOwner
  ) {
    throw forbidden(
      'Only owners and admins can change whether parents may be Done with open children',
    );
  }
  // Skipping review or testing weakens accountability, so it stays with owners and admins.
  const stageChange =
    (input.reviewRequired !== undefined && input.reviewRequired !== row.reviewRequired) ||
    (input.testingRequired !== undefined && input.testingRequired !== row.testingRequired);
  if (stageChange && !access.canChangeOwner) {
    throw forbidden('Only owners and admins can turn the review or testing stage on or off');
  }
  // Phase 9: letting people approve their own work weakens accountability too.
  const selfApprovalChange =
    input.allowSelfApproval !== undefined && input.allowSelfApproval !== row.allowSelfApproval;
  if (selfApprovalChange && !access.canChangeOwner) {
    throw forbidden('Only owners and admins can change whether people may approve their own work');
  }
  if (input.ownerId !== undefined && input.ownerId !== row.ownerId) {
    await resolveRunner(organization.id, input.ownerId, 'ownerId');
  }
  if (input.managerId && input.managerId !== row.managerId) {
    await resolveRunner(organization.id, input.managerId, 'managerId');
  }

  // Each date may be sent alone, so the order is checked against what the project will hold.
  const start = input.startDate !== undefined ? input.startDate : dateOnly(row.startDate);
  const target = input.targetDate !== undefined ? input.targetDate : dateOnly(row.targetDate);
  if (start && target && target < start) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'targetDate',
      'The target date cannot be before the start date',
    );
  }

  const changes: string[] = [];
  const data: Prisma.ProjectUncheckedUpdateInput = {};
  const set = <K extends keyof Prisma.ProjectUncheckedUpdateInput>(
    field: K,
    value: Prisma.ProjectUncheckedUpdateInput[K],
    differs: boolean,
    label: string,
  ) => {
    if (differs) {
      data[field] = value;
      changes.push(label);
    }
  };
  set('name', input.name, input.name !== undefined && input.name !== row.name, 'name');
  set(
    'description',
    input.description,
    input.description !== undefined && input.description !== row.description,
    'description',
  );
  set('status', input.status, input.status !== undefined && input.status !== row.status, 'status');
  set(
    'priority',
    input.priority,
    input.priority !== undefined && input.priority !== row.priority,
    'priority',
  );
  set(
    'visibility',
    input.visibility,
    input.visibility !== undefined && input.visibility !== row.visibility,
    'visibility',
  );
  set(
    'startDate',
    toDate(input.startDate),
    input.startDate !== undefined && input.startDate !== dateOnly(row.startDate),
    'start date',
  );
  set(
    'targetDate',
    toDate(input.targetDate),
    input.targetDate !== undefined && input.targetDate !== dateOnly(row.targetDate),
    'target date',
  );
  set(
    'allowDoneWithOpenChildren',
    input.allowDoneWithOpenChildren,
    input.allowDoneWithOpenChildren !== undefined &&
      input.allowDoneWithOpenChildren !== row.allowDoneWithOpenChildren,
    'done with open children',
  );
  set(
    'reviewRequired',
    input.reviewRequired,
    input.reviewRequired !== undefined && input.reviewRequired !== row.reviewRequired,
    'review stage',
  );
  set(
    'testingRequired',
    input.testingRequired,
    input.testingRequired !== undefined && input.testingRequired !== row.testingRequired,
    'testing stage',
  );
  set('allowSelfApproval', input.allowSelfApproval, selfApprovalChange, 'self-approval');
  set(
    'ownerId',
    input.ownerId,
    input.ownerId !== undefined && input.ownerId !== row.ownerId,
    'owner',
  );
  set(
    'managerId',
    input.managerId ?? null,
    input.managerId !== undefined && (input.managerId ?? null) !== row.managerId,
    'manager',
  );

  if (changes.length > 0) {
    await prisma.$transaction(async (tx) => {
      await repo.updateProject(row.id, data, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project.updated',
        resourceType: 'project',
        resourceId: row.id,
        metadata: { key: row.key, name: input.name ?? row.name, fields: changes },
      });
      if (selfApprovalChange) {
        await audit.record(tx, {
          organizationId: organization.id,
          actorId: user.id,
          action: 'project.self_approval_changed',
          resourceType: 'project',
          resourceId: row.id,
          metadata: {
            key: row.key,
            name: input.name ?? row.name,
            from: row.allowSelfApproval,
            to: input.allowSelfApproval,
          },
        });
      }
    });
  }
  return get(ctx, row.id);
}

export async function setArchived(ctx: OrgContext, projectId: string, archived: boolean) {
  const { organization, user } = ctx;
  const row = await loadVisible(ctx, projectId);
  if (!accessTo(ctx, row).canArchive) throw forbidden();
  if (archived === (row.archivedAt !== null)) {
    throw new AppError(
      409,
      archived ? 'ALREADY_ARCHIVED' : 'NOT_ARCHIVED',
      archived ? 'This project is already archived' : 'This project is not archived',
    );
  }
  // Restoring a project uses a project slot again.
  if (!archived) await assertWithinLimit(organization.id, 'projects');
  await prisma.$transaction(async (tx) => {
    await repo.updateProject(row.id, { archivedAt: archived ? new Date() : null }, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: archived ? 'project.archived' : 'project.unarchived',
      resourceType: 'project',
      resourceId: row.id,
      metadata: { key: row.key, name: row.name },
    });
  });
  return get(ctx, row.id);
}

// ---------- People ----------

async function loadForEdit(ctx: OrgContext, projectId: string) {
  const row = await loadVisible(ctx, projectId);
  if (!accessTo(ctx, row).canManage) throw forbidden();
  if (row.archivedAt) throw archivedError();
  return row;
}

export async function addMember(ctx: OrgContext, projectId: string, input: AddProjectMemberInput) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const target = await findMember(organization.id, input.memberId);
  if (!target) {
    throw fieldError(422, 'VALIDATION_FAILED', 'memberId', 'Choose someone from this workspace');
  }
  try {
    await prisma.$transaction(async (tx) => {
      await repo.addProjectMember(
        { organizationId: organization.id, projectId: row.id, memberId: target.id },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project.member_added',
        resourceType: 'project',
        resourceId: row.id,
        metadata: { key: row.key, project: row.name, name: target.user.name, memberId: target.id },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(
        409,
        'ALREADY_MEMBER',
        'memberId',
        `${target.user.name} is already in this project`,
      );
    }
    throw err;
  }
  return get(ctx, row.id);
}

export async function removeMember(ctx: OrgContext, projectId: string, memberId: string) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const link = await repo.findProjectMember(organization.id, row.id, memberId);
  if (!link)
    throw new AppError(
      404,
      'PROJECT_MEMBER_NOT_FOUND',
      'That person was not added to this project',
    );
  await prisma.$transaction(async (tx) => {
    await repo.removeProjectMember(link.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'project.member_removed',
      resourceType: 'project',
      resourceId: row.id,
      metadata: { key: row.key, project: row.name, name: link.member.user.name, memberId },
    });
  });
  return get(ctx, row.id);
}

export async function addTeam(ctx: OrgContext, projectId: string, input: AddProjectTeamInput) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const team = await findTeamPlain(organization.id, input.teamId);
  if (!team) {
    throw fieldError(422, 'VALIDATION_FAILED', 'teamId', 'Choose a team from this workspace');
  }
  try {
    await prisma.$transaction(async (tx) => {
      await repo.addProjectTeam(
        { organizationId: organization.id, projectId: row.id, teamId: team.id },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project.team_added',
        resourceType: 'project',
        resourceId: row.id,
        metadata: { key: row.key, project: row.name, team: team.name, teamId: team.id },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(
        409,
        'ALREADY_ASSIGNED',
        'teamId',
        `${team.name} is already on this project`,
      );
    }
    throw err;
  }
  return get(ctx, row.id);
}

export async function removeTeam(ctx: OrgContext, projectId: string, teamId: string) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const link = await repo.findProjectTeam(organization.id, row.id, teamId);
  if (!link) throw new AppError(404, 'PROJECT_TEAM_NOT_FOUND', 'That team is not on this project');
  await prisma.$transaction(async (tx) => {
    await repo.removeProjectTeam(link.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'project.team_removed',
      resourceType: 'project',
      resourceId: row.id,
      metadata: { key: row.key, project: row.name, team: link.team.name, teamId },
    });
  });
  return get(ctx, row.id);
}

// ---------- Milestones ----------

export async function addMilestone(
  ctx: OrgContext,
  projectId: string,
  input: CreateMilestoneInput,
) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  if ((await repo.countMilestones(row.id)) >= MAX_MILESTONES) {
    throw new AppError(
      409,
      'MILESTONE_LIMIT',
      `A project can have up to ${MAX_MILESTONES} milestones`,
    );
  }
  await prisma.$transaction(async (tx) => {
    const m = await repo.createMilestone(
      {
        organizationId: organization.id,
        projectId: row.id,
        name: input.name,
        description: input.description ?? null,
        dueDate: toDate(input.dueDate),
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'milestone.created',
      resourceType: 'milestone',
      resourceId: m.id,
      metadata: { key: row.key, project: row.name, name: m.name, dueDate: dateOnly(m.dueDate) },
    });
  });
  return get(ctx, row.id);
}

export async function updateMilestone(
  ctx: OrgContext,
  projectId: string,
  milestoneId: string,
  input: UpdateMilestoneInput,
) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const m = await repo.findMilestone(organization.id, row.id, milestoneId);
  if (!m) throw new AppError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found');

  const data: Prisma.MilestoneUncheckedUpdateInput = {};
  let edited = false;
  if (input.name !== undefined && input.name !== m.name) {
    data.name = input.name;
    edited = true;
  }
  if (input.description !== undefined && input.description !== m.description) {
    data.description = input.description;
    edited = true;
  }
  if (input.dueDate !== undefined && input.dueDate !== dateOnly(m.dueDate)) {
    data.dueDate = toDate(input.dueDate);
    edited = true;
  }
  let completionChange: 'completed' | 'reopened' | null = null;
  if (input.completed !== undefined && input.completed !== (m.completedAt !== null)) {
    data.completedAt = input.completed ? new Date() : null;
    completionChange = input.completed ? 'completed' : 'reopened';
  }

  if (edited || completionChange) {
    await prisma.$transaction(async (tx) => {
      await repo.updateMilestone(m.id, data, tx);
      const base = { key: row.key, project: row.name, name: input.name ?? m.name };
      if (edited) {
        await audit.record(tx, {
          organizationId: organization.id,
          actorId: user.id,
          action: 'milestone.updated',
          resourceType: 'milestone',
          resourceId: m.id,
          metadata: base,
        });
      }
      if (completionChange) {
        await audit.record(tx, {
          organizationId: organization.id,
          actorId: user.id,
          action: completionChange === 'completed' ? 'milestone.completed' : 'milestone.reopened',
          resourceType: 'milestone',
          resourceId: m.id,
          metadata: base,
        });
      }
    });
  }
  return get(ctx, row.id);
}

export async function removeMilestone(ctx: OrgContext, projectId: string, milestoneId: string) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, projectId);
  const m = await repo.findMilestone(organization.id, row.id, milestoneId);
  if (!m) throw new AppError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found');
  await prisma.$transaction(async (tx) => {
    await repo.deleteMilestone(m.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'milestone.deleted',
      resourceType: 'milestone',
      resourceId: m.id,
      metadata: { key: row.key, project: row.name, name: m.name },
    });
  });
  return get(ctx, row.id);
}
