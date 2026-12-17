import { describe, expect, it } from 'vitest';
import { STATUS_CATEGORIES, type StatusCategory } from './issues';
import { todayIn } from './people';
import {
  DEFAULT_TRANSITIONS,
  checkMove,
  isOverdue,
  movesForward,
  resolveMoves,
  skippedCategories,
  transitionReasonSchema,
  type RuleStatus,
  type RuleTransition,
} from './workflow';

const statuses: RuleStatus[] = STATUS_CATEGORIES.map((category, position) => ({
  id: category,
  category,
  position,
}));
const names = Object.fromEntries(statuses.map((s) => [s.id, s.id]));
const transitions: RuleTransition[] = DEFAULT_TRANSITIONS.map((t) => ({
  fromStatusId: t.from,
  toStatusId: t.to,
  requiresReason: t.requiresReason,
}));
const both = { reviewRequired: true, testingRequired: true };
const status = (c: StatusCategory) => statuses.find((s) => s.id === c)!;
const move = (from: StatusCategory, to: StatusCategory, stages = both) =>
  checkMove(statuses, transitions, stages, status(from), status(to), names);

describe('default workflow', () => {
  it('moves one step forward at a time', () => {
    expect(move('backlog', 'todo')).toEqual({ ok: true, requiresReason: false });
    expect(move('todo', 'in_progress')).toEqual({ ok: true, requiresReason: false });
    expect(move('in_progress', 'in_review')).toEqual({ ok: true, requiresReason: false });
    expect(move('in_review', 'testing')).toEqual({ ok: true, requiresReason: false });
    expect(move('testing', 'done')).toEqual({ ok: true, requiresReason: false });
  });

  it('refuses jumps, so Done cannot be skipped to', () => {
    for (const [from, to] of [
      ['backlog', 'done'],
      ['todo', 'done'],
      ['in_progress', 'done'],
      ['in_progress', 'testing'],
      ['backlog', 'in_progress'],
    ] as const) {
      expect(move(from, to)).toMatchObject({ ok: false, code: 'TRANSITION_NOT_ALLOWED' });
    }
  });

  it('lets review and testing send work back to In Progress, with a reason', () => {
    expect(move('in_review', 'in_progress')).toEqual({ ok: true, requiresReason: true });
    expect(move('testing', 'in_progress')).toEqual({ ok: true, requiresReason: true });
    expect(move('done', 'in_progress')).toEqual({ ok: true, requiresReason: true });
  });

  it('does not ask for a reason on ordinary backward steps', () => {
    expect(move('todo', 'backlog')).toEqual({ ok: true, requiresReason: false });
    expect(move('in_progress', 'todo')).toEqual({ ok: true, requiresReason: false });
  });

  it('answers the same status with its own code', () => {
    expect(move('todo', 'todo')).toMatchObject({ ok: false, code: 'SAME_STATUS' });
  });

  it('knows forward from back', () => {
    expect(movesForward(status('todo'), status('in_progress'))).toBe(true);
    expect(movesForward(status('testing'), status('in_progress'))).toBe(false);
  });
});

describe('a project that turns stages off', () => {
  it('lists the skipped categories', () => {
    expect([...skippedCategories({ reviewRequired: false, testingRequired: true })]).toEqual([
      'in_review',
    ]);
    expect(skippedCategories(both).size).toBe(0);
  });

  it('refuses to move into a skipped stage', () => {
    const noReview = { reviewRequired: false, testingRequired: true };
    expect(move('in_progress', 'in_review', noReview)).toMatchObject({
      ok: false,
      code: 'STAGE_SKIPPED',
    });
    const noTesting = { reviewRequired: true, testingRequired: false };
    expect(move('in_review', 'testing', noTesting)).toMatchObject({
      ok: false,
      code: 'STAGE_SKIPPED',
    });
  });

  it('bridges over review: In Progress goes straight to Testing', () => {
    const noReview = { reviewRequired: false, testingRequired: true };
    expect(move('in_progress', 'testing', noReview)).toEqual({ ok: true, requiresReason: false });
  });

  it('bridges over testing: In Review goes straight to Done', () => {
    const noTesting = { reviewRequired: true, testingRequired: false };
    expect(move('in_review', 'done', noTesting)).toEqual({ ok: true, requiresReason: false });
  });

  it('bridges over both: In Progress goes straight to Done', () => {
    const neither = { reviewRequired: false, testingRequired: false };
    expect(move('in_progress', 'done', neither)).toEqual({ ok: true, requiresReason: false });
    expect(move('todo', 'done', neither)).toMatchObject({ ok: false });
  });

  it('keeps moves OUT of a skipped stage, so an issue already there is not stranded', () => {
    const noReview = { reviewRequired: false, testingRequired: true };
    expect(move('in_review', 'testing', noReview)).toEqual({ ok: true, requiresReason: false });
    expect(move('in_review', 'in_progress', noReview)).toEqual({ ok: true, requiresReason: true });
  });

  it('a bridge keeps the stricter reason rule', () => {
    const custom: RuleTransition[] = [
      { fromStatusId: 'todo', toStatusId: 'in_review', requiresReason: true },
      { fromStatusId: 'in_review', toStatusId: 'testing', requiresReason: false },
    ];
    const moves = resolveMoves(statuses, custom, { reviewRequired: false, testingRequired: true });
    expect(moves).toContainEqual({ fromStatusId: 'todo', toStatusId: 'testing', requiresReason: true });
  });

  it('ignores rows that point at statuses outside the workflow', () => {
    const stray: RuleTransition[] = [
      { fromStatusId: 'todo', toStatusId: 'not-in-this-workflow', requiresReason: false },
    ];
    expect(resolveMoves(statuses, stray, both)).toEqual([]);
  });
});

describe('transition reason', () => {
  it('trims, and refuses empty or very long reasons', () => {
    expect(transitionReasonSchema.parse('  Missing tests  ')).toBe('Missing tests');
    expect(transitionReasonSchema.safeParse('   ').success).toBe(false);
    expect(transitionReasonSchema.safeParse('x'.repeat(501)).success).toBe(false);
  });
});

describe('overdue', () => {
  const now = new Date('2026-12-16T20:00:00.000Z');

  it('is worked out from the due date in the workspace time zone', () => {
    // 20:00 UTC is already 01:30 on the 17th in Kolkata, still the afternoon of the 16th in LA.
    expect(todayIn('Asia/Kolkata', now)).toBe('2026-12-17');
    expect(todayIn('UTC', now)).toBe('2026-12-16');
    expect(todayIn('America/Los_Angeles', now)).toBe('2026-12-16');

    expect(isOverdue('2026-12-16', 'in_progress', todayIn('Asia/Kolkata', now))).toBe(true);
    expect(isOverdue('2026-12-16', 'in_progress', todayIn('UTC', now))).toBe(false);
    expect(isOverdue('2026-12-16', 'in_progress', todayIn('America/Los_Angeles', now))).toBe(false);
  });

  it('is never overdue when done or without a due date', () => {
    expect(isOverdue('2020-01-01', 'done', '2026-12-16')).toBe(false);
    expect(isOverdue(null, 'todo', '2026-12-16')).toBe(false);
  });

  it('does not depend on the status, only on done or not', () => {
    for (const c of STATUS_CATEGORIES.filter((x) => x !== 'done')) {
      expect(isOverdue('2020-01-01', c, '2026-12-16')).toBe(true);
    }
  });
});
