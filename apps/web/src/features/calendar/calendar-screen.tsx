'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { todayIn } from '@work/shared';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { issuesApi } from '@/features/issues/api';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { cn } from '@/lib/utils';
import { calendarViewApi, type Scope } from './api';
import { addMonths, byDay, dayTitle, monthDays, monthTitle, type Entry } from './month';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHOWN = 3;

/** What travels with a dragged issue. */
const DRAG = 'text/x-workhuddle-issue';

function Item({
  entry,
  href,
  movable,
}: {
  entry: Entry;
  href: (key: string) => string;
  movable?: boolean;
}) {
  const base = 'block truncate rounded-input border px-1.5 py-0.5 text-xs';
  if (entry.kind === 'issue') {
    return (
      <Link
        href={href(entry.issueKey)}
        title={entry.label}
        draggable={movable && !entry.done}
        onDragStart={(e) => e.dataTransfer.setData(DRAG, entry.issueKey)}
        className={cn(
          base,
          'border-border bg-surface hover:border-border-strong',
          entry.done && 'text-subtle line-through',
        )}
      >
        {entry.label}
      </Link>
    );
  }
  return (
    <span
      title={entry.label}
      className={cn(
        base,
        entry.kind === 'holiday' ? 'border-primary/40 bg-primary/15' : 'border-border bg-elevated',
      )}
    >
      {entry.label}
    </span>
  );
}

/** Due dates, holidays and time off for one month. A grid on wide screens, a list on a phone. */
export function CalendarScreen() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const movable = can('issues.create');
  const [over, setOver] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ key, date }: { key: string; date: string }) =>
      issuesApi.update(organization.id, key, { dueDate: date }),
    onSuccess: (_issue, { key, date }) => toast.success(`${key} is now due ${dayTitle(date)}`),
    // The server says why, for example a due date before the start date.
    onError: (err) => toast.error(err.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['calendar', organization.id] }),
  });
  const today = todayIn(organization.timezone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [scope, setScope] = useState<Scope>('mine');
  const [projectId, setProjectId] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const days = monthDays(month);
  const params = {
    from: days[0]!,
    to: days.at(-1)!,
    scope,
    ...(projectId ? { projectId } : {}),
  };

  const query = useQuery({
    queryKey: ['calendar', organization.id, params],
    queryFn: () => calendarViewApi.month(organization.id, params),
    placeholderData: keepPreviousData,
  });
  const projects = useQuery({
    queryKey: ['calendar', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100 }),
  });

  const entries = query.data ? byDay(days, query.data) : null;
  const href = (key: string) => workspacePath(organization.slug, `/issues/${key}`);
  const busy = days.filter((d) => d.startsWith(month) && entries?.get(d)?.length);

  return (
    <PageContainer>
      <PageHeader
        title="Calendar"
        description={
          movable
            ? 'Due dates, holidays and time off. Drag an issue to another day to move it.'
            : 'Due dates, holidays and time off.'
        }
        actions={
          <Button variant="secondary" asChild>
            <Link href={workspacePath(organization.slug, '/calendar/timeline')}>Timeline</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <h2 className="min-w-40 text-center font-semibold" aria-live="polite">
          {monthTitle(month)}
        </h2>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Next month"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setMonth(today.slice(0, 7))}>
          Today
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {(['mine', 'all'] as const).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={scope === s ? 'secondary' : 'ghost'}
              aria-pressed={scope === s}
              onClick={() => setScope(s)}
            >
              {s === 'mine' ? 'My work' : 'Everyone'}
            </Button>
          ))}
          <SelectField
            aria-label="Project"
            value={projectId}
            onValueChange={setProjectId}
            options={[
              { value: '', label: 'All projects' },
              ...(projects.data?.items ?? []).map((p) => ({
                value: p.id,
                label: `${p.key} ${p.name}`,
              })),
            ]}
          />
        </div>
      </div>

      {query.isError && <Alert variant="error">{query.error.message}</Alert>}
      {query.data?.truncated && (
        <Alert variant="info">Too many to show all. Choose a project to narrow it down.</Alert>
      )}
      {query.isPending && <LoadingState />}

      {entries && (
        <>
          <Card className="hidden overflow-hidden md:block">
            <div className="grid grid-cols-7 border-b border-divider">
              {WEEKDAYS.map((d) => (
                <div key={d} className="px-2 py-1.5 text-xs font-semibold text-subtle">
                  {d}
                </div>
              ))}
            </div>
            <ol className="grid grid-cols-7">
              {days.map((d) => {
                const list = entries.get(d)!;
                const visible = expanded === d ? list : list.slice(0, SHOWN);
                return (
                  <li
                    key={d}
                    aria-label={dayTitle(d)}
                    onDragOver={(e) => {
                      if (!movable || !e.dataTransfer.types.includes(DRAG)) return;
                      e.preventDefault();
                      setOver(d);
                    }}
                    onDragLeave={() => setOver((now) => (now === d ? null : now))}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOver(null);
                      const key = e.dataTransfer.getData(DRAG);
                      const already = list.some((x) => x.kind === 'issue' && x.issueKey === key);
                      if (key && !already) move.mutate({ key, date: d });
                    }}
                    className={cn(
                      'min-h-28 min-w-0 space-y-1 border-b border-r border-divider p-1.5',
                      !d.startsWith(month) && 'bg-elevated/50 text-subtle',
                      over === d && 'bg-primary/15',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex size-6 items-center justify-center rounded-full text-xs',
                        d === today && 'bg-primary font-semibold text-primary-foreground',
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                    {visible.map((e) => (
                      <Item key={`${e.kind}-${e.id}`} entry={e} href={href} movable={movable} />
                    ))}
                    {list.length > SHOWN && (
                      <button
                        type="button"
                        className="text-xs text-link hover:underline"
                        onClick={() => setExpanded(expanded === d ? null : d)}
                      >
                        {expanded === d ? 'Show less' : `${list.length - SHOWN} more`}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </Card>

          <div className="space-y-3 md:hidden">
            {busy.length === 0 && <EmptyState icon={CalendarDays} title="Nothing this month" />}
            {busy.map((d) => (
              <section key={d} aria-label={dayTitle(d)} className="space-y-1">
                <h3 className={cn('text-xs font-semibold', d === today && 'text-link')}>
                  {dayTitle(d)}
                </h3>
                {entries.get(d)!.map((e) => (
                  <Item key={`${e.kind}-${e.id}`} entry={e} href={href} />
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </PageContainer>
  );
}
