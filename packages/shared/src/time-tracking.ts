import { z } from 'zod';
import type { MemberRefDto } from './accountability';
import { dateOnlySchema, todayIn } from './people';
import { addDays, eachDate, periodFor } from './workload';

/*
 * Time tracking (Phase 9): work logs, timers and timesheets.
 *
 * Time is recorded for accuracy, never for ranking. Nothing here compares people. The pure
 * functions (durations, week boundaries, day totals, auto-stop) take every date and clock as an
 * argument, so they are unit tested without a database.
 *
 * Dates: a work date is a plain calendar day "YYYY-MM-DD" in the ORGANIZATION's time zone. A
 * timer's start and stop are real instants (UTC in the database).
 */

// ---------- Limits ----------

/** A timer that runs longer than this is stopped by the worker and its log is flagged. */
export const AUTOSTOP_AFTER_HOURS = 12;
export const AUTOSTOP_AFTER_MS = AUTOSTOP_AFTER_HOURS * 3_600_000;
export const AUTOSTOP_AFTER_MINUTES = AUTOSTOP_AFTER_HOURS * 60;
/** One entry, and one person's whole day, is at most 24 hours. */
export const MAX_WORK_LOG_MINUTES = 24 * 60;
export const WORK_LOG_NOTE_MAX = 500;
export const WORK_LOG_REASON_MAX = 280;
/** Work logs one issue page returns. */
export const MAX_WORK_LOG_LIST = 500;
/** Work logs a timesheet week reads (7 days of many small entries). */
export const MAX_TIMESHEET_LOGS = 2000;

// ---------- Durations ----------

/**
 * Real elapsed minutes between two instants, rounded to the nearest minute, at least 1 once any
 * time has passed and 0 if the end is not after the start. It counts elapsed time, not clock
 * time, so a timer that runs across midnight, or across a daylight saving change, is exact.
 */
export function elapsedMinutes(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  if (ms <= 0) return 0;
  return Math.max(1, Math.round(ms / 60_000));
}

/** True once a timer has run for MORE than the limit. Exactly 12 hours is still allowed. */
export function isOverTimerLimit(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() > AUTOSTOP_AFTER_MS;
}

/** When the worker stops a timer, and how much it records: the limit, not the time it was noticed. */
export function autoStopOutcome(startedAt: Date): { stoppedAt: Date; minutes: number } {
  return {
    stoppedAt: new Date(startedAt.getTime() + AUTOSTOP_AFTER_MS),
    minutes: AUTOSTOP_AFTER_MINUTES,
  };
}

/** The calendar day (organization time zone) a timer's time is booked on: the day it started. */
export const workDateOf = (instant: Date, timezone: string): string => todayIn(timezone, instant);

/** "1h 30m", "45m", "2h", "0m". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

/** Hours with two decimals at most, for totals: 90 -> "1.5", 60 -> "1", 100 -> "1.67". */
export function formatHours(minutes: number): string {
  return String(Math.round((minutes / 60) * 100) / 100);
}

/**
 * Reads what a person types for a duration. Accepts "1h 30m", "90m", "2h", "1:30" and a bare
 * number, which counts as HOURS ("1.5" is an hour and a half, "0.25" is 15 minutes). Returns
 * whole minutes, or null when the text is not a duration, is zero or is longer than a day.
 */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase().replace(',', '.');
  if (s === '') return null;
  let minutes: number | null = null;

  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  const units = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/.exec(s);
  const bare = /^\d+(?:\.\d+)?$/.exec(s);
  if (clock) {
    minutes = Number(clock[1]) * 60 + Number(clock[2]);
  } else if (bare) {
    minutes = Math.round(Number(s) * 60);
  } else if (units && (units[1] !== undefined || units[2] !== undefined)) {
    minutes = Math.round(Number(units[1] ?? 0) * 60) + Number(units[2] ?? 0);
  }
  if (minutes === null || !Number.isFinite(minutes)) return null;
  return minutes >= 1 && minutes <= MAX_WORK_LOG_MINUTES ? minutes : null;
}

