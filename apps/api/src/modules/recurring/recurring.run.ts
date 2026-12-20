import type { Prisma } from '@prisma/client';
import {
  MAX_HIERARCHY_DEPTH,
  MAX_TEMPLATE_ISSUES,
  RECURRING_MAX_FAILURES,
  OUTBOX_RECURRING_AUTO_PAUSED,
  can,
  nextPeriodAfter,
  type IssueTemplateNodeDto,
  type RecurringAutoPausedEvent,
  type RecurringPeriod,
} from '@work/shared';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import * as audit from '../audit/audit.service';
import { createIssuesFromTemplate } from '../issue-templates/issue-templates.use.service';
import * as templatesRepo from '../issue-templates/issue-templates.repository';
import { treeOf } from '../issue-templates/issue-templates.service';
import { seesProject } from '../issues/issues.service';
import { findMember } from '../members/members.repository';
import * as notify from '../notifications/notifications.events';
import { relayOutboxEvent } from '../../jobs/outbox';
import { scheduleOf } from './recurring.mapping';
import type { RuleRow } from './recurring.repository';

type Db = Prisma.TransactionClient;

/**
 * The one path that turns a due period into an issue. The worker job and "run now" both call
 * `runPeriod`, so a manual run is checked, recorded and audited exactly like a scheduled one.
 *
 * Order for one period, in ONE transaction: insert the `recurring_runs` row FIRST (its unique key
 * on (rule, period key) is the guard: a duplicate-key error means someone else already handled the
 * period and nothing else happens), then createIssuesFromTemplate with that transaction, then the
 * run and the rule are updated. Nothing is sent inside the transaction; the outbox rows it wrote
 * are relayed after the commit.
 */

export type RunSource = 'schedule' | 'manual';

export type RunOutcome =
  | { result: 'created'; runId: string; issueKey: string; reason: string | null }
  /** The period already had a run (another worker, an earlier pass, or "run now"). */
  | { result: 'duplicate' }
  /** The rule changed while this pass was working; nothing was written. */
  | { result: 'stale' }
  | { result: 'failed'; reason: string; paused: boolean };

/** The rule changed (or was handled) while a pass was working: the transaction is abandoned. */
class Stale extends Error {}
/** The guard insert hit the unique key: the period already has a run. */
class Duplicate extends Error {}

/** A problem with the rule's surroundings. `pause` means it will not fix itself: stop the rule. */
class Blocked extends Error {
  constructor(
    message: string,
    readonly pause: boolean,
  ) {
    super(message);
  }
}

const cut = (text: string, max = 480) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const reasonOf = (err: unknown) =>
  err instanceof AppError || err instanceof Blocked
    ? cut(err.message)
    : 'The task could not be created because of an unexpected error';

function nodes(node: IssueTemplateNodeDto, level: number): { count: number; depth: number } {
  return node.children.reduce(
    (acc, child) => {
      const sub = nodes(child, level + 1);
      return { count: acc.count + sub.count, depth: Math.max(acc.depth, sub.depth) };
    },
    { count: 1, depth: level },
  );
}

type Checked = {
  creator: { memberId: string; userId: string };
  templateId: string;
  /** The assignee to ask for, or null; `assigneeNote` says why a chosen one is left out. */
  assigneeId: string | null;
  assigneeNote: string | null;
  reviewerId: string | null;
  reviewerNote: string | null;
};

/**
 * Everything createIssueWithin does not check, read before the transaction: the project, the
 * rule's creator, the template, the size of its tree, and who may really be assigned or review.
 * A rule never runs as someone who has lost access.
 */
