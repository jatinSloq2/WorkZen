'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  UTILIZATION_TEXT,
  shiftAnchor,
  type UtilizationLabel,
  type WorkloadIssueDto,
  type WorkloadPersonDto,
  type WorkloadRange,
  type WorkloadTeamDto,
} from '@work/shared';
import { ChevronLeft, ChevronRight, Gauge } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly, formatHours } from '@/lib/format';
import { workloadApi, workloadKey } from './api';
import { ReassignDialog } from './reassign-dialog';

const TONE: Record<UtilizationLabel, 'info' | 'success' | 'warning' | 'danger' | 'neutral'> = {
  under: 'info',
  balanced: 'success',
  near: 'warning',
  over: 'danger',
  on_leave: 'neutral',
  no_capacity: 'neutral',
};
const BAR: Record<UtilizationLabel, string> = {
  under: 'bg-info',
  balanced: 'bg-success',
  near: 'bg-warning',
  over: 'bg-danger',
  on_leave: 'bg-muted-foreground',
  no_capacity: 'bg-muted-foreground',
};

function Meter({ label, value }: { label: UtilizationLabel; value: number | null }) {
  // The bar is only a picture of the number beside it, so it is hidden from screen readers.
  return (
    <div className="h-2 w-full rounded-full bg-hover" aria-hidden>
      <div
        className={`h-2 rounded-full ${BAR[label]}`}
        style={{ width: `${value === null ? 0 : Math.min(100, value)}%` }}
      />
    </div>
  );
}

function Status({ label, value }: { label: UtilizationLabel; value: number | null }) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-lg font-bold tabular-nums">
        {value === null ? '—' : `${formatHours(value)}%`}
      </span>
      <Badge tone={TONE[label]}>{UTILIZATION_TEXT[label]}</Badge>
    </span>
  );
}

