'use client';

import { useQuery } from '@tanstack/react-query';
import { UTILIZATION_TEXT } from '@work/shared';
import { Alert } from '@/components/ui/alert';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly, formatHours } from '@/lib/format';
import { workloadApi } from './api';

const REASON_TEXT = {
  has_open_children:
    'This issue has open subtasks, so its hours are counted on the subtasks, not here.',
  no_due_date: 'This issue has no due date, so it adds no hours to a week or month.',
  outside_period: 'This issue is due in another week, so it adds no hours to this one.',
  no_estimate: 'This issue has no estimate, so it adds no hours. Add one to see its effect.',
} as const;

/**
 * Shown before an issue is assigned. It says what the new assignee's week would look like and
 * warns when they would be near or over capacity. It only informs: it never disables saving, and
 * if the check cannot run, it says so and stays out of the way.
 */
export function AssignCapacityHint({
  assigneeId,
  issueId,
  estimateHours,
  dueDate,
}: {
  assigneeId: string | null | undefined;
  issueId?: string;
  estimateHours?: number | null;
  dueDate?: string | null;
}) {
  const { organization } = useOrg();
  const estimate = estimateHours ?? undefined;
  const due = dueDate || undefined;
  const check = useQuery({
    queryKey: ['workload', organization.id, 'assign-check', assigneeId, issueId, estimate, due],
    queryFn: () =>
      workloadApi.assignCheck(organization.id, {
        assigneeId: assigneeId!,
        issueId,
        estimateHours: estimate,
        dueDate: due,
      }),
    enabled: Boolean(assigneeId),
    staleTime: 15_000,
  });
  if (!assigneeId) return null;
  if (check.isPending) {
    return (
      <p className="text-[13px] text-muted-foreground" role="status">
        Checking workload…
      </p>
    );
  }
  if (check.isError) {
    return (
      <p className="text-[13px] text-muted-foreground" role="status">
        Could not check their workload. You can still assign.
      </p>
    );
  }
  const c = check.data;
  const week = `${formatDateOnly(c.from)} to ${formatDateOnly(c.to)}`;
  let headline: string;
  if (c.projectedLabel === 'on_leave')
    headline = `${c.member.name} is on leave the week of ${week}.`;
  else if (c.projectedLabel === 'no_capacity')
    headline = `${c.member.name} has no capacity set yet.`;
  else if (c.detailed && c.projectedUtilization !== null) {
    headline = `${c.member.name} would be at ${c.projectedUtilization}% (${UTILIZATION_TEXT[c.projectedLabel].toLowerCase()}) the week of ${week}: ${formatHours(c.projectedRemainingHours ?? 0)} h due of ${formatHours(c.availableHours ?? 0)} h available.`;
  } else {
    headline = `${c.member.name} would be ${UTILIZATION_TEXT[c.projectedLabel].toLowerCase()} the week of ${week}.`;
  }
  return (
    <Alert variant={c.warn ? 'warning' : 'info'} aria-live="polite">
      <div className="space-y-1">
        <p className={c.warn ? 'font-semibold' : undefined}>{headline}</p>
        {c.reason && <p className="text-muted-foreground">{REASON_TEXT[c.reason]}</p>}
        {c.warn && <p className="text-muted-foreground">You can still assign it.</p>}
      </div>
    </Alert>
  );
}
