import { describe, expect, it } from 'vitest';
import {
  combineWorkloads,
  computeWorkload,
  currentAnchor,
  periodFor,
  projectAssignment,
  shiftAnchor,
  utilizationLabel,
  type CapacityEntry,
  type WorkloadIssue,
} from './workload';
import { DEFAULT_WORKING_DAYS_MASK, maskToWorkingDays, workingDaysToMask } from './working-days';

/**
 * The reference person: 40 hours a week, Monday to Friday, so 8 hours a day.
 * The reference week is Monday 2027-03-01 to Sunday 2027-03-07.
 */
const FULL: CapacityEntry = {
  effectiveFrom: '2027-01-01',
  hoursPerWeek: 40,
  workingDays: [1, 2, 3, 4, 5],
};
const WEEK = { from: '2027-03-01', to: '2027-03-07' };
const issue = (
  id: string,
  estimateHours: number | null,
  dueDate: string | null,
  done = false,
  hasOpenChildren = false,
) => ({ id, estimateHours, dueDate, done, hasOpenChildren }) satisfies WorkloadIssue;

const run = (over: Partial<Parameters<typeof computeWorkload>[0]> = {}) =>
  computeWorkload({ ...WEEK, capacity: [FULL], holidays: [], leave: [], issues: [], ...over });

describe('available hours', () => {
  it('is the full weekly capacity in an ordinary week', () => {
    const r = run();
    expect(r).toMatchObject({
      scheduledHours: 40,
      holidayHours: 0,
      leaveHours: 0,
      availableHours: 40,
    });
  });

  it('takes a holiday off: 40 - 8 = 32', () => {
    const r = run({ holidays: [{ date: '2027-03-03', halfDay: false }] });
    expect(r).toMatchObject({ scheduledHours: 40, holidayHours: 8, availableHours: 32 });
  });

  it('takes approved leave off: three days is 24 hours, leaving 16', () => {
    const r = run({ leave: [{ startDate: '2027-03-02', endDate: '2027-03-04', halfDay: false }] });
    expect(r).toMatchObject({ leaveHours: 24, availableHours: 16 });
  });

  it('takes half a day for half-day leave and for a half-day holiday', () => {
    expect(
      run({ leave: [{ startDate: '2027-03-05', endDate: '2027-03-05', halfDay: true }] }),
    ).toMatchObject({ leaveHours: 4, availableHours: 36 });
    expect(run({ holidays: [{ date: '2027-03-05', halfDay: true }] })).toMatchObject({
      holidayHours: 4,
      availableHours: 36,
    });
  });

  it('works through a holiday week and a leave week together', () => {
    // Holiday on Monday (8), leave Wednesday to Thursday (16): 40 - 8 - 16 = 16.
    const r = run({
      holidays: [{ date: '2027-03-01', halfDay: false }],
      leave: [{ startDate: '2027-03-03', endDate: '2027-03-04', halfDay: false }],
    });
    expect(r).toMatchObject({ holidayHours: 8, leaveHours: 16, availableHours: 16 });
  });

  it('counts a date once when it is in two calendars; the larger portion wins, never the sum', () => {
    const twice = run({
      holidays: [
        { date: '2027-03-03', halfDay: false },
        { date: '2027-03-03', halfDay: false },
      ],
    });
    expect(twice).toMatchObject({ holidayHours: 8, availableHours: 32 });
    const mixed = run({
      holidays: [
        { date: '2027-03-03', halfDay: true },
        { date: '2027-03-03', halfDay: false },
      ],
    });
    expect(mixed).toMatchObject({ holidayHours: 8, availableHours: 32 });
    const bothHalf = run({
      holidays: [
        { date: '2027-03-03', halfDay: true },
        { date: '2027-03-03', halfDay: true },
      ],
    });
    expect(bothHalf).toMatchObject({ holidayHours: 4, availableHours: 36 });
  });

  it('does not take a day off twice for a holiday that falls inside leave', () => {
    const r = run({
      holidays: [{ date: '2027-03-03', halfDay: false }],
      leave: [{ startDate: '2027-03-02', endDate: '2027-03-04', halfDay: false }],
    });
    // Three days off in all: 24 hours, once.
    expect(r.holidayHours + r.leaveHours).toBe(24);
    expect(r.availableHours).toBe(16);
  });

  it('ignores holidays and leave on days the person does not work', () => {
    const r = run({
      holidays: [{ date: '2027-03-06', halfDay: false }], // Saturday
      leave: [{ startDate: '2027-03-06', endDate: '2027-03-07', halfDay: false }],
    });
    expect(r).toMatchObject({ holidayHours: 0, leaveHours: 0, availableHours: 40 });
  });

  it('follows the capacity record for working days', () => {
    // Tuesday to Saturday, 30 hours: 6 hours a day. A Saturday holiday is a working day off.
    const r = run({
      capacity: [{ effectiveFrom: '2027-01-01', hoursPerWeek: 30, workingDays: [2, 3, 4, 5, 6] }],
      holidays: [
        { date: '2027-03-01', halfDay: false }, // Monday, not a working day: ignored
        { date: '2027-03-06', halfDay: false },
      ],
    });
    expect(r).toMatchObject({ scheduledHours: 30, holidayHours: 6, availableHours: 24 });
  });

  it('uses the capacity entry in force on each day when it changes mid-period', () => {
    // 40 a week to Tuesday, then 20 a week (4 a day) from Wednesday: 8 + 8 + 4 + 4 + 4 = 28.
    const r = run({
      capacity: [
        FULL,
        { effectiveFrom: '2027-03-03', hoursPerWeek: 20, workingDays: [1, 2, 3, 4, 5] },
      ],
    });
    expect(r.availableHours).toBe(28);
  });

  it('counts only the part of the period after the first capacity entry starts', () => {
    const r = run({ capacity: [{ ...FULL, effectiveFrom: '2027-03-04' }] });
    expect(r.availableHours).toBe(16); // Thursday and Friday
  });

  it('clips leave that starts before or ends after the period', () => {
    const r = run({ leave: [{ startDate: '2027-02-25', endDate: '2027-03-02', halfDay: false }] });
    expect(r).toMatchObject({ leaveHours: 16, availableHours: 24 }); // Monday and Tuesday
  });

  it('measures a month by its own days: March 2027 has 23 working days', () => {
    const { from, to } = periodFor('month', '2027-03-17');
    expect({ from, to }).toEqual({ from: '2027-03-01', to: '2027-03-31' });
    // 8 hours a day, 23 Monday-to-Friday days.
    expect(run({ from, to }).availableHours).toBe(184);
  });
});

