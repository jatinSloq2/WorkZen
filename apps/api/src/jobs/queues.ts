import { Queue } from 'bullmq';
import { DATA_EXPORT_QUEUE, IMPORT_RUN_QUEUE, NOTIFICATION_EMAIL_ATTEMPTS } from '@work/shared';
import { createRedis, getRedis } from '../lib/redis';

export const QUEUE_NAMES = {
  email: 'email',
  maintenance: 'maintenance',
  events: 'events',
  notificationEmail: 'notification-email',
} as const;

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

let eventsQueue: Queue<{ outboxEventId: string }> | undefined;

/**
 * Hands one outbox row to the worker. The job id is the row id, so queueing the same event twice
 * (the API after the commit, then the sweep) is one job. Retries with backoff like email.
 */
export async function enqueueOutboxEvent(outboxEventId: string): Promise<void> {
  eventsQueue ??= new Queue(QUEUE_NAMES.events, { connection: createRedis() });
  await eventsQueue.add(
    'outbox',
    { outboxEventId },
    {
      jobId: outboxEventId,
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    },
  );
}

// ---------- Phase 8B: notifications ----------

/** One email: a single notification, or one digest. `id` is the delivery row or the digest run. */
export type NotificationEmailJob = { target: 'notification' | 'digest'; id: string };

let notificationEmailQueue: Queue<NotificationEmailJob> | undefined;

/**
 * The job id is the row id, so queueing the same email twice (the event handler after a retry,
 * the sweep) is one job. Retries with exponential backoff; the worker writes the dead-letter
 * state to the delivery row after the last attempt. `delayMs` holds an email back until the
 * person's quiet hours end.
 */
export async function enqueueNotificationEmail(job: NotificationEmailJob, delayMs = 0): Promise<void> {
  notificationEmailQueue ??= new Queue(QUEUE_NAMES.notificationEmail, { connection: createRedis() });
  await notificationEmailQueue.add(job.target, job, {
    jobId: job.id,
    delay: Math.max(0, Math.round(delayMs)),
    attempts: NOTIFICATION_EMAIL_ATTEMPTS,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 1_000,
    removeOnFail: 5_000,
  });
}

/** What the worker tells the API about a new notification, over Redis pub/sub. No content. */
export const NOTIFICATION_PUSH_CHANNEL = 'notifications:push';
export type NotificationPush = {
  organizationId: string;
  memberId: string;
  userId: string;
  notificationId: string;
};

/** Best effort. A missed push is covered by the refocus poll in the web app. */
export async function publishNotificationPush(push: NotificationPush): Promise<void> {
  await getRedis().publish(NOTIFICATION_PUSH_CHANNEL, JSON.stringify(push));
}

// ---------- Phase C1: chat ----------

/** "A conversation changed", over Redis pub/sub. Ids only, never message content. */
export const CHAT_PUSH_CHANNEL = 'chat:push';
export type ChatPush = {
  organizationId: string;
  conversationId: string;
  /** Set for changes only one person should hear about (their read position or mute). */
  onlyUserId?: string;
  /** The older message that was edited or deleted. */
  seq?: number;
  /** The message that changed. Its content is read on delivery and never goes through Redis. */
  messageId?: string;
  created?: boolean;
  /** Someone is writing. */
  typing?: { memberId: string; name: string };
  /** Delivered or read positions moved. */
  receipts?: boolean;
  /** Someone's online state, for `onlyUserId`. */
  presence?: { online: boolean; lastSeenAt: string | null };
};

export async function publishChatPush(push: ChatPush): Promise<void> {
  await getRedis().publish(CHAT_PUSH_CHANNEL, JSON.stringify(push));
}

// ---------- Phase 12B-3: owner data export ----------

let dataExportQueue: Queue<{ exportId: string }> | undefined;

/**
 * Hands one export to the worker (jobs/data-exports.ts, its own queue). The job id is the export
 * id, so queueing it twice (the API after the commit, then the purge job's re-queue of a row that
 * never started) is one job. No retries: a failed build is recorded on the export, and asking
 * again is the owner's decision.
 */
export async function enqueueDataExport(exportId: string): Promise<void> {
  dataExportQueue ??= new Queue(DATA_EXPORT_QUEUE, { connection: createRedis() });
  await dataExportQueue.add(
    'build',
    { exportId },
    { jobId: exportId, attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
  );
}

// ---------- Phase 12B-2b: CSV import run ----------

let importRunQueue: Queue<{ importJobId: string }> | undefined;

/**
 * Hands one confirmed import to the worker (jobs/csv-import-run.ts, its own queue). The job id is
 * the import id, so queueing it twice (the API after the commit, then the sweep) is one job. No
 * retries: the run saves its own progress and a stale or queued job is picked up by the sweep.
 */
export async function enqueueImportRun(importJobId: string): Promise<void> {
  importRunQueue ??= new Queue(IMPORT_RUN_QUEUE, { connection: createRedis() });
  await importRunQueue.add(
    'run',
    { importJobId },
    { jobId: importJobId, attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
  );
}

// ---------- Platform admin: read-only queue statistics ----------

/** Every queue the worker runs. Add a name here when a job file adds a queue. */
export const ALL_QUEUE_NAMES = [
  QUEUE_NAMES.email,
  QUEUE_NAMES.maintenance,
  QUEUE_NAMES.events,
  QUEUE_NAMES.notificationEmail,
  DATA_EXPORT_QUEUE,
  IMPORT_RUN_QUEUE,
  'csv-import-results-purge',
  'csv-import-purge',
  'recurring-tasks',
  'audit-retention',
  'two-factor-resets',
  'webhook-deliveries',
  'chat-digest',
  'slack-deliveries',
] as const;

export type QueueStat = {
  name: string;
  counts: { waiting: number; active: number; delayed: number; failed: number };
  /** Newest first. Name, time, attempts and the error text only: the job's data is never read. */
  failed: { name: string; finishedOn: number | null; attemptsMade: number; failedReason: string }[];
  lastCompletedOn: number | null;
};

const statQueues = new Map<string, Queue>();

/** Counts and the last failed jobs of every queue. Read-only: nothing is retried, moved or removed. */
export async function queueStats(failedLimit = 20): Promise<QueueStat[]> {
  return Promise.all(
    ALL_QUEUE_NAMES.map(async (name): Promise<QueueStat> => {
      let queue = statQueues.get(name);
      if (!queue) {
        queue = new Queue(name, { connection: createRedis() });
        statQueues.set(name, queue);
      }
      const [counts, failed, completed] = await Promise.all([
        queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
        queue.getFailed(0, failedLimit - 1),
        queue.getCompleted(0, 0),
      ]);
      return {
        name,
        counts: {
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          delayed: counts.delayed ?? 0,
          failed: counts.failed ?? 0,
        },
        failed: failed.map((j) => ({
          name: j.name,
          finishedOn: j.finishedOn ?? null,
          attemptsMade: j.attemptsMade,
          failedReason: j.failedReason ?? '',
        })),
        lastCompletedOn: completed[0]?.finishedOn ?? null,
      };
    }),
  );
}

export async function pingRedis(): Promise<boolean> {
  try {
    return (await getRedis().ping()) === 'PONG';
  } catch {
    return false;
  }
}
