import { describe, expect, it } from 'vitest';
import {
  AUTOSTOP_AFTER_HOURS,
  autoStopOutcome,
  buildGrid,
  createWorkLogSchema,
  elapsedMinutes,
  formatHours,
  formatMinutes,
  isOverTimerLimit,
  nextWeek,
  parseDuration,
  previousWeek,
  updateWorkLogSchema,
  weekContaining,
  weekOf,
  workDateOf,
} from './time-tracking';

const at = (iso: string) => new Date(iso);

describe('week boundaries', () => {
  it('runs Monday to Sunday and holds seven days', () => {
    const w = weekOf('2027-01-06'); // a Wednesday
    expect(w.from).toBe('2027-01-04');
    expect(w.to).toBe('2027-01-10');
    expect(w.days).toHaveLength(7);
    expect(w.days[0]).toBe('2027-01-04');
    expect(w.days[6]).toBe('2027-01-10');
  });

  it('keeps a Monday and a Sunday in the same week', () => {
    expect(weekOf('2027-01-04').from).toBe('2027-01-04');
    expect(weekOf('2027-01-10').from).toBe('2027-01-04');
    expect(weekOf('2027-01-11').from).toBe('2027-01-11');
  });

  it('crosses a year end', () => {
    const w = weekOf('2026-12-31');
    expect(w.from).toBe('2026-12-28');
    expect(w.to).toBe('2027-01-03');
  });

  it('moves a week back and forward', () => {
    expect(previousWeek('2027-01-06').from).toBe('2026-12-28');
    expect(nextWeek('2027-01-06').from).toBe('2027-01-11');
  });

  it('puts a Sunday evening in UTC into the next week in Tokyo, but not in Los Angeles', () => {
    const instant = at('2027-01-03T20:00:00Z'); // Sunday 20:00 UTC
    expect(weekContaining(instant, 'UTC').from).toBe('2026-12-28');
    expect(weekContaining(instant, 'Asia/Tokyo').from).toBe('2027-01-04'); // Monday 05:00 there
    expect(weekContaining(instant, 'America/Los_Angeles').from).toBe('2026-12-28');
  });

  it('keeps a Monday morning in UTC in the old week in Los Angeles', () => {
    const instant = at('2027-01-04T03:00:00Z');
    expect(weekContaining(instant, 'UTC').from).toBe('2027-01-04');
    expect(weekContaining(instant, 'America/Los_Angeles').from).toBe('2026-12-28'); // Sunday 19:00
    expect(weekContaining(instant, 'Asia/Kolkata').from).toBe('2027-01-04');
  });

  it('handles half-hour and 45-minute offsets', () => {
    // 18:30 UTC Sunday is midnight Monday in Kolkata (UTC+5:30).
    expect(weekContaining(at('2027-01-03T18:29:00Z'), 'Asia/Kolkata').from).toBe('2026-12-28');
    expect(weekContaining(at('2027-01-03T18:30:00Z'), 'Asia/Kolkata').from).toBe('2027-01-04');
    // 18:15 UTC Sunday is midnight Monday in Kathmandu (UTC+5:45).
    expect(weekContaining(at('2027-01-03T18:14:00Z'), 'Asia/Kathmandu').from).toBe('2026-12-28');
    expect(weekContaining(at('2027-01-03T18:15:00Z'), 'Asia/Kathmandu').from).toBe('2027-01-04');
  });
});

