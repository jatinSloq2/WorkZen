import type { StopTimerInput, TimerDto, TimerStateDto, WorkLogDto } from '@work/shared';
import {
  AUTOSTOP_AFTER_HOURS,
  AUTOSTOP_AFTER_MINUTES,
  AUTOSTOP_AFTER_MS,
  MAX_WORK_LOG_MINUTES,
  can,
  elapsedMinutes,
  issueKey,
  workDateOf,
} from '@work/shared';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as issues from '../issues/issues.service';
import * as workLogsRepo from '../work-logs/work-logs.repository';
import * as repo from './timers.repository';

const running = (key?: string) =>
  new AppError(
    409,
    'TIMER_RUNNING',
    key ? `A timer is already running on ${key}. Stop it first` : 'A timer is already running. Stop it first',
  );

function toDto(t: repo.TimerRow): TimerDto {
  return {
    id: t.id,
    issue: { id: t.issue.id, key: issueKey(t.issue.project.key, t.issue.number), title: t.issue.title },
    startedAt: t.startedAt.toISOString(),
    autoStopAt: new Date(t.startedAt.getTime() + AUTOSTOP_AFTER_MS).toISOString(),
  };
}

export async function state(ctx: OrgContext): Promise<TimerStateDto> {
  const [timer, needsReviewCount] = await Promise.all([
    repo.findMine(ctx.organization.id, ctx.membership.id),
    workLogsRepo.countNeedsReview(ctx.organization.id, ctx.membership.id),
  ]);
  return { timer: timer ? toDto(timer) : null, needsReviewCount, autoStopHours: AUTOSTOP_AFTER_HOURS };
}

/**
 * Starts the caller's timer on an issue they can open. One running timer per person: the database
 * holds a unique key on the member, so two simultaneous starts leave exactly one timer (the other
 * request gets a 409). Not on archived projects, merged issues, or for viewers.
 */
export async function start(ctx: OrgContext, issueId: string): Promise<TimerStateDto> {
  const row = await issues.loadVisible(ctx, issueId);
  if (!can(ctx.membership.role, 'worklogs.log')) throw issues.forbidden();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();

  const existing = await repo.findMine(ctx.organization.id, ctx.membership.id);
  if (existing) throw running(issueKey(existing.issue.project.key, existing.issue.number));
  try {
    await repo.create({
      organizationId: ctx.organization.id,
      memberId: ctx.membership.id,
      issueId: row.id,
    });
  } catch (err) {
    // The unique key on member_id: another start got in between the check and the insert.
    if (isUniqueViolation(err)) throw running();
    throw err;
  }
  return state(ctx);
}

/**
 * Stops the caller's timer and creates a work log booked on the day it started (organization time
 * zone). The time is elapsed real time, so midnight and daylight saving changes do not matter.
 * A timer that already passed 12 hours (the worker has not noticed yet) records the limit and is
 * flagged like an auto-stopped one. Stopping is allowed even if the project was archived since:
 * the time was really spent.
 */
export async function stop(ctx: OrgContext, input: StopTimerInput): Promise<{
  workLog: WorkLogDto;
  state: TimerStateDto;
}> {
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const timer = await repo.findMine(ctx.organization.id, ctx.membership.id, tx);
    if (!timer) throw new AppError(404, 'NO_TIMER', 'No timer is running');
    // Whoever deletes the row first wins: a second stop (or the worker) finds nothing to delete.
    if ((await repo.remove(timer.id, ctx.membership.id, tx)) === 0) {
      throw new AppError(409, 'TIMER_CHANGED', 'The timer was already stopped');
    }
    const elapsed = elapsedMinutes(timer.startedAt, now);
    const over = elapsed > AUTOSTOP_AFTER_MINUTES;
    const minutes = Math.min(Math.max(elapsed, 1), over ? AUTOSTOP_AFTER_MINUTES : MAX_WORK_LOG_MINUTES);
    return workLogsRepo.createLog(
      {
        organizationId: ctx.organization.id,
        issueId: timer.issueId,
        memberId: ctx.membership.id,
        workDate: new Date(`${workDateOf(timer.startedAt, ctx.organization.timezone)}T00:00:00.000Z`),
        minutes,
        note: input.note ?? null,
        source: 'timer',
        needsReview: over,
      },
      tx,
    );
  });
  const row = await issues.loadVisible(ctx, created.issueId).catch(() => null);
  const mine = created.memberId === ctx.membership.id;
  const workLog: WorkLogDto = {
    id: created.id,
    issueId: created.issueId,
    member: created.member ? { id: created.member.id, name: created.member.user.name } : null,
    workDate: created.workDate.toISOString().slice(0, 10),
    minutes: created.minutes,
    note: created.note,
    source: created.source,
    needsReview: created.needsReview,
    edited: false,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
    canEdit: mine && row !== null && row.project.archivedAt === null && row.mergedIntoId === null,
    isCorrection: false,
  };
  return { workLog, state: await state(ctx) };
}

/** Throws the running timer away without logging anything (started by mistake). */
export async function discard(ctx: OrgContext): Promise<TimerStateDto> {
  const timer = await repo.findMine(ctx.organization.id, ctx.membership.id);
  if (!timer) throw new AppError(404, 'NO_TIMER', 'No timer is running');
  await repo.remove(timer.id, ctx.membership.id);
  return state(ctx);
}