// ---------- Weeks ----------

export type WeekDto = { from: string; to: string; days: string[] };

/** The Monday-to-Sunday week that holds a calendar date. */
export function weekOf(date: string): WeekDto {
  const { from, to } = periodFor('week', date);
  return { from, to, days: eachDate(from, to) };
}

/**
 * The week that holds an instant, as seen in a time zone. A Sunday evening in UTC can already be
 * Monday in Tokyo, and a Monday morning in UTC can still be Sunday in Los Angeles.
 */
export const weekContaining = (instant: Date, timezone: string): WeekDto =>
  weekOf(todayIn(timezone, instant));

export const previousWeek = (date: string) => weekOf(addDays(weekOf(date).from, -7));
export const nextWeek = (date: string) => weekOf(addDays(weekOf(date).from, 7));

// ---------- Timesheet grid ----------

export type LogCell = { issueId: string; workDate: string; minutes: number };

export type GridRow = { issueId: string; minutesByDay: number[]; totalMinutes: number };

export type Grid = {
  /** One row per issue, in the order the issues first appear in `logs`. */
  rows: GridRow[];
  /** Minutes per day, same order as `days`. */
  dayTotals: number[];
  totalMinutes: number;
};

/**
 * Hours per day and per issue for one person and one week, with totals. Entries dated outside
 * `days` are ignored. The result is about one person only: there is nothing here to compare
 * with another person.
 */
export function buildGrid(logs: LogCell[], days: string[]): Grid {
  const index = new Map(days.map((d, i) => [d, i] as const));
  const rows = new Map<string, GridRow>();
  const dayTotals = days.map(() => 0);
  let totalMinutes = 0;
  for (const log of logs) {
    const col = index.get(log.workDate);
    if (col === undefined || log.minutes <= 0) continue;
    let row = rows.get(log.issueId);
    if (!row) {
      row = { issueId: log.issueId, minutesByDay: days.map(() => 0), totalMinutes: 0 };
      rows.set(log.issueId, row);
    }
    row.minutesByDay[col] = (row.minutesByDay[col] ?? 0) + log.minutes;
    row.totalMinutes += log.minutes;
    dayTotals[col] = (dayTotals[col] ?? 0) + log.minutes;
    totalMinutes += log.minutes;
  }
  return { rows: [...rows.values()], dayTotals, totalMinutes };
}

// ---------- Schemas ----------

const noteSchema = z
  .string()
  .trim()
  .max(WORK_LOG_NOTE_MAX, `Use ${WORK_LOG_NOTE_MAX} characters or fewer`)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

const minutesSchema = z
  .number({ required_error: 'Enter the time spent', invalid_type_error: 'Enter the time spent' })
  .int('Enter whole minutes')
  .min(1, 'Enter at least one minute')
  .max(MAX_WORK_LOG_MINUTES, 'One entry is at most 24 hours');

export const createWorkLogSchema = z.object({
  minutes: minutesSchema,
  /** Defaults to today in the organization's time zone. Never in the future. */
  workDate: dateOnlySchema.optional(),
  note: noteSchema,
});
export type CreateWorkLogInput = z.infer<typeof createWorkLogSchema>;

export const updateWorkLogSchema = z
  .object({
    minutes: minutesSchema.optional(),
    workDate: dateOnlySchema.optional(),
    note: noteSchema,
    /** Required when an admin corrects somebody else's entry. */
    reason: z
      .string()
      .trim()
      .max(WORK_LOG_REASON_MAX, `Use ${WORK_LOG_REASON_MAX} characters or fewer`)
      .optional(),
    /** Keep a flagged entry as it is: clears "needs review" without changing anything. */
    confirm: z.literal(true).optional(),
  })
  .refine(
    (v) =>
      v.minutes !== undefined ||
      v.workDate !== undefined ||
      v.note !== undefined ||
      v.confirm === true,
    { message: 'Change at least one field' },
  );
