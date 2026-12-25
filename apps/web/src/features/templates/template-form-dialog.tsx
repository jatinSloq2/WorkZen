'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  MAX_TEMPLATE_ISSUES,
  TEMPLATE_VARIABLES,
  TEMPLATE_VARIABLE_HELP,
  createIssueTemplateSchema,
  plainText,
  type IssuePriority,
  type IssueTemplateDto,
  type IssueTemplateNodeDto,
  type RichDoc,
} from '@work/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { TextField, TextareaField } from '@/components/text-field';
import { Checkbox } from '@/components/ui/checkbox';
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
import { LabelsPicker } from '@/features/issues/labels-picker';
import { useIssueMeta } from '@/features/issues/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { ApiError } from '@/lib/api-client';
import { templatesApi } from './api';
import { templatesKey } from './hooks';

/** A subtask in the editor: a flat row with its level, so the list is easy to edit by keyboard. */
type Row = { key: number; level: 2 | 3; node: Omit<IssueTemplateNodeDto, 'children'> };

const blankNode = (): Row['node'] => ({
  title: '',
  description: null,
  typeId: null,
  priority: 'medium',
  estimateHours: null,
  dueInDays: null,
  labelIds: [],
  customFields: {},
});

let nextKey = 1;

function toRows(children: IssueTemplateNodeDto[], level: 2 | 3 = 2): Row[] {
  return children.flatMap((c) => {
    const { children: below, ...node } = c;
    return [{ key: nextKey++, level, node }, ...(level === 2 ? toRows(below, 3) : [])];
  });
}

/** Rows back to a tree. A level 3 row with no level 2 row above it becomes level 2. */
type TreeNode = Row['node'] & { children: TreeNode[] };
function toTree(rows: Row[]) {
  const top: TreeNode[] = [];
  for (const r of rows) {
    const last = top[top.length - 1];
    if (r.level === 3 && last) last.children.push({ ...r.node, children: [] });
    else top.push({ ...r.node, children: [] });
  }
  return top;
}

/** The path the server and the schema use for each row's title, such as children.0.children.1.title. */
function titlePaths(rows: Row[]): string[] {
  let top = -1;
  let sub = -1;
  return rows.map((r) => {
    if (r.level === 3 && top >= 0) {
      sub += 1;
      return `children.${top}.children.${sub}.title`;
    }
    top += 1;
    sub = -1;
    return `children.${top}.title`;
  });
}

const docFromText = (text: string): RichDoc | null => {
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, ''));
  if (lines.every((l) => l.trim() === '')) return null;
  return {
    type: 'doc',
    content: lines.map((l) => (l === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: l }] })),
  };
};

