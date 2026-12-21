import { Queue, Worker } from 'bullmq';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { sweepAttachmentObjects } from '../modules/attachments/attachments.sweep';

// Phase 12C: deletes stored attachment files that nothing uses any more (see attachments.sweep.ts for
// the rules). Own file and own queue, so it never touches the other worker jobs. It only logs counts.

const QUEUE_NAME = 'storage-sweep';
const JOB_NAME = 'sweep-attachment-files';
const EVERY_MS = 24 * 60 * 60 * 1000;

/** Schedules the job and starts its worker. Closes itself on SIGINT and SIGTERM. */
export async function startStorageSweepJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler(JOB_NAME, { every: EVERY_MS });
  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      // Without a bucket there is nothing stored, so there is nothing to sweep.
      if (!env.S3_BUCKET) return;
      const result = await sweepAttachmentObjects();
      if (result.checked > 0 || result.unreferencedDeleted > 0 || result.unreferencedFailed > 0) {
        logger.info(result, 'Swept stored attachment files');
      }
    },
    { connection: createRedis() },
  );
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Storage sweep job failed'));
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
