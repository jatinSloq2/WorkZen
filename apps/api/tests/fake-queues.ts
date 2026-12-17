import type { EmailJob } from '../src/jobs/queues';

/** Emails "sent" during a test. Tests read tokens out of these. */
export const mailbox: EmailJob[] = [];

export async function enqueueEmail(job: EmailJob) {
  mailbox.push(job);
}

/** Outbox event ids handed to the queue during a test. */
export const outboxJobs: string[] = [];

export async function enqueueOutboxEvent(outboxEventId: string) {
  outboxJobs.push(outboxEventId);
}
