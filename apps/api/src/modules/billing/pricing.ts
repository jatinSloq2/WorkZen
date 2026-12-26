import { CYCLES, type Cycle, type QuoteDto } from '@work/shared';
import type { Terms } from './terms';

export const DAY_MS = 86_400_000;
export const CYCLE_DAYS: Record<Cycle, number> = { monthly: 30, quarterly: 90, yearly: 365 };
/** Razorpay's smallest order is one rupee. */
const MINIMUM = 100;

export type Sellable = Terms & {
  id: string;
  priceQuarterly: number | null;
  priceYearly: number | null;
};

/** What the workspace holds now. */
export type Held = {
  planId: string;
  terms: Terms;
  cycle: Cycle | null;
  paidUntil: Date | null;
  /** Value of one paid day, in paise. */
  dayRate: number | null;
  /** Given by the platform with no end date. */
  assigned: boolean;
};

export const priceOf = (plan: Sellable, cycle: Cycle) => {
  const rupees = {
    monthly: plan.priceMonthly,
    quarterly: plan.priceQuarterly,
    yearly: plan.priceYearly,
  }[cycle];
  return rupees ? rupees * 100 : null;
};

const covers = (next: number | null, now: number | null) =>
  next === null || (now !== null && next >= now);

/** A higher price, and no limit smaller than what they have. */
export const isUpgrade = (now: Terms, next: Terms) =>
  (next.priceMonthly ?? 0) > (now.priceMonthly ?? 0) &&
  covers(next.maxMembers, now.maxMembers) &&
  covers(next.maxProjects, now.maxProjects);

export const daysLeft = (held: Held | null, now: number) =>
  held?.paidUntil ? Math.max(0, held.paidUntil.getTime() - now) / DAY_MS : 0;

export const rateOf = (held: Held) => held.dayRate ?? ((held.terms.priceMonthly ?? 0) * 100) / 30;

export function quote(
  held: Held | null,
  plan: Sellable,
  cycle: Cycle,
  now = Date.now(),
): QuoteDto | null {
  const price = priceOf(plan, cycle);
  if (price === null) return null;
  const base = {
    planId: plan.id,
    cycle,
    price,
    credit: 0,
    payable: price,
    days: CYCLE_DAYS[cycle],
  };
  const blocked = (reason: string) => ({ ...base, reason });

  const left = daysLeft(held, now);
  // Nothing running: any plan and cycle may be bought.
  if (!held || (!held.assigned && left === 0)) return { ...base, reason: null };

  const same = held.planId === plan.id;
  if (held.assigned) {
    if (same || !isUpgrade(held.terms, plan)) return blocked('Contact us to change this plan.');
    return { ...base, reason: null };
  }
  if (held.cycle && CYCLES.indexOf(cycle) < CYCLES.indexOf(held.cycle)) {
    return blocked(`You pay ${held.cycle}. Choose the same or a longer cycle.`);
  }
  // Renewing keeps the days left and adds a full period.
  if (same) return { ...base, reason: null };
  if (!isUpgrade(held.terms, plan)) return blocked('Moving to a smaller plan is not available.');

  const credit = Math.floor(left * rateOf(held));
  const payable = Math.max(MINIMUM, price - credit);
  // Credit worth more than the new price becomes extra days, so none of it is lost.
  const spare = Math.max(0, credit - (price - payable));
  const days = CYCLE_DAYS[cycle] + Math.floor(spare / (price / CYCLE_DAYS[cycle]));
  return { ...base, credit: price - payable, payable, days, reason: null };
}
