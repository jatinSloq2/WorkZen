import { Queue, Worker } from 'bullmq';
import { IMPORT_HEARTBEAT_STALE_MS, IMPORT_RUN_QUEUE } from '@work/shared';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { runImport } from '../modules/csv-import/csv-import.run';
import { purgeImportResults } from '../modules/csv-import/csv-import.results-purge';
import * as runRepo from '../modules/csv-import/csv-import.run.repository';
import { enqueueImportRun } from './queues';

// Phase 12B-2b. Two jobs in one file, each on its own queue, so nothing here touches the other
// worker jobs:
//   - csv-import-run: runs one confirmed import at a time (concurrency 1), and every minute looks
//     for imports nobody is running (queued and never picked up, or running with no heartbeat for
//     10 minutes) and hands them to the queue again. `runImport` claims with a conditional update,
//     so two workers never process the same job.
//   - csv-import-results-purge: every hour removes the uploads and reports of imports that ended
//     more than 7 days ago.

const PURGE_QUEUE = 'csv-import-results-purge';
const SWEEP_EVERY_MS = 60 * 1000;
const PURGE_EVERY_MS = 60 * 60 * 1000;
/** A queued import nobody started within this time is queued again. */
const REQUEUE_AFTER_MS = 60 * 1000;

export async function sweepImports(now = new Date()): Promise<number> {
  const stuck = await runRepo.staleOrQueued(
    now,
    new Date(now.getTime() - IMPORT_HEARTBEAT_STALE_MS),
    new Date(now.getTime() - REQUEUE_AFTER_MS),
  );
  for (const { id } of stuck) await enqueueImportRun(id).catch(() => undefined);
  return stuck.length;
}

/** Schedules both jobs and starts their workers. Closes itself on SIGINT and SIGTERM. */
export async function startCsvImportRunJob() {
  const runQueue = new Queue(IMPORT_RUN_QUEUE, { connection: createRedis() });
  await runQueue.upsertJobScheduler('sweep-imports', { every: SWEEP_EVERY_MS });
  const runWorker = new Worker<{ importJobId?: string }>(
    IMPORT_RUN_QUEUE,
    async (job) => {
      if (job.name === 'sweep-imports') {
        const queued = await sweepImports();
        if (queued > 0) logger.info({ queued }, 'Queued imports that nobody was running');
        return;
      }
      if (!job.data.importJobId) return;
      const stats = await runImport(job.data.importJobId);
      logger.info(
        { importJobId: job.data.importJobId, result: stats.result, rows: stats.rowsProcessed, batches: stats.batches },
        'Import run ended',
      );
    },
    { connection: createRedis(), concurrency: 1 },
  );
  runWorker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'CSV import run job failed'),
  );

  const purgeQueue = new Queue(PURGE_QUEUE, { connection: createRedis() });
  await purgeQueue.upsertJobScheduler('purge-import-results', { every: PURGE_EVERY_MS });
  const purgeWorker = new Worker(
    PURGE_QUEUE,
    async () => {
      const { purged } = await purgeImportResults();
      if (purged > 0) logger.info({ purged }, 'Purged finished CSV imports');
    },
    { connection: createRedis() },
  );
  purgeWorker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'CSV import results purge failed'),
  );

  const close = () => Promise.all([runWorker.close(), runQueue.close(), purgeWorker.close(), purgeQueue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
