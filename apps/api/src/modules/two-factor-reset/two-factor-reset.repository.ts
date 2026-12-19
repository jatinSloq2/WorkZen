import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  requestedBy: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.TwoFactorResetInclude;

export type ResetRow = Prisma.TwoFactorResetGetPayload<{ include: typeof include }>;

export const findPendingForUser = (userId: string, db: Db | typeof prisma = prisma) =>
  db.twoFactorReset.findFirst({ where: { userId, status: 'pending' }, include });

export const findByTokenHash = (tokenHash: string, db: Db | typeof prisma = prisma) =>
  db.twoFactorReset.findUnique({ where: { tokenHash }, include });

export const create = (data: Prisma.TwoFactorResetUncheckedCreateInput, db: Db) =>
  db.twoFactorReset.create({ data, include });

/** Moves a pending row on. Returns how many rows moved: 0 means somebody else got there first. */
export async function settle(
  id: string,
  to: 'cancelled' | 'applied',
  now: Date,
  db: Db | typeof prisma = prisma,
) {
  const result = await db.twoFactorReset.updateMany({
    where: { id, status: 'pending' },
    data: {
      status: to,
      pendingUserId: null, // frees the one-pending-per-person key
      ...(to === 'cancelled' ? { cancelledAt: now } : { appliedAt: now }),
    },
  });
  return result.count;
}

export const listDue = (now: Date, take: number) =>
  prisma.twoFactorReset.findMany({
    where: { status: 'pending', effectiveAt: { lte: now } },
    orderBy: [{ effectiveAt: 'asc' }, { id: 'asc' }],
    take,
    select: { id: true, userId: true },
  });

export const hasConfirmedSecret = async (userId: string, db: Db | typeof prisma = prisma) =>
  (await db.twoFactorSecret.count({ where: { userId, confirmedAt: { not: null } } })) > 0;

export const memberships = (userId: string, db: Db | typeof prisma = prisma) =>
  db.organizationMember.findMany({ where: { userId }, select: { id: true, organizationId: true } });

/** Removes the secret, the recovery codes and any open sign-in challenge: nothing is left to reset. */
export async function removeTwoFactor(userId: string, db: Db) {
  await db.twoFactorSecret.deleteMany({ where: { userId } });
  await db.recoveryCode.deleteMany({ where: { userId } });
  await db.twoFactorChallenge.deleteMany({ where: { userId } });
}
