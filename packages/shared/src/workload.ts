import { z } from 'zod';
import { MAX_BULK_ISSUES } from './issue-ops';
import { dateOnlySchema, todayIn } from './people';

/*
 * Workload, as one pure calculation (no database, no clock) so it can be unit tested and reused.
 *
 *   available hours = weekly capacity, spread over the working days
 *                     minus holidays minus approved leave
 *   utilization     = remaining estimated hours due in the period / available hours x 100
 *
 * Every date is a plain "YYYY-MM-DD". Which calendar day "today" is comes from the organization's
 * time zone, in `periodFor` and `todayIn`; the calculation itself never looks at a clock.
 *
 * Only the leaves of the work tree carry hours: an issue with open children is not counted, its
 * children are, so a parent and its children never count twice. Open work due before the period
 * is listed as overdue, with its estimate, and is never added to the utilization.
 */

// ---------- Dates ----------

const DAY_MS = 86_400_000;
const toMs = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso: string, days: number) => toIso(toMs(iso) + days * DAY_MS);

/** ISO weekday: 1 is Monday, 7 is Sunday. */
export const isoWeekday = (iso: string) => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** Every date from `from` to `to`, both included. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let ms = toMs(from); ms <= toMs(to); ms += DAY_MS) out.push(toIso(ms));
  return out;
}

// ---------- Periods ----------

export const WORKLOAD_RANGES = ['week', 'month'] as const;
export type WorkloadRange = (typeof WORKLOAD_RANGES)[number];

