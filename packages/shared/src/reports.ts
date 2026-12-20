import { z } from 'zod';
import { dateOnlySchema } from './people';
import { addDays, computeWorkload, eachDate, utilizationLabel, utilizationPercent } from './workload';
import type { CapacityEntry, HolidayDay, LeaveInput, UtilizationLabel } from './workload';

/*
 * Phase 11B: reports. Everything here is pure (no database, no clock): the request schemas, the
 * period arithmetic, the small-group rule and the shapes of the answers.
 *
 * THE RULE OF THIS FILE: a report shows what happened to WORK. It never ranks, scores, orders or
 * compares people. No answer type below has a field that names a person (other than "My report",
 * which holds only the caller's own numbers), and none can be sorted by a person's figure.
 */

export const REPORT_MAX_DAYS = 366;
/** A figure over fewer issues or people than this shows its count but no average or percentile. */
export const REPORT_MIN_GROUP = 5;
export const REPORT_GROUPINGS = ['week', 'month'] as const;
export type ReportGrouping = (typeof REPORT_GROUPINGS)[number];
export const REPORT_NAMES = ['organization', 'project', 'team', 'mine'] as const;
export type ReportName = (typeof REPORT_NAMES)[number];
/** Most overdue issues listed in a report. The count is always exact. */
export const REPORT_OVERDUE_LIST_MAX = 50;
/** Days before today a default range starts. */
export const REPORT_DEFAULT_DAYS = 90;

// ---------- Requests ----------

/** Whole days from `from` to `to`, both included. */
export function reportSpanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** The range rule, shared by every report: `from` is not after `to`, and at most 366 days. */
export function rangeProblem(from: string, to: string): string | null {
  if (from > to) return 'The start date must not be after the end date';
  if (reportSpanDays(from, to) > REPORT_MAX_DAYS) {
    return `A report covers at most ${REPORT_MAX_DAYS} days`;
  }
  return null;
}

const rangeShape = {
  /** First day, in the organization's time zone. Omitted: 90 days up to `to`. */
  from: dateOnlySchema.optional(),
  /** Last day, included. Omitted: today in the organization's time zone. */
  to: dateOnlySchema.optional(),
  groupBy: z.enum(REPORT_GROUPINGS).default('week'),
  /** The Phase 11A filter tree as JSON. Checked by the API (a bad one is a 422 here). */
  filter: z.unknown().optional(),
};

function checkRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  if (value.from && value.to) {
    const problem = rangeProblem(value.from, value.to);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: problem });
  }
}

/**
 * Strict on purpose: a parameter a report does not apply (a person, an assignee) is refused
 * instead of silently ignored, so nobody can ask a report for one person's figures.
 */
export const organizationReportQuerySchema = z
  .object({
    ...rangeShape,
    projectId: z.string().uuid('Unknown project').optional(),
    teamId: z.string().uuid('Unknown team').optional(),
  })
  .strict()
  .superRefine(checkRange);
export type OrganizationReportQuery = z.output<typeof organizationReportQuerySchema>;

/** Project and team reports take their subject from the path. */
export const scopedReportQuerySchema = z.object(rangeShape).strict().superRefine(checkRange);
export type ScopedReportQuery = z.output<typeof scopedReportQuerySchema>;

/**
 * `memberId` exists only so the server can answer 403 when it is somebody else's. There is no
 * report about another person in this version (see docs/decisions.md, Phase 11B, open question).
 */
export const myReportQuerySchema = z
  .object({
    ...rangeShape,
    projectId: z.string().uuid('Unknown project').optional(),
    memberId: z.string().optional(),
  })
  .strict()
  .superRefine(checkRange);
export type MyReportQuery = z.output<typeof myReportQuerySchema>;

// ---------- Periods ----------

export type ReportPeriod = {
  /** The Monday of the week ("2026-12-14") or the month ("2026-12"). Stable, never clipped. */
  key: string;
  label: string;
  /** First and last day of the period, clipped to the range. */
  from: string;
  to: string;
  /** The range cuts this period short at either end. */
  partial: boolean;
};

