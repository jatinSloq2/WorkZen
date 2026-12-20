import { describe, expect, it } from 'vitest';
import {
  currentPeriod,
  describeSchedule,
  isCalendarDate,
  latestPeriodAtOrBefore,
  localDateOf,
  nextPeriodAfter,
  periodOnDate,
  planDuePeriods,
  scheduleProblems,
  upcomingPeriods,
  zonedInstant,
  parseDay,
  type RecurringSchedule,
} from './recurring-schedule';

const base: RecurringSchedule = {
  kind: 'daily',
  weekdays: [],
  dayOfMonth: null,
  intervalDays: null,
  timeOfDay: '09:00',
  timeZone: 'UTC',
  startDate: '2027-01-01',
  endDate: null,
};
const rule = (over: Partial<RecurringSchedule>): RecurringSchedule => ({ ...base, ...over });
const at = (iso: string) => new Date(iso);
const keys = (s: RecurringSchedule, from: string, n: number) =>
  upcomingPeriods(s, at(from), n).map((p) => p.key);

describe('daily', () => {
  it('is due once a day at the time of day', () => {
    expect(keys(base, '2027-03-01T00:00:00Z', 3)).toEqual(['2027-03-01', '2027-03-02', '2027-03-03']);
  });
  it('after the time has passed, the next period is tomorrow', () => {
    expect(keys(base, '2027-03-01T09:00:00Z', 1)).toEqual(['2027-03-02']);
    expect(keys(base, '2027-03-01T08:59:59Z', 1)).toEqual(['2027-03-01']);
  });
});

describe('weekly', () => {
  // 2027-03-01 is a Monday.
  it('uses every chosen weekday', () => {
    const s = rule({ kind: 'weekly', weekdays: [1, 4] });
    expect(keys(s, '2027-03-01T10:00:00Z', 4)).toEqual([
      '2027-03-04',
      '2027-03-08',
      '2027-03-11',
      '2027-03-15',
    ]);
  });
  it('handles Sunday and a week that wraps a month end', () => {
    const s = rule({ kind: 'weekly', weekdays: [7] });
    expect(keys(s, '2027-03-25T00:00:00Z', 2)).toEqual(['2027-03-28', '2027-04-04']);
  });
});

describe('monthly on a day of the month', () => {
  it('uses the last day when the month is shorter (28, 29, 30 and 31 day months)', () => {
    const s = rule({ kind: 'monthly_day', dayOfMonth: 31, startDate: '2027-01-01' });
    expect(keys(s, '2027-01-01T00:00:00Z', 5)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]);
  });
  it('knows leap years', () => {
    const s = rule({ kind: 'monthly_day', dayOfMonth: 30, startDate: '2028-01-01' });
    expect(keys(s, '2028-02-01T00:00:00Z', 2)).toEqual(['2028-02-29', '2028-03-30']);
    const t = rule({ kind: 'monthly_day', dayOfMonth: 29, startDate: '2027-01-01' });
    expect(keys(t, '2027-02-01T00:00:00Z', 1)).toEqual(['2027-02-28']);
  });
  it('a day in the middle stays in the middle', () => {
    const s = rule({ kind: 'monthly_day', dayOfMonth: 15 });
    expect(keys(s, '2027-03-15T09:00:00Z', 2)).toEqual(['2027-04-15', '2027-05-15']);
  });
});

describe('monthly on the last day', () => {
  it('is the last day of each month, including February in a leap year', () => {
    const s = rule({ kind: 'monthly_last_day', startDate: '2027-12-01' });
    expect(keys(s, '2027-12-01T00:00:00Z', 4)).toEqual([
      '2027-12-31',
      '2028-01-31',
      '2028-02-29',
      '2028-03-31',
    ]);
  });
});

describe('every N days', () => {
  it('counts from the start date', () => {
    const s = rule({ kind: 'every_n_days', intervalDays: 10, startDate: '2027-03-01' });
    expect(keys(s, '2027-02-01T00:00:00Z', 3)).toEqual(['2027-03-01', '2027-03-11', '2027-03-21']);
    expect(keys(s, '2027-03-12T00:00:00Z', 2)).toEqual(['2027-03-21', '2027-03-31']);
  });
});