export type UpdateWorkLogInput = z.infer<typeof updateWorkLogSchema>;

export const deleteWorkLogSchema = z.object({
  reason: z.string().trim().max(WORK_LOG_REASON_MAX).optional(),
});
export type DeleteWorkLogInput = z.infer<typeof deleteWorkLogSchema>;

export const startTimerSchema = z.object({
  issueId: z.string({ required_error: 'Choose an issue' }).uuid('Choose an issue'),
});
export type StartTimerInput = z.infer<typeof startTimerSchema>;

export const stopTimerSchema = z.object({ note: noteSchema });
export type StopTimerInput = z.infer<typeof stopTimerSchema>;

export const timesheetQuerySchema = z.object({
  /** Any date inside the week to show. Defaults to this week in the organization's time zone. */
  week: dateOnlySchema.optional(),
  /** Whose timesheet. Defaults to the caller. */
  memberId: z.string().uuid().optional(),
});
export type TimesheetQuery = z.infer<typeof timesheetQuerySchema>;

// ---------- Responses ----------

export type WorkLogSource = 'manual' | 'timer';

export type WorkLogDto = {
  id: string;
  issueId: string;
  /** Null when the person was removed from the workspace. */
  member: MemberRefDto | null;
  workDate: string;
  minutes: number;
  note: string | null;
  source: WorkLogSource;
  /** A timer was stopped by the worker. The person should check the time and fix it. */
  needsReview: boolean;
  /** The entry has been changed since it was created (see its history). */
  edited: boolean;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  /** An admin correcting somebody else's entry (needs a reason). */
  isCorrection: boolean;
};

export type IssueWorkLogsDto = {
  /** Everyone's time on the issue, deleted entries excluded. Work logs never change the estimate. */
  totalMinutes: number;
  /** The caller's own time on the issue. */
  mineMinutes: number;
  /** Own entries, plus the entries of people the caller may see (managers, admins). */
  logs: WorkLogDto[];
  /** True when `logs` holds entries of other people too. */
  showsOthers: boolean;
  canLog: boolean;
  estimateHours: number | null;
};

export type WorkLogEditDto = {
  id: string;
  action: 'edited' | 'confirmed' | 'deleted';
  editor: MemberRefDto | null;
  /** What the entry held before this change. */
  previous: { workDate: string; minutes: number; note: string | null };
  reason: string | null;
  correction: boolean;
  createdAt: string;
};

export type TimerDto = {
  id: string;
  issue: { id: string; key: string; title: string };
  startedAt: string;
  /** When the worker will stop it if nobody does. */
  autoStopAt: string;
};

export type TimerStateDto = {
  timer: TimerDto | null;
  /** The person's own entries that a stopped timer flagged and nobody has checked yet. */
  needsReviewCount: number;
  autoStopHours: number;
};

export type TimesheetRowDto = {
  /** Null for time on issues the viewer may not open: only the hours are shown. */
  issue: {
    id: string;
    key: string;
    title: string;
    project: { id: string; key: string; name: string };
  } | null;
  minutesByDay: number[];
  totalMinutes: number;
};

export type TimesheetFlaggedDto = {
  id: string;
  issueKey: string | null;
  workDate: string;
  minutes: number;
};

export type TimesheetDto = {
  from: string;
  to: string;
  days: string[];
  today: string;
  timezone: string;
  member: MemberRefDto;
  isSelf: boolean;
  /** Rows are sorted by issue key. Never by hours. */
  rows: TimesheetRowDto[];
  dayTotals: number[];
  totalMinutes: number;
  /** This person's entries in the week that a stopped timer flagged. */
  needsReview: TimesheetFlaggedDto[];
  /** Someone else's timesheet can leave out time on issues the viewer may not open. */
  partialView: boolean;
  /** Whose timesheet the viewer may open, alphabetical. Just the viewer for an employee. */
  people: MemberRefDto[];
};