/** A week runs Monday to Sunday; a month is the calendar month. `anchor` is any date inside it. */
export function periodFor(range: WorkloadRange, anchor: string): { from: string; to: string } {
  if (range === 'week') {
    const from = addDays(anchor, -(isoWeekday(anchor) - 1));
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = anchor.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

/** The date that sits `delta` periods away from `anchor`, for previous and next buttons. */
export function shiftAnchor(range: WorkloadRange, anchor: string, delta: number): string {
  if (range === 'week') return addDays(anchor, 7 * delta);
  const [y, m] = anchor.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return toIso(d.getTime());
}

/** Today's date in the organization's time zone, which decides which week or month is "now". */
export function currentAnchor(timezone: string, now: Date = new Date()): string {
  return todayIn(timezone, now);
}

// ---------- Utilization ----------

export const UTILIZATION_LABELS = ['under', 'balanced', 'near', 'over'] as const;
export type UtilizationBand = (typeof UTILIZATION_LABELS)[number];
/** `on_leave`: capacity exists but no hours are left. `no_capacity`: no capacity was ever set. */
export type UtilizationLabel = UtilizationBand | 'on_leave' | 'no_capacity';

export const UTILIZATION_TEXT: Record<UtilizationLabel, string> = {
  under: 'Under capacity',
  balanced: 'Balanced',
  near: 'Near capacity',
  over: 'Over capacity',
  on_leave: 'On leave',
  no_capacity: 'No capacity set',
};

/** Starting values from the plan. */
export const UTILIZATION_LIMITS = { balancedFrom: 70, nearFrom: 90, overFrom: 100 } as const;

const cents = (hours: number) => Math.round(hours * 100);
const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Below 70 under, 70 to 90 balanced, above 90 to 100 near, above 100 over. The comparison uses
 * whole hundredths of an hour, so exactly 70%, 90% and 100% land where the plan says they do
 * and no floating point rounding can tip them over a line.
 */
export function utilizationLabel(remainingHours: number, availableHours: number): UtilizationLabel {
  const available = cents(availableHours);
  if (available <= 0) return 'on_leave';
  const remaining = cents(remainingHours) * 100;
  if (remaining < UTILIZATION_LIMITS.balancedFrom * available) return 'under';
  if (remaining <= UTILIZATION_LIMITS.nearFrom * available) return 'balanced';
  if (remaining <= UTILIZATION_LIMITS.overFrom * available) return 'near';
  return 'over';
}

export const utilizationPercent = (
  remainingHours: number,
  availableHours: number,
): number | null =>
  cents(availableHours) > 0 ? round1((cents(remainingHours) / cents(availableHours)) * 100) : null;

// ---------- The calculation ----------

export type CapacityEntry = {
  /** First day it applies. It stays in force until a later entry starts. */
  effectiveFrom: string;
  hoursPerWeek: number;
  /** ISO weekdays the person works, 1 is Monday. */
  workingDays: number[];
};
/** One holiday date that applies to a person. Named apart from `HolidayInput`, the request type in holidays.ts. */
export type HolidayDay = { date: string; halfDay: boolean };
/** Approved leave only. Both dates are included. */
export type LeaveInput = { startDate: string; endDate: string; halfDay: boolean };
export type WorkloadIssue = {
  id: string;
  /** Null or zero means nobody estimated it. */
  estimateHours: number | null;
  dueDate: string | null;
  /** Finished work is never remaining work. */
  done: boolean;
  /**
   * At least one child issue is still open. The work then sits in the children, so this issue
   * is listed apart and adds no hours, whatever its own estimate says.
   */
  hasOpenChildren: boolean;
};

export type WorkloadInput<T extends WorkloadIssue> = {
  from: string;
  to: string;
  capacity: CapacityEntry[];
  holidays: HolidayDay[];
  leave: LeaveInput[];
  issues: T[];
};

export type WorkloadResult<T extends WorkloadIssue> = {
  from: string;
  to: string;
  /** What the capacity record gives on working days, before holidays and leave. */
  scheduledHours: number;
  holidayHours: number;
  leaveHours: number;
  /** scheduledHours - holidayHours - leaveHours */
  availableHours: number;
  /** Estimated hours of open issues due in the period. */
  remainingHours: number;
  /** Percent with one decimal, or null when no hours are available. */
  utilization: number | null;
  label: UtilizationLabel;
  /** Open, estimated issues due in the period: they make up `remainingHours`. */
  counted: T[];
  /** Open issues due in the period with no estimate. Listed, never counted as zero. */
  unestimated: T[];
  /** Open issues with no due date. They belong to no period, so they are only listed. */
  noDueDate: T[];
  /**
   * Open, childless issues due before the period started. They carry their own estimate (or none)
   * and are listed so they are never hidden, but they are not part of `remainingHours`.
   */
  overdue: T[];
  /** Open issues whose open children carry the work. Listed, never counted. */
  withOpenChildren: T[];
};

const isEstimated = (i: WorkloadIssue) => i.estimateHours !== null && i.estimateHours > 0;

export function computeWorkload<T extends WorkloadIssue>(
  input: WorkloadInput<T>,
): WorkloadResult<T> {
  const { from, to } = input;
  const capacity = [...input.capacity].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom),
  );

  // The largest portion wins, so a date in two calendars, or on a holiday and on leave, is off once.
  const holidayPortion = new Map<string, number>();
  for (const h of input.holidays) {
    holidayPortion.set(h.date, Math.max(holidayPortion.get(h.date) ?? 0, h.halfDay ? 0.5 : 1));
  }
  const leavePortion = new Map<string, number>();
  for (const l of input.leave) {
    const start = l.startDate > from ? l.startDate : from;
    const end = l.endDate < to ? l.endDate : to;
    if (start > end) continue;
    for (const d of eachDate(start, end)) {
      leavePortion.set(d, Math.max(leavePortion.get(d) ?? 0, l.halfDay ? 0.5 : 1));
    }
  }

  let scheduled = 0;
  let holidayHours = 0;
  let leaveHours = 0;
  let anyCapacity = false;
  for (const date of eachDate(from, to)) {
    let entry: CapacityEntry | undefined;
    for (const c of capacity) if (c.effectiveFrom <= date) entry = c;
    if (!entry) continue;
    anyCapacity = true;
    // Holidays and leave on a day the person does not work take nothing off.
    if (!entry.workingDays.includes(isoWeekday(date)) || entry.workingDays.length === 0) continue;
    const day = entry.hoursPerWeek / entry.workingDays.length;
    const holiday = holidayPortion.get(date) ?? 0;
    const leave = leavePortion.get(date) ?? 0;
    scheduled += day;
    if (holiday >= leave) holidayHours += day * holiday;
    else leaveHours += day * leave;
  }
  const available = Math.max(0, scheduled - holidayHours - leaveHours);

  const counted: T[] = [];
  const unestimated: T[] = [];
  const noDueDate: T[] = [];
  const overdue: T[] = [];
  const withOpenChildren: T[] = [];
  let remaining = 0;
  for (const issue of input.issues) {
    if (issue.done) continue;
    if (issue.hasOpenChildren) {
      withOpenChildren.push(issue);
    } else if (issue.dueDate === null) {
      noDueDate.push(issue);
    } else if (issue.dueDate < from) {
      overdue.push(issue);
    } else if (issue.dueDate <= to) {
      if (isEstimated(issue)) {
        counted.push(issue);
        remaining += issue.estimateHours!;
      } else {
        unestimated.push(issue);
      }
    }
  }

  const label: UtilizationLabel = anyCapacity
    ? utilizationLabel(remaining, available)
    : 'no_capacity';
  return {
    from,
    to,
    scheduledHours: round2(scheduled),
    holidayHours: round2(holidayHours),
    leaveHours: round2(leaveHours),
    availableHours: round2(available),
    remainingHours: round2(remaining),
    utilization: anyCapacity ? utilizationPercent(remaining, available) : null,
    label,
    counted,
    unestimated,
    noDueDate,
    overdue,
    withOpenChildren,
  };
}

