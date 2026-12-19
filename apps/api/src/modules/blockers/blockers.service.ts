import type {
  BlockerDto,
  BlockerGroupDto,
  BlockerListDto,
  BlockerListQuery,
  BlockerSummaryDto,
  BlockerSummaryQuery,
  IssueBlockersDto,
  RaiseBlockerInput,
  ResolveBlockerInput,
} from '@work/shared';
import {
  MAX_OPEN_BLOCKERS_PER_ISSUE,
  OUTBOX_BLOCKER_RAISED,
  OUTBOX_BLOCKER_RESOLVED,
  ageHours,
  can,
  issueKey,
  scopeFor,
} from '@work/shared';
import { relayOutboxEvent } from '../../jobs/outbox';
import { AppError, fieldError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as events from '../accountability/accountability.events';
import * as audit from '../audit/audit.service';
import * as issues from '../issues/issues.service';
import * as repo from './blockers.repository';

const notFound = () => new AppError(404, 'BLOCKER_NOT_FOUND', 'Blocker not found');

const member = (p: { id: string; user: { name: string } } | null) =>
  p ? { id: p.id, name: p.user.name } : null;

// ---------- Permissions and DTOs ----------

/**
 * Who resolves: owners and admins; the person who raised it; the assignee of the blocked issue;
 * and the project's own manager or owner. Nobody can resolve in a read-only (archived or merged)
 * issue, or a blocker that is already resolved.
 */
function mayResolve(ctx: OrgContext, b: repo.BlockerRow) {
  const scope = scopeFor(ctx.membership.role, 'blockers.resolve');
  if (!scope || b.resolvedAt !== null) return false;
  if (b.issue.project.archivedAt || b.issue.mergedIntoId) return false;
  if (scope === 'all') return true;
  const me = ctx.membership.id;
  return b.raisedBy?.id === me || b.issue.assignee?.id === me || issues.runsProject(ctx, b.issue.project);
}

function toDto(ctx: OrgContext, b: repo.BlockerRow, visible: Set<string>, now: Date): BlockerDto {
  const blocking = b.blockingIssue && visible.has(b.blockingIssue.id) ? b.blockingIssue : null;
  return {
    id: b.id,
    issue: {
      id: b.issue.id,
      key: issueKey(b.issue.project.key, b.issue.number),
      title: b.issue.title,
      project: { id: b.issue.project.id, key: b.issue.project.key, name: b.issue.project.name },
      status: b.issue.status,
      assignee: member(b.issue.assignee),
    },
    reason: b.reason,
    raisedBy: member(b.raisedBy),
    raisedAt: b.raisedAt.toISOString(),
    ageHours: ageHours(b.raisedAt, b.resolvedAt ?? now),
    blockingIssue: blocking
      ? {
          id: blocking.id,
          key: issueKey(blocking.project.key, blocking.number),
          title: blocking.title,
          status: blocking.status,
        }
      : null,
    resolvedBy: member(b.resolvedBy),
    resolvedAt: b.resolvedAt?.toISOString() ?? null,
    resolutionNote: b.resolutionNote,
    canResolve: mayResolve(ctx, b),
  };
}

async function dtos(ctx: OrgContext, rows: repo.BlockerRow[], now = new Date()) {
  const ids = rows.flatMap((r) => (r.blockingIssue ? [r.blockingIssue.id] : []));
  const visible = await repo.visibleIssueIds(
    ctx.organization.id,
    [...new Set(ids)],
    ctx.membership.role,
    ctx.membership.id,
  );
  return rows.map((r) => toDto(ctx, r, visible, now));
}

// ---------- On the issue ----------

export async function forIssue(ctx: OrgContext, ref: string): Promise<IssueBlockersDto> {
  const issue = await issues.loadVisible(ctx, ref);
  const rows = await repo.listForIssue(ctx.organization.id, issue.id);
  const list = await dtos(ctx, rows);
  const open = list.filter((b) => b.resolvedAt === null).sort((a, b) => b.ageHours - a.ageHours);
  const done = list.filter((b) => b.resolvedAt !== null);
  return {
    blocked: open.length > 0,
    openCount: open.length,
    blockers: [...open, ...done],
    canRaise:
      can(ctx.membership.role, 'blockers.raise') &&
      issue.project.archivedAt === null &&
      issue.mergedIntoId === null,
  };
}

export async function raise(ctx: OrgContext, ref: string, input: RaiseBlockerInput) {
  const issue = await issues.loadForEdit(ctx, ref);
  if (!can(ctx.membership.role, 'blockers.raise')) throw issues.forbidden();
  if ((await repo.countOpen(ctx.organization.id, issue.id)) >= MAX_OPEN_BLOCKERS_PER_ISSUE) {
    throw new AppError(
      409,
      'TOO_MANY_BLOCKERS',
      `An issue can have at most ${MAX_OPEN_BLOCKERS_PER_ISSUE} open blockers`,
    );
  }
  let blockingIssueId: string | null = null;
  if (input.blockingIssueId) {
    if (input.blockingIssueId === issue.id) {
      throw fieldError(422, 'VALIDATION_FAILED', 'blockingIssueId', 'An issue cannot block itself');
    }
    // An issue the caller cannot open is refused exactly like one that does not exist.
    const other = await issues.loadVisible(ctx, input.blockingIssueId).catch(() => null);
    if (!other) {
      throw fieldError(422, 'VALIDATION_FAILED', 'blockingIssueId', 'Choose an issue you can open');
    }
    blockingIssueId = other.id;
  }
  const key = issueKey(issue.project.key, issue.number);
  const { id, eventId } = await prisma.$transaction(async (tx) => {
    const created = await repo.create(
      {
        organizationId: ctx.organization.id,
        issueId: issue.id,
        reason: input.reason,
        raisedById: ctx.membership.id,
        blockingIssueId,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'blocker.raised',
      resourceType: 'issue',
      resourceId: issue.id,
      metadata: { key, title: issue.title, blockerId: created.id, reason: input.reason, blockingIssueId },
    });
    const eventId = await events.emit(tx, ctx.organization.id, {
      type: OUTBOX_BLOCKER_RAISED,
      payload: {
        organizationId: ctx.organization.id,
        issueId: issue.id,
        actorId: ctx.membership.id,
        blockerId: created.id,
      },
    });
    return { id: created.id, eventId };
  });
  await relayOutboxEvent(eventId);
  const row = await repo.findOne(ctx.organization.id, issue.id, id);
  return (await dtos(ctx, [row!]))[0]!;
}

export async function resolve(
  ctx: OrgContext,
  ref: string,
  blockerId: string,
  input: ResolveBlockerInput,
) {
  const issue = await issues.loadVisible(ctx, ref);
  if (issue.project.archivedAt) throw issues.archivedError();
  if (issue.mergedIntoId) throw issues.mergedError();
  if (!/^[0-9a-f-]{36}$/i.test(blockerId)) throw notFound();
  const blocker = await repo.findOne(ctx.organization.id, issue.id, blockerId);
  if (!blocker) throw notFound();
  if (blocker.resolvedAt) {
    throw new AppError(409, 'BLOCKER_RESOLVED', 'This blocker was already resolved');
  }
  if (!mayResolve(ctx, blocker)) {
    throw issues.forbidden('Only the person who raised it, the assignee, the project manager or an admin can resolve a blocker');
  }
  const key = issueKey(issue.project.key, issue.number);
  const eventId = await prisma.$transaction(async (tx) => {
    const changed = await repo.resolveIfOpen(
      ctx.organization.id,
      blocker.id,
      { resolvedById: ctx.membership.id, resolvedAt: new Date(), resolutionNote: input.note },
      tx,
    );
    if (changed === 0) {
      throw new AppError(409, 'BLOCKER_RESOLVED', 'This blocker was already resolved');
    }
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'blocker.resolved',
      resourceType: 'issue',
      resourceId: issue.id,
      metadata: { key, title: issue.title, blockerId: blocker.id, note: input.note },
    });
    return events.emit(tx, ctx.organization.id, {
      type: OUTBOX_BLOCKER_RESOLVED,
      payload: {
        organizationId: ctx.organization.id,
        issueId: issue.id,
        actorId: ctx.membership.id,
        blockerId: blocker.id,
      },
    });
  });
  await relayOutboxEvent(eventId);
  const row = await repo.findOne(ctx.organization.id, issue.id, blocker.id);
  return (await dtos(ctx, [row!]))[0]!;
}

