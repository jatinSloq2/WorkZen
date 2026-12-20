import { Prisma } from '@prisma/client';
import { IMPORT_ACTIVE_RUN_STATUSES, IMPORT_FINISHED_STATUSES } from '@work/shared';
import { prisma } from '../../lib/prisma';
import { suspendedOrgIds } from '../../lib/suspension';

type Db = Prisma.TransactionClient;

/** Phase 12B-2b. Every query that touches a run takes the organization, so another tenant's id matches nothing. */

export const RUN_STATUSES: readonly string[] = [...IMPORT_ACTIVE_RUN_STATUSES, ...IMPORT_FINISHED_STATUSES];

export const findJobById = (id: string, db: Db = prisma) => db.importJob.findUnique({ where: { id } });
export type RunJobRow = NonNullable<Awaited<ReturnType<typeof findJobById>>>;

/**
 * The one statement that starts a run. It matches only a previewed job whose mapping is the one
 * that was checked (revision), that is not past its time and that still holds a check result, so
 * two confirmations at once change one row and the loser sees a count of 0.
 */
export const confirmJob = async (
  organizationId: string,
  id: string,
  revision: number,
  confirmedById: string,
  now: Date,
  keepUntil: Date,
  db: Db = prisma,
) =>
  (
    await db.importJob.updateMany({
      where: {
        id,
        organizationId,
        status: 'previewed',
        revision,
        expiresAt: { gt: now },
        previewSummary: { not: Prisma.DbNull },
      },
      data: {
        status: 'queued',
        confirmedAt: now,
        confirmedRevision: revision,
        confirmedById,
        expiresAt: keepUntil,
        processedCount: 0,
        createdCount: 0,
        skippedCount: 0,
        failedCount: 0,
        warnedCount: 0,
      },
    })
  ).count;

/** A queued job is canceled at once; a running one only gets a request the worker honours after its current row. */
export const cancelQueued = async (organizationId: string, id: string, now: Date, db: Db = prisma) =>
  (
    await db.importJob.updateMany({
      where: { id, organizationId, status: 'queued' },
      data: { status: 'canceled', finishedAt: now, cancelRequestedAt: now, expiresAt: new Date(now.getTime() + 8 * 86_400_000) },
    })
  ).count;

export const requestCancel = async (organizationId: string, id: string, now: Date, db: Db = prisma) =>
  (
    await db.importJob.updateMany({
      where: { id, organizationId, status: 'running', cancelRequestedAt: null },
      data: { cancelRequestedAt: now },
    })
  ).count;

// ---------- Claim ----------

/** queued -> running. Only one caller can win. */
export const claimQueued = async (id: string, token: string, now: Date) =>
  (
    await prisma.importJob.updateMany({
      where: { id, status: 'queued' },
      data: { status: 'running', claimToken: token, heartbeatAt: now, startedAt: now },
    })
  ).count;

/** Takes over a running job whose worker stopped reporting. Compare-and-set on the old claim. */
export const claimStale = async (id: string, oldToken: string | null, token: string, now: Date, staleBefore: Date) =>
  (
    await prisma.importJob.updateMany({
      where: {
        id,
        status: 'running',
        claimToken: oldToken,
        OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }],
      },
      data: { claimToken: token, heartbeatAt: now },
    })
  ).count;

/** Imports nobody is running. Those of a suspended workspace are left alone until it is reactivated. */
export const staleOrQueued = async (now: Date, staleBefore: Date, queuedBefore: Date) => {
  const suspended = await suspendedOrgIds();
  return prisma.importJob.findMany({
    where: {
      OR: [
        { status: 'running', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] },
        { status: 'queued', confirmedAt: { lt: queuedBefore } },
      ],
      ...(suspended.length > 0 ? { organizationId: { notIn: suspended } } : {}),
    },
    select: { id: true },
    take: 50,
    orderBy: { confirmedAt: 'asc' },
  });
};

/** Gives a running job back to the queue (a suspended workspace). Compare-and-set on the claim. */
export const releaseClaim = async (id: string, token: string) =>
  (
    await prisma.importJob.updateMany({
      where: { id, status: 'running', claimToken: token },
      data: { status: 'queued', claimToken: null, heartbeatAt: null },
    })
  ).count;

export const readClaim = (id: string) =>
  prisma.importJob.findUnique({ where: { id }, select: { claimToken: true, status: true, cancelRequestedAt: true } });

