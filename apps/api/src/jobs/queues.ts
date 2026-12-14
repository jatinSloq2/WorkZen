import { Queue } from 'bullmq';
import { createRedis } from '../lib/redis';

export const QUEUE_NAMES = { email: 'email', maintenance: 'maintenance' } as const;

export type EmailJob = { to: string; subject: string; text: string; html: string };

let emailQueue: Queue<EmailJob> | undefined;

function getEmailQueue() {
  return (emailQueue ??= new Queue<EmailJob>(QUEUE_NAMES.email, { connection: createRedis() }));
}

/** Failed sends retry with exponential backoff (5 attempts) before landing in the failed set. */
export async function enqueueEmail(job: EmailJob): Promise<void> {
  await getEmailQueue().add('send', job, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 1_000,
    removeOnFail: 5_000,
  });
}
