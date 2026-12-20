import { z } from 'zod';

/**
 * Phase 12B-2b. What the confirmed import (the run) shares between the API and the web screen.
 * The statuses themselves are in IMPORT_STATUSES (csv-import.ts).
 */

/** Statuses of a job that has been confirmed. */
export const IMPORT_RUN_STATUSES = [
  'queued',
  'running',
  'completed',
  'completed_with_errors',
  'failed',
  'canceled',
] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];
/** A run that has not ended. */
export const IMPORT_ACTIVE_RUN_STATUSES: readonly string[] = ['queued', 'running'];
/** A run that has ended. */
export const IMPORT_FINISHED_STATUSES: readonly string[] = [
  'completed',
  'completed_with_errors',
  'failed',
  'canceled',
];

/** A running job whose worker has not reported for this long is taken over by another worker. */
export const IMPORT_HEARTBEAT_STALE_MS = 10 * 60 * 1000;
/** Rows handled between two progress writes (and two fresh looks at the workspace). */
export const IMPORT_BATCH_SIZE = 250;
/** The stored file and the report are removed this many days after the job ended. */
export const IMPORT_RESULT_KEEP_DAYS = 7;
/** How long the signed link to the report works. */
export const IMPORT_REPORT_LINK_SECONDS = 300;
export const IMPORT_RUN_QUEUE = 'csv-import-run';

export type ImportRunDto = {
  status: ImportRunStatus;
  totalRows: number;
  processed: number;
  created: number;
  skipped: number;
  failed: number;
  /** Rows created or skipped that carry at least one warning. */
  warned: number;
  confirmedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  cancelRequested: boolean;
  /** Why the job stopped as failed. Plain words, never cell contents. */
  failureReason: string | null;
  /** The failed-rows report can be downloaded. */
  reportAvailable: boolean;
  reportRows: number;
  /** The report and the stored file were removed (7 days after the end). */
  expired: boolean;
  /** The first rows that failed or warned, for the progress screen. */
  recent: { row: number; state: string; message: string }[];
};

export type ImportReportLinkDto = { url: string; expiresAt: string; filename: string };

// ---------- Notification (outbox) ----------

export const OUTBOX_IMPORT_FINISHED = 'import.finished';

/** Written in the same transaction that ends the job. No file content, only ids. */
export const importFinishedEventSchema = z.object({
  organizationId: z.string().uuid(),
  importJobId: z.string().uuid(),
  actorId: z.null(),
  outcome: z.enum(['completed', 'completed_with_errors', 'failed', 'canceled']),
  created: z.number().int().min(0),
  failed: z.number().int().min(0),
});
export type ImportFinishedEvent = z.infer<typeof importFinishedEventSchema>;
