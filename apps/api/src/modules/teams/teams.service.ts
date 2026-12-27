import type { Prisma } from '@prisma/client';
import type {
  AddTeamMemberInput,
  CreateTeamInput,
  TeamDetailDto,
  TeamListQuery,
  TeamMemberDto,
  TeamRole,
  TeamSummaryDto,
  UpdateTeamInput,
} from '@work/shared';
import { MAX_LEADS_PER_TEAM, can, canLeadTeam, scopeFor } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as chat from '../chat/chat.lifecycle';
import * as departments from '../departments/departments.repository';
import { findMember } from '../members/members.repository';
import * as repo from './teams.repository';

const notFound = () => new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
const memberNotInTeam = () =>
  new AppError(404, 'TEAM_MEMBER_NOT_FOUND', 'That person is not in this team');
const nameTaken = () =>
  fieldError(409, 'TEAM_EXISTS', 'name', 'A team with this name already exists');
const changedByOther = () =>
  new AppError(409, 'CONFLICT', 'This team was changed by someone else. Refresh and try again');

// ---------- What the viewer may do to one team ----------

export type TeamAccess = { administer: boolean; manage: boolean };

/**
 * Owners and admins run every team. A team lead runs only the teams they lead, and only
 * while their workspace role still allows leading: demoting someone ends their authority at once,
 * even if a stale "lead" row remains.
 */
export async function accessTo(ctx: OrgContext, teamId: string): Promise<TeamAccess> {
  const { organization, membership } = ctx;
  const administer = can(membership.role, 'teams.administer');
  if (administer) return { administer: true, manage: true };
  const scope = scopeFor(membership.role, 'teams.manage');
  if (scope === 'team') {
    return {
      administer: false,
      manage: await repo.isLeadOf(organization.id, teamId, membership.id),
    };
  }
  return { administer: false, manage: false };
}

const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);

// ---------- DTOs ----------

function toSummary(row: repo.TeamRow, ctx: OrgContext): TeamSummaryDto {
  const { membership } = ctx;
  const administer = can(membership.role, 'teams.administer');
  const lead = row.members.some((m) => m.memberId === membership.id && m.role === 'lead');
  const leaderAllowed = scopeFor(membership.role, 'teams.manage') === 'team' && lead;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    department: row.department,
    memberCount: row._count.members,
    leads: row.members
      .filter((m) => m.role === 'lead')
      .map((m) => ({ memberId: m.memberId, name: m.member.user.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    isMember: row.members.some((m) => m.memberId === membership.id),
    canManage: administer || leaderAllowed,
    canAdminister: administer,
    createdAt: row.createdAt.toISOString(),
  };
}

type MemberRow = Awaited<ReturnType<typeof repo.listTeamMembers>>[number];

const toTeamMember = (row: MemberRow, showEmail: boolean): TeamMemberDto => ({
  memberId: row.member.id,
  userId: row.member.userId,
  name: row.member.user.name,
  email: showEmail ? row.member.user.email : null,
  role: row.member.role,
  teamRole: row.role,
  designation: row.member.profile?.designation ?? null,
  addedAt: row.addedAt.toISOString(),
});

// ---------- Reads ----------

function orderFor(query: TeamListQuery): Prisma.TeamOrderByWithRelationInput[] {
  const { sort, order } = query;
  if (sort === 'members') return [{ members: { _count: order } }, { name: 'asc' }, { id: 'asc' }];
  if (sort === 'created') return [{ createdAt: order }, { id: 'asc' }];
  return [{ name: order }, { id: 'asc' }];
}

export async function list(ctx: OrgContext, query: TeamListQuery) {
  const { organization, membership } = ctx;
  const where: Prisma.TeamWhereInput = {
    organizationId: organization.id,
    ...(query.q ? { name: { contains: query.q } } : {}),
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.mine === '1' ? { members: { some: { memberId: membership.id } } } : {}),
  };
  const { rows, total } = await repo.listTeams(
    where,
    orderFor(query),
    skipTake(query.page, query.pageSize),
    membership.id,
  );
  return pageOf(
    rows.map((r) => toSummary(r, ctx)),
    total,
    query.page,
    query.pageSize,
  );
}

export async function get(ctx: OrgContext, teamId: string): Promise<TeamDetailDto> {
  const { organization, membership } = ctx;
  const team = await repo.findTeam(organization.id, teamId, membership.id);
  if (!team) throw notFound();
  const showEmail = can(membership.role, 'members.manage');
  const members = await repo.listTeamMembers(organization.id, team.id);
  return { ...toSummary(team, ctx), members: members.map((m) => toTeamMember(m, showEmail)) };
}

// ---------- Checks shared by the writes ----------

/** The department must belong to this workspace. The database cannot check this one for us. */
async function assertDepartment(organizationId: string, departmentId: string | null | undefined) {
  if (!departmentId) return;
  if (!(await departments.findDepartment(organizationId, departmentId))) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'departmentId',
      'Choose a department from this workspace',
    );
  }
}

