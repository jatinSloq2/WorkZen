import { describe, expect, it } from 'vitest';
import { DAY_MS, quote, type Held, type Sellable } from './pricing';

const plan = (id: string, monthly: number, limit: number): Sellable => ({
  id,
  name: id,
  currency: 'INR',
  priceMonthly: monthly,
  priceQuarterly: monthly * 3,
  priceYearly: monthly * 10,
  maxMembers: limit,
  maxProjects: limit,
});
const small = plan('small', 300, 10);
const big = plan('big', 900, 25);
const now = Date.now();
const held = (p: Sellable, cycle: 'monthly' | 'quarterly', days: number): Held => ({
  planId: p.id,
  terms: p,
  cycle,
  paidUntil: new Date(now + days * DAY_MS),
  dayRate: ((p.priceMonthly ?? 0) * 100) / 30,
  assigned: false,
});

describe('quote', () => {
  it('takes the unused days off an upgrade', () => {
    expect(quote(held(small, 'monthly', 15), big, 'monthly', now)).toMatchObject({
      price: 90000,
      credit: 15000,
      payable: 75000,
      days: 30,
      reason: null,
    });
  });

  it('blocks a smaller plan and a shorter cycle', () => {
    expect(quote(held(big, 'monthly', 10), small, 'yearly', now)?.reason).toBeTruthy();
    expect(quote(held(small, 'quarterly', 10), big, 'monthly', now)?.reason).toBeTruthy();
    expect(quote(held(small, 'quarterly', 10), big, 'yearly', now)?.reason).toBeNull();
  });

  it('charges full price to renew, or once the plan has ended', () => {
    expect(quote(held(small, 'monthly', 10), small, 'monthly', now)?.payable).toBe(30000);
    expect(quote(held(big, 'quarterly', 0), small, 'monthly', now)?.reason).toBeNull();
  });

  it('turns spare credit into days', () => {
    const rich = { ...held(small, 'monthly', 200), dayRate: 1000 };
    const q = quote(rich, big, 'monthly', now)!;
    expect(q.payable).toBe(100);
    expect(q.days).toBeGreaterThan(30);
  });
});