function IssueList({
  title,
  note,
  issues,
  onReassign,
}: {
  title: string;
  note: string;
  issues: WorkloadIssueDto[];
  onReassign: (issue: WorkloadIssueDto) => void;
}) {
  const { organization } = useOrg();
  if (issues.length === 0) return null;
  return (
    <section>
      <h4 className="text-[13px] font-semibold">
        {title} <span className="font-normal text-muted-foreground">({issues.length})</span>
      </h4>
      <p className="mb-1.5 text-[13px] text-muted-foreground">{note}</p>
      <ul className="divide-y divide-divider rounded-card border border-border">
        {issues.map((issue) => (
          <li
            key={issue.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]"
          >
            <Link
              href={workspacePath(organization.slug, `/issues/${issue.key}`)}
              className="font-mono font-semibold underline-offset-2 hover:underline"
            >
              {issue.key}
            </Link>
            <span className="min-w-0 flex-1 truncate">{issue.title}</span>
            <span className="tabular-nums text-muted-foreground">
              {issue.dueDate ? `Due ${formatDateOnly(issue.dueDate)}` : 'No due date'}
              {' · '}
              {issue.estimateHours ? `${formatHours(issue.estimateHours)} h` : 'No estimate'}
            </span>
            {issue.canReassign && (
              <Button variant="ghost" size="sm" onClick={() => onReassign(issue)}>
                Reassign<span className="sr-only"> {issue.key}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PersonCard({
  person,
  onReassign,
}: {
  person: WorkloadPersonDto;
  onReassign: (issue: WorkloadIssueDto) => void;
}) {
  const off = person.holidayHours + person.leaveHours;
  return (
    <Card className="p-0">
      <Collapsible>
        <CollapsibleTrigger className="grid w-full cursor-pointer gap-3 p-4 text-left focus-visible:outline focus-visible:outline-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
          <span>
            <span className="block font-semibold">{person.member.name}</span>
            <span className="text-[13px] text-muted-foreground">
              {person.unestimated.length > 0
                ? `${person.unestimated.length} unestimated`
                : 'All due work estimated'}
              {person.overdue.length > 0 && ` · ${person.overdue.length} overdue`}
              {person.noDueDate.length > 0 && ` · ${person.noDueDate.length} with no due date`}
            </span>
          </span>
          <span className="text-[13px] tabular-nums">
            <span className="block">
              <span className="font-semibold">{formatHours(person.remainingHours)} h</span> due of{' '}
              <span className="font-semibold">{formatHours(person.availableHours)} h</span>{' '}
              available
            </span>
            {person.label !== 'no_capacity' && (
              <span className="text-muted-foreground">
                {formatHours(person.scheduledHours)} h scheduled
                {off > 0 &&
                  ` − ${formatHours(person.holidayHours)} holiday − ${formatHours(person.leaveHours)} leave`}
              </span>
            )}
          </span>
          <span className="space-y-1.5">
            <Status label={person.label} value={person.utilization} />
            <Meter label={person.label} value={person.utilization} />
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-4 border-t border-divider p-4">
          {person.label === 'no_capacity' && (
            <Alert variant="info">
              No weekly capacity is set for {person.member.name}, so there is nothing to compare
              their work with. An admin or their team lead can set it on their profile.
            </Alert>
          )}
          {person.counted.length +
            person.unestimated.length +
            person.noDueDate.length +
            person.overdue.length +
            person.withOpenChildren.length ===
            0 && (
            <p className="text-[13px] text-muted-foreground">
              No open work to show for this period.
            </p>
          )}
          <IssueList
            title="Counted"
            note="Open, estimated, due in this period. These make up the hours above."
            issues={person.counted}
            onReassign={onReassign}
          />
          <IssueList
            title="Unestimated"
            note="Due in this period but not estimated. Listed here, not counted as zero hours."
            issues={person.unestimated}
            onReassign={onReassign}
          />
          <IssueList
            title="Overdue (not in this period)"
            note="Open and due before this period started. Shown with their estimates, and not counted in the hours above."
            issues={person.overdue}
            onReassign={onReassign}
          />
          <IssueList
            title="Counted through their subtasks"
            note="These have open subtasks, so the work is counted on the subtasks and never twice."
            issues={person.withOpenChildren}
            onReassign={onReassign}
          />
          <IssueList
            title="No due date"
            note="Open work that belongs to no period yet, so it is not in the numbers."
            issues={person.noDueDate}
            onReassign={onReassign}
          />
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function TeamCard({ team, names }: { team: WorkloadTeamDto; names: Map<string, string> }) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{team.team.name}</h3>
        <Status label={team.label} value={team.utilization} />
      </div>
      <Meter label={team.label} value={team.utilization} />
      <p className="text-[13px] tabular-nums">
        <span className="font-semibold">{formatHours(team.remainingHours)} h</span> due of{' '}
        <span className="font-semibold">{formatHours(team.availableHours)} h</span> available
        {team.unestimatedCount > 0 && ` · ${team.unestimatedCount} unestimated`}
      </p>
      {team.withoutCapacity > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {team.withoutCapacity} {team.withoutCapacity === 1 ? 'person has' : 'people have'} no
          capacity set and {team.withoutCapacity === 1 ? 'is' : 'are'} left out of these numbers.
        </p>
      )}
      <p className="text-[13px] text-muted-foreground">
        {team.memberIds
          .map((id) => names.get(id) ?? '')
          .filter(Boolean)
          .join(', ') || 'No members'}
      </p>
    </Card>
  );
}

/**
 * Who has room and who is stretched, for balancing work. People are listed alphabetically: this
 * screen never ranks anyone.
 */
export function WorkloadScreen() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [range, setRange] = useState<WorkloadRange>('week');
  const [anchor, setAnchor] = useState<string>();
  const [view, setView] = useState<'people' | 'teams'>('people');
  const [reassigning, setReassigning] = useState<{ issue: WorkloadIssueDto; fromId: string }>();

  const workload = useQuery({
    queryKey: [...workloadKey(organization.id), 'view', range, anchor],
    queryFn: () => workloadApi.get(organization.id, { range, date: anchor }),
    placeholderData: keepPreviousData,
  });
  const data = workload.data;
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: workloadKey(organization.id) });
  const move = (delta: number) => data && setAnchor(shiftAnchor(range, data.from, delta));

  const names = new Map(data?.people.map((p) => [p.member.id, p.member.name]));
  const showTeams = (data?.teams.length ?? 0) > 0;

  return (
    <PageContainer>
      <PageHeader
        title="Workload"
        description="Open estimated work due in the period, against the hours people actually have after holidays and approved leave."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Range" className="flex gap-1">
          {(['week', 'month'] as const).map((r) => (
            <Button
              key={r}
              size="sm"
              variant={range === r ? 'secondary' : 'ghost'}
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {r === 'week' ? 'Week' : 'Month'}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => move(-1)} disabled={!data}>
            <ChevronLeft className="size-4" aria-hidden />
            <span className="sr-only">Previous {range}</span>
          </Button>
          <span
            className="min-w-44 text-center text-[13px] font-semibold tabular-nums"
            aria-live="polite"
          >
            {data ? `${formatDateOnly(data.from)} to ${formatDateOnly(data.to)}` : 'Loading…'}
          </span>
          <Button size="sm" variant="ghost" onClick={() => move(1)} disabled={!data}>
            <ChevronRight className="size-4" aria-hidden />
            <span className="sr-only">Next {range}</span>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAnchor(undefined)}>
            Today
          </Button>
        </div>
        {showTeams && (
          <div role="group" aria-label="Group by" className="ml-auto flex gap-1">
            {(['people', 'teams'] as const).map((v) => (
              <Button
                key={v}
                size="sm"
                variant={view === v ? 'secondary' : 'ghost'}
                aria-pressed={view === v}
                onClick={() => setView(v)}
              >
                {v === 'people' ? 'People' : 'Teams'}
              </Button>
            ))}
          </div>
        )}
      </div>

      {workload.isError && (
        <Alert variant="error">
          Could not load the workload.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void workload.refetch()}>
            Try again
          </Button>
        </Alert>
      )}

      {workload.isPending && (
        <div className="space-y-3" aria-busy aria-label="Loading workload">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}

      {data && (
        <>
          {data.partialView && (
            <p className="mb-3 text-[13px] text-muted-foreground">
              You see the work in projects you can open, so a person’s numbers can leave out work in
              projects you cannot.
            </p>
          )}
          {data.people.length === 0 ? (
            <Card>
              <EmptyState
                icon={Gauge}
                title="No one to show yet"
                description="People appear here once they are in your teams or projects."
              />
            </Card>
          ) : view === 'teams' && showTeams ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {data.teams.map((t) => (
                <TeamCard key={t.team.id} team={t} names={names} />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {data.people.map((p) => (
                <PersonCard
                  key={p.member.id}
                  person={p}
                  onReassign={(issue) => setReassigning({ issue, fromId: p.member.id })}
                />
              ))}
            </div>
          )}
        </>
      )}

      {data && reassigning && (
        <ReassignDialog
          issue={reassigning.issue}
          fromId={reassigning.fromId}
          assignees={data.assignees}
          onClose={() => setReassigning(undefined)}
          onDone={refresh}
        />
      )}
    </PageContainer>
  );
}
