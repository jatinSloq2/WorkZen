import {
  describeSchedule,
  maskToWorkingDays,
  type RecurringRuleDto,
  type RecurringRunDto,
  type RecurringRuleStatus,
  type RecurringSchedule,
} from '@work/shared';
import type { RuleRow, RunRow } from './recurring.repository';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The pure schedule of a stored rule. */
export function scheduleOf(row: {
  kind: RecurringSchedule['kind'];
  weekdays: number;
  dayOfMonth: number | null;
  intervalDays: number | null;
  timeOfDay: string;
  timeZone: string;
  startDate: Date;
  endDate: Date | null;
}): RecurringSchedule {
  return {
    kind: row.kind,
    weekdays: maskToWorkingDays(row.weekdays),
    dayOfMonth: row.dayOfMonth,
    intervalDays: row.intervalDays,
    timeOfDay: row.timeOfDay,
    timeZone: row.timeZone,
    startDate: day(row.startDate),
    endDate: row.endDate ? day(row.endDate) : null,
  };
}

export const statusOf = (row: Pick<RuleRow, 'paused' | 'nextDueAt'>): RecurringRuleStatus =>
  row.paused ? 'paused' : row.nextDueAt === null ? 'ended' : 'active';

type Person = { id: string; name: string } | null;

export function toRuleDto(row: RuleRow, assignee: Person, reviewer: Person): RecurringRuleDto {
  const schedule = scheduleOf(row);
  return {
    id: row.id,
    name: row.name,
    project: { id: row.project.id, key: row.project.key, name: row.project.name },
    template: row.template.deletedAt ? null : { id: row.template.id, name: row.template.name },
    schedule,
    summary: describeSchedule(schedule),
    assignee,
    reviewer,
    createdBy: row.createdBy ? { id: row.createdBy.id, name: row.createdBy.user.name } : null,
    status: statusOf(row),
    paused: row.paused,
    pauseReason: row.pauseReason,
    consecutiveFailures: row.consecutiveFailures,
    nextDueAt: row.nextDueAt?.toISOString() ?? null,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastRunStatus: row.lastRunStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const toRunDto = (row: RunRow): RecurringRunDto => ({
  id: row.id,
  periodKey: row.periodKey,
  dueAt: row.dueAt.toISOString(),
  status: row.status,
  trigger: row.source,
  issueKey: row.issueKey,
  reason: row.reason,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
});
