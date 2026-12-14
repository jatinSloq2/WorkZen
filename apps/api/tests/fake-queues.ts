import type { EmailJob } from '../src/jobs/queues';

/** Emails "sent" during a test. Tests read tokens out of these. */
export const mailbox: EmailJob[] = [];

export async function enqueueEmail(job: EmailJob) {
  mailbox.push(job);
}