/** Creates a template, or edits `template`. Editing sends the whole template again. */
export function TemplateFormDialog({
  open,
  onOpenChange,
  template,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template?: IssueTemplateDto;
}) {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const meta = useIssueMeta(organization.id);
  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-template-form'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: open,
  });
  const orgWideAllowed =
    can('templates.manage') && (organization.role === 'owner' || organization.role === 'admin');

  const originalText = template?.description ? plainText(template.description) : '';
  const [name, setName] = useState(template?.name ?? '');
  const [scope, setScope] = useState<'organization' | 'projects'>(
    template?.scope ?? (orgWideAllowed ? 'organization' : 'projects'),
  );
  const [projectIds, setProjectIds] = useState<string[]>(template?.projectIds ?? []);
  const [title, setTitle] = useState(template?.title ?? '');
  const [description, setDescription] = useState(originalText);
  const [typeId, setTypeId] = useState(template?.typeId ?? '');
  const [priority, setPriority] = useState<IssuePriority>(template?.priority ?? 'medium');
  const [estimate, setEstimate] = useState(template?.estimateHours?.toString() ?? '');
  const [dueInDays, setDueInDays] = useState(template?.dueInDays?.toString() ?? '');
  const [labelIds, setLabelIds] = useState<string[]>(template?.labelIds ?? []);
  const [rows, setRows] = useState<Row[]>(() => toRows(template?.children ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  const total = 1 + rows.length;
  const paths = titlePaths(rows);
  const setRow = (key: number, patch: Partial<Row['node']>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, node: { ...r.node, ...patch } } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const doc =
      description === originalText && template ? template.description : docFromText(description);
    const parsed = createIssueTemplateSchema.safeParse({
      name,
      scope,
      projectIds: scope === 'projects' ? projectIds : [],
      title,
      description: doc,
      typeId: typeId || null,
      priority,
      estimateHours: estimate.trim() === '' ? null : Number(estimate),
      dueInDays: dueInDays.trim() === '' ? null : Number(dueInDays),
      labelIds,
      customFields: template?.customFields ?? {},
      children: toTree(rows),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[i.path.join('.')] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      const body = parsed.data as unknown as Parameters<typeof templatesApi.create>[1];
      if (template) await templatesApi.update(organization.id, template.id, body);
      else await templatesApi.create(organization.id, body);
      await queryClient.invalidateQueries({ queryKey: templatesKey(organization.id) });
      toast.success(template ? 'Template saved' : 'Template created');
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setErrors(next);
        setFormError(err.message);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template ? 'Edit template' : 'New template'}</DialogTitle>
          <DialogDescription>
            Variables you can use in titles and text:{' '}
            {TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(', ')}. Anything else is kept as typed.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Template name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Available in</legend>
            <RadioGroup
              className="flex flex-wrap gap-4 text-sm"
              value={scope}
              onValueChange={(v) => setScope(v as typeof scope)}
              aria-label="Available in"
            >
              <label className="flex items-center gap-2">
                <RadioGroupItem value="organization" disabled={!orgWideAllowed} />
                Every project
              </label>
              <label className="flex items-center gap-2">
                <RadioGroupItem value="projects" />
                Chosen projects
              </label>
            </RadioGroup>
            {!orgWideAllowed && (
              <p className="text-[13px] text-muted-foreground">
                Managers make templates for the projects they belong to.
              </p>
            )}
            {scope === 'projects' && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-card border border-border p-2">
                {projects.isPending && <p className="text-[13px] text-muted-foreground">Loading…</p>}
                {projects.isError && (
                  <p className="text-[13px] text-danger">Projects could not be loaded.</p>
                )}
                {(projects.data?.items ?? []).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                                            checked={projectIds.includes(p.id)}
                      onCheckedChange={(v) =>
                        setProjectIds((ids) =>
                          v === true ? [...ids, p.id] : ids.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {p.key} · {p.name}
                  </label>
                ))}
              </div>
            )}
            {errors.projectIds && <p className="text-[13px] text-danger">{errors.projectIds}</p>}
          </fieldset>
          <TextField
            label="Issue title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={errors.title}
            placeholder="Weekly report {{week}}"
          />
          <TextareaField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-type">Type</Label>
              <SelectField
                id="tpl-type"
                value={typeId || 'default'}
                onValueChange={(v) => setTypeId(v === 'default' ? '' : v)}
                options={[
                  { value: 'default', label: 'Default' },
                  ...(meta.data?.types ?? []).map((t) => ({ value: t.id, label: t.name })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-priority">Priority</Label>
              <SelectField
                id="tpl-priority"
                value={priority}
                onValueChange={(v) => setPriority(v as IssuePriority)}
                options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
              />
            </div>
            <TextField
              label="Estimate (hours)"
              inputMode="decimal"
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
              error={errors.estimateHours}
            />
            <TextField
              label="Due in (days)"
              inputMode="numeric"
              value={dueInDays}
              onChange={(e) => setDueInDays(e.target.value)}
              error={errors.dueInDays}
              placeholder="No due date"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Labels</Label>
            <LabelsPicker value={labelIds} onChange={setLabelIds} />
            {errors.labelIds && <p className="text-[13px] text-danger">{errors.labelIds}</p>}
          </div>

          <section className="space-y-2 border-t border-border pt-4" aria-labelledby="tpl-subtasks">
            <div className="flex items-center justify-between">
              <h3 id="tpl-subtasks" className="text-sm font-semibold">
                Subtasks{' '}
                <span className="font-normal text-muted-foreground">
                  ({total} of {MAX_TEMPLATE_ISSUES} issues)
                </span>
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={total >= MAX_TEMPLATE_ISSUES}
                onClick={() =>
                  setRows((rs) => [
                    ...rs,
                    { key: nextKey++, level: rs.length > 0 ? rs[rs.length - 1]!.level : 2, node: blankNode() },
                  ])
                }
              >
                <Plus className="size-4" aria-hidden /> Add subtask
              </Button>
            </div>
            {rows.length === 0 && (
              <p className="text-[13px] text-muted-foreground">No subtasks. The template creates one issue.</p>
            )}
            {rows.map((r, i) => {
              const path = paths[i]!;
              return (
                <div key={r.key} className="flex items-start gap-2">
                  <div className={r.level === 3 ? 'ml-6 flex-1' : 'flex-1'}>
                    <TextField
                      label={`Subtask ${i + 1} title`}
                      value={r.node.title}
                      onChange={(e) => setRow(r.key, { title: e.target.value })}
                      error={errors[path]}
                    />
                  </div>
                  <div className="w-36 space-y-1.5">
                    <Label htmlFor={`tpl-level-${r.key}`}>Level</Label>
                    <SelectField
                      id={`tpl-level-${r.key}`}
                      value={String(r.level)}
                      onValueChange={(v) =>
                        setRows((rs) =>
                          rs.map((x) => (x.key === r.key ? { ...x, level: v === '3' ? 3 : 2 } : x)),
                        )
                      }
                      options={[
                        { value: '2', label: 'Subtask' },
                        { value: '3', label: 'Under previous' },
                      ]}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-7"
                    aria-label={`Remove subtask ${i + 1}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              );
            })}
            {errors.children && <p className="text-[13px] text-danger">{errors.children}</p>}
          </section>

          <Collapsible className="text-[13px] text-muted-foreground">
            <CollapsibleTrigger className="group flex items-center gap-1">
              <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" aria-hidden />
              What the variables mean
            </CollapsibleTrigger>
            <CollapsibleContent>
            <ul className="mt-1 space-y-0.5">
              {TEMPLATE_VARIABLES.map((v) => (
                <li key={v}>
                  <code>{`{{${v}}}`}</code>: {TEMPLATE_VARIABLE_HELP[v]}
                </li>
              ))}
            </ul>
            </CollapsibleContent>
          </Collapsible>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {template ? 'Save template' : 'Create template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
