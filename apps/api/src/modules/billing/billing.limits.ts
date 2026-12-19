import type { Prisma } from '@prisma/client';
import {
  canAddMember,
  effectiveLimit,
  paidAccessEnded,
  type LimitInput,
} from '@work/shared';
import { AppError, isUniqueViolation } from '../../lib/errors';
import * as repo from './billing.repository';
import type { SubscriptionRow } from './billing.repository';

type Db = Prisma.TransactionClient;

/**
 * Creates the Free subscription for a brand-new organization. Called once from the existing
 * organization create path, inside its transaction.
 */
export async function ensureFreeSubscription(db: Db, organizationId: string) {
  const free = await repo.findPlanByCode('free', db);
  if (!free) throw new Error('The Free plan is missing. Run the billing migrations');
  return repo.createFreeSubscription(organizationId, free.id, db);
}

/**
 * The organization's subscription. Every organization has one from creation (and the migration
 * backfilled the older ones); this also covers an organization made by some other code path.
 */
export async function getOrCreateSubscription(db: Db, organizationId: string): Promise<SubscriptionRow> {
  const found = await repo.findSubscription(organizationId, db);
  if (found) return found;
  try {
    await ensureFreeSubscription(db, organizationId);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err; // someone else created it a moment ago
  }
  const created = await repo.findSubscription(organizationId, db);
  if (!created) throw new Error('Could not create the Free subscription');
  return created;
}

/** The facts the pure limit rules need, from a stored subscription and the Free plan's limit. */
export const limitInputOf = (sub: SubscriptionRow, freeMemberLimit: number): LimitInput => ({
  status: sub.status,
  planMemberLimit: sub.plan.memberLimit,
  graceEndsAt: sub.graceEndsAt,
  currentPeriodEnd: sub.currentPeriodEnd,
  cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
  freeMemberLimit,
});

export async function freeLimit(db: Db): Promise<{ name: string; limit: number }> {
  const free = await repo.findPlanByCode('free', db);
  if (!free || free.memberLimit === null) {
    throw new Error('The Free plan must exist and have a member limit');
  }
  return { name: free.name, limit: free.memberLimit };
}

/** Members plus open invitations: what counts against the limit. */
export async function countUsage(
  db: Db,
  organizationId: string,
  now: Date,
  exclude: { replacingEmail?: string; excludeInvitationId?: string } = {},
) {
  const [members, openInvitations] = await Promise.all([
    repo.countMembers(organizationId, db),
    repo.countOpenInvitations(organizationId, now, exclude, db),
  ]);
  return { members, openInvitations, used: members + openInvitations };
}

/**
 * The one place the member limit is enforced. It is called when someone is ADDED: when an
 * invitation is created and when one is accepted, and nowhere else. Refuses with 402 at the limit.
 *
 * It never removes or blocks anyone who is already a member. After a downgrade an organization
 * can be over its limit; its members stay, and only adding more is refused.
 *
 * Call it inside the caller's transaction. It locks the subscription row, so two invitations sent
 * at the same moment cannot both squeeze under the limit.
 */
export async function assertCanAddMember(
  db: Db,
  organizationId: string,
  options: { replacingEmail?: string; excludeInvitationId?: string } = {},
  now: Date = new Date(),
): Promise<void> {
  const sub = await getOrCreateSubscription(db, organizationId);
  await repo.lockSubscription(organizationId, db);
  const free = await freeLimit(db);
  const input = limitInputOf(sub, free.limit);
  const limit = effectiveLimit(input, now);
  if (limit === null) return;

  const { used } = await countUsage(db, organizationId, now, options);
  if (canAddMember(used, limit)) return;

  const planName = paidAccessEnded(input, now) ? free.name : sub.plan.name;
  throw new AppError(
    402,
    'MEMBER_LIMIT_REACHED',
    `This workspace has reached its limit of ${limit} ${limit === 1 ? 'member' : 'members'} on the ${planName} plan. ` +
      'Open invitations count too. The workspace owner can raise the limit under Billing',
  );
}