describe('on leave and no capacity', () => {
  it('shows on leave, with no percentage, when no hours are left', () => {
    const r = run({
      leave: [{ startDate: '2027-03-01', endDate: '2027-03-05', halfDay: false }],
      issues: [issue('a', 8, '2027-03-04')],
    });
    expect(r).toMatchObject({ availableHours: 0, label: 'on_leave', utilization: null });
    expect(r.remainingHours).toBe(8); // the work is still there
  });

  it('is on leave for a week made only of holidays', () => {
    const holidays = [1, 2, 3, 4, 5].map((d) => ({ date: `2027-03-0${d}`, halfDay: false }));
    expect(run({ holidays }).label).toBe('on_leave');
  });

  it('says no capacity when none was ever set, which is not leave', () => {
    const r = run({ capacity: [], issues: [issue('a', 8, '2027-03-04')] });
    expect(r).toMatchObject({ label: 'no_capacity', utilization: null, availableHours: 0 });
    const later = run({ capacity: [{ ...FULL, effectiveFrom: '2027-06-01' }] });
    expect(later.label).toBe('no_capacity');
  });
});

describe('remaining work and unestimated issues', () => {
  it('sums open estimated issues due in the period and lists the rest apart', () => {
    const r = run({
      issues: [
        issue('in-1', 10, '2027-03-02'),
        issue('in-2', 4.5, '2027-03-07'),
        issue('edge-start', 2, '2027-03-01'),
        issue('before', 99, '2027-02-28'),
        issue('after', 99, '2027-03-08'),
        issue('done', 99, '2027-03-03', true),
        issue('none-1', null, '2027-03-03'),
        issue('none-2', 0, '2027-03-04'),
        issue('undated', 5, null),
      ],
    });
    expect(r.counted.map((i) => i.id)).toEqual(['in-1', 'in-2', 'edge-start']);
    expect(r.remainingHours).toBe(16.5);
    expect(r.unestimated.map((i) => i.id)).toEqual(['none-1', 'none-2']);
    expect(r.noDueDate.map((i) => i.id)).toEqual(['undated']);
  });

  it('never turns an unestimated issue into zero hours of load', () => {
    const r = run({ issues: [issue('a', null, '2027-03-02'), issue('b', null, '2027-03-03')] });
    expect(r.remainingHours).toBe(0);
    expect(r.unestimated).toHaveLength(2);
    expect(r.label).toBe('under');
    expect(r.utilization).toBe(0);
  });

  it('works out a hand example: 28 of 32 available hours is 87.5%, balanced', () => {
    const r = run({
      holidays: [{ date: '2027-03-03', halfDay: false }],
      issues: [issue('a', 20, '2027-03-04'), issue('b', 8, '2027-03-05')],
    });
    expect(r).toMatchObject({
      availableHours: 32,
      remainingHours: 28,
      utilization: 87.5,
      label: 'balanced',
    });
  });

  it('works out a leave week: 12 of 16 available hours is 75%, balanced', () => {
    const r = run({
      leave: [{ startDate: '2027-03-02', endDate: '2027-03-04', halfDay: false }],
      issues: [issue('a', 12, '2027-03-05')],
    });
    expect(r).toMatchObject({
      availableHours: 16,
      remainingHours: 12,
      utilization: 75,
      label: 'balanced',
    });
  });
});