const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The periods of a range, in order. Weeks run Monday to Sunday, months are calendar months, so a
 * range that starts mid-week or mid-month begins with a partial period. Only days inside the
 * range are counted in a period. Which instant a day starts is the caller's job (time zone).
 */
export function reportPeriods(from: string, to: string, groupBy: ReportGrouping): ReportPeriod[] {
  const out: ReportPeriod[] = [];
  let cursor = from;
  while (cursor <= to) {
    let first: string;
    let last: string;
    let key: string;
    let label: string;
    if (groupBy === 'week') {
      const weekday = ((new Date(`${cursor}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
      first = addDays(cursor, -(weekday - 1));
      last = addDays(first, 6);
      key = first;
      label = `Week of ${first}`;
    } else {
      const [y, m] = cursor.split('-').map(Number) as [number, number];
      const mm = String(m).padStart(2, '0');
      first = `${y}-${mm}-01`;
      last = `${y}-${mm}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
      key = `${y}-${mm}`;
      label = key;
    }
    const clippedFrom = first < from ? from : first;
    const clippedTo = last > to ? to : last;
    out.push({ key, label, from: clippedFrom, to: clippedTo, partial: clippedFrom !== first || clippedTo !== last });
    cursor = addDays(last, 1);
  }
  return out;
}

/** The default range: the last 90 days up to `to` (or today). */
export function defaultRange(today: string, from?: string, to?: string) {
  const end = to ?? today;
  return { from: from ?? addDays(end, -(REPORT_DEFAULT_DAYS - 1)), to: end };
}

// ---------- Figures and the small-group rule ----------

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * A figure over a group of issues. `count` is always shown. The averages are null when the group
 * is smaller than REPORT_MIN_GROUP (`suppressed`), so a number cannot point at one person's work.
 */
export type Stat = {
  count: number;
  mean: number | null;
  median: number | null;
  p85: number | null;
  suppressed: boolean;
};

/** A share of a whole, as a percent with one decimal. Null when the whole is too small. */
export type Rate = { part: number; whole: number; percent: number | null; suppressed: boolean };

export const isSmallGroup = (count: number, minGroup = REPORT_MIN_GROUP) => count < minGroup;

export function makeStat(
  count: number,
  figures: { mean: number | null; median: number | null; p85: number | null },
  minGroup = REPORT_MIN_GROUP,
): Stat {
  if (count === 0 || isSmallGroup(count, minGroup)) {
    return { count, mean: null, median: null, p85: null, suppressed: count > 0 };
  }
  const r = (v: number | null) => (v === null ? null : round2(v));
  return { count, mean: r(figures.mean), median: r(figures.median), p85: r(figures.p85), suppressed: false };
}

export function makeRate(part: number, whole: number, minGroup = REPORT_MIN_GROUP): Rate {
  if (whole === 0 || isSmallGroup(whole, minGroup)) {
    return { part, whole, percent: null, suppressed: whole > 0 };
  }
  return { part, whole, percent: round1((part / whole) * 100), suppressed: false };
}

/**
 * Nearest-rank percentile of a list sorted ascending: the value at rank ceil(p * n). The API
 * computes the same thing in SQL; this is the reference the tests compare it with.
 */
export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1]!;
}

/** The median: the middle value, or the mean of the two middle ones. */
export function median(sorted: number[]): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  const mid = Math.floor((n - 1) / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid]! + sorted[mid + 1]!) / 2;
}

/** Reference implementation of a Stat over plain numbers. */
export function summarize(values: number[], minGroup = REPORT_MIN_GROUP): Stat {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return makeStat(
    n,
    {
      mean: n ? sorted.reduce((a, b) => a + b, 0) / n : null,
      median: median(sorted),
      p85: percentile(sorted, 0.85),
    },
    minGroup,
  );
}

// ---------- Capacity against planned work, per day ----------

export type TeamMemberInput = {
  capacity: CapacityEntry[];
  holidays: HolidayDay[];
  leave: LeaveInput[];
};

