/**
 * Billing rules as pure functions, so they are unit tested and shared by the API and the web app.
 * Money is always an integer number of paise. There is no floating point anywhere in here.
 */

export const DEFAULT_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type BillingStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

/** What the limit rules need to know about a subscription. */
export type LimitInput = {
  status: BillingStatus;
  /** The plan's own member limit. Null means no limit (Enterprise). */
  planMemberLimit: number | null;
  /** When a failed payment's grace period ends. Null when no grace period is running. */
  graceEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** The Free plan's limit. It applies once paid access has ended. */
  freeMemberLimit: number;
};

/** A new date `days` days after `from`. Plain 24-hour days in UTC, so daylight saving never shifts it. */
export const addBillingDays = (from: Date, days: number): Date =>
  new Date(from.getTime() + days * DAY_MS);

/** The end of the grace period that starts when a payment fails. */
export const graceEndsAt = (failedAt: Date, graceDays: number = DEFAULT_GRACE_DAYS): Date =>
  addBillingDays(failedAt, graceDays);

/**
 * True once the paid plan no longer applies: the subscription was canceled, a scheduled
 * cancellation reached the end of the paid period, or the grace period after a failed payment ran out.
 * A paid period that simply passed without a renewal event does NOT end access: the provider's
 * events say what happened, and a late webhook must not punish anyone.
 */
export function paidAccessEnded(s: LimitInput, now: Date): boolean {
  if (s.status === 'canceled') return true;
  if (s.cancelAtPeriodEnd && s.currentPeriodEnd && now.getTime() >= s.currentPeriodEnd.getTime()) {
    return true;
  }
  if (s.status === 'past_due') {
    return !s.graceEndsAt || now.getTime() >= s.graceEndsAt.getTime();
  }
  return false;
}

/**
 * The member limit that applies right now, or null for no limit.
 * The plan's limit holds while the subscription is active, trialing, or past due inside the
 * grace period. After that the Free limit applies. This only ever limits ADDING members:
 * nobody is removed or locked out because of it.
 */
export function effectiveLimit(s: LimitInput, now: Date): number | null {
  return paidAccessEnded(s, now) ? s.freeMemberLimit : s.planMemberLimit;
}

/** Adding one more is allowed while the count is below the limit. No limit always allows. */
export const canAddMember = (used: number, limit: number | null): boolean =>
  limit === null || used < limit;

/** Over the limit (for example after a downgrade). Existing members stay; only adding is blocked. */
export const isOverLimit = (used: number, limit: number | null): boolean =>
  limit !== null && used > limit;

export type BillingState =
  | 'free'
  | 'trialing'
  | 'active'
  | 'canceling'
  | 'past_due'
  | 'grace_ended'
  | 'canceled';

/** One word for the screen's banner, derived from the same rules as the limit. */
export function billingState(s: LimitInput & { planCode: string }, now: Date): BillingState {
  if (s.status === 'canceled') return 'canceled';
  if (s.status === 'past_due') return paidAccessEnded(s, now) ? 'grace_ended' : 'past_due';
  if (s.cancelAtPeriodEnd) return paidAccessEnded(s, now) ? 'canceled' : 'canceling';
  if (s.planCode === 'free') return 'free';
  return s.status === 'trialing' ? 'trialing' : 'active';
}

function groupIndian(n: number): string {
  const s = String(n);
  if (s.length <= 3) return s;
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${s.slice(-3)}`;
}

/**
 * Formats whole paise as rupees: 29900 is "₹299", 150 is "₹1.50", 12345600 is "₹1,23,456".
 * Integer arithmetic only. Anything that is not a non-negative whole number is a bug, so it throws.
 */
export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new RangeError('Amounts are whole, non-negative numbers of paise');
  }
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `₹${groupIndian(rupees)}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
}
