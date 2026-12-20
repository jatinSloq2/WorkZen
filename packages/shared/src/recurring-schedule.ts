/**
 * Phase 12A-3: the schedule of a recurring rule, as PURE functions. No database, no clock of its
 * own, no dependency: the API, the worker and the web app (the "next 5 dates" preview) share it.
 *
 * Calendar maths is done on whole day numbers (days since 1970-01-01, built with Date.UTC), never
 * on local date strings. A local date and time become an instant only through `zonedInstant`,
 * which asks the Intl time zone database for the offset in force, so daylight saving is handled.
 *
 * A PERIOD is one occurrence of the rule. Its key is the local calendar date of the occurrence in
 * the rule's own time zone, for example 2027-03-15. The database keeps one run per (rule, key).
 */

export const RECURRING_KINDS = [
  'daily',
  'weekly',
  'monthly_day',
  'monthly_last_day',
  'every_n_days',
] as const;
export type RecurringKind = (typeof RECURRING_KINDS)[number];

export type RecurringSchedule = {
  kind: RecurringKind;
  /** ISO weekdays, 1 is Monday and 7 is Sunday. Used by `weekly`. */
  weekdays: number[];
  /** 1 to 31. Used by `monthly_day`; in a shorter month it means the last day. */
  dayOfMonth: number | null;
  /** 1 to 365. Used by `every_n_days`, counted from the start date. */
  intervalDays: number | null;
  /** Local time, `HH:mm`, 24 hours. */
  timeOfDay: string;
  /** IANA zone, for example Asia/Kolkata. */
  timeZone: string;
  /** First local date a period can fall on, `YYYY-MM-DD`. */
  startDate: string;
  /** Last local date a period can fall on, inclusive, or null. */
  endDate: string | null;
};

export type RecurringPeriod = {
  /** The local date of the occurrence: the unique key of its run. */
  key: string;
  localDate: string;
  /** The instant the period is due. */
  dueAt: Date;
};

const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ---------- Day numbers ----------

const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY_MS);

