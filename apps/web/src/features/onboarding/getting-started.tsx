'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, Circle, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { issuesApi } from '@/features/issues/api';
import { issuesKey } from '@/features/issues/hooks';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { useWorkspaceActions } from '@/features/workspace/actions';
import { cn } from '@/lib/utils';

/**
 * The first three things a new workspace needs. It ticks itself from what exists, and goes away
 * when all are done or the person closes it.
 */
export function GettingStarted({ memberCount, invited }: { memberCount: number; invited: number }) {
  const { organization, can } = useOrg();
  const { openCreate } = useWorkspaceActions();
  const storageKey = `getting-started:${organization.id}`;
  // Hidden until the browser says it was not closed, so it never flashes up.
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try {
      setClosed(window.localStorage.getItem(storageKey) === 'closed');
    } catch {
      setClosed(false);
    }
  }, [storageKey]);

  const invites = can('members.manage');
  const creates = can('projects.create');
  const wanted = !closed && (invites || creates);
  const projects = useQuery({
    queryKey: ['getting-started', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 1 }),
    enabled: wanted && creates,
  });
  const issues = useQuery({
    queryKey: [...issuesKey(organization.id), 'getting-started'],
    queryFn: () => issuesApi.list(organization.id, { pageSize: 1 }),
    enabled: wanted && creates,
  });
  if (!wanted || (creates && (!projects.data || !issues.data))) return null;

  const hasProject = (projects.data?.total ?? 0) > 0;
  const steps = [
    ...(invites
      ? [
          {
            label: 'Invite your people',
            done: memberCount > 1 || invited > 0,
            action: (
              <Button size="sm" variant="secondary" asChild>
                <Link href={`${workspacePath(organization.slug, '/members')}?invite=1`}>Invite</Link>
              </Button>
            ),
          },
        ]
      : []),
    ...(creates
      ? [
          {
            label: 'Create a project',
            done: hasProject,
            action: (
              <Button size="sm" variant="secondary" asChild>
                <Link href={workspacePath(organization.slug, '/projects')}>Open projects</Link>
              </Button>
            ),
          },
          {
            label: 'Add your first issue',
            done: (issues.data?.total ?? 0) > 0,
            action: (
              <Button
                size="sm"
                variant="secondary"
                disabled={!hasProject}
                onClick={() => openCreate()}
              >
                New issue
              </Button>
            ),
          },
        ]
      : []),
  ];
  if (steps.every((s) => s.done)) return null;

  function close() {
    setClosed(true);
    try {
      window.localStorage.setItem(storageKey, 'closed');
    } catch {
      // It comes back next time, which does no harm.
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Get started</CardTitle>
            <CardDescription>
              {steps.filter((s) => s.done).length} of {steps.length} done
            </CardDescription>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close this list" onClick={close}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <ol className="divide-y divide-border-strong">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center gap-3 py-2.5">
              {s.done ? (
                <Check className="size-4 shrink-0 text-link" aria-hidden />
              ) : (
                <Circle className="size-4 shrink-0 text-subtle" aria-hidden />
              )}
              <span className={cn('flex-1 text-[13px]', s.done && 'text-subtle line-through')}>
                {s.label}
                <span className="sr-only">{s.done ? ', done' : ', not done'}</span>
              </span>
              {!s.done && s.action}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
