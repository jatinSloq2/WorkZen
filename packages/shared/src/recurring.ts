import { z } from 'zod';
import {
  RECURRING_KINDS,
  scheduleProblems,
  type RecurringKind,
  type RecurringSchedule,
} from './recurring-schedule';

/**
 * Phase 12A-3: recurring tasks. A rule creates real issues from an issue template on a schedule,
 * once per period. The schedule maths is in `recurring-schedule.ts`; this file holds the limits,
 * the request schemas, the DTOs and the one outbox event.
 */

export * from './recurring-schedule';

// ---------- Limits ----------

export const MAX_RECURRING_NAME = 80;
/** Live rules in one workspace. Keeps the worker's pass small and the screen one page. */
export const MAX_RECURRING_RULES = 200;
/** Consecutive failed runs after which a rule pauses itself. */
export const RECURRING_MAX_FAILURES = 5;
/** How many due rules one worker pass takes, in batches of RECURRING_BATCH_SIZE. */
export const RECURRING_MAX_RULES_PER_PASS = 200;
export const RECURRING_BATCH_SIZE = 50;
/** Missed periods one pass records as skipped for ONE rule. */
export const RECURRING_SKIP_CAP = 30;
/** "Run now" per person per hour. */
export const RECURRING_RUN_NOW_PER_HOUR = 20;
export const RECURRING_RUNS_PAGE = 20;

export const RECURRING_KIND_LABELS: Record<RecurringKind, string> = {
  daily: 'Every day',
  weekly: 'Every week, on chosen days',
  monthly_day: 'Every month, on a day of the month',
  monthly_last_day: 'Every month, on the last day',
  every_n_days: 'Every N days',
};

export const RECURRING_RUN_STATUSES = ['created', 'skipped', 'failed'] as const;
export type RecurringRunStatus = (typeof RECURRING_RUN_STATUSES)[number];
export const RECURRING_RUN_TRIGGERS = ['schedule', 'manual'] as const;
export type RecurringRunTrigger = (typeof RECURRING_RUN_TRIGGERS)[number];

// ---------- Requests ----------

const id = z.string().uuid('Choose from the list');

const ruleFields = z.object({
  name: z
    .string({ required_error: 'Enter a name' })
    .trim()
    .min(1, 'Enter a name')
    .max(MAX_RECURRING_NAME, `Use at most ${MAX_RECURRING_NAME} characters`),
  templateId: id,
  kind: z.enum(RECURRING_KINDS, { errorMap: () => ({ message: 'Choose how often it repeats' }) }),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).default([]),
  dayOfMonth: z.number().int().min(1).max(31).nullable().default(null),
  intervalDays: z.number().int().min(1).max(365).nullable().default(null),
  timeOfDay: z.string().default('09:00'),
  /** Local date, YYYY-MM-DD, in the workspace's time zone. */
  startDate: z.string({ required_error: 'Choose a start date' }),
  endDate: z.string().nullable().default(null),
  assigneeId: id.nullable().default(null),
  reviewerId: id.nullable().default(null),
});

type RuleFields = z.infer<typeof ruleFields>;

/** The cross-field rules, so the server and the form report the same problems. */
function checkSchedule(value: RuleFields, ctx: z.RefinementCtx) {
  const problems = scheduleProblems({ ...value, timeZone: 'UTC' });
  for (const [path, message] of Object.entries(problems)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  }
}

export const createRecurringRuleSchema = ruleFields
  .extend({ projectId: id })
  .superRefine(checkSchedule);
export type CreateRecurringRuleInput = z.infer<typeof createRecurringRuleSchema>;

/** The project of a rule never changes: make a new rule for another project. */
export const updateRecurringRuleSchema = ruleFields.superRefine(checkSchedule);
export type UpdateRecurringRuleInput = z.infer<typeof updateRecurringRuleSchema>;

export const recurringListQuerySchema = z.object({
  projectId: id.optional(),
});
export type RecurringListQuery = z.infer<typeof recurringListQuerySchema>;

export const recurringRunsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(RECURRING_RUNS_PAGE),
});
export type RecurringRunsQuery = z.infer<typeof recurringRunsQuerySchema>;

// ---------- DTOs ----------

export type RecurringRuleStatus = 'active' | 'paused' | 'ended';

export type RecurringPersonDto = { id: string; name: string };

export type RecurringRuleDto = {
  id: string;
  name: string;
  project: { id: string; key: string; name: string };
  /** Null when the template has been deleted (the rule is then paused). */
  template: { id: string; name: string } | null;
  schedule: RecurringSchedule;
  /** The schedule in words, for lists. */
  summary: string;
  assignee: RecurringPersonDto | null;
  reviewer: RecurringPersonDto | null;
  createdBy: RecurringPersonDto | null;
  status: RecurringRuleStatus;
  paused: boolean;
  pauseReason: string | null;
  consecutiveFailures: number;
  nextDueAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: RecurringRunStatus | null;
  createdAt: string;
  updatedAt: string;
};

export type RecurringRunDto = {
  id: string;
  periodKey: string;
  dueAt: string;
  status: RecurringRunStatus;
  trigger: RecurringRunTrigger;
  issueKey: string | null;
  reason: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type RecurringRunsPageDto = {
  items: RecurringRunDto[];
  page: number;
  pageSize: number;
  total: number;
};

export type RecurringRunNowDto = { run: RecurringRunDto; rule: RecurringRuleDto };

// ---------- Outbox event ----------

export const OUTBOX_RECURRING_AUTO_PAUSED = 'recurring.auto_paused';

/**
 * Written in the same transaction that pauses a rule on its own. `creatorId` is the member who
 * made the rule, or null when they have left (then nobody is told). `actorId` is always null.
 */
export const recurringAutoPausedEventSchema = z.object({
  organizationId: z.string().uuid(),
  ruleId: z.string().uuid(),
  projectId: z.string().uuid(),
  actorId: z.null(),
  creatorId: z.string().uuid().nullable(),
});
export type RecurringAutoPausedEvent = z.infer<typeof recurringAutoPausedEventSchema>;
