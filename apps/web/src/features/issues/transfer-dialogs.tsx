'use client';

import { useQuery } from '@tanstack/react-query';
import type { IssueDetailDto } from '@work/shared';
import { MAX_CLONE_SUBTREE } from '@work/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { ApiError } from '@/lib/api-client';
import { issuesApi } from './api';
import { useIssueCache } from './hooks';

type Props = { issue: IssueDetailDto; open: boolean; onOpenChange: (open: boolean) => void };

function useSubmit(onDone: () => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  return {
    pending,
    error,
    clear: () => setError(undefined),
    async run(fn: () => Promise<void>) {
      setPending(true);
      setError(undefined);
      try {
        await fn();
        onDone();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      } finally {
        setPending(false);
      }
    },
  };
}

export function CloneDialog({ issue, open, onOpenChange }: Props) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useIssueCache(organization.id);
  const [title, setTitle] = useState(issue.title);
  const [children, setChildren] = useState(false);
  const form = useSubmit(() => onOpenChange(false));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clone {issue.key}</DialogTitle>
          <DialogDescription>
            Makes a new issue in {issue.project.name} with the same details, labels and fields. The
            assignee, links and comments are not copied.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void form.run(async () => {
              const copy = await issuesApi.clone(organization.id, issue.id, {
                title: title.trim() || undefined,
                includeChildren: children,
              });
              cache.set(copy);
              toast.success(`${copy.key} created`);
              router.push(workspacePath(organization.slug, `/issues/${copy.key}`));
            });
          }}
        >
          {form.error && <Alert variant="error">{form.error}</Alert>}
          <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          {issue.subtaskCount > 0 && (
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4 rounded border-border"
                checked={children}
                onChange={(e) => setChildren(e.target.checked)}
              />
              Also clone the issues below it (up to {MAX_CLONE_SUBTREE})
            </label>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={form.pending}>
              Cancel
            </Button>
            <Button type="submit" loading={form.pending}>
              Clone
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MoveDialog({ issue, open, onOpenChange }: Props) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useIssueCache(organization.id);
  const [projectId, setProjectId] = useState('');
  const form = useSubmit(() => onOpenChange(false));
  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-move'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {issue.key}</DialogTitle>
          <DialogDescription>
            The issue keeps its history and gets a new key in the other project. Its old key keeps
            working as a link. {issue.subtaskCount > 0 && 'Everything below it moves too.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!projectId) return;
            void form.run(async () => {
              const moved = await issuesApi.move(organization.id, issue.id, { projectId });
              cache.set(moved);
              toast.success(`Moved to ${moved.key}`);
              router.replace(workspacePath(organization.slug, `/issues/${moved.key}`));
            });
          }}
        >
          {form.error && <Alert variant="error">{form.error}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="move-project">Project</Label>
            <SelectField
              id="move-project"
              value={projectId}
              onValueChange={setProjectId}
              placeholder={projects.isPending ? 'Loading…' : 'Choose a project'}
              options={(projects.data?.items ?? [])
                .filter((p) => p.id !== issue.project.id && !p.archivedAt)
                .map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={form.pending}>
              Cancel
            </Button>
            <Button type="submit" loading={form.pending} disabled={!projectId}>
              Move
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MergeDialog({ issue, open, onOpenChange }: Props) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useIssueCache(organization.id);
  const [into, setInto] = useState('');
  const form = useSubmit(() => onOpenChange(false));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Merge {issue.key} into another issue</DialogTitle>
          <DialogDescription>
            The other issue is kept and gets this issue’s links. {issue.key} becomes read-only with
            a link to it. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!into.trim()) return;
            void form.run(async () => {
              const kept = await issuesApi.merge(organization.id, issue.id, { into: into.trim() });
              cache.set(kept);
              toast.success(`${issue.key} merged into ${kept.key}`);
              router.push(workspacePath(organization.slug, `/issues/${kept.key}`));
            });
          }}
        >
          {form.error && <Alert variant="error">{form.error}</Alert>}
          <TextField
            label="Issue to keep"
            placeholder={`${issue.project.key}-1`}
            value={into}
            onChange={(e) => setInto(e.target.value)}
            hint="Type its key. It must be in the same project."
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={form.pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              loading={form.pending}
              disabled={!into.trim()}
            >
              Merge
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