describe('start and end date', () => {
  it('does not fire before the start date', () => {
    const s = rule({ startDate: '2027-06-10' });
    expect(keys(s, '2027-01-01T00:00:00Z', 1)).toEqual(['2027-06-10']);
    expect(latestPeriodAtOrBefore(s, at('2027-06-09T12:00:00Z'))).toBeNull();
  });
  it('stops after the end date, which is inclusive', () => {
    const s = rule({ endDate: '2027-03-03' });
    expect(keys(s, '2027-03-01T00:00:00Z', 10)).toEqual(['2027-03-01', '2027-03-02', '2027-03-03']);
    expect(nextPeriodAfter(s, at('2027-03-03T09:00:00Z'))).toBeNull();
    expect(latestPeriodAtOrBefore(s, at('2027-05-01T00:00:00Z'))?.key).toBe('2027-03-03');
  });
  it('a rule that starts and ends the same day has one period', () => {
    expect(keys(rule({ startDate: '2027-03-05', endDate: '2027-03-05' }), '2027-01-01T00:00:00Z', 5)).toEqual([
      '2027-03-05',
    ]);
  });
});

describe('time zones', () => {
  it('Asia/Kolkata has no daylight saving: 09:00 local is 03:30 UTC', () => {
    const s = rule({ timeZone: 'Asia/Kolkata' });
    expect(upcomingPeriods(s, at('2027-03-01T00:00:00Z'), 1)[0]!.dueAt.toISOString()).toBe(
      '2027-03-01T03:30:00.000Z',
    );
  });
  it('a rule at 00:30 in the zone belongs to the local date, not the UTC date', () => {
    const s = rule({ timeZone: 'Asia/Kolkata', timeOfDay: '00:30' });
    // 00:30 IST on 15 March is 19:00 UTC on 14 March.
    const p = upcomingPeriods(s, at('2027-03-14T18:00:00Z'), 1)[0]!;
    expect(p.key).toBe('2027-03-15');
    expect(p.dueAt.toISOString()).toBe('2027-03-14T19:00:00.000Z');
    expect(localDateOf(at('2027-03-14T19:00:00Z'), 'Asia/Kolkata')).toBe('2027-03-15');
  });
  it('west of UTC: 23:30 local is the next UTC day but the same local key', () => {
    const s = rule({ timeZone: 'America/Los_Angeles', timeOfDay: '23:30' });
    const p = upcomingPeriods(s, at('2027-07-01T08:00:00Z'), 1)[0]!;
    expect(p.key).toBe('2027-07-01');
    expect(p.dueAt.toISOString()).toBe('2027-07-02T06:30:00.000Z');
  });
  it('keeps the wall clock time across the spring change (US, 14 March 2027)', () => {
    const s = rule({ timeZone: 'America/New_York', timeOfDay: '09:00' });
    const [a, b] = upcomingPeriods(s, at('2027-03-13T00:00:00Z'), 3);
    expect(a!.dueAt.toISOString()).toBe('2027-03-13T14:00:00.000Z'); // EST, UTC-5
    expect(b!.dueAt.toISOString()).toBe('2027-03-14T13:00:00.000Z'); // EDT, UTC-4
  });
  it('a wall time inside the skipped hour still fires once, just after the gap', () => {
    const t = zonedInstant(parseDay('2027-03-14'), '02:30', 'America/New_York');
    expect(t.toISOString()).toBe('2027-03-14T07:30:00.000Z'); // 03:30 EDT
    const s = rule({ timeZone: 'America/New_York', timeOfDay: '02:30' });
    expect(keys(s, '2027-03-13T00:00:00Z', 3)).toEqual(['2027-03-13', '2027-03-14', '2027-03-15']);
  });
  it('a wall time that happens twice uses the first (autumn, 7 November 2027)', () => {
    const t = zonedInstant(parseDay('2027-11-07'), '01:30', 'America/New_York');
    expect(t.toISOString()).toBe('2027-11-07T05:30:00.000Z'); // first 01:30, EDT
    const s = rule({ timeZone: 'America/New_York', timeOfDay: '01:30' });
    expect(keys(s, '2027-11-06T12:00:00Z', 3)).toEqual(['2027-11-07', '2027-11-08', '2027-11-09']);
  });
  it('southern hemisphere zones work too (Sydney, daylight saving ends 4 April 2027)', () => {
    const s = rule({ timeZone: 'Australia/Sydney', timeOfDay: '09:00' });
    const [a, b] = upcomingPeriods(s, at('2027-04-02T00:00:00Z'), 2);
    expect(a!.dueAt.toISOString()).toBe('2027-04-02T22:00:00.000Z'); // 3 April, UTC+11
    expect(b!.dueAt.toISOString()).toBe('2027-04-03T23:00:00.000Z'); // 4 April, UTC+10
  });
});

