import { Queue, Worker } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import { sendChatDigests } from '../modules/chat/chat.digest';

const QUEUE_NAME = 'chat-digest';

export async function startChatDigestJob() {
  const queue = new Queue(QUEUE_NAME, { connection: createRedis() });
  await queue.upsertJobScheduler('send-chat-digests', { every: 30 * 60 * 1000 });
  const worker = new Worker(QUEUE_NAME, async () => void (await sendChatDigests()), {
    connection: createRedis(),
  });
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Chat digest failed'));
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
}
