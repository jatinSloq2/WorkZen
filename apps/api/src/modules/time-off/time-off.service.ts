import type { Prisma } from '@prisma/client';
import type {
  DecideTimeOffInput,
  RequestTimeOffInput,
  TimeOffDto,
  TimeOffListQuery,
} from '@work/shared';
import { MAX_TIME_OFF_LIST } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { dateOf, isoOf } from '../holidays/holidays.repository';
import * as notify from '../notifications/notifications.events';
import * as repo from './time-off.repository';

const notFound = () => new AppError(404, 'TIME_OFF_NOT_FOUND', 'Time off entry not found');

/** Whose requests the caller may decide. `all` is owner and admin; otherwise a set of member ids. */
export type ApprovalScope = { all: boolean; ids: Set<string> };

export async function approvalScope(ctx: OrgContext): Promise<ApprovalScope> {
  const { role, id: me } = ctx.membership;
  if (role === 'owner' || role === 'admin') return { all: true, ids: new Set() };
  if (role === 'viewer') return { all: false, ids: new Set() };
  const orgId = ctx.organization.id;
  // A reporting manager may hold any role. Leading a team counts only for the team lead role.
  const [reports, led] = await Promise.all([
    repo.reportIds(orgId, me),
    role === 'team_lead' ? repo.ledMemberIds(orgId, me) : Promise.resolve([]),
  ]);
  const ids = new Set([...reports, ...led]);
  ids.delete(me); // nobody but owner and admin decides their own request
  return { all: false, ids };
}

const reaches = (scope: ApprovalScope, memberId: string) => scope.all || scope.ids.has(memberId);

function toDto(row: repo.TimeOffRow, ctx: OrgContext, scope: ApprovalScope): TimeOffDto {
  const own = row.memberId === ctx.membership.id;
  return {
    id: row.id,
    member: { id: row.member.id, name: row.member.user.name },
    startDate: isoOf(row.startDate),
    endDate: isoOf(row.endDate),
    halfDay: row.halfDay,
    type: row.type,
    status: row.status,
    reason: row.reason,
    approver: row.approver ? { id: row.approver.id, name: row.approver.user.name } : null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    canDecide: row.status === 'pending' && reaches(scope, row.memberId),
    canCancel: own || reaches(scope, row.memberId),
  };
}

export async function list(ctx: OrgContext, query: TimeOffListQuery) {
  const orgId = ctx.organization.id;
  const me = ctx.membership.id;
  const scope = await approvalScope(ctx);

  // Which people's entries the caller may see at all.
  let memberFilter: Prisma.StringFilter | string | undefined;
  if (query.scope === 'mine') {
    memberFilter = me;
  } else if (query.scope === 'review') {
    memberFilter = scope.all ? { not: me } : { in: [...scope.ids] };
  } else if (!scope.all) {
    memberFilter = { in: [me, ...scope.ids] };
  }

  const where: Prisma.TimeOffEntryWhereInput = {
    organizationId: orgId,
    ...(memberFilter !== undefined ? { memberId: memberFilter } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.from ? { endDate: { gte: dateOf(query.from) } } : {}),
    ...(query.to ? { startDate: { lte: dateOf(query.to) } } : {}),
  };
  const rows = await repo.listEntries(
    query.memberId ? { AND: [where, { memberId: query.memberId }] } : where,
    MAX_TIME_OFF_LIST,
  );
  return { entries: rows.map((r) => toDto(r, ctx, scope)) };
}

export async function request(ctx: OrgContext, input: RequestTimeOffInput) {
  const { organization, user, membership } = ctx;
  const start = dateOf(input.startDate);
  const end = dateOf(input.endDate);
  if (await repo.findOverlap(organization.id, membership.id, start, end)) {
    throw fieldError(
      409,
      'TIME_OFF_OVERLAP',
      'startDate',
      'You already have time off requested or approved on some of these days',
    );
  }
  const scope = await approvalScope(ctx);
  // Phase 8B: who will be asked, and the event that tells them, relayed after the commit.
  const approverIds = await notify.approverIdsFor(organization.id, membership.id);
  const outboxIds: string[] = [];
  const dto = await prisma.$transaction(async (tx) => {
    const row = await repo.createEntry(
      {
        organizationId: organization.id,
        memberId: membership.id,
        startDate: start,
        endDate: end,
        halfDay: input.halfDay,
        type: input.type,
        reason: input.reason ?? null,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'time_off.requested',
      resourceType: 'time_off',
      resourceId: row.id,
      metadata: { start: input.startDate, end: input.endDate, type: input.type },
    });
    outboxIds.push(
      ...(await notify.recordTimeOffRequested(tx, {
        organizationId: organization.id,
        actorId: membership.id,
        entryId: row.id,
        memberId: membership.id,
        approverIds,
        startDate: input.startDate,
        endDate: input.endDate,
      })),
    );
    return toDto(row, ctx, scope);
  });
  await notify.relayEvents(outboxIds);
  return dto;
}

/** An entry the caller may neither see nor decide gets the same 404 as one that does not exist. */
async function visibleEntry(ctx: OrgContext, entryId: string) {
  const row = await repo.findEntry(ctx.organization.id, entryId);
  const scope = await approvalScope(ctx);
  if (!row || (row.memberId !== ctx.membership.id && !reaches(scope, row.memberId))) {
    throw notFound();
  }
  return { row, scope };
}

export async function decide(ctx: OrgContext, entryId: string, input: DecideTimeOffInput) {
  const { organization, user, membership } = ctx;
  const { row, scope } = await visibleEntry(ctx, entryId);
  if (!reaches(scope, row.memberId)) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot decide your own time off');
  }
  if (row.status !== 'pending') {
    throw new AppError(409, 'TIME_OFF_DECIDED', `This request was already ${row.status}`);
  }
  const outboxIds: string[] = []; // Phase 8B
  const dto = await prisma.$transaction(async (tx) => {
    const updated = await repo.decideEntry(
      row.id,
      {
        status: input.decision,
        approverId: membership.id,
        decidedAt: new Date(),
        decisionNote: input.note ?? null,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: input.decision === 'approved' ? 'time_off.approved' : 'time_off.rejected',
      resourceType: 'time_off',
      resourceId: row.id,
      metadata: {
        member: row.member.user.name,
        start: isoOf(row.startDate),
        end: isoOf(row.endDate),
      },
    });
    outboxIds.push(
      ...(await notify.recordTimeOffDecided(tx, {
        organizationId: organization.id,
        actorId: membership.id,
        entryId: row.id,
        memberId: row.memberId,
        decision: input.decision,
        startDate: isoOf(row.startDate),
        endDate: isoOf(row.endDate),
      })),
    );
    return toDto(updated, ctx, scope);
  });
  await notify.relayEvents(outboxIds);
  return dto;
}

export async function cancel(ctx: OrgContext, entryId: string) {
  const { organization, user, membership } = ctx;
  const { row } = await visibleEntry(ctx, entryId);
  // visibleEntry already limits this to the person themselves or someone who reaches them.
  await prisma.$transaction(async (tx) => {
    await repo.deleteEntry(row.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'time_off.cancelled',
      resourceType: 'time_off',
      resourceId: row.id,
      metadata: {
        member: row.member.user.name,
        start: isoOf(row.startDate),
        end: isoOf(row.endDate),
        status: row.status,
        byOwner: row.memberId === membership.id,
      },
    });
  });
}
