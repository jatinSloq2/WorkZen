import { prisma } from '../lib/prisma';
import { endSubscription } from '../modules/billing/billing.events';
import { findSubscription } from '../modules/billing/billing.repository';

/**
 * The daily billing sweep. Safe to run twice: each row is ended only if it is still in the state
 * the query saw, and an ended row no longer matches.
 *
 *  1. A past-due subscription whose grace period has ended stops counting as paid, so the Free
 *     member limit applies.
 *  2. A subscription set to cancel at period end, whose period has ended, is ended.
 *
 * Nothing is deleted and nobody is removed: only the limit on ADDING members changes.
 */
export async function runBillingMaintenance(now = new Date()) {
  const graceEnded = await prisma.organizationSubscription.findMany({
    where: { status: 'past_due', graceEndsAt: { lte: now } },
    select: { id: true, organizationId: true },
  });
  const periodEnded = await prisma.organizationSubscription.findMany({
    where: {
      cancelAtPeriodEnd: true,
      status: { in: ['active', 'trialing', 'past_due'] },
      currentPeriodEnd: { lte: now },
    },
    select: { id: true, organizationId: true },
  });

  let ended = 0;
  const end = async (id: string, organizationId: string, reason: 'grace_ended' | 'period_ended') => {
    const done = await prisma.$transaction(async (tx) => {
      const sub = await findSubscription(organizationId, tx);
      // Re-check inside the transaction: another run or a webhook may have got here first.
      if (!sub || sub.id !== id || sub.status === 'canceled') return false;
      const stillDue =
        reason === 'grace_ended'
          ? sub.status === 'past_due' && sub.graceEndsAt !== null && sub.graceEndsAt <= now
          : sub.cancelAtPeriodEnd && sub.currentPeriodEnd !== null && sub.currentPeriodEnd <= now;
      if (!stillDue) return false;
      await endSubscription(tx, sub, now, now, reason);
      return true;
    });
    if (done) ended += 1;
  };

  for (const s of graceEnded) await end(s.id, s.organizationId, 'grace_ended');
  for (const s of periodEnded) await end(s.id, s.organizationId, 'period_ended');
  return { graceEnded: graceEnded.length, periodEnded: periodEnded.length, ended };
}