export async function preflight(rule: RuleRow): Promise<Checked> {
  const organizationId = rule.organizationId;

  const project = await prisma.project.findFirst({
    where: { id: rule.projectId, organizationId },
    select: { id: true, archivedAt: true },
  });
  if (!project) throw new Blocked('The project no longer exists', true);
  if (project.archivedAt) throw new Blocked('The project is archived', true);

  if (!rule.createdById) {
    throw new Blocked('The person who created this rule is no longer in the workspace', true);
  }
  const creator = await findMember(organizationId, rule.createdById);
  if (!creator) {
    throw new Blocked('The person who created this rule is no longer in the workspace', true);
  }
  if (!can(creator.role, 'issues.create')) {
    throw new Blocked(`${creator.user.name} can no longer create issues`, true);
  }
  if (!(await seesProject(organizationId, project.id, creator))) {
    throw new Blocked(`${creator.user.name} can no longer see the project`, true);
  }

  const template = await templatesRepo.findLive(organizationId, rule.templateId);
  if (!template) throw new Blocked('The template was deleted', true);
  if (template.scope === 'projects' && !template.projects.some((l) => l.projectId === project.id)) {
    throw new Blocked('The template is no longer available in this project', true);
  }
  const size = nodes(treeOf(template), 1);
  if (size.count > MAX_TEMPLATE_ISSUES) {
    throw new Blocked(`The template now creates more than ${MAX_TEMPLATE_ISSUES} issues`, false);
  }
  if (size.depth > MAX_HIERARCHY_DEPTH) {
    throw new Blocked(`The template is nested more than ${MAX_HIERARCHY_DEPTH} levels deep`, false);
  }

  // The fixed assignee and reviewer: only while they are still members who can do the work. If
  // not, the issue is created without them and the run says why.
  let assigneeId: string | null = null;
  let assigneeNote: string | null = null;
  if (rule.assigneeId) {
    const member = await findMember(organizationId, rule.assigneeId);
    if (!member) assigneeNote = 'The fixed assignee is no longer in the workspace';
    else if (!can(member.role, 'issues.create')) {
      assigneeNote = `${member.user.name} can no longer be assigned work`;
    } else if (!(await seesProject(organizationId, project.id, member))) {
      assigneeNote = `${member.user.name} can no longer see the project`;
    } else assigneeId = member.id;
  }
  let reviewerId: string | null = null;
  let reviewerNote: string | null = null;
  if (rule.reviewerId) {
    const member = await findMember(organizationId, rule.reviewerId);
    if (!member) reviewerNote = 'The reviewer is no longer in the workspace';
    else if (!can(member.role, 'work.approve')) {
      reviewerNote = `${member.user.name} can no longer review work`;
    } else if (!(await seesProject(organizationId, project.id, member))) {
      reviewerNote = `${member.user.name} can no longer see the project`;
    } else reviewerId = member.id;
  }

  return {
    creator: { memberId: creator.id, userId: creator.userId },
    templateId: template.id,
    assigneeId,
    assigneeNote,
    reviewerId,
    reviewerNote,
  };
}

/** True when the template service refused the assignee, so the issue can be made without them. */
const assigneeRefused = (err: unknown) =>
  err instanceof AppError &&
  (err.code.startsWith('ASSIGNEE_') ||
    err.errors?.assigneeId !== undefined ||
    (err.status === 403 && /assign/i.test(err.message)));

/** Why a rule cannot run right now, or null. Used before resuming a rule, so it is not resumed into a pause. */
export async function blockedReason(rule: RuleRow): Promise<string | null> {
  try {
    await preflight(rule);
    return null;
  } catch (err) {
    if (err instanceof Blocked) return err.message;
    throw err;
  }
}

type RuleKeys = Pick<RuleRow, 'id' | 'organizationId' | 'projectId' | 'name' | 'nextDueAt' | 'createdById'>;

/**
 * Writes the failure of one period: a `failed` run row (unless the period already has a row),
 * the counter, the pointer to the next period and, after five failures in a row or when `pauseNow`
 * says the cause will not fix itself, the pause, its audit entry and the outbox event for the
 * creator. One transaction. Returns whether the rule is now paused.
 */