function fromDayNumber(n: number) {
  const d = new Date(n * DAY_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function formatDay(n: number): string {
  const { y, m, d } = fromDayNumber(n);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** Whether `value` is a real calendar date written as YYYY-MM-DD (2027-02-30 is not). */
export function isCalendarDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const n = dayNumber(Number(m[1]), Number(m[2]), Number(m[3]));
  return formatDay(n) === value;
}

export const isTimeOfDay = (value: string) => TIME.test(value);

export function parseDay(value: string): number {
  const m = DATE.exec(value);
  if (!m) throw new Error(`Not a date: ${value}`);
  return dayNumber(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** ISO weekday of a day number: 1 Monday to 7 Sunday (1970-01-01 was a Thursday). */
const isoWeekdayOf = (n: number) => ((((n + 3) % 7) + 7) % 7) + 1;

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Day number of the last day of the month that `n` falls in, shifted by `monthShift` months. */
function lastDayOfMonth(n: number, monthShift = 0) {
  const { y, m } = fromDayNumber(n);
  const target = new Date(Date.UTC(y, m - 1 + monthShift, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth() + 1;
  return dayNumber(ty, tm, daysInMonth(ty, tm));
}
function dayInMonth(n: number, dom: number, monthShift = 0) {
  const { y, m } = fromDayNumber(n);
  const target = new Date(Date.UTC(y, m - 1 + monthShift, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth() + 1;
  return dayNumber(ty, tm, Math.min(dom, daysInMonth(ty, tm)));
}

// ---------- Time zones ----------

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall clock in `timeZone` at the instant `ms`, as a day number and minutes since midnight. */
function wallClock(ms: number, timeZone: string) {
  const p: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const hour = p.hour === 24 ? 0 : p.hour!;
  return { day: dayNumber(p.year!, p.month!, p.day!), minutes: hour * 60 + p.minute! };
}

/** Offset of `timeZone` from UTC at the instant `ms`, in milliseconds. */
function offsetAt(ms: number, timeZone: string) {
  const w = wallClock(Math.floor(ms / 1000) * 1000, timeZone);
  const local = w.day * DAY_MS + w.minutes * 60_000;
  return local - Math.floor(ms / 60_000) * 60_000;
}

/** The local calendar date (as a day number) it is in `timeZone` at `instant`. */
export const localDayOf = (instant: Date, timeZone: string) =>
  wallClock(instant.getTime(), timeZone).day;

/** The local date, `YYYY-MM-DD`, it is in `timeZone` at `instant`. */
export const localDateOf = (instant: Date, timeZone: string) =>
  formatDay(localDayOf(instant, timeZone));

/**
 * The instant at which the wall clock in `timeZone` reads `day` at `timeOfDay`.
 * A time that does not exist (the hour skipped when clocks go forward) becomes the same wall
 * time on the other side of the change, so the period still fires once; a time that exists twice
 * (clocks go back) uses the first one.
 */
export function zonedInstant(day: number, timeOfDay: string, timeZone: string): Date {
  const [h, mi] = timeOfDay.split(':').map(Number) as [number, number];
  const wanted = day * DAY_MS + (h * 60 + mi) * 60_000;
  const before = offsetAt(wanted - DAY_MS, timeZone);
  const after = offsetAt(wanted + DAY_MS, timeZone);
  const candidates = [wanted - before, wanted - after].filter((utc) => {
    const w = wallClock(utc, timeZone);
    return w.day * DAY_MS + w.minutes * 60_000 === wanted;
  });
  if (candidates.length > 0) return new Date(Math.min(...candidates));
  // In the gap: use the offset from before the change, which lands just after it.
  return new Date(wanted - before);
}

// ---------- Occurrence dates ----------

const startOf = (s: RecurringSchedule) => parseDay(s.startDate);
const endOf = (s: RecurringSchedule) => (s.endDate ? parseDay(s.endDate) : Infinity);

/** First occurrence day on or after `n`, ignoring the start and end dates. */
function rawOnOrAfter(s: RecurringSchedule, n: number): number | null {
  switch (s.kind) {
    case 'daily':
      return n;
    case 'weekly': {
      if (s.weekdays.length === 0) return null;
      for (let i = 0; i < 7; i++) if (s.weekdays.includes(isoWeekdayOf(n + i))) return n + i;
      return null;
    }
    case 'monthly_day': {
      if (!s.dayOfMonth) return null;
      const here = dayInMonth(n, s.dayOfMonth);
      return here >= n ? here : dayInMonth(n, s.dayOfMonth, 1);
    }
    case 'monthly_last_day':
      return lastDayOfMonth(n);
    case 'every_n_days': {
      const step = s.intervalDays;
      if (!step || step < 1) return null;
      const from = startOf(s);
      return n <= from ? from : from + Math.ceil((n - from) / step) * step;
    }
  }
}

/** Last occurrence day on or before `n`, ignoring the start and end dates. */
function rawOnOrBefore(s: RecurringSchedule, n: number): number | null {
  switch (s.kind) {
    case 'daily':
      return n;
    case 'weekly': {
      if (s.weekdays.length === 0) return null;
      for (let i = 0; i < 7; i++) if (s.weekdays.includes(isoWeekdayOf(n - i))) return n - i;
      return null;
    }
    case 'monthly_day': {
      if (!s.dayOfMonth) return null;
      const here = dayInMonth(n, s.dayOfMonth);
      return here <= n ? here : dayInMonth(n, s.dayOfMonth, -1);
    }
    case 'monthly_last_day': {
      const here = lastDayOfMonth(n);
      return here <= n ? here : lastDayOfMonth(n, -1);
    }
    case 'every_n_days': {
      const step = s.intervalDays;
      if (!step || step < 1) return null;
      const from = startOf(s);
      return n < from ? null : from + Math.floor((n - from) / step) * step;
    }
  }
}

function dayOnOrAfter(s: RecurringSchedule, n: number): number | null {
  const found = rawOnOrAfter(s, Math.max(n, startOf(s)));
  return found !== null && found <= endOf(s) ? found : null;
}

function dayOnOrBefore(s: RecurringSchedule, n: number): number | null {
  const found = rawOnOrBefore(s, Math.min(n, endOf(s)));
  return found !== null && found >= startOf(s) ? found : null;
}

function periodOn(s: RecurringSchedule, day: number): RecurringPeriod {
  const localDate = formatDay(day);
  return { key: localDate, localDate, dueAt: zonedInstant(day, s.timeOfDay, s.timeZone) };
}

// ---------- Public API ----------

/** The period that falls on a local date, or null when the rule has no occurrence that day. */
export function periodOnDate(s: RecurringSchedule, localDate: string): RecurringPeriod | null {
  const n = parseDay(localDate);
  return dayOnOrAfter(s, n) === n ? periodOn(s, n) : null;
}

/** The first period due strictly after `instant`, or null when the rule has ended. */
export function nextPeriodAfter(s: RecurringSchedule, instant: Date): RecurringPeriod | null {
  let day = dayOnOrAfter(s, localDayOf(instant, s.timeZone) - 1);
  for (let guard = 0; day !== null && guard < 8; guard++) {
    const period = periodOn(s, day);
    if (period.dueAt.getTime() > instant.getTime()) return period;
    day = dayOnOrAfter(s, day + 1);
  }
  return null;
}

/** The first period due at or after `instant`. */
export const nextPeriodAtOrAfter = (s: RecurringSchedule, instant: Date) =>
  nextPeriodAfter(s, new Date(instant.getTime() - 1));

/** The latest period already due at `instant` (due time on or before it), or null. */
export function latestPeriodAtOrBefore(s: RecurringSchedule, instant: Date): RecurringPeriod | null {
  let day = dayOnOrBefore(s, localDayOf(instant, s.timeZone));
  for (let guard = 0; day !== null && guard < 8; guard++) {
    const period = periodOn(s, day);
    if (period.dueAt.getTime() <= instant.getTime()) return period;
    day = dayOnOrBefore(s, day - 1);
  }
  return null;
}

/**
 * The period "run now" acts on: the one currently in force (the latest already due), or, before
 * the first one has come, the first upcoming period. Null only when the rule has no period at all.
 */
export const currentPeriod = (s: RecurringSchedule, now: Date) =>
  latestPeriodAtOrBefore(s, now) ?? nextPeriodAfter(s, now);

/** The next `count` periods strictly after `now`, for the preview in the form. */
export function upcomingPeriods(s: RecurringSchedule, now: Date, count: number): RecurringPeriod[] {
  const out: RecurringPeriod[] = [];
  let at = now;
  while (out.length < count) {
    const next = nextPeriodAfter(s, at);
    if (!next) break;
    out.push(next);
    at = next.dueAt;
  }
  return out;
}

export type DuePlan = {
  /** Older periods that were missed. Recorded as skipped, never turned into issues. */
  skipped: RecurringPeriod[];
  /** The most recent due period: the only one that creates an issue. Null when nothing is due. */
  create: RecurringPeriod | null;
  /** What `next_due_at` becomes once this plan is applied. Null when the rule has ended. */
  nextDueAt: Date | null;
  /** True when the cap stopped the plan early: apply it, then plan again. */
  more: boolean;
};

/**
 * What one pass does for a rule whose `next_due_at` is `nextDueAt`: with several periods due
 * (the worker was down) only the latest creates an issue and the older ones are skipped, at most
 * `skipCap` of them per call, so a rule that slept for years never writes a flood of rows.
 */
export function planDuePeriods(
  s: RecurringSchedule,
  nextDueAt: Date | null,
  now: Date,
  skipCap: number,
): DuePlan {
  if (!nextDueAt) return { skipped: [], create: null, nextDueAt: null, more: false };
  const first = nextPeriodAtOrAfter(s, nextDueAt);
  if (!first) return { skipped: [], create: null, nextDueAt: null, more: false };
  if (first.dueAt.getTime() > now.getTime()) {
    return { skipped: [], create: null, nextDueAt: first.dueAt, more: false };
  }
  const latest = latestPeriodAtOrBefore(s, now) ?? first;
  const skipped: RecurringPeriod[] = [];
  let current = first;
  while (current.dueAt.getTime() < latest.dueAt.getTime()) {
    if (skipped.length >= skipCap) {
      return { skipped, create: null, nextDueAt: current.dueAt, more: true };
    }
    skipped.push(current);
    const next = nextPeriodAfter(s, current.dueAt);
    if (!next) return { skipped, create: null, nextDueAt: null, more: false };
    current = next;
  }
  return {
    skipped,
    create: current,
    nextDueAt: nextPeriodAfter(s, current.dueAt)?.dueAt ?? null,
    more: false,
  };
}

// ---------- Validation and words ----------

/** One message per problem, keyed by field. Empty when the schedule is valid. */
export function scheduleProblems(s: RecurringSchedule): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isTimeOfDay(s.timeOfDay)) errors.timeOfDay = 'Use a time such as 09:30';
  if (!isCalendarDate(s.startDate)) errors.startDate = 'Choose a valid start date';
  if (s.endDate !== null && !isCalendarDate(s.endDate)) errors.endDate = 'Choose a valid end date';
  else if (s.endDate !== null && !errors.startDate && s.endDate < s.startDate) {
    errors.endDate = 'The end date cannot be before the start date';
  }
  if (s.kind === 'weekly') {
    if (s.weekdays.length === 0) errors.weekdays = 'Choose at least one weekday';
    if (s.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      errors.weekdays = 'Weekdays are 1 (Monday) to 7 (Sunday)';
    }
  }
  if (s.kind === 'monthly_day') {
    if (!s.dayOfMonth || !Number.isInteger(s.dayOfMonth) || s.dayOfMonth < 1 || s.dayOfMonth > 31) {
      errors.dayOfMonth = 'Choose a day of the month from 1 to 31';
    }
  }
  if (s.kind === 'every_n_days') {
    if (!s.intervalDays || !Number.isInteger(s.intervalDays) || s.intervalDays < 1 || s.intervalDays > 365) {
      errors.intervalDays = 'Choose a number of days from 1 to 365';
    }
  }
  return errors;
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

/** A plain sentence for lists: "Every Monday and Thursday at 09:00". */
export function describeSchedule(s: RecurringSchedule): string {
  const at = `at ${s.timeOfDay}`;
  switch (s.kind) {
    case 'daily':
      return `Every day ${at}`;
    case 'weekly': {
      const days = [...new Set(s.weekdays)].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d - 1]);
      return `Every ${days.join(', ')} ${at}`;
    }
    case 'monthly_day':
      return `On the ${ordinal(s.dayOfMonth ?? 1)} of every month ${at}${
        (s.dayOfMonth ?? 0) > 28 ? ' (the last day in shorter months)' : ''
      }`;
    case 'monthly_last_day':
      return `On the last day of every month ${at}`;
    case 'every_n_days':
      return `Every ${s.intervalDays ?? 1} days ${at}`;
  }
}
