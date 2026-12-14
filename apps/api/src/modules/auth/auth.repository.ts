import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/** Either the shared client or a transaction client. */
type Db = Prisma.TransactionClient;

// Users
export const findUserByEmail = (email: string, db: Db = prisma) =>
  db.user.findUnique({ where: { email } });
export const findUserById = (id: string, db: Db = prisma) => db.user.findUnique({ where: { id } });
export const createUser = (data: Prisma.UserCreateInput, db: Db = prisma) =>
  db.user.create({ data });
export const updateUser = (id: string, data: Prisma.UserUpdateInput, db: Db = prisma) =>
  db.user.update({ where: { id }, data });

// Email verification tokens
export const deleteUnusedEmailVerifications = (userId: string, db: Db = prisma) =>
  db.emailVerification.deleteMany({ where: { userId, usedAt: null } });
export const createEmailVerification = (
  data: { userId: string; tokenHash: string; expiresAt: Date },
  db: Db = prisma,
) => db.emailVerification.create({ data });
export const findEmailVerificationByHash = (tokenHash: string, db: Db = prisma) =>
  db.emailVerification.findUnique({ where: { tokenHash }, include: { user: true } });
/** Returns 1 only for the single caller that wins the race to use the token. */
export const consumeEmailVerification = async (id: string, now: Date, db: Db = prisma) =>
  (
    await db.emailVerification.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    })
  ).count;

// Password reset tokens
export const deleteUnusedPasswordResets = (userId: string, db: Db = prisma) =>
  db.passwordReset.deleteMany({ where: { userId, usedAt: null } });
export const createPasswordReset = (
  data: { userId: string; tokenHash: string; expiresAt: Date },
  db: Db = prisma,
) => db.passwordReset.create({ data });
export const findPasswordResetByHash = (tokenHash: string, db: Db = prisma) =>
  db.passwordReset.findUnique({ where: { tokenHash }, include: { user: true } });
export const consumePasswordReset = async (id: string, now: Date, db: Db = prisma) =>
  (
    await db.passwordReset.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    })
  ).count;
export const invalidateOtherPasswordResets = (userId: string, now: Date, db: Db = prisma) =>
  db.passwordReset.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });

// Sessions
export const createSession = (
  data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent?: string;
    ipAddress?: string;
  },
  db: Db = prisma,
) => db.session.create({ data });
export const findSessionByHash = (tokenHash: string, db: Db = prisma) =>
  db.session.findUnique({ where: { tokenHash }, include: { user: true } });
export const touchSession = (id: string, now: Date, db: Db = prisma) =>
  db.session.update({ where: { id }, data: { lastSeenAt: now } });
export const revokeSession = (id: string, now: Date, db: Db = prisma) =>
  db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
export const revokeUserSessions = (
  userId: string,
  now: Date,
  exceptSessionId?: string,
  db: Db = prisma,
) =>
  db.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: now },
  });