/** Resolves a membership id, checking it is in this workspace, and that it may lead when asked to. */
async function resolveMember(organizationId: string, memberId: string, field: string) {
  const member = await findMember(organizationId, memberId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', field, 'Choose someone from this workspace');
  }
  return member;
}

function assertCanLead(role: Parameters<typeof canLeadTeam>[0], name: string, field: string) {
  if (!canLeadTeam(role)) {
    throw fieldError(
      422,
      'LEAD_NOT_ELIGIBLE',
      field,
      `${name} cannot lead a team. Make them a Team lead first`,
    );
  }
}

// ---------- Team writes ----------

export async function create(ctx: OrgContext, input: CreateTeamInput) {
  const { organization, user } = ctx;
  await assertDepartment(organization.id, input.departmentId);

  const leadIds = [...new Set(input.leadMemberIds ?? [])];
  const leads: Awaited<ReturnType<typeof resolveMember>>[] = [];
  for (const id of leadIds) {
    const m = await resolveMember(organization.id, id, 'leadMemberIds');
    assertCanLead(m.role, m.user.name, 'leadMemberIds');
    leads.push(m);
  }

  try {
    const teamId = await prisma.$transaction(async (tx) => {
      const team = await repo.createTeam(
        {
          organizationId: organization.id,
          name: input.name,
          description: input.description ?? null,
          departmentId: input.departmentId ?? null,
        },
        tx,
      );
      for (const m of leads) {
        await repo.addTeamMember(
          { organizationId: organization.id, teamId: team.id, memberId: m.id, role: 'lead' },
          tx,
        );
      }
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'team.created',
        resourceType: 'team',
        resourceId: team.id,
        metadata: { name: team.name, leads: leads.map((m) => m.user.name) },
      });
      return team.id;
    });
    return await get(ctx, teamId);
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

