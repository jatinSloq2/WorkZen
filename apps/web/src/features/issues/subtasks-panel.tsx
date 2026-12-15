'use client';

import type { IssueDetailDto } from '@work/shared';
import { MAX_SUBTASKS } from '@work/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { BentoCard } from '@/components/layout/bento';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { IssuePriority, IssueStatusBadge } from './badges';
import { IssueFormDialog } from './issue-form-dialog';

/** The steps of an issue. A subtask cannot have subtasks, so the add button is hidden on one. */
export function SubtasksPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const [adding, setAdding] = useState(false);
  const canAdd =
    issue.access.canEdit && issue.parentId === null && issue.subtasks.length < MAX_SUBTASKS;
  const isSubtask = issue.parentId !== null;
  if (isSubtask && issue.subtasks.length === 0) return null;

  return (
    <BentoCard
      span={12}
      title="Subtasks"
      description={
        issue.subtaskCount > 0 ? `${issue.subtasksDone} of ${issue.subtaskCount} done` : undefined
      }
      action={
        canAdd && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden /> Add subtask
          </Button>
        )
      }
    >
      {issue.subtaskCount > 0 && (
        <div className="mb-3">
          <Progress value={issue.subtasksDone} max={issue.subtaskCount} label="Subtasks done" />
        </div>
      )}
      {issue.subtasks.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Break this work into smaller steps. Each subtask gets its own number, owner and status.
        </p>
      ) : (
        <ul className="divide-y divide-divider">
          {issue.subtasks.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2 text-[13px]">
              <span className="font-mono text-xs font-semibold text-muted-foreground">{s.key}</span>
              <Link
                href={workspacePath(organization.slug, `/issues/${s.key}`)}
                className="min-w-0 flex-1 truncate font-semibold hover:underline"
              >
                {s.title}
              </Link>
              <span className="max-sm:hidden">
                <IssuePriority priority={s.priority} showLabel={false} />
              </span>
              <span className="max-md:hidden text-muted-foreground">
                {s.assignee?.name ?? 'Unassigned'}
              </span>
              <IssueStatusBadge status={s.status} />
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <IssueFormDialog
          open={adding}
          onOpenChange={setAdding}
          parent={{ id: issue.id, key: issue.key, title: issue.title }}
        />
      )}
    </BentoCard>
  );
}
