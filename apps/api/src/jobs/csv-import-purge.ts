import { Queue, Worker } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { purgeExpiredImports } from '../modules/csv-import/csv-import.purge';

// Phase 12B-2a: deletes CSV import drafts that were not confirmed within 24 hours, with their
// stored files. Own file and own queue, so it never touches the other worker jobs.

const QUEUE_NAME = 'csv-import-purge';
const JOB_NAME = 'purge-expired-imports';
const EVERY_MS = 15 * 60 * 1000;

/** Schedules the job and starts its worker. Closes itself on SIGINT and SIGTERM. */
export async function startCsvImportPurgeJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler(JOB_NAME, { every: EVERY_MS });
  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      const { expired } = await purgeExpiredImports();
      if (expired > 0) logger.info({ expired }, 'Expired CSV import drafts');
    },
    { connection: createRedis() },
  );
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'CSV import purge job failed'),
  );
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
