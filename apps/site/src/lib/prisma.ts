import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '@prisma/client';

/** Same connection settings as apps/api/src/lib/prisma.ts, with a smaller pool. */
function createClient() {
  const url = new URL(process.env.DATABASE_URL!);
  return new PrismaClient({
    adapter: new PrismaMariaDb({
      host: url.hostname,
      port: Number(url.port || 3306),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.slice(1),
      connectionLimit: 3,
      connectTimeout: 15_000,
      minimumIdle: 0,
      idleTimeout: 240,
      ssl: process.env.DATABASE_SSL === 'true' || url.hostname.endsWith('.tidbcloud.com'),
      allowPublicKeyRetrieval: process.env.NODE_ENV !== 'production',
      timezone: 'Z',
    }),
  });
}

const store = globalThis as { prisma?: PrismaClient };

/** Created on first use, so a build does not need a database. */
export function db() {
  return (store.prisma ??= createClient());
}