// ---------- Dashboard ----------

const whereFor = (ctx: OrgContext, q: repo.DashboardFilter, now: Date) =>
  repo.dashboardWhere(ctx.organization.id, ctx.membership.role, ctx.membership.id, q, now);

/**
 * Blockers per project or per person (the person whose issue is held up). Groups are listed
 * alphabetically and carry no ranking: this finds stuck work, it does not compare people.
 */
export async function summary(ctx: OrgContext, q: BlockerSummaryQuery): Promise<BlockerSummaryDto> {
  const now = new Date();
  const rows = await repo.summaryRows(whereFor(ctx, q, now));
  const groups = new Map<string, BlockerGroupDto>();
  for (const r of rows) {
    const key = q.groupBy === 'project' ? r.issue.project.id : (r.issue.assignee?.id ?? 'none');
    const label =
      q.groupBy === 'project'
        ? `${r.issue.project.name} (${r.issue.project.key})`
        : (r.issue.assignee?.user.name ?? 'Unassigned');
    const age = ageHours(r.raisedAt, r.resolvedAt ?? now);
    const g = groups.get(key) ?? { key, label, openCount: 0, oldestAgeHours: null };
    // `openCount` counts the blockers in the selected state (open by default).
    g.openCount += 1;
    g.oldestAgeHours = g.oldestAgeHours === null ? age : Math.max(g.oldestAgeHours, age);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
  return { groupBy: q.groupBy, groups: list, openTotal: list.reduce((n, g) => n + g.openCount, 0) };
}

export async function list(ctx: OrgContext, q: BlockerListQuery): Promise<BlockerListDto> {
  const now = new Date();
  const { skip, take } = skipTake(q.page, q.pageSize);
  const { rows, total } = await repo.listDashboard(whereFor(ctx, q, now), skip, take);
  return pageOf(await dtos(ctx, rows, now), total, q.page, q.pageSize);
}
