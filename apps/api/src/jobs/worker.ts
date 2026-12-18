import { Queue, Worker } from 'bullmq';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';
import { purgeExpiredAuthRecords, purgeTrashedIssues } from './cleanup';
import { handleOutboxEvent, sweepOutbox } from './outbox';
import { QUEUE_NAMES, type EmailJob } from './queues';
import { autoStopTimers } from './timers';

const transport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
});

async function main() {
  const emailWorker = new Worker<EmailJob>(
    QUEUE_NAMES.email,
    async (job) => {
      await transport.sendMail({ from: env.EMAIL_FROM, ...job.data });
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

  const maintenanceQueue = new Queue(QUEUE_NAMES.maintenance, { connection: createRedis() });
  await maintenanceQueue.upsertJobScheduler('purge-auth-records', { every: 24 * 60 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('purge-trash', { every: 24 * 60 * 60 * 1000 });
  await maintenanceQueue.upsertJobScheduler('sweep-outbox', { every: 60 * 1000 });
  // Phase 9: stop forgotten timers (running for more than 12 hours).
  await maintenanceQueue.upsertJobScheduler('autostop-timers', { every: 5 * 60 * 1000 });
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
    },
    { connection: createRedis() },
  );

  logger.info('Worker started');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Worker shutting down');
    await Promise.all([
      emailWorker.close(),
      eventsWorker.close(),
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