describe('timer duration', () => {
  it('counts real elapsed minutes and rounds to the nearest minute', () => {
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T10:30:00Z'))).toBe(90);
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T09:10:29Z'))).toBe(10);
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T09:10:31Z'))).toBe(11);
  });

  it('records at least a minute once any time has passed, and nothing for a backwards clock', () => {
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T09:00:05Z'))).toBe(1);
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T09:00:00Z'))).toBe(0);
    expect(elapsedMinutes(at('2027-06-01T09:00:00Z'), at('2027-06-01T08:00:00Z'))).toBe(0);
  });

  it('is exact across midnight, and books the time on the day the timer started', () => {
    const start = at('2027-06-01T17:30:00Z'); // 23:00 in Kolkata
    const end = at('2027-06-01T19:30:00Z'); // 01:00 the next day in Kolkata
    expect(elapsedMinutes(start, end)).toBe(120);
    expect(workDateOf(start, 'Asia/Kolkata')).toBe('2027-06-01');
    expect(workDateOf(end, 'Asia/Kolkata')).toBe('2027-06-02');
    // The same instants on one UTC day.
    expect(workDateOf(start, 'UTC')).toBe('2027-06-01');
    expect(workDateOf(end, 'UTC')).toBe('2027-06-01');
  });

  it('is exact when the clocks go forward (a 2 hour wall-clock gap is one hour)', () => {
    // New York, 14 March 2027: 02:00 EST jumps to 03:00 EDT at 07:00 UTC.
    const start = at('2027-03-14T06:30:00Z'); // 01:30 EST
    const end = at('2027-03-14T07:30:00Z'); // 03:30 EDT
    expect(elapsedMinutes(start, end)).toBe(60);
  });

  it('is exact when the clocks go back (a 1 hour wall-clock gap is two hours)', () => {
    // New York, 7 November 2027: 02:00 EDT falls back to 01:00 EST at 06:00 UTC.
    const start = at('2027-11-07T05:30:00Z'); // 01:30 EDT
    const end = at('2027-11-07T07:30:00Z'); // 02:30 EST
    expect(elapsedMinutes(start, end)).toBe(120);
  });

  it('books a timer started late on a daylight saving night on the right day', () => {
    // 23:30 EDT on 6 November is 03:30 UTC on the 7th.
    expect(workDateOf(at('2027-11-07T03:30:00Z'), 'America/New_York')).toBe('2027-11-06');
  });
});

describe('auto-stop threshold', () => {
  const start = at('2027-06-01T08:00:00Z');

  it('stops a timer only after MORE than twelve hours', () => {
    expect(AUTOSTOP_AFTER_HOURS).toBe(12);
    expect(isOverTimerLimit(start, at('2027-06-01T19:59:59Z'))).toBe(false);
    expect(isOverTimerLimit(start, at('2027-06-01T20:00:00Z'))).toBe(false); // exactly 12 hours
    expect(isOverTimerLimit(start, at('2027-06-01T20:00:00.001Z'))).toBe(true);
  });

  it('records the limit, not the time the worker noticed', () => {
    const out = autoStopOutcome(start);
    expect(out.minutes).toBe(720);
    expect(out.stoppedAt.toISOString()).toBe('2027-06-01T20:00:00.000Z');
  });

  it('measures the limit in real time across a daylight saving change', () => {
    const springStart = at('2027-03-14T05:00:00Z'); // before the jump in New York
    expect(isOverTimerLimit(springStart, at('2027-03-14T17:00:00Z'))).toBe(false);
    expect(isOverTimerLimit(springStart, at('2027-03-14T17:00:01Z'))).toBe(true);
  });
});

describe('durations', () => {
  it('reads what people type', () => {
    expect(parseDuration('90m')).toBe(90);
    expect(parseDuration('1h')).toBe(60);
    expect(parseDuration('1h 30m')).toBe(90);
    expect(parseDuration('1h30m')).toBe(90);
    expect(parseDuration('2 hours')).toBe(120);
    expect(parseDuration('1:30')).toBe(90);
    expect(parseDuration('1.5')).toBe(90); // a bare number is hours
    expect(parseDuration('1,5h')).toBe(90);
    expect(parseDuration('0.25')).toBe(15);
    expect(parseDuration('45 min')).toBe(45);
  });

  it('refuses nonsense, zero and more than a day', () => {
    for (const bad of ['', 'abc', '0', '0m', '25h', '24:01', '1h 61x', 'h', '-5']) {
      expect(parseDuration(bad)).toBeNull();
    }
    expect(parseDuration('24h')).toBe(1440);
  });

  it('formats minutes and hours', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(95)).toBe('1h 35m');
    expect(formatHours(90)).toBe('1.5');
    expect(formatHours(60)).toBe('1');
    expect(formatHours(100)).toBe('1.67');
  });
});

