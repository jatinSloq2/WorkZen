'use client';

import { useQuery } from '@tanstack/react-query';
import { UTILIZATION_TEXT, type BulkAssignWeekDto } from '@work/shared';
import { Alert } from '@/components/ui/alert';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly, formatHours } from '@/lib/format';
import { workloadApi } from './api';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function weekLine(w: BulkAssignWeekDto, detailed: boolean) {
  const range = `${formatDateOnly(w.from)} to ${formatDateOnly(w.to)}`;
  const band = UTILIZATION_TEXT[w.projectedLabel].toLowerCase();
  if (detailed && w.projectedUtilization !== null) {
    return `${range}: ${w.projectedUtilization}% (${band}), ${formatHours(w.projectedRemainingHours ?? 0)} h due of ${formatHours(w.availableHours ?? 0)} h available, with ${plural(w.issues, 'issue', 'issues')} adding ${formatHours(w.addedHours)} h.`;
  }
  return `${range}: ${band}, with ${plural(w.issues, 'issue', 'issues')} adding ${formatHours(w.addedHours)} h.`;
}

/**
 * Shown in the bulk bar once a person is chosen, before Apply. It adds up the hours of every ticked
 * issue week by week and says where the person would be near or over capacity. It only informs: it
 * never disables Apply, and if the check cannot run it says so and stays out of the way.
 */
export function BulkAssignCapacityHint({
  assignee,
  issueIds,
}: {
  assignee: { id: string; name: string } | null;
  issueIds: string[];
}) {
  const { organization } = useOrg();
  const key = [...issueIds].sort().join(',');
  const check = useQuery({
    queryKey: ['workload', organization.id, 'assign-check', 'bulk', assignee?.id, key],
    queryFn: () =>
      workloadApi.bulkAssignCheck(organization.id, { assigneeId: assignee!.id, issueIds }),
    enabled: Boolean(assignee) && issueIds.length > 0,
    staleTime: 15_000,
  });
  if (!assignee) return null;
  if (check.isPending) {
    return (
      <p className="basis-full text-[13px] text-muted-foreground" role="status">
        Checking workload…
      </p>
    );
  }
  if (check.isError) {
    return (
      <p className="basis-full text-[13px] text-muted-foreground" role="status">
        Could not check their workload. You can still assign.
      </p>
    );
  }
  const c = check.data;
  const flagged = c.overWeeks + c.nearWeeks;
  let headline: string;
  if (c.weeks.length === 0) {
    headline = `These issues add no hours to ${c.member.name}'s weeks.`;
  } else if (flagged === 0) {
    headline = `${c.member.name} would stay within capacity in ${plural(c.weeks.length, 'week', 'weeks')}.`;
  } else {
    const parts = [
      c.overWeeks > 0 ? `over capacity in ${plural(c.overWeeks, 'week', 'weeks')}` : null,
      c.nearWeeks > 0 ? `near capacity in ${plural(c.nearWeeks, 'week', 'weeks')}` : null,
    ].filter(Boolean);
    headline = `${c.member.name} would be ${parts.join(' and ')} (of ${plural(c.weeks.length, 'week', 'weeks')} these issues fall in).`;
  }
  const notes = [
    c.alreadyTheirs > 0 ? `${plural(c.alreadyTheirs, 'issue is', 'issues are')} already theirs.` : null,
    c.notCounted > 0
      ? `${plural(c.notCounted, 'issue adds', 'issues add')} no hours (no estimate, no due date, open subtasks or Done).`
      : null,
  ].filter(Boolean);
  return (
    <Alert variant={c.warn ? 'warning' : 'info'} className="basis-full" aria-live="polite">
      <div className="space-y-1">
        <p className={c.warn ? 'font-semibold' : undefined}>{headline}</p>
        {c.warn && (
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            {c.weeks
              .filter((w) => w.warn)
              .map((w) => (
                <li key={w.from}>{weekLine(w, c.detailed)}</li>
              ))}
          </ul>
        )}
        {notes.length > 0 && <p className="text-muted-foreground">{notes.join(' ')}</p>}
        {c.warn && <p className="text-muted-foreground">You can still assign them.</p>}
      </div>
    </Alert>
  );
}
