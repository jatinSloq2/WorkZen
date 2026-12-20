import {
  IMPORT_ACTIVE_RUN_STATUSES,
  IMPORT_FINISHED_STATUSES,
  type ImportRunDto,
  type ImportRunStatus,
} from '@work/shared';
import * as runRepo from './csv-import.run.repository';
import type { JobRow } from './csv-import.repository';

/** The run part of a job for the screen: counts, state and the first rows that need a look. Never cell contents beyond the row's own message. */
export async function buildRunDto(job: JobRow): Promise<ImportRunDto | null> {
  if (!runRepo.RUN_STATUSES.includes(job.status)) return null;
  const finished = IMPORT_FINISHED_STATUSES.includes(job.status);
  const recent = job.purgedAt ? [] : await runRepo.recentProblems(job.id);
  return {
    status: job.status as ImportRunStatus,
    totalRows: job.rowCount,
    processed: job.processedCount,
    created: job.createdCount,
    skipped: job.skippedCount,
    failed: job.failedCount,
    warned: job.warnedCount,
    confirmedAt: job.confirmedAt?.toISOString() ?? null,
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
    cancelRequested: job.cancelRequestedAt !== null && !finished,
    failureReason: job.failureReason,
    reportAvailable: finished && job.reportStorageKey !== null && job.purgedAt === null,
    reportRows: job.reportRowCount,
    expired: job.purgedAt !== null,
    recent: recent.map((r) => {
      const warnings = Array.isArray(r.warnings) ? (r.warnings as string[]) : [];
      return { row: r.rowNumber, state: r.state, message: r.errorText ?? warnings[0] ?? '' };
    }),
  };
}

export const isActive = (status: string) => IMPORT_ACTIVE_RUN_STATUSES.includes(status);
