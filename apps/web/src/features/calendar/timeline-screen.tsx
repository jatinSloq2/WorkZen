'use client';

import { useQuery } from '@tanstack/react-query';
import { todayIn } from '@work/shared';
import { ArrowLeft, CalendarRange } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { cn } from '@/lib/utils';
import { calendarViewApi } from './api';
import { dayTitle } from './month';
import { place, range } from './timeline';

const WEEK_PX = 72;

/** One project's work laid out over weeks. Dates are changed on the issue or the calendar. */
export function TimelineScreen() {
  const { organization } = useOrg();
  const [chosen, setChosen] = useState('');
  const today = todayIn(organization.timezone);
  const projects = useQuery({
    queryKey: ['calendar', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100 }),
  });
  const projectId = chosen || projects.data?.items[0]?.id || '';
  const query = useQuery({
    queryKey: ['calendar', organization.id, 'timeline', projectId],
    queryFn: () => calendarViewApi.timeline(organization.id, projectId),
    enabled: Boolean(projectId),
  });

  const data = query.data;
  const weeks = data
    ? range(
        [...data.issues.flatMap((i) => [i.start, i.end]), ...data.milestones.map((m) => m.date)],
        today,
      )
    : [];
  const now = weeks.length ? place(weeks, today, today) : null;

  return (
    <PageContainer>
      <Button variant="ghost" size="sm" asChild>
        <Link href={workspacePath(organization.slug, '/calendar')}>
          <ArrowLeft className="size-4" aria-hidden /> Calendar
        </Link>
      </Button>
      <PageHeader title="Timeline" description="A project’s work, week by week." />
      <div className="max-w-sm">
        <SelectField
          aria-label="Project"
          value={projectId}
          onValueChange={setChosen}
          options={(projects.data?.items ?? []).map((p) => ({
            value: p.id,
            label: `${p.key} ${p.name}`,
          }))}
        />
      </div>

      {projects.data?.items.length === 0 && <EmptyState icon={CalendarRange} title="No projects yet" />}
      {query.isError && <Alert variant="error">{query.error.message}</Alert>}
      {query.isLoading && <LoadingState />}
      {data && data.issues.length === 0 && data.milestones.length === 0 && (
        <EmptyState
          icon={CalendarRange}
          title="Nothing has dates yet"
          description="Give issues a start or due date and they appear here."
        />
      )}
      {data && (data.undated > 0 || data.truncated) && (
        <p className="text-xs text-muted-foreground">
          {data.undated > 0 && `${data.undated} issues have no dates and are not shown. `}
          {data.truncated && 'Only the first 300 dated issues are shown.'}
        </p>
      )}

      {data && (data.issues.length > 0 || data.milestones.length > 0) && (
        <Card className="overflow-x-auto">
          <div style={{ minWidth: 224 + weeks.length * WEEK_PX }}>
            <div className="flex border-b border-divider">
              <div className="sticky left-0 z-10 w-56 shrink-0 bg-surface px-3 py-2 text-xs font-semibold">
                Issue
              </div>
              <div className="flex flex-1">
                {weeks.map((w) => (
                  <div key={w} className="flex-1 border-l border-divider px-1 py-2 text-xs text-subtle">
                    {dayTitle(w).split(', ')[1]}
                  </div>
                ))}
              </div>
            </div>
            <ul>
              {[
                ...data.milestones.map((m) => ({
                  id: m.id,
                  name: `◆ ${m.name}`,
                  sub: 'Milestone',
                  start: m.date,
                  end: m.date,
                  done: m.done,
                  href: null as string | null,
                  milestone: true,
                })),
                ...data.issues.map((i) => ({
                  id: i.id,
                  name: `${i.key} ${i.title}`,
                  sub: i.assignee ?? 'Unassigned',
                  start: i.start,
                  end: i.end,
                  done: i.done,
                  href: workspacePath(organization.slug, `/issues/${i.key}`),
                  milestone: false,
                })),
              ].map((row) => {
                const bar = place(weeks, row.start, row.end);
                const when = `${dayTitle(row.start)} to ${dayTitle(row.end)}`;
                return (
                  <li key={row.id} className="flex border-b border-divider">
                    <div className="sticky left-0 z-10 w-56 shrink-0 bg-surface px-3 py-1.5">
                      {row.href ? (
                        <Link href={row.href} className="block truncate text-[13px] hover:underline">
                          {row.name}
                        </Link>
                      ) : (
                        <span className="block truncate text-[13px] font-semibold">{row.name}</span>
                      )}
                      <span className="block truncate text-xs text-subtle">{row.sub}</span>
                    </div>
                    <div className="relative min-h-11 flex-1">
                      {now && (
                        <span
                          aria-hidden
                          className="absolute inset-y-0 w-px bg-primary"
                          style={{ left: `${now.left}%` }}
                        />
                      )}
                      {bar && (
                        <span
                          title={when}
                          className={cn(
                            'absolute top-1/2 h-4 min-w-2 -translate-y-1/2 rounded-full border',
                            row.milestone
                              ? 'border-border-strong bg-elevated'
                              : 'border-primary/50 bg-primary/40',
                            row.done && 'opacity-40',
                          )}
                          style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                        />
                      )}
                      <span className="sr-only">
                        {when}
                        {row.done ? ', done' : ''}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>
      )}
    </PageContainer>
  );
}
