import { Queue, Worker } from 'bullmq';
import {
  RECURRING_BATCH_SIZE,
  RECURRING_MAX_RULES_PER_PASS,
  RECURRING_SKIP_CAP,
  nextPeriodAfter,
  planDuePeriods,
  type RecurringPeriod,
} from '@work/shared';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';
import { scheduleOf } from '../modules/recurring/recurring.mapping';
import * as repo from '../modules/recurring/recurring.repository';
import { runPeriod } from '../modules/recurring/recurring.run';

// Phase 12A-3: creates the issues of due recurring rules. Lives in its own file and its own queue
// so it never touches the other worker jobs. Safe to run twice at once and safe to retry: the
// unique key on (rule, period key) lets only one run exist per period.

const QUEUE_NAME = 'recurring-tasks';
const JOB_NAME = 'run-due-rules';
const EVERY_MS = 2 * 60 * 1000;
/** Each pass of one rule plans again while the skip cap stopped it early, up to this many times. */
const MAX_ROUNDS_PER_RULE = 20;

export type RecurringPassResult = {
  /** Rules looked at. */
  rules: number;
  created: number;
  skipped: number;
  failed: number;
  /** Rules paused by this pass. */
  paused: number;
  /** Periods someone else had already handled. */
  duplicates: number;
  /** Rules that threw outside the run itself (a database error); they are retried next pass. */
  errors: number;
};

const SKIPPED_REASON = 'Missed while the worker was not running; a newer period was handled instead';

/** Moves the pointer only if it still holds the value this pass read. Returns whether it did. */
async function movePointer(ruleId: string, organizationId: string, from: Date | null, to: Date | null) {
  const moved = await prisma.recurringRule.updateMany({
    where: { id: ruleId, organizationId, deletedAt: null, nextDueAt: from },
    data: { nextDueAt: to },
  });
  return moved.count > 0;
}

/** Writes older missed periods as skipped rows and moves the pointer, in one transaction. */
async function recordSkipped(
  rule: { id: string; organizationId: string; nextDueAt: Date | null },
  periods: RecurringPeriod[],
  pointer: Date | null,
  now: Date,
) {
  return prisma.$transaction(async (tx) => {
    const moved = await tx.recurringRule.updateMany({
      where: {
        id: rule.id,
        organizationId: rule.organizationId,
        deletedAt: null,
        paused: false,
        nextDueAt: rule.nextDueAt,
      },
      data: { nextDueAt: pointer },
    });
    if (moved.count === 0) return false;
    await tx.recurringRun.createMany({
      data: periods.map((p) => ({
        organizationId: rule.organizationId,
        ruleId: rule.id,
        periodKey: p.key,
        dueAt: p.dueAt,
        status: 'skipped' as const,
        source: 'schedule' as const,
        reason: SKIPPED_REASON,
        startedAt: now,
        finishedAt: now,
      })),
      skipDuplicates: true,
    });
    return true;
  });
}

async function processRule(ruleId: string, organizationId: string, now: Date, result: RecurringPassResult) {
  for (let round = 0; round < MAX_ROUNDS_PER_RULE; round++) {
    const rule = await repo.findLive(organizationId, ruleId);
    if (!rule || rule.paused || !rule.nextDueAt || rule.nextDueAt.getTime() > now.getTime()) return;

    const schedule = scheduleOf(rule);
    const plan = planDuePeriods(schedule, rule.nextDueAt, now, RECURRING_SKIP_CAP);

    let pointer = rule.nextDueAt;
    if (plan.skipped.length > 0) {
      const target = plan.create ? plan.create.dueAt : plan.nextDueAt;
      if (!(await recordSkipped(rule, plan.skipped, target, now))) return; // handled elsewhere
      result.skipped += plan.skipped.length;
      if (plan.create) pointer = plan.create.dueAt;
    }
    if (!plan.create) {
      if (plan.skipped.length === 0 && plan.nextDueAt?.getTime() !== rule.nextDueAt.getTime()) {
        await movePointer(rule.id, rule.organizationId, rule.nextDueAt, plan.nextDueAt);
      }
      if (plan.more) continue;
      return;
    }

    const outcome = await runPeriod({ ...rule, nextDueAt: pointer }, plan.create, {
      source: 'schedule',
      now,
    });
    if (outcome.result === 'created') result.created += 1;
    else if (outcome.result === 'failed') {
      result.failed += 1;
      if (outcome.paused) result.paused += 1;
    } else if (outcome.result === 'duplicate') {
      result.duplicates += 1;
      // The period already has a run. Move on to the next one so the rule is not found due again.
      await movePointer(
        rule.id,
        rule.organizationId,
        pointer,
        nextPeriodAfter(schedule, plan.create.dueAt)?.dueAt ?? null,
      );
    }
    return;
  }
}

/**
 * One pass over the rules that are due, in batches. A rule that throws is counted and left for the
 * next pass; it never stops the others and never crashes the job. Holds no transaction while
 * anything is sent: notifications go out through the outbox after each commit.
 */
export async function runDueRecurringRules(now = new Date()): Promise<RecurringPassResult> {
  const result: RecurringPassResult = {
    rules: 0,
    created: 0,
    skipped: 0,
    failed: 0,
    paused: 0,
    duplicates: 0,
    errors: 0,
  };
  const seen: string[] = [];
  while (result.rules < RECURRING_MAX_RULES_PER_PASS) {
    const batch = await repo.dueRuleIds(
      now,
      Math.min(RECURRING_BATCH_SIZE, RECURRING_MAX_RULES_PER_PASS - result.rules),
      seen,
    );
    if (batch.length === 0) break;
    for (const { id, organizationId } of batch) {
      seen.push(id);
      result.rules += 1;
      try {
        await processRule(id, organizationId, now, result);
      } catch (err) {
        result.errors += 1;
        logger.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'Recurring rule pass failed');
      }
    }
  }
  return result;
}

/** Schedules the job and starts its worker. Closes itself on SIGINT and SIGTERM. */
export async function startRecurringJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler(JOB_NAME, { every: EVERY_MS });
  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      const result = await runDueRecurringRules();
      if (result.rules > 0) logger.info(result, 'Recurring rules processed');
    },
    { connection: createRedis(), concurrency: 1 },
  );
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'Recurring tasks job failed'),
  );
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