describe('periods and keys', () => {
  it('the key is the local date', () => {
    expect(periodOnDate(base, '2027-03-15')?.key).toBe('2027-03-15');
    expect(periodOnDate(rule({ kind: 'weekly', weekdays: [1] }), '2027-03-02')).toBeNull();
  });
  it('current period is the one in force, or the first upcoming one', () => {
    const s = rule({ kind: 'weekly', weekdays: [1], startDate: '2027-03-01' });
    expect(currentPeriod(s, at('2027-03-03T00:00:00Z'))?.key).toBe('2027-03-01');
    expect(currentPeriod(s, at('2027-02-01T00:00:00Z'))?.key).toBe('2027-03-01');
  });
});

describe('planDuePeriods', () => {
  const s = rule({ startDate: '2027-03-01' });
  it('is not due before next_due_at', () => {
    const plan = planDuePeriods(s, at('2027-03-05T09:00:00Z'), at('2027-03-05T08:00:00Z'), 10);
    expect(plan).toMatchObject({ create: null, skipped: [], more: false });
    expect(plan.nextDueAt?.toISOString()).toBe('2027-03-05T09:00:00.000Z');
  });
  it('one due period is created and the next is scheduled', () => {
    const plan = planDuePeriods(s, at('2027-03-05T09:00:00Z'), at('2027-03-05T09:02:00Z'), 10);
    expect(plan.create?.key).toBe('2027-03-05');
    expect(plan.skipped).toEqual([]);
    expect(plan.nextDueAt?.toISOString()).toBe('2027-03-06T09:00:00.000Z');
  });
  it('after downtime only the latest is created and older ones are skipped', () => {
    const plan = planDuePeriods(s, at('2027-03-05T09:00:00Z'), at('2027-03-09T10:00:00Z'), 10);
    expect(plan.skipped.map((p) => p.key)).toEqual(['2027-03-05', '2027-03-06', '2027-03-07', '2027-03-08']);
    expect(plan.create?.key).toBe('2027-03-09');
    expect(plan.nextDueAt?.toISOString()).toBe('2027-03-10T09:00:00.000Z');
    expect(plan.more).toBe(false);
  });
  it('caps the skipped rows and asks to be planned again', () => {
    const plan = planDuePeriods(s, at('2027-03-01T09:00:00Z'), at('2027-04-30T10:00:00Z'), 5);
    expect(plan.skipped).toHaveLength(5);
    expect(plan.create).toBeNull();
    expect(plan.more).toBe(true);
    expect(plan.nextDueAt?.toISOString()).toBe('2027-03-06T09:00:00.000Z');
    const again = planDuePeriods(s, plan.nextDueAt, at('2027-04-30T10:00:00Z'), 100);
    expect(again.create?.key).toBe('2027-04-30');
    expect(again.skipped).toHaveLength(55);
  });
  it('the end date stops the rule', () => {
    const ended = rule({ startDate: '2027-03-01', endDate: '2027-03-05' });
    const plan = planDuePeriods(ended, at('2027-03-05T09:00:00Z'), at('2027-03-20T00:00:00Z'), 10);
    expect(plan.create?.key).toBe('2027-03-05');
    expect(plan.nextDueAt).toBeNull();
    expect(planDuePeriods(ended, null, at('2027-03-20T00:00:00Z'), 10).create).toBeNull();
  });
});

describe('validation and words', () => {
  it('knows real calendar dates', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-13-01')).toBe(false);
  });
  it('reports problems by field', () => {
    expect(scheduleProblems(rule({ kind: 'weekly', weekdays: [] }))).toHaveProperty('weekdays');
    expect(scheduleProblems(rule({ kind: 'monthly_day', dayOfMonth: 32 }))).toHaveProperty('dayOfMonth');
    expect(scheduleProblems(rule({ kind: 'every_n_days', intervalDays: 0 }))).toHaveProperty('intervalDays');
    expect(scheduleProblems(rule({ timeOfDay: '25:00' }))).toHaveProperty('timeOfDay');
    expect(scheduleProblems(rule({ endDate: '2026-12-31' }))).toHaveProperty('endDate');
    expect(scheduleProblems(rule({ kind: 'weekly', weekdays: [1] }))).toEqual({});
  });
  it('describes a schedule in a sentence', () => {
    expect(describeSchedule(rule({ kind: 'weekly', weekdays: [4, 1] }))).toBe('Every Mon, Thu at 09:00');
    expect(describeSchedule(rule({ kind: 'monthly_day', dayOfMonth: 31 }))).toContain('last day');
  });
});
