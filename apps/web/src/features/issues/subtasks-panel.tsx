'use client';

import type { IssueDetailDto } from '@work/shared';
import { isEpicType } from '@work/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { BentoCard } from '@/components/layout/bento';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { IssuePriority, IssueStatusBadge, TypeIcon } from './badges';
import { IssueFormDialog } from './issue-form-dialog';

/**
 * The children of an issue: the stories and tasks of an epic, the subtasks of a task. The tree is
 * at most three levels deep, so the add button disappears on the third level (the server refuses
 * it as well). Progress is the share of children in a Done status.
 */
export function SubtasksPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const [adding, setAdding] = useState(false);
  const isEpic = isEpicType(issue.type);
  const canAdd = issue.canAddChildren;
  if (!canAdd && issue.subtasks.length === 0) return null;

  return (
    <BentoCard
      span={12}
      title={isEpic ? 'Issues in this epic' : 'Subtasks'}
      description={
        issue.progress
          ? `${issue.progress.done} of ${issue.progress.total} done · ${issue.progress.percent}%`
          : undefined
      }
      action={
        canAdd && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden /> {isEpic ? 'Add issue' : 'Add subtask'}
          </Button>
        )
      }
    >
      {issue.progress && (
        <div className="mb-3">
          <Progress
            value={issue.progress.done}
            max={issue.progress.total}
            label={isEpic ? 'Epic progress' : 'Subtasks done'}
          />
        </div>
      )}
      {issue.subtasks.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {isEpic
            ? 'Add the stories and tasks that make up this epic. Its progress follows how many are Done.'
            : 'Break this work into smaller steps. Each subtask gets its own number, owner and status.'}
        </p>
      ) : (
        <ul className="divide-y divide-divider">
          {issue.subtasks.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2 text-[13px]">
              <TypeIcon type={s.type} className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-mono text-xs font-semibold text-muted-foreground">{s.key}</span>
              <Link
                href={workspacePath(organization.slug, `/issues/${s.key}`)}
                className="min-w-0 flex-1 truncate font-semibold hover:underline"
              >
                {s.title}
              </Link>
              {s.progress && (
                <span className="text-xs tabular-nums text-muted-foreground max-sm:hidden">
                  {s.progress.done}/{s.progress.total}
                </span>
              )}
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
          projectId={issue.project.id}
          parent={{ id: issue.id, key: issue.key, title: issue.title, isEpic }}
        />
      )}
    </BentoCard>
  );
}