describe('overdue work', () => {
  // The reference week starts on 2027-03-01, so anything open and due earlier is overdue.
  const issues = [
    issue('a', 20, '2027-03-04'), // counted: 20
    issue('edge-in', 2, '2027-03-01'), // first day of the week: counted, 2
    issue('late-6', 6, '2027-02-26'), // overdue, estimated
    issue('late-none', null, '2027-02-20'), // overdue, no estimate
    issue('late-edge', 3, '2027-02-28'), // the last day before the week: overdue
    issue('late-done', 9, '2027-02-10', true), // finished: nowhere
  ];

  it('lists open work due before the period, with its estimate, apart from the numbers', () => {
    const r = run({ issues });
    expect(r.overdue.map((i) => i.id)).toEqual(['late-6', 'late-none', 'late-edge']);
    expect(r.overdue.map((i) => i.estimateHours)).toEqual([6, null, 3]);
    expect(r.counted.map((i) => i.id)).toEqual(['a', 'edge-in']);
  });

  it('leaves utilization exactly as it is without the overdue work: 22 of 40 is 55%', () => {
    const withOverdue = run({ issues });
    const without = run({ issues: issues.filter((i) => !i.id.startsWith('late')) });
    expect(withOverdue).toMatchObject({ remainingHours: 22, utilization: 55, label: 'under' });
    expect(withOverdue.remainingHours).toBe(without.remainingHours);
    expect(withOverdue.utilization).toBe(without.utilization);
    // Counting the 9 estimated overdue hours would have made it 31 of 40, 77.5%, balanced.
    expect(withOverdue.label).not.toBe('balanced');
  });

  it('never turns an unestimated overdue issue into zero hours, and never hides it', () => {
    const r = run({ issues: [issue('late-none', null, '2027-02-20')] });
    expect(r.overdue).toHaveLength(1);
    expect(r.overdue[0]!.estimateHours).toBeNull();
    expect(r.remainingHours).toBe(0);
    expect(r.unestimated).toEqual([]);
  });

  it('shows the same overdue work for a later period, and none for the period it falls in', () => {
    const next = run({ from: '2027-03-08', to: '2027-03-14', issues });
    // Everything open and due before 8 March is overdue for that week, including this week's issues.
    expect(next.overdue.map((i) => i.id)).toEqual([
      'a',
      'edge-in',
      'late-6',
      'late-none',
      'late-edge',
    ]);
    expect(next.remainingHours).toBe(0);
  });
});

