import type {
  CreateWorkLogInput,
  DeleteWorkLogInput,
  IssueWorkLogsDto,
  UpdateWorkLogInput,
  WorkLogDto,
  WorkLogEditDto,
} from '@work/shared';
import { MAX_WORK_LOG_MINUTES, can, issueKey, todayIn } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { timeReach } from '../accountability/accountability.access';
import * as audit from '../audit/audit.service';
import type { IssueRow } from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import * as repo from './work-logs.repository';

const notFound = () => new AppError(404, 'WORK_LOG_NOT_FOUND', 'Time entry not found');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);
const member = (p: { id: string; user: { name: string } } | null) =>
  p ? { id: p.id, name: p.user.name } : null;

const frozen = (row: IssueRow) => row.project.archivedAt !== null || row.mergedIntoId !== null;

/** Archived projects and merged issues take no time entries. Viewers never log. */
function assertCanLog(ctx: OrgContext, row: IssueRow) {
  if (!can(ctx.membership.role, 'worklogs.log')) throw issues.forbidden();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
}

// ---------- DTOs ----------

/**
 * A person edits their own time. Only owners and admins correct somebody else's entry. Nothing is
 * editable on an archived project or a merged issue.
 */
function toDto(ctx: OrgContext, r: repo.WorkLogRow, row: IssueRow): WorkLogDto {
  const mine = r.memberId === ctx.membership.id;
  const logging = can(ctx.membership.role, 'worklogs.log') && !frozen(row);
  const correction = !mine && logging && can(ctx.membership.role, 'worklogs.correct');
  return {
    id: r.id,
    issueId: r.issueId,
    member: member(r.member),
    workDate: dateOnly(r.workDate),
    minutes: r.minutes,
    note: r.note,
    source: r.source,
    needsReview: r.needsReview,
    edited: r._count.edits > 0,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    canEdit: (mine && logging) || correction,
    isCorrection: correction,
  };
}

// ---------- Checks ----------

function assertDate(ctx: OrgContext, date: string) {
  if (date > todayIn(ctx.organization.timezone)) {
    throw fieldError(422, 'VALIDATION_FAILED', 'workDate', 'Time cannot be logged for a future day');
  }
}

/** One person's day never passes 24 hours. */
async function assertDayFits(
  ctx: OrgContext,
  memberId: string,
  date: string,
  minutes: number,
  exceptId: string | null,
  db: Parameters<typeof repo.sumForDay>[4] = prisma,
) {
  const already = await repo.sumForDay(ctx.organization.id, memberId, toDate(date), exceptId, db);
  if (already + minutes > MAX_WORK_LOG_MINUTES) {
    throw fieldError(
      409,
      'DAY_FULL',
      'minutes',
      'That would make more than 24 hours logged for this day',
    );
  }
}

// ---------- Reads ----------

export async function forIssue(ctx: OrgContext, ref: string): Promise<IssueWorkLogsDto> {
  const row = await issues.loadVisible(ctx, ref);
  const reach = await timeReach(ctx).catch(() => null);
  // Everyone sees their own entries; managers, team leads and admins also see the people they may read.
  const memberIds: string[] | 'all' = reach?.all ? 'all' : [...(reach?.ids ?? [ctx.membership.id])];
  const [logs, total, mine] = await Promise.all([
    repo.listForIssue(ctx.organization.id, row.id, memberIds),
    repo.sumForIssue(ctx.organization.id, row.id),
    repo.sumForIssue(ctx.organization.id, row.id, ctx.membership.id),
  ]);
  const showsOthers = memberIds === 'all' || logs.some((l) => l.memberId !== ctx.membership.id);
  return {
    totalMinutes: total,
    mineMinutes: mine,
    logs: logs.map((l) => toDto(ctx, l, row)),
    showsOthers,
    canLog: can(ctx.membership.role, 'worklogs.log') && !frozen(row),
    estimateHours: row.estimateHours === null ? null : Number(row.estimateHours),
  };
}

/** The entry and its issue, for a caller who can open the issue. Anything else is a 404. */
async function loadLog(ctx: OrgContext, logId: string) {
  if (!UUID.test(logId)) throw notFound();
  const log = await repo.findLog(ctx.organization.id, logId);
  if (!log || log.deletedAt) throw notFound();
  const row = await issues.loadVisible(ctx, log.issueId).catch(() => null);
  if (!row) throw notFound();
  return { log, row };
}

