/**
 * A delivery loop that costs little when there is nothing to send: it asks again quickly after
 * finding work and more slowly while idle. The API and worker share one small server, and a
 * queue that woke every 5 seconds kept it, Redis and the database busy for nothing.
 * Each delivery claims its row first, so several servers can run this safely.
 */
import { Queue } from 'bullmq';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';

const BUSY_MS = 2_000;
const IDLE_MS = 20_000;
const PURGE_MS = 24 * 60 * 60_000;

export function startPollLoop(input: {
  name: string;
  run: () => Promise<{ due: number }>;
  purge: () => Promise<unknown>;
}) {
  const { name, run, purge } = input;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let wait = BUSY_MS;
  const failed = (err: unknown) => logger.warn({ err, job: name }, 'Delivery loop failed');

  async function tick() {
    try {
      const { due } = await run();
      wait = due > 0 ? BUSY_MS : Math.min(wait * 2, IDLE_MS);
    } catch (err) {
      failed(err);
      wait = IDLE_MS;
    }
    if (!stopped) timer = setTimeout(() => void tick(), wait);
  }
  void tick();
  const daily = setInterval(() => void purge().catch(failed), PURGE_MS);

  // These used to be BullMQ queues. Their schedulers would keep adding jobs nobody takes.
  const connection = createRedis();
  const old = new Queue(name, { connection });
  void old
    .obliterate({ force: true })
    .catch(failed)
    .finally(() => void old.close().then(() => connection.quit()).catch(failed));

  const close = () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(daily);
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  return { close };
}