async function recordFailure(
  rule: RuleKeys,
  period: RecurringPeriod,
  reason: string,
  options: { source: RunSource; pauseNow: boolean; now: Date },
): Promise<{ recorded: boolean; paused: boolean }> {
  const { now } = options;
  let eventId: string | null = null;
  let paused = false;
  let recorded = true;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.recurringRun.create({
        data: {
          organizationId: rule.organizationId,
          ruleId: rule.id,
          periodKey: period.key,
          dueAt: period.dueAt,
          status: 'failed',
          source: options.source,
          reason,
          startedAt: now,
          finishedAt: now,
        },
      });
      const live = await tx.recurringRule.findFirst({
        where: { id: rule.id, organizationId: rule.organizationId, deletedAt: null },
      });
      if (!live) return;
      const schedule = scheduleOf(live);
      const failures = live.consecutiveFailures + 1;
      const shouldPause = !live.paused && (options.pauseNow || failures >= RECURRING_MAX_FAILURES);
      // The pointer moves past this period, but only if it was still at or before it.
      const advance =
        live.nextDueAt && live.nextDueAt.getTime() <= period.dueAt.getTime()
          ? { nextDueAt: nextPeriodAfter(schedule, period.dueAt)?.dueAt ?? null }
          : {};
      await tx.recurringRule.update({
        where: { id: live.id },
        data: {
          consecutiveFailures: failures,
          lastRunAt: now,
          lastRunStatus: 'failed',
          ...advance,
          ...(shouldPause
            ? {
                paused: true,
                pauseReason: cut(
                  options.pauseNow ? reason : `Paused after ${failures} failed runs in a row. ${reason}`,
                  250,
                ),
              }
            : {}),
        },
      });
      if (shouldPause) {
        paused = true;
        await audit.record(tx, {
          organizationId: rule.organizationId,
          actorId: null,
          action: 'recurring.auto_paused',
          resourceType: 'recurring_rule',
          resourceId: rule.id,
          metadata: { name: rule.name, reason, failures, period: period.key },
        });
        const payload: RecurringAutoPausedEvent = {
          organizationId: rule.organizationId,
          ruleId: rule.id,
          projectId: rule.projectId,
          actorId: null,
          creatorId: rule.createdById,
        };
        const event = await tx.outboxEvent.create({
          data: { organizationId: rule.organizationId, type: OUTBOX_RECURRING_AUTO_PAUSED, payload },
          select: { id: true },
        });
        eventId = event.id;
      }
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The period already has a run: someone else handled it. Nothing to record.
    recorded = false;
  }
  // After the commit, never inside it.
  if (eventId) await relayOutboxEvent(eventId);
  return { recorded, paused };
}

export type RunPeriodOptions = {
  source: RunSource;
  now: Date;
  /** For a manual run: the user who pressed the button (audit entry `recurring.run_now`). */
  actorUserId?: string;
};

/**
 * Handles one period of one rule. For `schedule` a problem is recorded as a failed run and the
 * function returns; for `manual` the problem is thrown as an error and nothing is recorded, so
 * the person can fix it and try again.
 */