export async function update(ctx: OrgContext, teamId: string, input: UpdateTeamInput) {
  const { organization, user } = ctx;
  const team = await repo.findTeamPlain(organization.id, teamId);
  if (!team) throw notFound();
  const access = await accessTo(ctx, team.id);
  if (!access.manage) throw forbidden();

  const renames = input.name !== undefined && input.name !== team.name;
  const moves = input.departmentId !== undefined && input.departmentId !== team.departmentId;
  if (!access.administer && (renames || moves)) {
    throw new AppError(
      403,
      'TEAM_LEAD_LIMIT',
      'Only an owner or admin can rename a team or move it to another department',
    );
  }
  if (moves) await assertDepartment(organization.id, input.departmentId);

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  if (renames) changes.name = { from: team.name, to: input.name! };
  if (moves) changes.department = { from: team.departmentId, to: input.departmentId ?? null };
  if (input.description !== undefined && input.description !== team.description) {
    changes.description = { from: team.description, to: input.description };
  }
  if (Object.keys(changes).length > 0) {
    try {
      await prisma.$transaction(async (tx) => {
        await repo.updateTeam(
          team.id,
          {
            ...(renames ? { name: input.name } : {}),
            ...(moves ? { departmentId: input.departmentId ?? null } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
          },
          tx,
        );
        await audit.record(tx, {
          organizationId: organization.id,
          actorId: user.id,
          action: 'team.updated',
          resourceType: 'team',
          resourceId: team.id,
          metadata: { name: renames ? input.name : team.name, changes },
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  }
  return get(ctx, team.id);
}

export async function remove(ctx: OrgContext, teamId: string) {
  const { organization, user } = ctx;
  const team = await repo.findTeamPlain(organization.id, teamId);
  if (!team) throw notFound();
  if (!can(ctx.membership.role, 'teams.administer')) throw forbidden();
  const closed = await prisma.$transaction(async (tx) => {
    // Phase C2: the team's chat and its messages are kept, closed for writing.
    const kept = await chat.closeTeamChat(tx, organization.id, team.id, team.name);
    await repo.deleteTeam(team.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'team.deleted',
      resourceType: 'team',
      resourceId: team.id,
      metadata: { name: team.name },
    });
    return kept;
  });
  chat.announce(organization.id, closed);
}

// ---------- Team membership ----------

async function assertRoomForLead(teamId: string) {
  if ((await repo.countLeads(teamId)) >= MAX_LEADS_PER_TEAM) {
    throw new AppError(409, 'LEAD_LIMIT', `A team can have up to ${MAX_LEADS_PER_TEAM} leads`);
  }
}

export async function addMember(ctx: OrgContext, teamId: string, input: AddTeamMemberInput) {
  const { organization, user } = ctx;
  const team = await repo.findTeamPlain(organization.id, teamId);
  if (!team) throw notFound();
  const access = await accessTo(ctx, team.id);
  if (!access.manage) throw forbidden();
  if (input.role === 'lead' && !access.administer) {
    throw new AppError(403, 'TEAM_LEAD_LIMIT', 'Only an owner or admin can appoint a team lead');
  }

  const target = await resolveMember(organization.id, input.memberId, 'memberId');
  if (input.role === 'lead') {
    assertCanLead(target.role, target.user.name, 'memberId');
    await assertRoomForLead(team.id);
  }

  try {
    await prisma.$transaction(async (tx) => {
      await repo.addTeamMember(
        { organizationId: organization.id, teamId: team.id, memberId: target.id, role: input.role },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'team.member_added',
        resourceType: 'team',
        resourceId: team.id,
        metadata: {
          team: team.name,
          name: target.user.name,
          memberId: target.id,
          role: input.role,
        },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(
        409,
        'ALREADY_IN_TEAM',
        'memberId',
        `${target.user.name} is already in this team`,
      );
    }
    throw err;
  }
  return get(ctx, team.id);
}

export async function changeMemberRole(
  ctx: OrgContext,
  teamId: string,
  memberId: string,
  role: TeamRole,
) {
  const { organization, user } = ctx;
  const team = await repo.findTeamPlain(organization.id, teamId);
  if (!team) throw notFound();
  if (!can(ctx.membership.role, 'teams.administer')) {
    throw new AppError(
      403,
      'TEAM_LEAD_LIMIT',
      'Only an owner or admin can appoint or remove a team lead',
    );
  }
  const row = await repo.findTeamMember(organization.id, team.id, memberId);
  if (!row) throw memberNotInTeam();
  if (row.role === role) return get(ctx, team.id);

  if (role === 'lead') {
    assertCanLead(row.member.role, row.member.user.name, 'role');
    await assertRoomForLead(team.id);
  }
  await prisma.$transaction(async (tx) => {
    if ((await repo.setTeamMemberRole(row.id, row.role, role, tx)) !== 1) throw changedByOther();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'team.member_role_changed',
      resourceType: 'team',
      resourceId: team.id,
      metadata: { team: team.name, name: row.member.user.name, memberId, from: row.role, to: role },
    });
  });
  return get(ctx, team.id);
}

export async function removeMember(ctx: OrgContext, teamId: string, memberId: string) {
  const { organization, user } = ctx;
  const team = await repo.findTeamPlain(organization.id, teamId);
  if (!team) throw notFound();
  const access = await accessTo(ctx, team.id);
  if (!access.manage) throw forbidden();

  const row = await repo.findTeamMember(organization.id, team.id, memberId);
  if (!row) throw memberNotInTeam();
  if (row.role === 'lead' && !access.administer) {
    throw new AppError(403, 'TEAM_LEAD_LIMIT', 'Only an owner or admin can remove a team lead');
  }
  const left = await prisma.$transaction(async (tx) => {
    if ((await repo.removeTeamMember(row.id, row.role, tx)) !== 1) throw changedByOther();
    // Phase C2: they keep the history up to now.
    const kept = await chat.leaveTeamChat(tx, organization.id, team.id, memberId, row.member.userId);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'team.member_removed',
      resourceType: 'team',
      resourceId: team.id,
      metadata: { team: team.name, name: row.member.user.name, memberId, role: row.role },
    });
    return kept;
  });
  chat.announce(organization.id, left);
}
