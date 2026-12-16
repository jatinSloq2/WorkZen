'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  STARTING_CATEGORIES,
  createIssueSchema,
  isEpicType,
  type IssuePriority,
} from '@work/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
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
import { useMe } from '@/features/auth/hooks';
import { issuesApi } from './api';
import { AssigneeField } from './assignee-field';
import { useIssueCache, useIssueMeta } from './hooks';
import { LabelsPicker } from './labels-picker';

type Person = { id: string; name: string } | null;
type Errors = Partial<
  Record<
    | 'title'
    | 'description'
    | 'projectId'
    | 'typeId'
    | 'statusId'
    | 'priority'
    | 'assigneeId'
    | 'dueDate'
    | 'estimateHours'
    | 'labelIds',
    string
  >
>;

/**
 * Creates an issue, or a child of `parent` (a story in an epic, a subtask of a task). With `projectId` the project is fixed;
 * otherwise the person chooses one of the live projects they can see.
 */
export function IssueFormDialog({
  open,
  onOpenChange,
  projectId,
  parent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId?: string;
  parent?: { id: string; key: string; title: string; isEpic?: boolean };
}) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useIssueCache(organization.id);
  const meta = useIssueMeta(organization.id);
  const me = useMe();
  const needsProject = !projectId && !parent;
  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-issue-form'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: open && needsProject,
  });

  const [project, setProject] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [typeId, setTypeId] = useState('');
  const [statusId, setStatusId] = useState('');
  const [priority, setPriority] = useState<IssuePriority>('medium');
  const [assignee, setAssignee] = useState<Person>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState('');
  const [estimate, setEstimate] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  function reset() {
    setProject('');
    setTitle('');
    setDescription('');
    setTypeId('');
    setStatusId('');
    setPriority('medium');
    setAssignee(null);
    setLabelIds([]);
    setDueDate('');
    setEstimate('');
    setErrors({});
    setFormError(undefined);
  }

  const startStatuses = (meta.data?.statuses ?? []).filter((s) =>
    STARTING_CATEGORIES.includes(s.category),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = createIssueSchema.safeParse({
      projectId: parent ? undefined : (projectId ?? (project || undefined)),
      parentId: parent?.id,
      title,
      description,
      typeId: typeId || undefined,
      statusId: statusId || undefined,
      priority,
      assigneeId: assignee?.id ?? null,
      labelIds,
      dueDate: dueDate || null,
      estimateHours: estimate.trim() === '' ? null : Number(estimate),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0]) as keyof Errors] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      const issue = await issuesApi.create(organization.id, parsed.data);
      cache.set(issue);
      toast.success(`${issue.key} created`);
      reset();
      onOpenChange(false);
      if (!parent) router.push(workspacePath(organization.slug, `/issues/${issue.key}`));
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Errors = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k as keyof Errors] = v[0];
        setErrors(next);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {parent ? (parent.isEpic ? 'New issue in epic' : 'New subtask') : 'New issue'}
          </DialogTitle>
          <DialogDescription>
            {parent
              ? `Part of ${parent.key}: ${parent.title}.`
              : 'You will be its reporter. It starts in Backlog unless you choose To Do.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          {needsProject && (
            <div className="space-y-1.5">
              <Label htmlFor="issue-project">Project</Label>
              <SelectField
                id="issue-project"
                value={project}
                onValueChange={setProject}
                placeholder={projects.isPending ? 'Loading…' : 'Choose a project'}
                invalid={Boolean(errors.projectId)}
                options={(projects.data?.items ?? []).map((p) => ({
                  value: p.id,
                  label: `${p.key} · ${p.name}`,
                }))}
              />
              {errors.projectId && <p className="text-[13px] text-danger">{errors.projectId}</p>}
            </div>
          )}
          <TextField
            label="Title"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={errors.title}
          />
          <TextareaField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="issue-type">Type</Label>
              <SelectField
                id="issue-type"
                value={typeId || (meta.data?.types[0]?.id ?? '')}
                onValueChange={setTypeId}
                options={(meta.data?.types ?? [])
                  // An epic is the top of the tree, so it cannot be created under a parent.
                  .filter((t) => !parent || !isEpicType(t))
                  .map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="issue-priority">Priority</Label>
              <SelectField
                id="issue-priority"
                value={priority}
                onValueChange={(v) => setPriority(v as IssuePriority)}
                options={ISSUE_PRIORITIES.map((p) => ({
                  value: p,
                  label: ISSUE_PRIORITY_LABELS[p],
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="issue-status">Starts in</Label>
              <SelectField
                id="issue-status"
                value={statusId || (startStatuses[0]?.id ?? '')}
                onValueChange={setStatusId}
                options={startStatuses.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
          </div>
          <AssigneeField
            value={assignee}
            onChange={setAssignee}
            myName={me.data?.name ?? 'Me'}
            error={errors.assigneeId}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="issue-due">Due date (optional)</Label>
              <DatePicker id="issue-due" clearable value={dueDate} onChange={setDueDate} />
              {errors.dueDate && <p className="text-[13px] text-danger">{errors.dueDate}</p>}
            </div>
            <TextField
              label="Estimate in hours (optional)"
              inputMode="decimal"
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
              error={errors.estimateHours}
              placeholder="e.g. 3.5"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Labels</Label>
            <LabelsPicker value={labelIds} onChange={setLabelIds} />
            {errors.labelIds && <p className="text-[13px] text-danger">{errors.labelIds}</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {parent ? (parent.isEpic ? 'Add issue' : 'Add subtask') : 'Create issue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