export async function runPeriod(
  rule: RuleRow,
  period: RecurringPeriod,
  options: RunPeriodOptions,
): Promise<RunOutcome> {
  const { now, source } = options;
  let checked: Checked;
  try {
    checked = await preflight(rule);
  } catch (err) {
    if (!(err instanceof Blocked)) throw err;
    if (source === 'manual') throw new AppError(409, 'RECURRING_BLOCKED', err.message);
    const done = await recordFailure(rule, period, err.message, { source, pauseNow: err.pause, now });
    return done.recorded ? { result: 'failed', reason: err.message, paused: done.paused } : { result: 'duplicate' };
  }

  const outboxIds: string[] = [];
  let createdReason: string | null = null;
  try {
    const result = await prisma.$transaction(async (tx: Db) => {
      // 1. The guard. A duplicate key here ends the attempt (caught below).
      const run = await tx.recurringRun
        .create({
          data: {
            organizationId: rule.organizationId,
            ruleId: rule.id,
            periodKey: period.key,
            dueAt: period.dueAt,
            status: 'created',
            source,
            startedAt: now,
          },
          select: { id: true },
        })
        .catch((err: unknown) => {
          throw isUniqueViolation(err) ? new Duplicate() : err;
        });

      // 2. The issue, through the template service (and so createIssueWithin).
      const make = (assigneeId: string | null) =>
        createIssuesFromTemplate(
          {
            organizationId: rule.organizationId,
            templateId: checked.templateId,
            actorUserId: checked.creator.userId,
            projectId: rule.projectId,
            overrides: assigneeId ? { assigneeId } : {},
            now: period.dueAt,
          },
          tx,
        );
      let assigneeNote = checked.assigneeNote;
      let created;
      try {
        created = await make(checked.assigneeId);
      } catch (err) {
        // The template service applies the creator's own assignment rights as well; if it refuses
        // the assignee (it reads before it writes), make the issue without one.
        if (!checked.assigneeId || !assigneeRefused(err)) throw err;
        assigneeNote = err instanceof AppError ? cut(err.message) : 'The assignee could not be used';
        created = await make(null);
      }
      outboxIds.push(...created.outboxIds);
      const root = created.issues[0]!;

      // 3. The reviewer, on the first issue only (the template service has no reviewer field).
      if (checked.reviewerId) {
        await tx.issue.update({ where: { id: root.id }, data: { reviewerId: checked.reviewerId } });
        await audit.record(tx, {
          organizationId: rule.organizationId,
          actorId: checked.creator.userId,
          action: 'issue.updated',
          resourceType: 'issue',
          resourceId: root.id,
          metadata: { key: root.key, title: root.title, fields: ['reviewerId'], recurringRule: rule.id },
        });
      }

      const notes = [assigneeNote, checked.reviewerNote].filter((n): n is string => !!n);
      createdReason = notes.length > 0 ? cut(notes.join('. ')) : null;
      if (assigneeNote) {
        await audit.record(tx, {
          organizationId: rule.organizationId,
          actorId: null,
          action: 'recurring.assignee_skipped',
          resourceType: 'recurring_rule',
          resourceId: rule.id,
          metadata: { name: rule.name, key: root.key, reason: assigneeNote, period: period.key },
        });
      }

      // 4. The run and the rule, in the same transaction.
      await tx.recurringRun.update({
        where: { id: run.id },
        data: {
          issueId: root.id,
          issueKey: root.key,
          reason: createdReason,
          finishedAt: new Date(),
        },
      });
      const live = await tx.recurringRule.findFirst({
        where: { id: rule.id, organizationId: rule.organizationId, deletedAt: null },
      });
      if (!live) throw new Stale();
      const schedule = scheduleOf(live);
      const advances = live.nextDueAt !== null && live.nextDueAt.getTime() <= period.dueAt.getTime();
      if (source === 'schedule' && !advances) throw new Stale(); // edited or handled meanwhile
      await tx.recurringRule.update({
        where: { id: live.id },
        data: {
          consecutiveFailures: 0,
          lastRunAt: now,
          lastRunStatus: 'created',
          ...(advances ? { nextDueAt: nextPeriodAfter(schedule, period.dueAt)?.dueAt ?? null } : {}),
        },
      });
      if (source === 'manual') {
        await audit.record(tx, {
          organizationId: rule.organizationId,
          actorId: options.actorUserId ?? null,
          action: 'recurring.run_now',
          resourceType: 'recurring_rule',
          resourceId: rule.id,
          metadata: { name: rule.name, key: root.key, period: period.key },
        });
      }
      return { runId: run.id, issueKey: root.key };
    }, { timeout: 30_000, maxWait: 10_000 });
    await notify.relayEvents(outboxIds);
    return { result: 'created', runId: result.runId, issueKey: result.issueKey, reason: createdReason };
  } catch (err) {
    if (err instanceof Stale) return { result: 'stale' };
    if (err instanceof Duplicate) return { result: 'duplicate' };
    if (source === 'manual') {
      if (err instanceof AppError) throw err;
      logger.error({ err, ruleId: rule.id }, 'Recurring run now failed');
      throw new AppError(500, 'RECURRING_RUN_FAILED', 'The task could not be created');
    }
    // A scheduled run never crashes the job: record why, count it, maybe pause.
    if (!(err instanceof AppError)) logger.error({ err, ruleId: rule.id }, 'Recurring run failed');
    const reason = reasonOf(err);
    const done = await recordFailure(rule, period, reason, { source, pauseNow: false, now });
    return done.recorded ? { result: 'failed', reason, paused: done.paused } : { result: 'duplicate' };
  }
}

