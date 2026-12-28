import { Queue, Worker } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { deliverSlack, purgeSlack } from '../modules/slack/slack.deliver';

const QUEUE_NAME = 'slack-deliveries';

export async function startSlackDeliveryJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler('post-due', { every: 5_000 }, { opts: { removeOnComplete: 10 } });
  await queue.upsertJobScheduler('purge-log', { every: 24 * 60 * 60 * 1000 });
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      if (job.name === 'purge-log') await purgeSlack();
      else await deliverSlack();
    },
    { connection: createRedis() },
  );
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Slack job failed'));
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
}
