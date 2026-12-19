'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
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
import {
  FieldInput,
  isEmptyDraft,
  valueOf,
  type FieldDraft,
} from '@/features/custom-fields/field-input';
import { useCustomFields } from '@/features/custom-fields/hooks';
import { useMe } from '@/features/auth/hooks';
import { issuesApi } from './api';
import { AssignCapacityHint } from '@/features/workload/assign-capacity-hint';
import { AssigneeField } from './assignee-field';
import { useIssueCache, useIssueMeta } from './hooks';
import { LabelsPicker } from './labels-picker';
import { templatesApi } from '@/features/templates/api';
import { useTemplates } from '@/features/templates/hooks';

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
  const queryClient = useQueryClient();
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
  // Phase 12A-1: create from a template instead of filling in the fields by hand.
  const [templateId, setTemplateId] = useState('');
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, FieldDraft>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  const chosenProject = projectId ?? (project || undefined);
  const { fields: customFields } = useCustomFields(
    organization.id,
    chosenProject,
    open && Boolean(chosenProject),
  );
  const templates = useTemplates(
    organization.id,
    chosenProject,
    open && !parent && Boolean(chosenProject),
  );
  const template = (templates.data ?? []).find((t) => t.id === templateId);

  function reset() {
    setFieldDrafts({});
    setFieldErrors({});
    setTemplateId('');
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
    setFieldErrors({});
    setFormError(undefined);
    const missing: Record<string, string> = {};
    const customValues: Record<string, unknown> = {};
    for (const f of customFields) {
      const d = fieldDrafts[f.id] ?? null;
      if (f.required && isEmptyDraft(d)) missing[f.id] = `${f.name} is required`;
      const v = valueOf(f, d);
      if (v !== null && !(f.type === 'checkbox' && v === false)) customValues[f.id] = v;
    }
    if (template) {
      // The template may already hold a required field's value, so the server reports what is missing.
      if (!chosenProject) {
        setErrors({ projectId: 'Choose a project' });
        return;
      }
      setPending(true);
      try {
        const made = await templatesApi.use(organization.id, template.id, {
          projectId: chosenProject,
          title: title.trim() === '' ? undefined : title.trim(),
          assigneeId: assignee?.id ?? null,
          dueDate: dueDate || undefined,
          customFields: customValues,
        });
        await queryClient.invalidateQueries({ queryKey: ['issues', organization.id] });
        toast.success(
          made.keys.length === 1 ? `${made.rootKey} created` : `${made.keys.length} issues created, from ${made.rootKey}`,
        );
        reset();
        onOpenChange(false);
        router.push(workspacePath(organization.slug, `/issues/${made.rootKey}`));
      } catch (err) {
        if (err instanceof ApiError && err.fieldErrors) {
          const next: Errors = {};
          const cf: Record<string, string> = {};
          for (const [k, v] of Object.entries(err.fieldErrors)) {
            if (k.startsWith('customFields.')) cf[k.slice('customFields.'.length)] = v[0] ?? '';
            else next[k as keyof Errors] = v[0];
          }
          setErrors(next);
          setFieldErrors(cf);
          setFormError(err.message);
        } else {
          setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
        }
      } finally {
        setPending(false);
      }
      return;
    }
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
      customFields: customValues,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0]) as keyof Errors] ??= i.message;
      setErrors(next);
      setFieldErrors(missing);
      return;
    }
    if (Object.keys(missing).length > 0) {
      setFieldErrors(missing);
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
        const cf: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) {
          if (k.startsWith('customFields.')) cf[k.slice('customFields.'.length)] = v[0] ?? '';
          else next[k as keyof Errors] = v[0];
        }
        setErrors(next);
        setFieldErrors(cf);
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
          {!parent && (templates.data ?? []).length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="issue-template">From template (optional)</Label>
              <SelectField
                id="issue-template"
                value={templateId || 'none'}
                onValueChange={(v) => setTemplateId(v === 'none' ? '' : v)}
                options={[
                  { value: 'none', label: 'No template' },
                  ...(templates.data ?? []).map((t) => ({
                    value: t.id,
                    label: t.issueCount > 1 ? `${t.name} (${t.issueCount} issues)` : t.name,
                  })),
                ]}
              />
              {template && (
                <p className="text-[13px] text-muted-foreground">
                  Creates {template.issueCount === 1 ? 'one issue' : `${template.issueCount} issues`}. Type,
                  priority, labels and estimate come from the template; leave the title empty to use its title.
                </p>
              )}
            </div>
          )}
          <TextField
            label={template ? 'Title (optional)' : 'Title'}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={errors.title}
            placeholder={template?.title}
          />
          {!template && (
            <TextareaField
              label="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              error={errors.description}
            />
          )}
          <div className={template ? 'hidden' : 'grid gap-4 sm:grid-cols-3'}>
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
            {!template && (
              <TextField
                label="Estimate in hours (optional)"
                inputMode="decimal"
                value={estimate}
                onChange={(e) => setEstimate(e.target.value)}
                error={errors.estimateHours}
                placeholder="e.g. 3.5"
              />
            )}
          </div>
          <AssignCapacityHint
            assigneeId={assignee?.id}
            estimateHours={
              estimate.trim() === '' || Number.isNaN(Number(estimate)) ? null : Number(estimate)
            }
            dueDate={dueDate}
          />
          {!template && (
            <div className="space-y-1.5">
              <Label>Labels</Label>
              <LabelsPicker value={labelIds} onChange={setLabelIds} />
              {errors.labelIds && <p className="text-[13px] text-danger">{errors.labelIds}</p>}
            </div>
          )}
          {customFields.length > 0 && (
            <div className="space-y-4 border-t border-border pt-4">
              {customFields.map((f) => (
                <FieldInput
                  key={f.id}
                  field={f}
                  value={
                    fieldDrafts[f.id] ??
                    (f.type === 'checkbox' ? false : f.type === 'multi_select' ? [] : null)
                  }
                  error={fieldErrors[f.id]}
                  onChange={(v) => setFieldDrafts((d) => ({ ...d, [f.id]: v }))}
                />
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {parent ? (parent.isEpic ? 'Add issue' : 'Add subtask') : template ? 'Create from template' : 'Create issue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
