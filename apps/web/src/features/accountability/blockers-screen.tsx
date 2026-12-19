'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatAge, type BlockerGroup, type BlockerState } from '@work/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { accountabilityKey, blockersApi } from './api';

const ANY = 'any';
const AGES = [
  { value: ANY, label: 'Any age' },
  { value: '1', label: 'At least 1 day' },
  { value: '3', label: 'At least 3 days' },
  { value: '7', label: 'At least 7 days' },
  { value: '14', label: 'At least 14 days' },
];
const STATES: { value: BlockerState; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'Open and resolved' },
];

/**
 * Where work is stuck. Groups are alphabetical and show plain counts: this screen finds blocked
 * work, it does not rank projects or people.
 */
export function BlockersScreen() {
  const { organization } = useOrg();
  const orgId = organization.id;
  const [groupBy, setGroupBy] = useState<BlockerGroup>('project');
  const [state, setState] = useState<BlockerState>('open');
  const [projectId, setProjectId] = useState(ANY);
  const [assigneeId, setAssigneeId] = useState(ANY);
  const [minAge, setMinAge] = useState(ANY);
  const [page, setPage] = useState(1);

  const filter = {
    state,
    ...(projectId !== ANY ? { projectId } : {}),
    ...(assigneeId !== ANY ? { assigneeId } : {}),
    ...(minAge !== ANY ? { minAgeDays: Number(minAge) } : {}),
  };
  const reset = () => setPage(1);

  const summary = useQuery({
    queryKey: [...accountabilityKey(orgId), 'blocker-summary', groupBy, filter],
    queryFn: () => blockersApi.summary(orgId, { ...filter, groupBy }),
    placeholderData: keepPreviousData,
  });
  // Unfiltered group lists feed the two pickers, so choosing one does not shrink the choices.
  const projects = useQuery({
    queryKey: [...accountabilityKey(orgId), 'blocker-summary', 'project', 'all'],
    queryFn: () => blockersApi.summary(orgId, { state: 'all', groupBy: 'project' }),
  });
  const people = useQuery({
    queryKey: [...accountabilityKey(orgId), 'blocker-summary', 'person', 'all'],
    queryFn: () => blockersApi.summary(orgId, { state: 'all', groupBy: 'person' }),
  });
  const list = useQuery({
    queryKey: [...accountabilityKey(orgId), 'blocker-list', filter, page],
    queryFn: () => blockersApi.list(orgId, { ...filter, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });

  const drill = (key: string) => {
    if (groupBy === 'project') setProjectId(key);
    else setAssigneeId(key);
    reset();
  };
  const selected = groupBy === 'project' ? projectId : assigneeId;

  return (
    <PageContainer>
      <PageHeader
        title="Blockers"
        description="Work that is stuck, with how long it has been stuck. Blocked issues cannot move forward until the blocker is resolved."
      />

      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1.5">
            <Label htmlFor="bl-group">Group by</Label>
            <SelectField
              id="bl-group"
              value={groupBy}
              onValueChange={(v) => setGroupBy(v as BlockerGroup)}
              options={[
                { value: 'project', label: 'Project' },
                { value: 'person', label: 'Person with the blocked issue' },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-state">Show</Label>
            <SelectField
              id="bl-state"
              value={state}
              onValueChange={(v) => {
                setState(v as BlockerState);
                reset();
              }}
              options={STATES}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-project">Project</Label>
            <SelectField
              id="bl-project"
              value={projectId}
              onValueChange={(v) => {
                setProjectId(v);
                reset();
              }}
              options={[
                { value: ANY, label: 'All projects' },
                ...(projects.data?.groups ?? []).map((g) => ({ value: g.key, label: g.label })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-person">Person</Label>
            <SelectField
              id="bl-person"
              value={assigneeId}
              onValueChange={(v) => {
                setAssigneeId(v);
                reset();
              }}
              options={[
                { value: ANY, label: 'Everyone' },
                ...(people.data?.groups ?? []).map((g) => ({ value: g.key, label: g.label })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-age">Age</Label>
            <SelectField
              id="bl-age"
              value={minAge}
              onValueChange={(v) => {
                setMinAge(v);
                reset();
              }}
              options={AGES}
            />
          </div>
        </div>
      </Card>

      <section aria-labelledby="bl-groups">
        <h2 id="bl-groups" className="mb-2 text-xl font-semibold tracking-tight">
          By {groupBy === 'project' ? 'project' : 'person'}
          {summary.data && (
            <span className="ml-2 text-[13px] font-normal text-muted-foreground">
              {summary.data.openTotal} open
            </span>
          )}
        </h2>
        {summary.isPending ? (
          <LoadingState label="Loading blockers" />
        ) : summary.isError ? (
          <EmptyState
            title="We couldn’t load the blockers"
            action={<Button onClick={() => summary.refetch()}>Try again</Button>}
          />
        ) : summary.data.groups.length === 0 ? (
          <Card>
            <EmptyState title="No blockers here" description="Nothing matches these filters." />
          </Card>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {summary.data.groups.map((g) => (
              <li key={g.key}>
                <button
                  type="button"
                  onClick={() => drill(g.key)}
                  aria-pressed={selected === g.key}
                  className="w-full rounded-card border border-border bg-surface p-3 text-left text-[13px] hover:bg-hover focus-visible:outline focus-visible:outline-2 aria-pressed:border-border-strong aria-pressed:bg-hover"
                >
                  <span className="block font-semibold">{g.label}</span>
                  <span className="text-muted-foreground">
                    {g.openCount} open
                    {g.oldestAgeHours !== null && <> · oldest {formatAge(g.oldestAgeHours)}</>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="bl-list">
        <h2 id="bl-list" className="mb-2 text-xl font-semibold tracking-tight">
          Blockers
          {list.data && (
            <span className="ml-2 text-[13px] font-normal text-muted-foreground">{list.data.total}</span>
          )}
        </h2>
        {list.isPending ? (
          <LoadingState label="Loading blockers" />
        ) : list.isError ? (
          <EmptyState
            title="We couldn’t load the list"
            action={<Button onClick={() => list.refetch()}>Try again</Button>}
          />
        ) : list.data.items.length === 0 ? (
          <Card>
            <EmptyState title="Nothing to show" description="No blockers match these filters." />
          </Card>
        ) : (
          <>
            <ul className="divide-y divide-divider rounded-card border border-border bg-surface">
              {list.data.items.map((b) => {
                const open = b.resolvedAt === null;
                return (
                  <li key={b.id} className="space-y-1 px-3 py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={workspacePath(organization.slug, `/issues/${b.issue.key}`)}
                        className="font-mono font-semibold underline-offset-2 hover:underline"
                      >
                        {b.issue.key}
                      </Link>
                      <span className="min-w-0 flex-1 truncate">{b.issue.title}</span>
                      <Badge tone={open ? 'danger' : 'success'}>{open ? 'Open' : 'Resolved'}</Badge>
                    </div>
                    <p className="whitespace-pre-line">{b.reason}</p>
                    <p className="text-muted-foreground">
                      {b.issue.project.name} · {b.issue.assignee?.name ?? 'Unassigned'} · raised by{' '}
                      {b.raisedBy?.name ?? 'a former member'} on{' '}
                      {formatDateTime(b.raisedAt, organization.timezone)} · {open ? 'open for ' : 'was open for '}
                      {formatAge(b.ageHours)}
                      {b.resolutionNote && <> · resolved: {b.resolutionNote}</>}
                    </p>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex items-center justify-between text-[13px]">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="text-muted-foreground tabular-nums">
                Page {list.data.page} of {Math.max(1, Math.ceil(list.data.total / list.data.pageSize))}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page * list.data.pageSize >= list.data.total}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </>
        )}
      </section>
    </PageContainer>
  );
}
