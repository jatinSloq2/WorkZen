import { Queue, Worker } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { applyDue } from '../modules/two-factor-reset/two-factor-reset.service';

// Phase 13B: applies admin-started two-factor resets whose waiting period is over. Lives in its
// own file and its own queue so it never touches the other worker jobs.

const QUEUE_NAME = 'two-factor-resets';
const JOB_NAME = 'apply-due-resets';
const EVERY_MS = 5 * 60 * 1000;

/** Schedules the job and starts its worker. Closes itself on SIGINT and SIGTERM. */
export async function startTwoFactorResetJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler(JOB_NAME, { every: EVERY_MS });
  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      const { applied } = await applyDue();
      if (applied > 0) logger.info({ applied }, 'Applied two-factor resets');
    },
    { connection: createRedis() },
  );
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'Two-factor reset job failed'),
  );
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
