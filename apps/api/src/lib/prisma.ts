import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { env } from '../config/env';

function createAdapter(databaseUrl: string) {
  const url = new URL(databaseUrl);
  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 10, connectTimeout: 15000,
    ssl: env.DATABASE_SSL,
    // MySQL 8.4 (our Docker image) logs in with caching_sha2_password, which over a plain
    // connection needs the server's public key. Never allowed in production: use DATABASE_SSL.
    allowPublicKeyRetrieval: env.NODE_ENV !== 'production',
    timezone: 'Z', // all timestamps are stored and read as UTC
  });
}

export const prisma = new PrismaClient({ adapter: createAdapter(env.DATABASE_URL) });