/** Progress, written once per batch. Conditional on the claim, so a worker that lost its job writes nothing. */
export const writeProgress = async (
  id: string,
  token: string,
  counts: { processed: number; created: number; skipped: number; failed: number; warned: number },
  now: Date,
) =>
  (
    await prisma.importJob.updateMany({
      where: { id, status: 'running', claimToken: token },
      data: {
        processedCount: counts.processed,
        createdCount: counts.created,
        skippedCount: counts.skipped,
        failedCount: counts.failed,
        warnedCount: counts.warned,
        heartbeatAt: now,
      },
    })
  ).count;

// ---------- Rows ----------

export const seedRows = async (organizationId: string, jobId: string, rowCount: number) => {
  const existing = await prisma.importRow.count({ where: { jobId } });
  if (existing >= rowCount) return;
  for (let from = 2; from <= rowCount + 1; from += 500) {
    const data = [];
    for (let n = from; n < Math.min(from + 500, rowCount + 2); n += 1) {
      data.push({ organizationId, jobId, rowNumber: n });
    }
    await prisma.importRow.createMany({ data, skipDuplicates: true });
  }
};

export const rowStates = (jobId: string) =>
  prisma.importRow.findMany({
    where: { jobId },
    select: { rowNumber: true, state: true, issueId: true, walkRemaining: true },
    orderBy: { rowNumber: 'asc' },
  });

export const tallies = async (jobId: string) => {
  const groups = await prisma.importRow.groupBy({
    by: ['state', 'warned'],
    where: { jobId },
    _count: { _all: true },
  });
  const t = { processed: 0, created: 0, skipped: 0, failed: 0, warned: 0, pending: 0 };
  for (const g of groups) {
    const n = g._count._all;
    if (g.state === 'pending') t.pending += n;
    else t.processed += n;
    if (g.state === 'created') t.created += n;
    if (g.state === 'skipped') t.skipped += n;
    if (g.state === 'failed') t.failed += n;
    if (g.warned) t.warned += n;
  }
  return t;
};

export const markRow = (
  jobId: string,
  rowNumber: number,
  data: { state: 'failed' | 'skipped'; errorText: string; warnings: string[] },
) =>
  prisma.importRow.updateMany({
    where: { jobId, rowNumber, state: 'pending' },
    data: {
      state: data.state,
      errorText: data.errorText.slice(0, 1000),
      warnings: data.warnings.length > 0 ? data.warnings : Prisma.DbNull,
      warned: data.warnings.length > 0,
      processedAt: new Date(),
    },
  });

export const setWalk = (jobId: string, rowNumber: number, remaining: string[], warnings?: string[]) =>
  prisma.importRow.updateMany({
    where: { jobId, rowNumber, state: 'created' },
    data: {
      walkRemaining: remaining.length > 0 ? remaining : Prisma.DbNull,
      ...(warnings ? { warnings, warned: warnings.length > 0 } : {}),
    },
  });

export const recentProblems = (jobId: string, take = 20) =>
  prisma.importRow.findMany({
    where: { jobId, OR: [{ state: { in: ['failed', 'skipped'] } }, { warned: true }] },
    select: { rowNumber: true, state: true, errorText: true, warnings: true },
    orderBy: { rowNumber: 'asc' },
    take,
  });

export const reportRows = (jobId: string, after: number, take: number) =>
  prisma.importRow.findMany({
    where: { jobId, rowNumber: { gt: after }, OR: [{ state: { in: ['failed', 'skipped'] } }, { warned: true }] },
    select: { rowNumber: true, state: true, errorText: true, warnings: true },
    orderBy: { rowNumber: 'asc' },
    take,
  });

// ---------- Purge of results ----------

export const dueForResultPurge = (before: Date, take: number) =>
  prisma.importJob.findMany({
    where: { status: { in: [...IMPORT_FINISHED_STATUSES] }, finishedAt: { lt: before }, purgedAt: null },
    select: { id: true, storageKey: true, reportStorageKey: true },
    orderBy: { finishedAt: 'asc' },
    take,
  });

export const markPurged = async (id: string, now: Date) =>
  prisma.$transaction(async (tx) => {
    const changed = await tx.importJob.updateMany({
      where: { id, purgedAt: null },
      data: { purgedAt: now, storageKey: null, reportStorageKey: null },
    });
    if (changed.count === 1) {
      // The row details may quote the file, so they go with the report.
      await tx.importRow.updateMany({
        where: { jobId: id },
        data: { errorText: null, warnings: Prisma.DbNull },
      });
    }
    return changed.count;
  });