export type TeamDay = {
  date: string;
  /** Hours the team has that day, after holidays and approved leave. */
  availableHours: number;
  /** Estimated hours of open work due that day (Phase 10's rules). */
  plannedHours: number;
  plannedIssues: number;
  /** Percent, or null when no hours are available or the team is too small to show a ratio. */
  utilization: number | null;
  label: UtilizationLabel;
};

export type TeamCapacityDto = {
  team: { id: string; name: string };
  /** People in the team who carry work (viewers are left out). */
  people: number;
  /** People with no capacity set. They are left out of both sides, as in Phase 10. */
  withoutCapacity: number;
  /** The team has fewer than REPORT_MIN_GROUP people with capacity: the ratio is not shown. */
  suppressed: boolean;
  days: TeamDay[];
  totals: { availableHours: number; plannedHours: number; utilization: number | null };
  /** Open issues due in the range with no estimate. Listed in count only, never counted as zero. */
  unestimatedDue: number;
  /** Open work due before the range started. Not part of any day. */
  overdue: { issues: number; estimatedHours: number };
};

/**
 * Capacity against planned work for a team, day by day. Each person's hours for a day come from
 * Phase 10's `computeWorkload` for that single day (capacity entry in force, working days,
 * holidays, approved leave), so the numbers are the workload screen's numbers. People are added
 * together; nobody is listed or ranked. People with no capacity that day are left out of that
 * day. `plannedByDay` is already summed by the database.
 */
export function teamDailyCapacity(input: {
  from: string;
  to: string;
  members: TeamMemberInput[];
  plannedByDay: ReadonlyMap<string, { hours: number; issues: number }>;
}): Pick<TeamCapacityDto, 'days' | 'totals' | 'suppressed' | 'withoutCapacity'> {
  const { from, to, members } = input;
  const hasAny = members.map((m) => m.capacity.some((c) => c.effectiveFrom <= to));
  const withCapacity = hasAny.filter(Boolean).length;
  const withoutCapacity = members.length - withCapacity;
  const small = isSmallGroup(withCapacity);

  let totalAvailable = 0;
  let totalPlanned = 0;
  const days: TeamDay[] = eachDate(from, to).map((date) => {
    let available = 0;
    let anyone = false;
    members.forEach((m, i) => {
      if (!hasAny[i]) return;
      const r = computeWorkload({
        from: date,
        to: date,
        capacity: m.capacity,
        holidays: m.holidays,
        leave: m.leave,
        issues: [],
      });
      if (r.label === 'no_capacity') return;
      anyone = true;
      available += r.availableHours;
    });
    const planned = input.plannedByDay.get(date) ?? { hours: 0, issues: 0 };
    totalAvailable += available;
    totalPlanned += planned.hours;
    const label: UtilizationLabel = anyone ? utilizationLabel(planned.hours, available) : 'no_capacity';
    return {
      date,
      availableHours: round2(available),
      plannedHours: round2(planned.hours),
      plannedIssues: planned.issues,
      utilization: small || !anyone ? null : utilizationPercent(planned.hours, available),
      label,
    };
  });
  return {
    suppressed: small && withCapacity > 0,
    withoutCapacity,
    days,
    totals: {
      availableHours: round2(totalAvailable),
      plannedHours: round2(totalPlanned),
      utilization: small ? null : utilizationPercent(totalPlanned, totalAvailable),
    },
  };
}

// ---------- Answers ----------

export type ReportRangeDto = {
  from: string;
  to: string;
  groupBy: ReportGrouping;
  /** IANA name. Weeks, months, "today" and "overdue" are worked out in this zone. */
  timezone: string;
  today: string;
  days: number;
  periods: ReportPeriod[];
};

export type ReportMetaDto = {
  range: ReportRangeDto;
  /** The report counts only issues the caller may open, so for most people it can leave work out. */
  partialView: boolean;
  /** Whether a filter tree narrowed the report. */
  filtered: boolean;
  minGroup: number;
};

export type FlowPoint = {
  key: string;
  label: string;
  from: string;
  to: string;
  partial: boolean;
  created: number;
  completed: number;
  /** created - completed: how much the open work grew (positive) or shrank (negative). */
  scopeChange: number;
  /** All issues created up to the end of the period, and all completed by then. A burn-up. */
  cumulativeCreated: number;
  cumulativeCompleted: number;
  /** Days from the first time the work was started to done, for issues completed in the period. */
  cycleTimeDays: Stat;
};

