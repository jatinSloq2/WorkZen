import { describe, expect, it } from 'vitest';
import { keepBest, termsOf } from './terms';

const team = { name: 'Team', priceMonthly: 1499, currency: 'INR', maxMembers: 25, maxProjects: 25 };

describe('subscription terms', () => {
  it('is a copy, so editing the plan later changes nothing', () => {
    const plan = { ...team };
    const bought = termsOf(plan);
    plan.maxMembers = 5;
    expect(bought.maxMembers).toBe(25);
  });

  it('never shrinks limits on an early renewal', () => {
    const next = { ...team, priceMonthly: 1999, maxMembers: 10, maxProjects: null };
    expect(keepBest(team, next)).toEqual({ ...next, maxMembers: 25, maxProjects: null });
  });
});
