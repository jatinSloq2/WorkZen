import { describe, expect, it } from 'vitest';
import {
  ACCOUNTABILITY_EVENT_TYPES,
  OUTBOX_BLOCKER_RAISED,
  OUTBOX_BLOCKER_RESOLVED,
  OUTBOX_REVIEW_APPROVED,
  OUTBOX_REVIEW_CHANGES_REQUESTED,
  OUTBOX_REVIEW_REQUESTED,
  OUTBOX_TIMER_AUTOSTOPPED,
} from './accountability';
import { ageHours, formatAge, raiseBlockerSchema, resolveBlockerSchema } from './blockers';
import { saveDailyUpdateSchema } from './daily-updates';
import { decideReviewSchema, submitReviewSchema } from './reviews';

describe('event contract', () => {
  it('keeps the names the notifications work depends on', () => {
    expect(OUTBOX_REVIEW_REQUESTED).toBe('review.requested');
    expect(OUTBOX_REVIEW_APPROVED).toBe('review.approved');
    expect(OUTBOX_REVIEW_CHANGES_REQUESTED).toBe('review.changes_requested');
    expect(OUTBOX_BLOCKER_RAISED).toBe('blocker.raised');
    expect(OUTBOX_BLOCKER_RESOLVED).toBe('blocker.resolved');
    expect(OUTBOX_TIMER_AUTOSTOPPED).toBe('timer.autostopped');
    expect(ACCOUNTABILITY_EVENT_TYPES).toHaveLength(6);
  });

  it('fits the outbox type column (48 characters)', () => {
    for (const t of ACCOUNTABILITY_EVENT_TYPES) expect(t.length).toBeLessThanOrEqual(48);
  });
});

describe('review schemas', () => {
  it('lets an approval go without a comment', () => {
    const v = decideReviewSchema.parse({ decision: 'approved' });
    expect(v.comment ?? null).toBeNull();
  });

  it('needs a reason to ask for changes, and keeps it short enough for the status history', () => {
    expect(decideReviewSchema.safeParse({ decision: 'changes_requested' }).success).toBe(false);
    expect(
      decideReviewSchema.safeParse({ decision: 'changes_requested', comment: '  ' }).success,
    ).toBe(false);
    expect(
      decideReviewSchema.safeParse({ decision: 'changes_requested', comment: 'ok' }).success,
    ).toBe(false);
    expect(
      decideReviewSchema.safeParse({ decision: 'changes_requested', comment: 'Fix the tests' })
        .success,
    ).toBe(true);
    expect(
      decideReviewSchema.safeParse({ decision: 'changes_requested', comment: 'x'.repeat(501) })
        .success,
    ).toBe(false);
    expect(decideReviewSchema.safeParse({ decision: 'approved', comment: 'x'.repeat(1000) }).success).toBe(
      true,
    );
  });

  it('refuses an unknown decision', () => {
    expect(decideReviewSchema.safeParse({ decision: 'maybe' }).success).toBe(false);
    expect(decideReviewSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a request with nobody named', () => {
    expect(submitReviewSchema.safeParse({}).success).toBe(true);
    expect(submitReviewSchema.safeParse({ reviewerId: 'nope' }).success).toBe(false);
  });
});

describe('blocker schemas and age', () => {
  it('needs a reason to raise and a note to resolve', () => {
    expect(raiseBlockerSchema.safeParse({}).success).toBe(false);
    expect(raiseBlockerSchema.safeParse({ reason: 'Waiting on the API' }).success).toBe(true);
    expect(resolveBlockerSchema.safeParse({}).success).toBe(false);
    expect(resolveBlockerSchema.safeParse({ note: 'Fixed upstream' }).success).toBe(true);
  });

  it('counts whole hours and never goes negative', () => {
    expect(ageHours('2027-01-01T00:00:00Z', '2027-01-01T00:59:59Z')).toBe(0);
    expect(ageHours('2027-01-01T00:00:00Z', '2027-01-01T05:00:00Z')).toBe(5);
    expect(ageHours('2027-01-02T00:00:00Z', '2027-01-01T00:00:00Z')).toBe(0);
  });

  it('says the age in plain words', () => {
    expect(formatAge(0)).toBe('under an hour');
    expect(formatAge(1)).toBe('1 hour');
    expect(formatAge(5)).toBe('5 hours');
    expect(formatAge(47)).toBe('47 hours');
    expect(formatAge(72)).toBe('3 days');
  });
});

describe('daily update schema', () => {
  it('needs some text or a linked issue', () => {
    expect(saveDailyUpdateSchema.safeParse({}).success).toBe(false);
    expect(saveDailyUpdateSchema.safeParse({ done: '   ' }).success).toBe(false);
    expect(saveDailyUpdateSchema.safeParse({ done: 'Shipped it' }).success).toBe(true);
    expect(
      saveDailyUpdateSchema.safeParse({ issueIds: ['0b9a6f2e-8a4e-4b7e-9c52-1a0e3f4d5c6b'] }).success,
    ).toBe(true);
  });

  it('removes duplicate links and turns empty text into null', () => {
    const id = '0b9a6f2e-8a4e-4b7e-9c52-1a0e3f4d5c6b';
    const v = saveDailyUpdateSchema.parse({ done: 'x', next: '  ', issueIds: [id, id] });
    expect(v.issueIds).toEqual([id]);
    expect(v.next).toBeNull();
  });
});
