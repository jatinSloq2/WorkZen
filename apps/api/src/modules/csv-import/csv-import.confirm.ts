import {
  IMPORT_FINISHED_STATUSES,
  IMPORT_REPORT_LINK_SECONDS,
  IMPORT_RESULT_KEEP_DAYS,
  type ImportPreviewSummaryDto,
} from '@work/shared';
import { enqueueImportRun } from '../../jobs/queues';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { getStorage } from '../../lib/storage';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { loadJob, toDto } from './csv-import.service';
import { recordCancel } from './csv-import.run';
import * as repo from './csv-import.repository';
import * as runRepo from './csv-import.run.repository';

/** Phase 12B-2b. Confirm, cancel and the report link. The worker is in csv-import.run.ts. */

const DAY = 86_400_000;

function readJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

/**
 * Starts the import. Refused unless the job was checked (status previewed), the check belongs to
 * the mapping as it is now (its revision equals the job's) and found nothing that blocks. The
 * switch from previewed to queued is ONE conditional update, so two confirmations at once make
 * one run: the second matches no row and gets 409.
 */
export async function confirm(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowRun: true });
  if (project.archivedAt) {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'This project is archived. Restore it to import issues');
  }
  if (runRepo.RUN_STATUSES.includes(job.status)) {
    throw new AppError(409, 'IMPORT_ALREADY_CONFIRMED', 'This import was already confirmed');
  }
  if (job.status !== 'previewed') {
    throw new AppError(409, 'IMPORT_NOT_CHECKED', 'Check the file before you import it');
  }
  const summary = readJson<ImportPreviewSummaryDto>(job.previewSummary);
  if (!summary || summary.revision !== job.revision) {
    throw new AppError(409, 'IMPORT_CHANGED', 'The mapping changed after the last check. Check the file again');
  }
  if (!summary.canImport) {
    throw new AppError(
      422,
      'IMPORT_HAS_ERRORS',
      'The last check found problems that stop the import. Fix them and check the file again',
    );
  }
  if (!job.storageKey) {
    throw new AppError(410, 'IMPORT_EXPIRED', 'This import expired. Upload the file again to start a new one');
  }

  const now = new Date();
  const started = await prisma.$transaction(async (tx) => {
    const changed = await runRepo.confirmJob(
      ctx.organization.id,
      job.id,
      job.revision,
      ctx.membership.id,
      now,
      new Date(now.getTime() + (IMPORT_RESULT_KEEP_DAYS + 23) * DAY),
      tx,
    );
    if (changed !== 1) return false;
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'import.started',
      resourceType: 'import_job',
      resourceId: job.id,
      metadata: {
        projectId: project.id,
        rows: summary.totalRows,
        rowsWithWarnings: summary.rowsWithWarnings,
        emptyRows: summary.emptyRows,
      },
    });
    return true;
  });
  if (!started) {
    throw new AppError(409, 'IMPORT_ALREADY_CONFIRMED', 'This import was already confirmed or changed. Reload it');
  }
  // After the commit. If Redis is down the row stays queued and the sweep queues it again.
  await enqueueImportRun(job.id).catch((err) =>
    logger.warn({ err, importJobId: job.id }, 'Could not queue the import; it will be picked up again'),
  );
  const fresh = await repo.findJob(ctx.organization.id, project.id, job.id);
  return toDto(ctx, project.id, fresh ?? job);
}

/** The run's state for the progress screen. Cheap enough to poll. */
export async function progress(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowRun: true });
  return toDto(ctx, project.id, job);
}

/**
 * A queued job is canceled at once. A running one gets a request: the worker stops after the
 * row it is on and keeps what it created. A finished job cannot be canceled.
 */
export async function cancel(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowRun: true });
  if (IMPORT_FINISHED_STATUSES.includes(job.status)) {
    throw new AppError(409, 'IMPORT_FINISHED', 'This import has already finished');
  }
  if (job.status !== 'queued' && job.status !== 'running') {
    throw new AppError(409, 'IMPORT_NOT_RUNNING', 'This import has not been confirmed');
  }
  const now = new Date();
  // Try the cheap case first (still queued), then the running case. Whichever wins is audited once.
  if ((await runRepo.cancelQueued(ctx.organization.id, job.id, now)) === 1) {
    await recordCancel(ctx.organization.id, job.id, ctx.user.id, 'queued');
  } else if ((await runRepo.requestCancel(ctx.organization.id, job.id, now)) === 1) {
    await recordCancel(ctx.organization.id, job.id, ctx.user.id, 'running');
  } else {
    // Already asked, or it ended between the read and the write.
    const again = await repo.findJob(ctx.organization.id, project.id, job.id);
    if (again && IMPORT_FINISHED_STATUSES.includes(again.status)) {
      throw new AppError(409, 'IMPORT_FINISHED', 'This import has already finished');
    }
  }
  const fresh = await repo.findJob(ctx.organization.id, project.id, job.id);
  return toDto(ctx, project.id, fresh ?? job);
}

/** A short-lived signed link to the failed-rows report. Made after the permission check and audited. */
export async function reportLink(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowRun: true });
  if (!IMPORT_FINISHED_STATUSES.includes(job.status)) {
    throw new AppError(409, 'IMPORT_NOT_FINISHED', 'The report is ready when the import has finished');
  }
  if (job.purgedAt) {
    throw new AppError(410, 'IMPORT_REPORT_EXPIRED', 'The report was removed 7 days after the import ended');
  }
  if (!job.reportStorageKey) {
    throw new AppError(404, 'IMPORT_NO_REPORT', 'This import has no rows to report');
  }
  const filename = `import-report-${job.id.slice(0, 8)}.csv`;
  const link = await getStorage().signedGetUrl(job.reportStorageKey, {
    filename,
    contentType: 'text/csv',
    inline: false,
    expiresInSeconds: IMPORT_REPORT_LINK_SECONDS,
  });
  await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'import.report_downloaded',
      resourceType: 'import_job',
      resourceId: job.id,
      metadata: { projectId: project.id, rows: job.reportRowCount },
    }),
  );
  return { url: link.url, expiresAt: link.expiresAt.toISOString(), filename };
}
