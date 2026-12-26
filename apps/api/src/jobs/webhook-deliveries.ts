import { Queue, Worker } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { deliverDue, purgeDeliveries } from '../modules/webhooks/webhooks.deliver';

// Phase I2: sends due webhooks. Own file and queue.

const QUEUE_NAME = 'webhook-deliveries';
const EVERY_MS = 5_000;

export async function startWebhookDeliveryJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler('deliver-due', { every: EVERY_MS }, { opts: { removeOnComplete: 10, removeOnFail: 100 } });
  await queue.upsertJobScheduler('purge-log', { every: 24 * 60 * 60 * 1000 });
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      if (job.name === 'purge-log') await purgeDeliveries();
      else await deliverDue();
    },
    { connection: createRedis(), concurrency: 2 },
  );
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Webhook job failed'));
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