export type OverdueIssue = {
  key: string;
  title: string;
  project: { key: string; name: string };
  dueDate: string;
  daysOverdue: number;
};

export type AgeBucket = { label: string; minDays: number; maxDays: number | null; count: number };

export type EstimatePoint = {
  key: string;
  label: string;
  /** Issues completed in the period that had an estimate. */
  issues: number;
  estimatedHours: number;
  loggedHours: number;
  /** logged / estimated, in percent. Null when fewer than REPORT_MIN_GROUP issues. */
  ratioPercent: number | null;
};

export type FlowDto = {
  series: FlowPoint[];
  totals: { created: number; completed: number };
  cycleTime: Stat;
  /** Completed in the range but never recorded as started (for example moved straight to Done). */
  cycleTimeMissing: number;
  /** Done but with no status-history row, so the completion day is unknown (left out of the series). */
  completionUnknown: number;
  review: {
    decisions: number;
    changesRequested: number;
    changesRequestedRate: Rate;
    turnaroundHours: Stat;
    /** Review requests that nobody has answered yet. */
    pendingRequests: number;
  };
  blockers: {
    raised: number;
    resolved: number;
    open: number;
    resolutionDays: Stat;
    openByAge: AgeBucket[];
  };
  overdue: {
    count: number;
    openWithDueDate: number;
    rate: Rate;
    issues: OverdueIssue[];
    truncated: boolean;
  };
  estimate: {
    issues: number;
    estimatedHours: number;
    loggedHours: number;
    ratioPercent: number | null;
    /** Completed in the range with no estimate, and the hours logged on them. */
    withoutEstimate: { issues: number; loggedHours: number };
    series: EstimatePoint[];
  };
};

export type OrgProjectRow = {
  id: string;
  key: string;
  name: string;
  created: number;
  completed: number;
  open: number;
  inReview: number;
  blocked: number;
  /** Open issues that have an assignee. */
  withOwner: Rate;
  overdue: Rate;
  averageAgeDays: Stat;
};

export type StatusCount = { category: string; count: number };

export type OrganizationReportDto = ReportMetaDto & {
  scope: { project: { id: string; key: string; name: string } | null; team: { id: string; name: string } | null };
  series: Pick<FlowPoint, 'key' | 'label' | 'from' | 'to' | 'partial' | 'created' | 'completed' | 'scopeChange'>[];
  totals: { created: number; completed: number };
  open: {
    count: number;
    withOwner: Rate;
    overdue: Rate;
    averageAgeDays: Stat;
    inReview: number;
    blocked: number;
  };
  statuses: StatusCount[];
  /** Alphabetical by key. A project with no issue the caller may see is not listed. */
  projects: OrgProjectRow[];
};

export type ProjectReportDto = ReportMetaDto & {
  project: { id: string; key: string; name: string; archived: boolean };
  flow: FlowDto;
};

export type TeamReportDto = ReportMetaDto & {
  team: { id: string; name: string };
  flow: FlowDto;
  capacity: TeamCapacityDto;
};

export type MyReportPoint = { key: string; label: string; from: string; to: string; count: number };

export type MyReportDto = ReportMetaDto & {
  completed: { total: number; series: MyReportPoint[] };
  timeLogged: { totalHours: number; series: (Omit<MyReportPoint, 'count'> & { hours: number })[] };
  reviewRequests: {
    requested: number;
    answered: number;
    changesRequested: number;
    pending: number;
    turnaroundHours: Stat;
  };
  blockersRaised: {
    raised: number;
    resolved: number;
    open: number;
    resolutionDays: Stat;
  };
};

/** What a screen needs to fill its pickers: only what the caller may report on. */
export type ReportScopesDto = {
  canOrganization: boolean;
  canTeam: boolean;
  projects: { id: string; key: string; name: string }[];
  teams: { id: string; name: string; people: number }[];
};
