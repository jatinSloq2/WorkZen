import { Redis } from 'ioredis';
import { env } from '../config/env';

/** BullMQ requires maxRetriesPerRequest to be null. */
export function createRedis() {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

let shared: Redis | undefined;
export function getRedis() {
  return (shared ??= createRedis());
}
