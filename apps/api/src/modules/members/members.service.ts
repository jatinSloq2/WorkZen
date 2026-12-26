import type { Prisma } from '@prisma/client';
import type { MemberDto, MemberListQuery, Role } from '@work/shared';
import { assignableRoles, can, canLeadTeam, canManageRole, canOwnProject } from '@work/shared';
import { AppError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as integrations from '../integrations/integrations.lifecycle';
import { countLiveProjectsRunBy } from '../projects/projects.repository';
import * as repo from './members.repository';

type Row = NonNullable<Awaited<ReturnType<typeof repo.findMember>>>;

const forbidden = (code: string, message: string) => new AppError(403, code, message);
const notFound = () => new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found');
const changedByOther = () =>
  new AppError(409, 'CONFLICT', 'This member was changed by someone else. Refresh and try again');

export const toMemberDto = (row: Row, showEmail: boolean): MemberDto => ({
  id: row.id,
  userId: row.userId,
  name: row.user.name,
  email: showEmail ? row.user.email : null,
  role: row.role,
  joinedAt: row.joinedAt.toISOString(),
});

function orderFor(query: MemberListQuery): Prisma.OrganizationMemberOrderByWithRelationInput[] {
  const { sort, order } = query;
  if (sort === 'role') return [{ role: order }, { user: { name: 'asc' } }, { id: 'asc' }];
  if (sort === 'joined') return [{ joinedAt: order }, { id: 'asc' }];
  return [{ user: { name: order } }, { id: 'asc' }];
}

export async function list(ctx: OrgContext, query: MemberListQuery) {
  const { organization, membership } = ctx;
  const showEmail = can(membership.role, 'members.manage');

  // People who cannot see emails must not be able to search by them either.
  const search: Prisma.UserWhereInput | undefined = query.q
    ? {
        OR: [
          { name: { contains: query.q } },
          ...(showEmail ? [{ email: { contains: query.q } }] : []),
        ],
      }
    : undefined;

  const { rows, total } = await repo.listMembers(
    {
      organizationId: organization.id,
      ...(query.role ? { role: query.role } : {}),
      ...(search ? { user: search } : {}),
    },
    orderFor(query),
    skipTake(query.page, query.pageSize),
  );
  return pageOf(
    rows.map((r) => toMemberDto(r, showEmail)),
    total,
    query.page,
    query.pageSize,
  );
}

/**
 * Every project has an accountable owner. Someone who owns or manages a live project cannot be
 * removed, or moved to a role that cannot run projects, until it has been handed over.
 */
async function assertRunsNoProjects(
  organizationId: string,
  memberId: string,
  name: string,
  db?: Prisma.TransactionClient,
) {
  const count = await countLiveProjectsRunBy(organizationId, memberId, db);
  if (count > 0) {
    throw new AppError(
      409,
      'MEMBER_RUNS_PROJECTS',
      `${name} owns or manages ${count} active project${count === 1 ? '' : 's'}. Hand them over first`,
    );
  }
}

export async function changeRole(ctx: OrgContext, memberId: string, role: Role) {
  const { organization, membership, user } = ctx;
  const target = await repo.findMember(organization.id, memberId);
  if (!target) throw notFound();

  if (target.userId === user.id) {
    throw forbidden('SELF_ROLE_CHANGE', 'You cannot change your own role');
  }
  if (!canManageRole(membership.role, target.role)) {
    throw forbidden('FORBIDDEN', 'You do not have permission to change this member');
  }
  if (!assignableRoles(membership.role).includes(role)) {
    throw forbidden('ROLE_NOT_ASSIGNABLE', 'You cannot give someone that role');
  }
  if (target.role === role) return toMemberDto(target, true);
  if (!canOwnProject(role))
    await assertRunsNoProjects(organization.id, target.id, target.user.name);

  await prisma.$transaction(async (tx) => {
    if ((await repo.compareAndSetRole(organization.id, target.id, target.role, role, tx)) !== 1) {
      throw changedByOther();
    }
    // Someone who can no longer run a team stops leading the ones they led.
    if (!canLeadTeam(role)) await repo.demoteTeamLeads(organization.id, target.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'member.role_changed',
      resourceType: 'member',
      resourceId: target.id,
      metadata: { userId: target.userId, name: target.user.name, from: target.role, to: role },
    });
  });
  return toMemberDto({ ...target, role }, true);
}

/**
 * Removes someone, or lets a person leave on their own.
 * The owner can do neither: ownership has to be transferred first.
 */
export async function remove(ctx: OrgContext, memberId: string, within?: Prisma.TransactionClient) {
  const { organization, membership, user } = ctx;
  const target = await repo.findMember(organization.id, memberId, within);
  if (!target) throw notFound();

  const leaving = target.userId === user.id;
  if (leaving) {
    if (target.role === 'owner') {
      throw new AppError(
        409,
        'OWNER_MUST_TRANSFER',
        'Transfer ownership to someone else before you leave',
      );
    }
  } else {
    if (!can(membership.role, 'members.manage') || !canManageRole(membership.role, target.role)) {
      throw forbidden('FORBIDDEN', 'You do not have permission to remove this member');
    }
  }

  await assertRunsNoProjects(organization.id, target.id, target.user.name, within);

  const write = async (tx: Prisma.TransactionClient) => {
    // Phase I0: before the delete, which would forget who made each connection.
    await integrations.disableForMember(tx, {
      organizationId: organization.id,
      memberId: target.id,
      memberName: target.user.name,
      actorId: user.id,
    });
    if ((await repo.deleteMember(organization.id, target.id, target.role, tx)) !== 1) {
      throw changedByOther();
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: leaving ? 'member.left' : 'member.removed',
      resourceType: 'member',
      resourceId: target.id,
      metadata: { userId: target.userId, name: target.user.name, role: target.role },
    });
  };
  // Phase 13B: offboarding hands over the person's work and removes them in ONE transaction, so
  // it passes its own. Everyone else gets a transaction of their own, as before.
  if (within) await write(within);
  else await prisma.$transaction(write);
}

/** Demotes the owner to admin and promotes the target, in one transaction. */
export async function transferOwnership(ctx: OrgContext, memberId: string) {
  const { organization, membership, user } = ctx;
  const target = await repo.findMember(organization.id, memberId);
  if (!target) throw notFound();
  if (target.userId === user.id) {
    throw new AppError(422, 'ALREADY_OWNER', 'You already own this workspace');
  }

  await prisma.$transaction(async (tx) => {
    const demoted = await repo.compareAndSetRole(
      organization.id,
      membership.id,
      'owner',
      'admin',
      tx,
    );
    const promoted = await repo.compareAndSetRole(
      organization.id,
      target.id,
      target.role,
      'owner',
      tx,
    );
    if (demoted !== 1 || promoted !== 1) throw changedByOther();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'ownership.transferred',
      resourceType: 'member',
      resourceId: target.id,
      metadata: {
        from: { userId: user.id, name: user.name },
        to: { userId: target.userId, name: target.user.name },
      },
    });
  });
}
