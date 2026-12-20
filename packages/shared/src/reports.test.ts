import { describe, expect, it } from 'vitest';
import {
  REPORT_MAX_DAYS,
  defaultRange,
  makeRate,
  makeStat,
  median,
  myReportQuerySchema,
  organizationReportQuerySchema,
  percentile,
  rangeProblem,
  reportPeriods,
  reportSpanDays,
  scopedReportQuerySchema,
  summarize,
  teamDailyCapacity,
  type TeamMemberInput,
} from './reports';

describe('range rule', () => {
  it('counts both ends and refuses more than 366 days', () => {
    expect(reportSpanDays('2026-01-01', '2026-01-01')).toBe(1);
    expect(reportSpanDays('2026-01-01', '2026-12-31')).toBe(365);
    expect(rangeProblem('2026-01-01', '2027-01-01')).toBe(null); // 366 days
    expect(rangeProblem('2026-01-01', '2027-01-02')).toMatch(/at most 366 days/);
    expect(REPORT_MAX_DAYS).toBe(366);
  });

  it('refuses a start after the end', () => {
    expect(rangeProblem('2026-02-01', '2026-01-31')).toMatch(/must not be after/);
  });

  it('defaults to 90 days ending today', () => {
    expect(defaultRange('2026-12-19')).toEqual({ from: '2026-09-21', to: '2026-12-19' });
    expect(defaultRange('2026-12-19', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-19' });
    expect(defaultRange('2026-12-19', undefined, '2026-12-10').to).toBe('2026-12-10');
  });

  it('rejects an over-long range in the query schemas, and parameters about people', () => {
    const long = { from: '2025-01-01', to: '2026-12-31' };
    expect(organizationReportQuerySchema.safeParse(long).success).toBe(false);
    expect(scopedReportQuerySchema.safeParse(long).success).toBe(false);
    expect(myReportQuerySchema.safeParse(long).success).toBe(false);
    expect(scopedReportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-03-01' }).success).toBe(true);
    // A person parameter is refused, not ignored.
    expect(organizationReportQuerySchema.safeParse({ assignee: 'me' }).success).toBe(false);
    expect(scopedReportQuerySchema.safeParse({ memberId: 'x' }).success).toBe(false);
    expect(organizationReportQuerySchema.parse({}).groupBy).toBe('week');
  });
});

describe('periods', () => {
  it('cuts weeks Monday to Sunday and clips the first and last', () => {
    // 2026-12-16 is a Wednesday, 2026-12-28 a Monday.
    const weeks = reportPeriods('2026-12-16', '2026-12-28', 'week');
    expect(weeks.map((w) => [w.key, w.from, w.to, w.partial])).toEqual([
      ['2026-12-14', '2026-12-16', '2026-12-20', true],
      ['2026-12-21', '2026-12-21', '2026-12-27', false],
      ['2026-12-28', '2026-12-28', '2026-12-28', true],
    ]);
  });

  it('cuts months and handles leap years and year ends', () => {
    const months = reportPeriods('2027-12-15', '2028-03-02', 'month');
    expect(months.map((m) => [m.key, m.from, m.to])).toEqual([
      ['2027-12', '2027-12-15', '2027-12-31'],
      ['2028-01', '2028-01-01', '2028-01-31'],
      ['2028-02', '2028-02-01', '2028-02-29'],
      ['2028-03', '2028-03-01', '2028-03-02'],
    ]);
  });

  it('gives one period for a one-day range', () => {
    expect(reportPeriods('2026-12-19', '2026-12-19', 'week')).toHaveLength(1);
    expect(reportPeriods('2026-12-19', '2026-12-19', 'month')).toHaveLength(1);
  });

  it('covers every day of a 366-day range exactly once', () => {
    const periods = reportPeriods('2026-01-01', '2027-01-01', 'week');
    const days = periods.reduce((n, p) => n + reportSpanDays(p.from, p.to), 0);
    expect(days).toBe(366);
  });
});

describe('percentiles and the small-group rule', () => {
  it('computes median and the 85th percentile by nearest rank', () => {
    const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(median(ten)).toBe(5.5);
    expect(percentile(ten, 0.85)).toBe(9); // rank ceil(8.5) = 9
    expect(median([4, 8, 15])).toBe(8);
    expect(percentile([7], 0.85)).toBe(7);
    expect(median([])).toBe(null);
  });

  it('shows the count but no figures for fewer than five issues', () => {
    const four = summarize([1, 2, 3, 4]);
    expect(four).toEqual({ count: 4, mean: null, median: null, p85: null, suppressed: true });
    const five = summarize([1, 2, 3, 4, 5]);
    expect(five.suppressed).toBe(false);
    expect(five.median).toBe(3);
    expect(five.mean).toBe(3);
    expect(summarize([])).toEqual({ count: 0, mean: null, median: null, p85: null, suppressed: false });
  });

  it('can turn the rule off for a person looking at their own numbers', () => {
    expect(makeStat(2, { mean: 3, median: 3, p85: 4 }, 1).median).toBe(3);
  });

  it('suppresses a rate over a small whole', () => {
    expect(makeRate(1, 4)).toEqual({ part: 1, whole: 4, percent: null, suppressed: true });
    expect(makeRate(1, 8).percent).toBe(12.5);
    expect(makeRate(0, 0)).toEqual({ part: 0, whole: 0, percent: null, suppressed: false });
  });
});

describe('capacity against planned work per day', () => {
  // 2026-12-14 is a Monday. Five people, 40 hours a week, Monday to Friday: 8 hours a day each.
  const person = (over: Partial<TeamMemberInput> = {}): TeamMemberInput => ({
    capacity: [{ effectiveFrom: '2026-01-01', hoursPerWeek: 40, workingDays: [1, 2, 3, 4, 5] }],
    holidays: [],
    leave: [],
    ...over,
  });

  it('adds up hours per day, takes off holidays and leave, and leaves weekends empty', () => {
    const members = [
      person({ leave: [{ startDate: '2026-12-16', endDate: '2026-12-16', halfDay: false }] }),
      person(),
      person(),
      person({ holidays: [{ date: '2026-12-17', halfDay: false }] }),
      person({ holidays: [{ date: '2026-12-17', halfDay: true }] }),
    ];
    const planned = new Map([
      ['2026-12-14', { hours: 20, issues: 3 }],
      ['2026-12-16', { hours: 36, issues: 2 }],
    ]);
    const r = teamDailyCapacity({ from: '2026-12-14', to: '2026-12-20', members, plannedByDay: planned });
    const by = Object.fromEntries(r.days.map((d) => [d.date, d]));
    expect(by['2026-12-14']).toMatchObject({ availableHours: 40, plannedHours: 20, plannedIssues: 3, utilization: 50, label: 'under' });
    // Wednesday: one person on leave, so 32 hours; 36 planned is over capacity.
    expect(by['2026-12-16']).toMatchObject({ availableHours: 32, plannedHours: 36, utilization: 112.5, label: 'over' });
    // Thursday: one full and one half holiday, 40 - 8 - 4.
    expect(by['2026-12-17']!.availableHours).toBe(28);
    // Saturday and Sunday are not working days.
    expect(by['2026-12-19']).toMatchObject({ availableHours: 0, plannedHours: 0, utilization: null });
    expect(r.totals.availableHours).toBe(40 + 40 + 32 + 28 + 40);
    expect(r.totals.plannedHours).toBe(56);
    expect(r.suppressed).toBe(false);
    expect(r.withoutCapacity).toBe(0);
  });

  it('counts people with no capacity apart and leaves them out', () => {
    const members = [person(), person(), person(), person(), person(), { capacity: [], holidays: [], leave: [] }];
    const r = teamDailyCapacity({ from: '2026-12-14', to: '2026-12-14', members, plannedByDay: new Map() });
    expect(r.withoutCapacity).toBe(1);
    expect(r.days[0]!.availableHours).toBe(40);
  });

  it('keeps hours but hides the ratio for a team of fewer than five', () => {
    const r = teamDailyCapacity({
      from: '2026-12-14',
      to: '2026-12-14',
      members: [person(), person()],
      plannedByDay: new Map([['2026-12-14', { hours: 8, issues: 1 }]]),
    });
    expect(r.suppressed).toBe(true);
    expect(r.days[0]).toMatchObject({ availableHours: 16, plannedHours: 8, utilization: null });
    expect(r.totals.utilization).toBe(null);
  });

  it('applies a capacity change in the middle of the range exactly', () => {
    const members = [
      person({
        capacity: [
          { effectiveFrom: '2026-01-01', hoursPerWeek: 40, workingDays: [1, 2, 3, 4, 5] },
          { effectiveFrom: '2026-12-16', hoursPerWeek: 20, workingDays: [1, 2, 3, 4, 5] },
        ],
      }),
      person(), person(), person(), person(),
    ];
    const r = teamDailyCapacity({ from: '2026-12-15', to: '2026-12-16', members, plannedByDay: new Map() });
    expect(r.days.map((d) => d.availableHours)).toEqual([40, 36]);
  });
});
