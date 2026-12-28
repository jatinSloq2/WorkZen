import { DelayedError, Queue, Worker } from 'bullmq';
import { NOTIFICATION_EMAIL_ATTEMPTS } from '@work/shared';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';
import { purgeExpiredAuthRecords, purgeTrashedIssues } from './cleanup';
import {
  deliverDigestEmail,
  deliverNotificationEmail,
  listStuckDeliveries,
  markDeadIfStillPending,
} from '../modules/notifications/notifications.email';
import { createDueDigests } from '../modules/notifications/notifications.digest';
import { sendDeadlineReminders } from '../modules/notifications/notifications.reminders';
import { purgeUnsubscribeTokens } from '../modules/notifications/notifications.repository';
import { handleOutboxEvent, sweepOutbox } from './outbox';
import { QUEUE_NAMES, enqueueNotificationEmail, type EmailJob, type NotificationEmailJob } from './queues';
import { startAuditRetentionJob } from './audit-retention';
import { startTwoFactorResetJob } from './two-factor-resets';
import { autoStopTimers } from './timers';
import { startCsvImportPurgeJob } from './csv-import-purge';
import { startCsvImportRunJob } from './csv-import-run';
import { startDataExportJobs } from './data-exports';
import { startRecurringJob } from './recurring';
import { startWebhookDeliveryJob } from './webhook-deliveries';
import { startChatDigestJob } from './chat-digest';
import { startSlackDeliveryJob } from './slack-deliveries';
import { startStorageSweepJob } from './storage-sweep';

async function main() {
  const emailWorker = new Worker<EmailJob>(
    QUEUE_NAMES.email,
    async (job) => {
      await sendMail(job.data);
    },
    { connection: createRedis(), concurrency: 5 },
  );
  emailWorker.on('failed', (job, err) =>
    logger.warn(
      { jobId: job?.id, attempts: job?.attemptsMade, err: err.message },
      'Email job failed',
    ),
  );

  const eventsWorker = new Worker<{ outboxEventId: string }>(
    QUEUE_NAMES.events,
    async (job) => handleOutboxEvent(job.data.outboxEventId),
    { connection: createRedis(), concurrency: 5 },
  );
  eventsWorker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, 'Event job failed'),
  );

  // Phase 8B: one job per notification email, retried with backoff. The delivery row records the
  // outcome (sent, skipped, or dead after the last attempt) and is what stops a duplicate send.
  const notificationEmailWorker = new Worker<NotificationEmailJob>(
    QUEUE_NAMES.notificationEmail,
    async (job, token) => {
      const attempt = {
        number: job.attemptsMade + 1,
        max: job.opts.attempts ?? NOTIFICATION_EMAIL_ATTEMPTS,
      };
      const send = async (mail: {
        to: string;
        subject: string;
        text: string;
        html: string;
        headers: Record<string, string>;
        messageId: string;
      }) => {
        await sendMail(mail);
      };
      const outcome =
        job.data.target === 'digest'
          ? await deliverDigestEmail(job.data.id, attempt, send)
          : await deliverNotificationEmail(job.data.id, attempt, send);
      if (outcome.status === 'deferred') {
        // Quiet hours: wait for them to end, without using up an attempt.
        await job.moveToDelayed(outcome.until.getTime(), token);
        throw new DelayedError();
      }
    },
    { connection: createRedis(), concurrency: 5 },
  );
  notificationEmailWorker.on('failed', (job, err) => {
    logger.warn(
      { jobId: job?.id, attempts: job?.attemptsMade, err: err.message },
      'Notification email job failed',
    );
    // A job that failed before it could write its own state still ends in the dead-letter state.
    if (job && job.attemptsMade >= (job.opts.attempts ?? NOTIFICATION_EMAIL_ATTEMPTS)) {
      void markDeadIfStillPending(job.data.target, job.data.id, err).catch(() => undefined);
    }
  });

  const maintenanceQueue = new Queue(QUEUE_NAMES.maintenance, { connection: createRedis() });
  await maintenanceQueue.upsertJobScheduler('purge-auth-records', { every: 24 * 60 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('purge-trash', { every: 24 * 60 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('sweep-outbox', { every: 60 * 1000 });
  // Phase 9: stop forgotten timers (running for more than 12 hours).
  await maintenanceQueue.upsertJobScheduler('autostop-timers', { every: 5 * 60 * 1000 });
  // Phase 8B
  await maintenanceQueue.upsertJobScheduler('deadline-reminders', { every: 30 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('notification-digests', { every: 15 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('sweep-notification-emails', { every: 5 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('purge-unsubscribe-tokens', { every: 24 * 60 * 60 * 1000 });
  const maintenanceWorker = new Worker(
    QUEUE_NAMES.maintenance,
    async (job) => {
      if (job.name === 'purge-auth-records') {
        logger.info(await purgeExpiredAuthRecords(), 'Purged expired auth records');
      }
      if (job.name === 'sweep-outbox') {
        const { queued } = await sweepOutbox();
        if (queued > 0) logger.info({ queued }, 'Re-queued outbox events');
      }
      if (job.name === 'purge-trash') {
        logger.info(await purgeTrashedIssues(), 'Purged issues left in the trash');
      }
      if (job.name === 'autostop-timers') {
        const { stopped } = await autoStopTimers();
        if (stopped > 0) logger.info({ stopped }, 'Auto-stopped forgotten timers');
      }
      if (job.name === 'deadline-reminders') {
        const { created } = await sendDeadlineReminders();
        if (created > 0) logger.info({ created }, 'Sent deadline reminders');
      }
      if (job.name === 'notification-digests') {
        const result = await createDueDigests();
        if (result.created > 0) logger.info(result, 'Queued digests');
      }
      if (job.name === 'sweep-notification-emails') {
        // Emails whose job was never queued (Redis was down). Same job id, so never a duplicate job.
        const stuck = await listStuckDeliveries(10 * 60 * 1000);
        for (const id of stuck.notifications) await enqueueNotificationEmail({ target: 'notification', id });
        for (const id of stuck.digests) await enqueueNotificationEmail({ target: 'digest', id });
      }
      if (job.name === 'purge-unsubscribe-tokens') {
        const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        logger.info(await purgeUnsubscribeTokens(cutoff), 'Purged old unsubscribe tokens');
      }
    },
    { connection: createRedis() },
  );

  await startAuditRetentionJob(); // Phase 13A, own file and queue
  await startTwoFactorResetJob(); // Phase 13B, own file and queue
  await startCsvImportPurgeJob(); // Phase 12B-2a, own file and queue
  await startStorageSweepJob(); // Phase 12C, own file and queue
  await startCsvImportRunJob(); // Phase 12B-2b, own file and queues
  await startDataExportJobs(); // Phase 12B-3, own file and queue
  await startRecurringJob(); // Phase 12A-3, own file and queue

  await startWebhookDeliveryJob(); // Phase I2, own file and queue

  await startChatDigestJob(); // C4, own file and queue

  await startSlackDeliveryJob(); // Phase I5, own file and queue

  logger.info('Worker started');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Worker shutting down');
    await Promise.all([
      emailWorker.close(),
      eventsWorker.close(),
      notificationEmailWorker.close(),
      maintenanceWorker.close(),
      maintenanceQueue.close(),
    ]);
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Worker failed to start');
  process.exit(1);
});
