import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/** Sessions that still work: not revoked, not expired. Newest activity first. */
export const listActive = (userId: string, now: Date, db: Db = prisma) =>
  db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: [{ lastSeenAt: 'desc' }, { id: 'asc' }],
  });

/** Only ever a session of this person: another person's id looks like a missing one. */
export const findOwnActive = (userId: string, id: string, now: Date, db: Db = prisma) =>
  db.session.findFirst({ where: { id, userId, revokedAt: null, expiresAt: { gt: now } } });