export async function history(ctx: OrgContext, logId: string): Promise<WorkLogEditDto[]> {
  const { log } = await loadLog(ctx, logId);
  if (log.memberId !== ctx.membership.id) {
    const reach = await timeReach(ctx).catch(() => null);
    if (!reach || !(reach.all || (log.memberId && reach.ids.has(log.memberId)))) throw notFound();
  }
  const edits = await repo.listEdits(ctx.organization.id, log.id);
  return edits.map((e) => ({
    id: e.id,
    action: e.action,
    editor: member(e.editor),
    previous: { workDate: dateOnly(e.previousWorkDate), minutes: e.previousMinutes, note: e.previousNote },
    reason: e.reason,
    correction: e.correction,
    createdAt: e.createdAt.toISOString(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for themselves. Never for someone else. */
export async function create(ctx: OrgContext, ref: string, input: CreateWorkLogInput) {
  const row = await issues.loadVisible(ctx, ref);
  assertCanLog(ctx, row);
  const date = input.workDate ?? todayIn(ctx.organization.timezone);
  assertDate(ctx, date);
  const created = await prisma.$transaction(async (tx) => {
    await assertDayFits(ctx, ctx.membership.id, date, input.minutes, null, tx);
    return repo.createLog(
      {
        organizationId: ctx.organization.id,
        issueId: row.id,
        memberId: ctx.membership.id,
        workDate: toDate(date),
        minutes: input.minutes,
        note: input.note ?? null,
        source: 'manual',
      },
      tx,
    );
  });
  return toDto(ctx, created, row);
}

/**
 * Who may change an entry: its owner, or an owner or admin correcting it. A correction needs a
 * reason and is written to the audit log. Returns whether this is a correction.
 */
function assertMayChange(ctx: OrgContext, row: IssueRow, ownerId: string | null, reason?: string) {
  assertCanLog(ctx, row);
  if (ownerId === ctx.membership.id) return false;
  if (!can(ctx.membership.role, 'worklogs.correct')) {
    throw issues.forbidden('Only an admin can correct someone else’s time');
  }
  if (!reason || reason.trim().length < 3) {
    throw fieldError(422, 'REASON_REQUIRED', 'reason', 'Say why you are correcting this entry');
  }
  return true;
}

export async function update(ctx: OrgContext, logId: string, input: UpdateWorkLogInput) {
  const { log, row } = await loadLog(ctx, logId);
  const correction = assertMayChange(ctx, row, log.memberId, input.reason);
  const reason = input.reason?.trim() || null;

  const next = {
    minutes: input.minutes ?? log.minutes,
    workDate: input.workDate ?? dateOnly(log.workDate),
    note: input.note === undefined ? log.note : input.note,
  };
  const changed =
    next.minutes !== log.minutes ||
    next.workDate !== dateOnly(log.workDate) ||
    next.note !== log.note;
  // The owner fixing a flagged entry (or keeping it as it is) clears the flag. An admin's correction does not.
  const clearsFlag = !correction && log.needsReview && (changed || input.confirm === true);
  if (!changed && !clearsFlag) return toDto(ctx, log, row);
  if (changed) assertDate(ctx, next.workDate);

  const key = issueKey(row.project.key, row.number);
  const saved = await prisma.$transaction(async (tx) => {
    if (changed) {
      await assertDayFits(ctx, log.memberId ?? ctx.membership.id, next.workDate, next.minutes, log.id, tx);
    }
    await repo.insertEdit(
      {
        organizationId: ctx.organization.id,
        workLogId: log.id,
        editorId: ctx.membership.id,
        action: changed ? 'edited' : 'confirmed',
        previousWorkDate: log.workDate,
        previousMinutes: log.minutes,
        previousNote: log.note,
        reason,
        correction,
      },
      tx,
    );
    const updated = await repo.updateLog(
      log.id,
      {
        minutes: next.minutes,
        workDate: toDate(next.workDate),
        note: next.note,
        ...(clearsFlag ? { needsReview: false } : {}),
      },
      tx,
    );
    if (correction) {
      await audit.record(tx, {
        organizationId: ctx.organization.id,
        actorId: ctx.user.id,
        action: 'work_log.corrected',
        resourceType: 'work_log',
        resourceId: log.id,
        metadata: {
          key,
          title: row.title,
          ownerId: log.memberId,
          ownerName: log.member?.user.name ?? null,
          reason,
          before: { workDate: dateOnly(log.workDate), minutes: log.minutes, note: log.note },
          after: { workDate: next.workDate, minutes: next.minutes, note: next.note },
        },
      });
    }
    return updated;
  });
  return toDto(ctx, saved, row);
}

/** A soft delete: the entry disappears from totals and timesheets, its history keeps what it held. */
export async function remove(ctx: OrgContext, logId: string, input: DeleteWorkLogInput) {
  const { log, row } = await loadLog(ctx, logId);
  const correction = assertMayChange(ctx, row, log.memberId, input.reason);
  const reason = input.reason?.trim() || null;
  const key = issueKey(row.project.key, row.number);
  await prisma.$transaction(async (tx) => {
    await repo.insertEdit(
      {
        organizationId: ctx.organization.id,
        workLogId: log.id,
        editorId: ctx.membership.id,
        action: 'deleted',
        previousWorkDate: log.workDate,
        previousMinutes: log.minutes,
        previousNote: log.note,
        reason,
        correction,
      },
      tx,
    );
    await repo.updateLog(log.id, { deletedAt: new Date(), needsReview: false }, tx);
    if (correction) {
      await audit.record(tx, {
        organizationId: ctx.organization.id,
        actorId: ctx.user.id,
        action: 'work_log.corrected',
        resourceType: 'work_log',
        resourceId: log.id,
        metadata: {
          key,
          title: row.title,
          ownerId: log.memberId,
          ownerName: log.member?.user.name ?? null,
          reason,
          deleted: true,
          before: { workDate: dateOnly(log.workDate), minutes: log.minutes, note: log.note },
        },
      });
    }
  });
}
