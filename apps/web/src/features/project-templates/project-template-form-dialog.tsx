'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  MAX_PROJECT_TEMPLATE_MILESTONES,
  PROJECT_VISIBILITIES,
  PROJECT_VISIBILITY_HINTS,
  PROJECT_VISIBILITY_LABELS,
  createProjectTemplateSchema,
  type ProjectTemplateDto,
  type ProjectVisibility,
} from '@work/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextareaField, TextField } from '@/components/text-field';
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
import { useCustomFields } from '@/features/custom-fields/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { projectTemplatesApi } from './api';
import { projectTemplatesKey } from './hooks';
import { IssueTemplatePicker } from './issue-template-picker';

type MilestoneRow = { key: number; name: string; days: string };
type Errors = Record<string, string>;

/** Make or change a project template. */
export function ProjectTemplateFormDialog({
  open,
  onOpenChange,
  template,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template?: ProjectTemplateDto;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const { fields: allFields, isLoading: fieldsLoading } = useCustomFields(organization.id);

  const [name, setName] = useState(template?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [visibility, setVisibility] = useState<ProjectVisibility>(template?.visibility ?? 'public');
  const [review, setReview] = useState(template?.reviewRequired ?? true);
  const [testing, setTesting] = useState(template?.testingRequired ?? true);
  const [rows, setRows] = useState<MilestoneRow[]>(
    (template?.milestones ?? []).map((m, i) => ({
      key: i,
      name: m.name,
      days: m.dueOffsetDays === null ? '' : String(m.dueOffsetDays),
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const [fieldIds, setFieldIds] = useState<string[]>(template?.fields.map((f) => f.id) ?? []);
  const [issueTemplateIds, setIssueTemplateIds] = useState<string[]>(
    template?.issueTemplates.map((t) => t.id) ?? [],
  );
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = createProjectTemplateSchema.safeParse({
      name,
      description,
      visibility,
      reviewRequired: review,
      testingRequired: testing,
      milestones: rows.map((r) => ({
        name: r.name,
        dueOffsetDays: r.days.trim() === '' ? null : Number(r.days),
      })),
      fieldIds,
      issueTemplateIds,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[i.path.join('.')] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      if (template) await projectTemplatesApi.update(organization.id, template.id, parsed.data);
      else await projectTemplatesApi.create(organization.id, parsed.data);
      await queryClient.invalidateQueries({ queryKey: projectTemplatesKey(organization.id) });
      toast.success(template ? 'Project template saved' : 'Project template created');
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Errors = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setErrors(next);
        if (!err.fieldErrors.name) setFormError(err.message);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  const missingFields = (template?.warnings ?? []).filter((w) => w.kind === 'field').length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template ? 'Edit project template' : 'New project template'}</DialogTitle>
          <DialogDescription>
            The same settings, milestones, fields and starter work every time a project of this kind
            starts.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          {template && template.warnings.length > 0 && (
            <Alert variant="warning">
              {template.warnings.length} part{template.warnings.length === 1 ? ' was' : 's were'}{' '}
              deleted since this template was made. Saving drops{' '}
              {template.warnings.length === 1 ? 'it' : 'them'}
              {missingFields > 0 ? ' (including a custom field)' : ''}.
            </Alert>
          )}
          <TextField
            label="Template name"
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <TextareaField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="space-y-1.5">
            <Label htmlFor="pt-visibility">Who can see projects made from it</Label>
            <SelectField
              id="pt-visibility"
              value={visibility}
              onValueChange={(v) => setVisibility(v as ProjectVisibility)}
              options={PROJECT_VISIBILITIES.map((v) => ({
                value: v,
                label: PROJECT_VISIBILITY_LABELS[v],
              }))}
            />
            <p className="text-[13px] text-muted-foreground">{PROJECT_VISIBILITY_HINTS[visibility]}</p>
          </div>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4"
                checked={review}
                onChange={(e) => setReview(e.target.checked)}
              />
              Work needs a review
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4"
                checked={testing}
                onChange={(e) => setTesting(e.target.checked)}
              />
              Work needs testing
            </label>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[13px] font-semibold">Milestones</legend>
            <p className="text-[13px] text-muted-foreground">
              Due dates count in days from the project start date. Leave the days empty for no due
              date.
            </p>
            {rows.map((r, i) => (
              <div key={r.key} className="grid grid-cols-[1fr_7rem_auto] items-start gap-2">
                <TextField
                  label={`Milestone ${i + 1} name`}
                  value={r.name}
                  maxLength={80}
                  onChange={(e) =>
                    setRows(rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))
                  }
                  error={errors[`milestones.${i}.name`]}
                />
                <TextField
                  label="Days after start"
                  inputMode="numeric"
                  value={r.days}
                  onChange={(e) =>
                    setRows(rows.map((x) => (x.key === r.key ? { ...x, days: e.target.value } : x)))
                  }
                  error={errors[`milestones.${i}.dueOffsetDays`]}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-6"
                  aria-label={`Remove milestone ${i + 1}`}
                  onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            <Button
              variant="secondary"
              size="sm"
              disabled={rows.length >= MAX_PROJECT_TEMPLATE_MILESTONES}
              onClick={() => {
                setRows([...rows, { key: nextKey, name: '', days: '' }]);
                setNextKey(nextKey + 1);
              }}
            >
              <Plus className="size-4" aria-hidden /> Add milestone
            </Button>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-[13px] font-semibold">Custom fields</legend>
            {fieldsLoading && <p className="text-[13px] text-muted-foreground">Loading fields…</p>}
            {!fieldsLoading && allFields.length === 0 && (
              <p className="text-[13px] text-muted-foreground">There are no custom fields yet.</p>
            )}
            <ul className="space-y-1">
              {allFields.map((f) => (
                <li key={f.id}>
                  <label className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={fieldIds.includes(f.id)}
                      onChange={(e) =>
                        setFieldIds(
                          e.target.checked ? [...fieldIds, f.id] : fieldIds.filter((id) => id !== f.id),
                        )
                      }
                    />
                    {f.name}
                  </label>
                </li>
              ))}
            </ul>
            {errors.fieldIds && (
              <p className="text-[13px] text-danger" role="alert">
                {errors.fieldIds}
              </p>
            )}
          </fieldset>

          <IssueTemplatePicker
            value={issueTemplateIds}
            onChange={setIssueTemplateIds}
            error={errors.issueTemplateIds}
          />

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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