/**
 * Several people together, for a team. People with no capacity set are left out of both sides
 * (their work would otherwise sit against nobody's hours) and counted in `withoutCapacity`.
 * A team is "on leave" only when everyone who has capacity is.
 */
export function combineWorkloads(
  results: Pick<
    WorkloadResult<WorkloadIssue>,
    'availableHours' | 'remainingHours' | 'label' | 'unestimated'
  >[],
) {
  const included = results.filter((r) => r.label !== 'no_capacity');
  const available = included.reduce((sum, r) => sum + r.availableHours, 0);
  const remaining = included.reduce((sum, r) => sum + r.remainingHours, 0);
  const label: UtilizationLabel =
    included.length === 0 ? 'no_capacity' : utilizationLabel(remaining, available);
  return {
    availableHours: round2(available),
    remainingHours: round2(remaining),
    utilization: included.length === 0 ? null : utilizationPercent(remaining, available),
    label,
    unestimatedCount: results.reduce((sum, r) => sum + r.unestimated.length, 0),
    withoutCapacity: results.length - included.length,
  };
}

export type AssignReason = 'has_open_children' | 'no_due_date' | 'outside_period' | 'no_estimate';

/**
 * What the assignee's week or month looks like if one more issue is added. Only an estimated
 * issue due inside the period adds hours; anything else leaves the numbers as they are and says why.
 */
export function projectAssignment(
  current: Pick<
    WorkloadResult<WorkloadIssue>,
    'from' | 'to' | 'availableHours' | 'remainingHours' | 'label'
  >,
  issue: { estimateHours: number | null; dueDate: string | null; hasOpenChildren?: boolean },
): {
  counts: boolean;
  reason: AssignReason | null;
  projectedRemainingHours: number;
  utilization: number | null;
  label: UtilizationLabel;
} {
  let reason: AssignReason | null = null;
  if (issue.hasOpenChildren) reason = 'has_open_children';
  else if (issue.dueDate === null) reason = 'no_due_date';
  else if (issue.dueDate < current.from || issue.dueDate > current.to) reason = 'outside_period';
  else if (issue.estimateHours === null || issue.estimateHours <= 0) reason = 'no_estimate';

  const projected = round2(current.remainingHours + (reason ? 0 : issue.estimateHours!));
  const noCapacity = current.label === 'no_capacity';
  return {
    counts: reason === null,
    reason,
    projectedRemainingHours: projected,
    utilization: noCapacity ? null : utilizationPercent(projected, current.availableHours),
    label: noCapacity ? 'no_capacity' : utilizationLabel(projected, current.availableHours),
  };
}

// ---------- Requests and responses ----------

export const workloadQuerySchema = z.object({
  range: z.enum(WORKLOAD_RANGES).default('week'),
  /** Any date inside the period wanted. Omitted means today in the organization's time zone. */
  date: dateOnlySchema.optional(),
});
export type WorkloadQuery = z.infer<typeof workloadQuerySchema>;

export const assignCheckQuerySchema = z.object({
  assigneeId: z.string().uuid('Choose someone'),
  /** An existing issue: its estimate and due date are used unless given below. */
  issueId: z.string().uuid().optional(),
  estimateHours: z.coerce.number().min(0).max(9999).optional(),
  dueDate: dateOnlySchema.optional(),
});
export type AssignCheckQuery = z.infer<typeof assignCheckQuerySchema>;

