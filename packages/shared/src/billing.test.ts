import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRACE_DAYS,
  addBillingDays,
  billingState,
  canAddMember,
  effectiveLimit,
  formatPaise,
  graceEndsAt,
  isOverLimit,
  paidAccessEnded,
  type LimitInput,
} from './billing-rules';
import { changePlanSchema } from './billing';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2027-07-15T12:00:00.000Z');

const starter = (over: Partial<LimitInput> = {}): LimitInput => ({
  status: 'active',
  planMemberLimit: 5,
  graceEndsAt: null,
  currentPeriodEnd: new Date(now.getTime() + 10 * DAY),
  cancelAtPeriodEnd: false,
  freeMemberLimit: 3,
  ...over,
});

describe('effectiveLimit', () => {
  it('uses the plan limit while active or trialing', () => {
    expect(effectiveLimit(starter(), now)).toBe(5);
    expect(effectiveLimit(starter({ status: 'trialing' }), now)).toBe(5);
  });

  it('keeps the plan limit when past due inside the grace period', () => {
    const inside = starter({ status: 'past_due', graceEndsAt: new Date(now.getTime() + DAY) });
    expect(effectiveLimit(inside, now)).toBe(5);
  });

  it('falls back to the Free limit exactly when the grace period ends', () => {
    const grace = new Date(now.getTime());
    expect(effectiveLimit(starter({ status: 'past_due', graceEndsAt: grace }), now)).toBe(3);
    const after = new Date(now.getTime() + 1);
    expect(effectiveLimit(starter({ status: 'past_due', graceEndsAt: after }), now)).toBe(5);
  });

  it('treats a past-due subscription with no grace date as ended, not as unlimited grace', () => {
    expect(effectiveLimit(starter({ status: 'past_due', graceEndsAt: null }), now)).toBe(3);
  });

  it('applies the Free limit once cancellation has taken effect', () => {
    expect(effectiveLimit(starter({ status: 'canceled' }), now)).toBe(3);
    const ended = starter({ cancelAtPeriodEnd: true, currentPeriodEnd: new Date(now.getTime() - 1) });
    expect(effectiveLimit(ended, now)).toBe(3);
  });

  it('keeps the plan limit for the rest of the paid period after a scheduled cancellation', () => {
    expect(effectiveLimit(starter({ cancelAtPeriodEnd: true }), now)).toBe(5);
  });

  it('does not punish a renewal event that is merely late', () => {
    const late = starter({ currentPeriodEnd: new Date(now.getTime() - 3 * DAY) });
    expect(effectiveLimit(late, now)).toBe(5);
  });

  it('has no limit on Enterprise, until it ends', () => {
    const enterprise = starter({ planMemberLimit: null });
    expect(effectiveLimit(enterprise, now)).toBeNull();
    expect(effectiveLimit({ ...enterprise, status: 'canceled' }, now)).toBe(3);
  });

  it('leaves the Free plan at its own limit', () => {
    expect(effectiveLimit(starter({ planMemberLimit: 3, currentPeriodEnd: null }), now)).toBe(3);
  });
});

describe('member counting', () => {
  it('allows adding only below the limit', () => {
    expect(canAddMember(2, 3)).toBe(true);
    expect(canAddMember(3, 3)).toBe(false);
    expect(canAddMember(4, 3)).toBe(false);
    expect(canAddMember(10_000, null)).toBe(true);
  });

  it('reports over the limit only when above it', () => {
    expect(isOverLimit(3, 3)).toBe(false);
    expect(isOverLimit(4, 3)).toBe(true);
    expect(isOverLimit(99, null)).toBe(false);
  });
});

describe('grace dates', () => {
  it('adds whole 24-hour days', () => {
    expect(addBillingDays(now, 1).toISOString()).toBe('2027-07-16T12:00:00.000Z');
    expect(addBillingDays(now, 0).getTime()).toBe(now.getTime());
  });

  it('defaults to seven days and honours a different setting', () => {
    expect(DEFAULT_GRACE_DAYS).toBe(7);
    expect(graceEndsAt(now).toISOString()).toBe('2027-07-22T12:00:00.000Z');
    expect(graceEndsAt(now, 3).toISOString()).toBe('2027-07-18T12:00:00.000Z');
  });

  it('crosses month and year ends', () => {
    expect(graceEndsAt(new Date('2027-12-29T00:00:00.000Z')).toISOString()).toBe(
      '2028-01-05T00:00:00.000Z',
    );
  });
});

describe('paidAccessEnded and billingState', () => {
  const state = (over: Partial<LimitInput> = {}, planCode = 'starter') =>
    billingState({ ...starter(over), planCode }, now);

  it('names each situation once', () => {
    expect(state({ planMemberLimit: 3 }, 'free')).toBe('free');
    expect(state()).toBe('active');
    expect(state({ status: 'trialing' })).toBe('trialing');
    expect(state({ cancelAtPeriodEnd: true })).toBe('canceling');
    expect(state({ status: 'past_due', graceEndsAt: new Date(now.getTime() + DAY) })).toBe('past_due');
    expect(state({ status: 'past_due', graceEndsAt: new Date(now.getTime() - DAY) })).toBe(
      'grace_ended',
    );
    expect(state({ status: 'canceled' })).toBe('canceled');
  });

  it('agrees with the limit', () => {
    expect(paidAccessEnded(starter({ status: 'canceled' }), now)).toBe(true);
    expect(paidAccessEnded(starter(), now)).toBe(false);
  });
});

describe('formatPaise', () => {
  it('formats whole rupees without decimals', () => {
    expect(formatPaise(0)).toBe('₹0');
    expect(formatPaise(29900)).toBe('₹299');
    expect(formatPaise(79900)).toBe('₹799');
    expect(formatPaise(199900)).toBe('₹1,999');
  });

  it('keeps paise exactly, with two digits', () => {
    expect(formatPaise(5)).toBe('₹0.05');
    expect(formatPaise(150)).toBe('₹1.50');
    expect(formatPaise(100_01)).toBe('₹100.01');
  });

  it('groups in the Indian way', () => {
    expect(formatPaise(100_000_00)).toBe('₹1,00,000');
    expect(formatPaise(12_345_600)).toBe('₹1,23,456');
    expect(formatPaise(1_234_567_00)).toBe('₹12,34,567');
  });

  it('refuses fractions, negatives and non-numbers', () => {
    expect(() => formatPaise(10.5)).toThrow(RangeError);
    expect(() => formatPaise(-1)).toThrow(RangeError);
    expect(() => formatPaise(Number.NaN)).toThrow(RangeError);
    expect(() => formatPaise(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('changePlanSchema', () => {
  it('accepts the paid self-serve plans only', () => {
    for (const planCode of ['starter', 'growth', 'business']) {
      expect(changePlanSchema.safeParse({ planCode }).success).toBe(true);
    }
    for (const planCode of ['free', 'enterprise', 'platinum', '']) {
      expect(changePlanSchema.safeParse({ planCode }).success).toBe(false);
    }
    expect(changePlanSchema.safeParse({}).success).toBe(false);
  });
});
