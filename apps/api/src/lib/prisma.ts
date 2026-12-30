import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { env } from '../config/env';

function createAdapter(databaseUrl: string) {
  const url = new URL(databaseUrl);
  // TiDB Cloud only accepts TLS on its public endpoint, and drops long-idle connections.
  // const isTiDbCloud = url.hostname.endsWith('.tidbcloud.com');
  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 10,
    connectTimeout: 15_000, // ms
    // A page asks several things at once; a new TLS connection costs more than the query.
    minimumIdle: 4,
    idleTimeout: 240, // seconds: retire idle connections before the server does
    keepAliveDelay: 30_000, // ms: TCP keep-alive, so routers do not drop a quiet socket
    // ssl: env.DATABASE_SSL || isTiDbCloud,
    // ssl: env.DATABASE_SSL,
        // `servername` is passed through to TLS (SNI), but the adapter's types do not list it.
    ssl: env.DATABASE_SSL ? ({ servername: url.hostname } as object) : false,
    // MySQL 8.4 (our Docker image) logs in with caching_sha2_password, which over a plain
    // connection needs the server's public key. Never allowed in production: use DATABASE_SSL.
    allowPublicKeyRetrieval: env.NODE_ENV !== 'production',
    timezone: 'Z', // all timestamps are stored and read as UTC
  });
}

export const prisma = new PrismaClient({
  adapter: createAdapter(env.DATABASE_URL),
  // Prisma's 5 seconds is too short when each query has a long way to travel to the database.
  transactionOptions: { maxWait: 10_000, timeout: 20_000 },
});