/**
 * The capacity check for a bulk assign: one person, up to MAX_BULK_ISSUES issues. A POST because the
 * ids do not fit a query string. It warns and never blocks.
 */
export const bulkAssignCheckSchema = z.object({
  assigneeId: z.string().uuid('Choose someone'),
  issueIds: z
    .array(z.string().uuid('Unknown issue'))
    .min(1, 'Choose at least one issue')
    .max(MAX_BULK_ISSUES, `Choose ${MAX_BULK_ISSUES} issues or fewer`),
});
export type BulkAssignCheckInput = z.infer<typeof bulkAssignCheckSchema>;

export type WorkloadIssueDto = {
  id: string;
  /** "WEB-12" */
  key: string;
  title: string;
  dueDate: string | null;
  estimateHours: number | null;
  priority: string;
  project: { id: string; key: string; name: string };
  /** The viewer may move it to someone else with the existing assign endpoint. */
  canReassign: boolean;
};

export type WorkloadNumbersDto = {
  scheduledHours: number;
  holidayHours: number;
  leaveHours: number;
  availableHours: number;
  remainingHours: number;
  utilization: number | null;
  label: UtilizationLabel;
};

export type WorkloadPersonDto = WorkloadNumbersDto & {
  member: { id: string; name: string; role: string };
  teamIds: string[];
  counted: WorkloadIssueDto[];
  unestimated: WorkloadIssueDto[];
  noDueDate: WorkloadIssueDto[];
  /** Open, due before the period started. Shown with their estimates; not in the utilization. */
  overdue: WorkloadIssueDto[];
  /** Open issues whose open children carry the work, so they add nothing themselves. */
  withOpenChildren: WorkloadIssueDto[];
};

export type WorkloadTeamDto = {
  team: { id: string; name: string };
  memberIds: string[];
  availableHours: number;
  remainingHours: number;
  utilization: number | null;
  label: UtilizationLabel;
  unestimatedCount: number;
  withoutCapacity: number;
};

export type WorkloadDto = {
  range: WorkloadRange;
  from: string;
  to: string;
  today: string;
  /** How far the viewer sees: everyone, people in their projects, their team, or only themselves. */
  scope: 'all' | 'project' | 'team' | 'self';
  /** True when the viewer may not see every project, so a person's numbers can leave some work out. */
  partialView: boolean;
  people: WorkloadPersonDto[];
  teams: WorkloadTeamDto[];
  /** People the viewer may assign work to who could be offered as a reassign target. */
  assignees: { id: string; name: string }[];
};

/** One Monday to Sunday week that the chosen issues fall in, with their hours added together. */
export type BulkAssignWeekDto = {
  from: string;
  to: string;
  /** How many of the chosen issues add hours to this week. */
  issues: number;
  /** Their estimates added up. */
  addedHours: number;
  currentLabel: UtilizationLabel;
  projectedLabel: UtilizationLabel;
  /** The hours and percentages are null when the caller may see the band only. */
  currentUtilization: number | null;
  projectedUtilization: number | null;
  availableHours: number | null;
  projectedRemainingHours: number | null;
  /** Near or over capacity after the change. */
  warn: boolean;
};

export type BulkAssignCheckDto = {
  member: { id: string; name: string };
  /** False when the caller may see the band only, not hours and percentages. */
  detailed: boolean;
  /** Chosen issues that are already theirs: nothing changes for them. */
  alreadyTheirs: number;
  /** Chosen issues that add no hours: no estimate, no due date, open subtasks or already Done. */
  notCounted: number;
  /** Only weeks where at least one chosen issue adds hours, oldest first. */
  weeks: BulkAssignWeekDto[];
  overWeeks: number;
  nearWeeks: number;
  /** Any week near or over. A warning only; assigning is never blocked. */
  warn: boolean;
};

export type AssignCheckDto = {
  member: { id: string; name: string };
  from: string;
  to: string;
  /** False when the viewer may see only the band, not the hours and percentages. */
  detailed: boolean;
  /** Whether this issue adds hours at all, and why not. */
  counts: boolean;
  reason: AssignReason | null;
  currentLabel: UtilizationLabel;
  currentUtilization: number | null;
  projectedLabel: UtilizationLabel;
  projectedUtilization: number | null;
  availableHours: number | null;
  projectedRemainingHours: number | null;
  /** Near or over capacity after the change. A warning only; assigning is never blocked. */
  warn: boolean;
};
