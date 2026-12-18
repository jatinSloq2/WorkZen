import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

// ---------- Secrets ----------

export const findSecret = (userId: string, db: Db = prisma) =>
  db.twoFactorSecret.findUnique({ where: { userId } });

/** Replaces an unconfirmed enrolment. A confirmed one is never touched (the unique key refuses). */
export async function createPendingSecret(userId: string, secretEncrypted: string, db: Db = prisma) {
  await db.twoFactorSecret.deleteMany({ where: { userId, confirmedAt: null } });
  return db.twoFactorSecret.create({ data: { userId, secretEncrypted } });
}

/** Returns 1 only for the call that turns a pending enrolment on. */
export const confirmSecret = async (userId: string, step: number, now: Date, db: Db = prisma) =>
  (
    await db.twoFactorSecret.updateMany({
      where: { userId, confirmedAt: null },
      data: { confirmedAt: now, lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
    })
  ).count;

/**
 * Accepts a TOTP step only if it is newer than the last one used. The comparison happens in the
 * database, so two requests carrying the same code cannot both win. Returns 1 for the winner.
 */
export const acceptStep = async (userId: string, step: number, db: Db = prisma) =>
  (
    await db.twoFactorSecret.updateMany({
      where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
      data: { lastUsedStep: step, failedAttempts: 0 },
    })
  ).count;

export const clearFailures = (userId: string, db: Db = prisma) =>
  db.twoFactorSecret.updateMany({ where: { userId }, data: { failedAttempts: 0, lockedUntil: null } });

/** Counts one wrong code. Returns true when this one locked the person out. */
export async function registerFailure(
  userId: string,
  limit: number,
  lockUntil: Date,
  db: Db = prisma,
): Promise<boolean> {
  const row = await db.twoFactorSecret.update({
    where: { userId },
    data: { failedAttempts: { increment: 1 } },
  });
  if (row.failedAttempts < limit) return false;
  await db.twoFactorSecret.update({
    where: { userId },
    data: { failedAttempts: 0, lockedUntil: lockUntil },
  });
  return true;
}

export const deleteSecret = (userId: string, db: Db = prisma) =>
  db.twoFactorSecret.deleteMany({ where: { userId } });

// ---------- Recovery codes ----------

export async function replaceRecoveryCodes(userId: string, hashes: string[], db: Db = prisma) {
  await db.recoveryCode.deleteMany({ where: { userId } });
  await db.recoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId, codeHash })) });
}

export const deleteRecoveryCodes = (userId: string, db: Db = prisma) =>
  db.recoveryCode.deleteMany({ where: { userId } });

export const countUnusedRecoveryCodes = (userId: string, db: Db = prisma) =>
  db.recoveryCode.count({ where: { userId, usedAt: null } });

export const findRecoveryCode = (userId: string, codeHash: string, db: Db = prisma) =>
  db.recoveryCode.findUnique({ where: { userId_codeHash: { userId, codeHash } } });

/** Returns 1 only for the single caller that spends the code. */
export const spendRecoveryCode = async (id: string, now: Date, db: Db = prisma) =>
  (await db.recoveryCode.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } })).count;

// ---------- Sign-in challenges ----------

export const createChallenge = (
  data: { userId: string; tokenHash: string; expiresAt: Date },
  db: Db = prisma,
) => db.twoFactorChallenge.create({ data });

export const findChallengeByHash = (tokenHash: string, db: Db = prisma) =>
  db.twoFactorChallenge.findUnique({ where: { tokenHash } });

/** Spends one attempt of a live challenge. Returns 0 when it is used, expired or out of attempts. */
export const consumeAttempt = async (id: string, now: Date, maxAttempts: number, db: Db = prisma) =>
  (
    await db.twoFactorChallenge.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now }, attempts: { lt: maxAttempts } },
      data: { attempts: { increment: 1 } },
    })
  ).count;

/** Returns 1 only for the call that finishes the challenge. */
export const markChallengeUsed = async (id: string, now: Date, db: Db = prisma) =>
  (await db.twoFactorChallenge.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } }))
    .count;

export const deleteChallengesFor = (userId: string, db: Db = prisma) =>
  db.twoFactorChallenge.deleteMany({ where: { userId } });

export const deleteDeadChallenges = (userId: string, now: Date, db: Db = prisma) =>
  db.twoFactorChallenge.deleteMany({
    where: { userId, OR: [{ usedAt: { not: null } }, { expiresAt: { lte: now } }] },
  });
