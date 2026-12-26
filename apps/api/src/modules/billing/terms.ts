/** What a workspace agreed to. Saved with the subscription, so later plan edits do not change it. */
export type Terms = {
  name: string;
  priceMonthly: number | null;
  currency: string;
  maxMembers: number | null;
  maxProjects: number | null;
};

export const termsOf = (plan: Terms): Terms => ({
  name: plan.name,
  priceMonthly: plan.priceMonthly,
  currency: plan.currency,
  maxMembers: plan.maxMembers,
  maxProjects: plan.maxProjects,
});

/** null means unlimited, so it is the most generous value. */
const larger = (a: number | null, b: number | null) =>
  a === null || b === null ? null : Math.max(a, b);

/** Renewing early must not shrink the time already paid for. */
export const keepBest = (running: Terms, next: Terms): Terms => ({
  ...next,
  maxMembers: larger(running.maxMembers, next.maxMembers),
  maxProjects: larger(running.maxProjects, next.maxProjects),
});