describe('parents and their children', () => {
  // A parent with an estimate of 30 and two open subtasks of 10 and 8, plus a plain task of 4.
  const tree = [
    issue('parent', 30, '2027-03-03', false, true),
    issue('child-1', 10, '2027-03-02'),
    issue('child-2', 8, '2027-03-04'),
    issue('plain', 4, '2027-03-05'),
  ];

  it('counts the children and not the parent: 10 + 8 + 4 = 22 of 40 is 55%', () => {
    const r = run({ issues: tree });
    expect(r.remainingHours).toBe(22);
    expect(r.utilization).toBe(55);
    expect(r.label).toBe('under');
    expect(r.counted.map((i) => i.id)).toEqual(['child-1', 'child-2', 'plain']);
    expect(r.withOpenChildren.map((i) => i.id)).toEqual(['parent']);
    // Counting the parent too would have been 52 of 40: 130%, over capacity.
  });

  it('counts the parent as an ordinary issue once its children are finished: 30 of 40 is 75%', () => {
    const r = run({
      issues: [
        issue('parent', 30, '2027-03-03'),
        issue('child-1', 10, '2027-03-02', true),
        issue('child-2', 8, '2027-03-04', true),
      ],
    });
    expect(r).toMatchObject({ remainingHours: 30, utilization: 75, label: 'balanced' });
    expect(r.withOpenChildren).toEqual([]);
  });

  it('keeps a parent with open children out of every other list as well', () => {
    const r = run({
      issues: [
        issue('no-estimate', null, '2027-03-03', false, true),
        issue('late', 5, '2027-02-20', false, true),
        issue('undated', 5, null, false, true),
      ],
    });
    expect(r.withOpenChildren.map((i) => i.id)).toEqual(['no-estimate', 'late', 'undated']);
    expect([r.counted, r.unestimated, r.overdue, r.noDueDate].map((l) => l.length)).toEqual([
      0, 0, 0, 0,
    ]);
    expect(r.remainingHours).toBe(0);
  });

  it('does not add a finished parent anywhere', () => {
    const r = run({ issues: [issue('p', 30, '2027-03-03', true, true)] });
    expect(r.withOpenChildren).toEqual([]);
    expect(r.remainingHours).toBe(0);
  });

  it('adds nothing when the issue being assigned has open children', () => {
    const now = run({ issues: tree }); // 22 of 40
    expect(
      projectAssignment(now, { estimateHours: 12, dueDate: '2027-03-05', hasOpenChildren: true }),
    ).toMatchObject({ counts: false, reason: 'has_open_children', projectedRemainingHours: 22 });
    // The same issue as a leaf adds its 12 hours: 34 of 40 is 85%, balanced.
    expect(projectAssignment(now, { estimateHours: 12, dueDate: '2027-03-05' })).toMatchObject({
      counts: true,
      projectedRemainingHours: 34,
      utilization: 85,
      label: 'balanced',
    });
  });
});

describe('boundaries at 70, 90 and 100 percent', () => {
  // 40 available hours, so every hundredth of an hour matters: 28 is exactly 70%.
  const label = (remaining: number) => utilizationLabel(remaining, 40);

  it('is under capacity below 70', () => {
    expect(label(0)).toBe('under');
    expect(label(27.99)).toBe('under');
  });
  it('is balanced from 70 up to and including 90', () => {
    expect(label(28)).toBe('balanced');
    expect(label(36)).toBe('balanced');
  });
  it('is near capacity above 90 up to and including 100', () => {
    expect(label(36.01)).toBe('near');
    expect(label(40)).toBe('near');
  });
  it('is over capacity above 100', () => {
    expect(label(40.01)).toBe('over');
    expect(label(80)).toBe('over');
  });
  it('is not tipped by floating point at awkward values', () => {
    // 0.29 * 100 is 28.999999999999996 in floating point; whole hundredths keep these exact.
    expect(utilizationLabel(29, 100)).toBe('under');
    expect(utilizationLabel(70, 100)).toBe('balanced');
    expect(utilizationLabel(90, 100)).toBe('balanced');
    expect(utilizationLabel(100, 100)).toBe('near');
    expect(utilizationLabel(100.01, 100)).toBe('over');
    expect(utilizationLabel(7, 10)).toBe('balanced');
    expect(utilizationLabel(9, 10)).toBe('balanced');
    expect(utilizationLabel(10, 10)).toBe('near');
  });
  it('is on leave when there are no hours, whatever is due', () => {
    expect(utilizationLabel(0, 0)).toBe('on_leave');
    expect(utilizationLabel(50, 0)).toBe('on_leave');
  });
});

