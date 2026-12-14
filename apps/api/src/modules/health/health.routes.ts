import { Router } from 'express';
import { ok } from '../../lib/http';
import { prisma } from '../../lib/prisma';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => ok(res, { status: 'ok' }));

/** Readiness: fails when the database is unreachable. */
healthRouter.get('/health/ready', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  ok(res, { status: 'ready' });
});
