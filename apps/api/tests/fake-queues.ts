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

// Phase 8B
import type { NotificationEmailJob, NotificationPush } from '../src/jobs/queues';

/** Notification email jobs queued during a test, with the delay each was given. */
export const notificationEmailJobs: { job: NotificationEmailJob; delayMs: number }[] = [];

export async function enqueueNotificationEmail(job: NotificationEmailJob, delayMs = 0) {
  notificationEmailJobs.push({ job, delayMs });
}

/** Live pushes the worker would have published. */
export const notificationPushes: NotificationPush[] = [];

export async function publishNotificationPush(push: NotificationPush) {
  notificationPushes.push(push);
}

export const NOTIFICATION_PUSH_CHANNEL = 'notifications:push';

// Phase C1
import type { ChatPush } from '../src/jobs/queues';

export const chatPushes: ChatPush[] = [];

export async function publishChatPush(push: ChatPush) {
  chatPushes.push(push);
}

export const CHAT_PUSH_CHANNEL = 'chat:push';

// Phase 12B-3
/** Export ids handed to the queue during a test. */
export const dataExportJobs: string[] = [];

export async function enqueueDataExport(exportId: string) {
  dataExportJobs.push(exportId);
}

// Phase 12B-2b
/** Import ids handed to the queue during a test. */
export const importRunJobs: string[] = [];

export async function enqueueImportRun(importJobId: string) {
  importRunJobs.push(importJobId);
}

// Platform admin
import type { QueueStat } from '../src/jobs/queues';

/** What the health page reads. Tests set it. */
export const fakeQueueStats: { stats: QueueStat[]; redisOk: boolean } = { stats: [], redisOk: true };

export async function queueStats(): Promise<QueueStat[]> {
  return fakeQueueStats.stats;
}

export async function pingRedis(): Promise<boolean> {
  return fakeQueueStats.redisOk;
}