describe('periods and the organization time zone', () => {
  it('puts a week from Monday to Sunday and a month on its calendar days', () => {
    expect(periodFor('week', '2027-03-07')).toEqual({ from: '2027-03-01', to: '2027-03-07' });
    expect(periodFor('week', '2027-03-08')).toEqual({ from: '2027-03-08', to: '2027-03-14' });
    expect(periodFor('month', '2027-02-10')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(periodFor('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodFor('month', '2027-12-31')).toEqual({ from: '2027-12-01', to: '2027-12-31' });
  });

  it('decides which week it is by the organization time zone, at the midnight edge', () => {
    // 19:00 UTC on Sunday 7 March 2027 is already 00:30 on Monday 8 March in Kolkata,
    // and still Sunday afternoon in Los Angeles.
    const instant = new Date('2027-03-07T19:00:00Z');
    const kolkata = currentAnchor('Asia/Kolkata', instant);
    const la = currentAnchor('America/Los_Angeles', instant);
    expect(kolkata).toBe('2027-03-08');
    expect(la).toBe('2027-03-07');
    expect(periodFor('week', kolkata)).toEqual({ from: '2027-03-08', to: '2027-03-14' });
    expect(periodFor('week', la)).toEqual({ from: '2027-03-01', to: '2027-03-07' });
  });

  it('moves to the previous and next period', () => {
    expect(shiftAnchor('week', '2027-03-03', 1)).toBe('2027-03-10');
    expect(shiftAnchor('week', '2027-03-03', -1)).toBe('2027-02-24');
    expect(shiftAnchor('month', '2027-01-31', 1)).toBe('2027-02-01');
    expect(shiftAnchor('month', '2027-01-15', -1)).toBe('2026-12-01');
  });
});

describe('teams and assigning', () => {
  it('combines people, and leaves out people with no capacity', () => {
    const a = run({ issues: [issue('a', 20, '2027-03-02')] });
    const b = run({ issues: [issue('b', 30, '2027-03-02'), issue('c', null, '2027-03-02')] });
    const nobody = run({ capacity: [], issues: [issue('d', 50, '2027-03-02')] });
    const team = combineWorkloads([a, b, nobody]);
    expect(team).toMatchObject({
      availableHours: 80,
      remainingHours: 50,
      utilization: 62.5,
      label: 'under',
      unestimatedCount: 1,
      withoutCapacity: 1,
    });
  });

  it('is on leave only when everyone with capacity is', () => {
    const away = run({ leave: [{ startDate: WEEK.from, endDate: WEEK.to, halfDay: false }] });
    expect(combineWorkloads([away, away]).label).toBe('on_leave');
    expect(combineWorkloads([away, run()]).label).toBe('under');
    expect(combineWorkloads([run({ capacity: [] })]).label).toBe('no_capacity');
  });

  it('projects an assignment: it adds hours only for an estimated issue due in the period', () => {
    const now = run({ issues: [issue('a', 30, '2027-03-02')] }); // 75%, balanced
    const adds = projectAssignment(now, { estimateHours: 8, dueDate: '2027-03-05' });
    expect(adds).toMatchObject({
      counts: true,
      projectedRemainingHours: 38,
      utilization: 95,
      label: 'near',
    });
    const over = projectAssignment(now, { estimateHours: 12, dueDate: '2027-03-05' });
    expect(over).toMatchObject({ utilization: 105, label: 'over' });

    expect(projectAssignment(now, { estimateHours: 12, dueDate: null })).toMatchObject({
      counts: false,
      reason: 'no_due_date',
      projectedRemainingHours: 30,
      label: 'balanced',
    });
    expect(projectAssignment(now, { estimateHours: 12, dueDate: '2027-03-20' }).reason).toBe(
      'outside_period',
    );
    expect(projectAssignment(now, { estimateHours: null, dueDate: '2027-03-05' }).reason).toBe(
      'no_estimate',
    );
  });
});

describe('working days mask', () => {
  it('stores Monday to Friday as 31 and round-trips', () => {
    expect(workingDaysToMask([1, 2, 3, 4, 5])).toBe(DEFAULT_WORKING_DAYS_MASK);
    expect(DEFAULT_WORKING_DAYS_MASK).toBe(31);
    expect(maskToWorkingDays(31)).toEqual([1, 2, 3, 4, 5]);
    expect(maskToWorkingDays(workingDaysToMask([2, 3, 4, 5, 6]))).toEqual([2, 3, 4, 5, 6]);
    expect(workingDaysToMask([7])).toBe(64);
  });
});
