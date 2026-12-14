import { prisma } from '../lib/prisma';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Deletes sessions, one-time tokens and invitations that have been dead for a week. */
export async function purgeExpiredAuthRecords(now = new Date()) {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  const dead = { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] };

  const [sessions, verifications, resets, invitations] = await Promise.all([
    prisma.session.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    }),
    prisma.emailVerification.deleteMany({ where: dead }),
    prisma.passwordReset.deleteMany({ where: dead }),
    // Accepted, revoked or expired for a week. The activity log keeps the history.
    prisma.invitation.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    }),
  ]);
  return {
    sessions: sessions.count,
    verifications: verifications.count,
    resets: resets.count,
    invitations: invitations.count,
  };
}