describe('timesheet grid', () => {
  const days = weekOf('2027-01-06').days;

  it('adds hours per day and per issue, with totals', () => {
    const grid = buildGrid(
      [
        { issueId: 'a', workDate: '2027-01-04', minutes: 60 },
        { issueId: 'a', workDate: '2027-01-04', minutes: 30 },
        { issueId: 'b', workDate: '2027-01-04', minutes: 45 },
        { issueId: 'b', workDate: '2027-01-06', minutes: 120 },
        { issueId: 'a', workDate: '2027-01-10', minutes: 15 },
      ],
      days,
    );
    expect(grid.rows.map((r) => r.issueId)).toEqual(['a', 'b']);
    expect(grid.rows[0]!.minutesByDay).toEqual([90, 0, 0, 0, 0, 0, 15]);
    expect(grid.rows[0]!.totalMinutes).toBe(105);
    expect(grid.rows[1]!.minutesByDay).toEqual([45, 0, 120, 0, 0, 0, 0]);
    expect(grid.dayTotals).toEqual([135, 0, 120, 0, 0, 0, 15]);
    expect(grid.totalMinutes).toBe(270);
  });

  it('ignores entries outside the week and empty entries', () => {
    const grid = buildGrid(
      [
        { issueId: 'a', workDate: '2027-01-03', minutes: 60 }, // the Sunday before
        { issueId: 'a', workDate: '2027-01-11', minutes: 60 }, // the Monday after
        { issueId: 'a', workDate: '2027-01-05', minutes: 0 },
      ],
      days,
    );
    expect(grid.rows).toEqual([]);
    expect(grid.totalMinutes).toBe(0);
    expect(grid.dayTotals).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('gives the same grand total whether read by day or by issue', () => {
    const logs = [
      { issueId: 'a', workDate: '2027-01-04', minutes: 17 },
      { issueId: 'b', workDate: '2027-01-05', minutes: 33 },
      { issueId: 'c', workDate: '2027-01-09', minutes: 71 },
    ];
    const grid = buildGrid(logs, days);
    const byDay = grid.dayTotals.reduce((a, b) => a + b, 0);
    const byIssue = grid.rows.reduce((a, r) => a + r.totalMinutes, 0);
    expect(byDay).toBe(121);
    expect(byIssue).toBe(121);
    expect(grid.totalMinutes).toBe(121);
  });
});

describe('work log schemas', () => {
  it('needs whole minutes between one and twenty-four hours', () => {
    expect(createWorkLogSchema.safeParse({ minutes: 30 }).success).toBe(true);
    expect(createWorkLogSchema.safeParse({ minutes: 0 }).success).toBe(false);
    expect(createWorkLogSchema.safeParse({ minutes: 1441 }).success).toBe(false);
    expect(createWorkLogSchema.safeParse({ minutes: 1.5 }).success).toBe(false);
    expect(createWorkLogSchema.safeParse({}).success).toBe(false);
  });

  it('turns an empty note into null and rejects a real calendar mistake', () => {
    expect(createWorkLogSchema.parse({ minutes: 5, note: '  ' }).note).toBeNull();
    expect(createWorkLogSchema.safeParse({ minutes: 5, workDate: '2027-02-30' }).success).toBe(
      false,
    );
  });

  it('refuses an empty update but accepts a confirm alone', () => {
    expect(updateWorkLogSchema.safeParse({}).success).toBe(false);
    expect(updateWorkLogSchema.safeParse({ confirm: true }).success).toBe(true);
    expect(updateWorkLogSchema.safeParse({ minutes: 45 }).success).toBe(true);
    expect(updateWorkLogSchema.safeParse({ confirm: false }).success).toBe(false);
  });
});
