'use client';

import { useQuery } from '@tanstack/react-query';
import {
  CUSTOM_FIELD_SCOPES,
  CUSTOM_FIELD_TYPES,
  CUSTOM_FIELD_TYPE_LABELS,
  MAX_FIELD_OPTIONS,
  createCustomFieldSchema,
  isSelectType,
  updateCustomFieldSchema,
  type CustomFieldDto,
  type CustomFieldScope,
  type CustomFieldType,
} from '@work/shared';
import { Plus, X } from 'lucide-react';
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
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { ApiError } from '@/lib/api-client';
import { customFieldsApi } from './api';

type Option = { id?: string; label: string };
const SCOPE_LABELS: Record<CustomFieldScope, string> = {
  organization: 'Every project',
  projects: 'Chosen projects',
};

/** Creates a field, or edits one (its type cannot change once values exist). */
export function FieldFormDialog({
  open,
  onOpenChange,
  field,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  field?: CustomFieldDto;
  onSaved: () => void;
}) {
  const { organization } = useOrg();
  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-field-form'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: open,
  });
  const [name, setName] = useState(field?.name ?? '');
  const [description, setDescription] = useState(field?.description ?? '');
  const [type, setType] = useState<CustomFieldType>(field?.type ?? 'text');
  const [required, setRequired] = useState(field?.required ?? false);
  const [scope, setScope] = useState<CustomFieldScope>(field?.scope ?? 'organization');
  const [projectIds, setProjectIds] = useState<string[]>(field?.projectIds ?? []);
  const [options, setOptions] = useState<Option[]>(field?.options.map((o) => ({ ...o })) ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const cleaned = options.map((o) => ({ ...o, label: o.label.trim() })).filter((o) => o.label);
    const common = {
      name,
      description: description.trim() || null,
      required,
      scope,
      projectIds: scope === 'projects' ? projectIds : [],
    };
    const parsed = field
      ? updateCustomFieldSchema.safeParse({
          ...common,
          ...(isSelectType(field.type) ? { options: cleaned } : {}),
        })
      : createCustomFieldSchema.safeParse({
          ...common,
          type,
          options: isSelectType(type) ? cleaned.map((o) => o.label) : [],
        });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? 'form')] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      if (field) await customFieldsApi.update(organization.id, field.id, parsed.data as never);
      else await customFieldsApi.create(organization.id, parsed.data as never);
      toast.success(field ? 'Field saved' : 'Field created');
      onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setErrors(next);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  const effectiveType = field?.type ?? type;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{field ? 'Edit field' : 'New custom field'}</DialogTitle>
          <DialogDescription>
            Fields appear on the issue form, the issue page, list columns and filters.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <TextField
            label="Hint (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cf-type">Type</Label>
              <SelectField
                id="cf-type"
                value={effectiveType}
                disabled={Boolean(field)}
                onValueChange={(v) => {
                  setType(v as CustomFieldType);
                  if (v === 'checkbox') setRequired(false);
                }}
                options={CUSTOM_FIELD_TYPES.map((t) => ({
                  value: t,
                  label: CUSTOM_FIELD_TYPE_LABELS[t],
                }))}
              />
              {errors.type && <p className="text-[13px] text-danger">{errors.type}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cf-scope">Applies to</Label>
              <SelectField
                id="cf-scope"
                value={scope}
                onValueChange={(v) => setScope(v as CustomFieldScope)}
                options={CUSTOM_FIELD_SCOPES.map((s) => ({ value: s, label: SCOPE_LABELS[s] }))}
              />
            </div>
          </div>
          {scope === 'projects' && (
            <div className="space-y-1.5">
              <Label>Projects</Label>
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-input border border-border p-2">
                {(projects.data?.items ?? []).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border"
                      checked={projectIds.includes(p.id)}
                      onChange={(e) =>
                        setProjectIds((cur) =>
                          e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id),
                        )
                      }
                    />
                    {p.key} · {p.name}
                  </label>
                ))}
              </div>
              {errors.projectIds && <p className="text-[13px] text-danger">{errors.projectIds}</p>}
            </div>
          )}
          {isSelectType(effectiveType) && (
            <div className="space-y-2">
              <Label>Options</Label>
              {options.map((o, i) => (
                <div key={o.id ?? `new-${i}`} className="flex items-center gap-2">
                  <input
                    aria-label={`Option ${i + 1}`}
                    className="h-9 min-w-0 flex-1 rounded-input border border-border bg-background px-3 text-[13px]"
                    value={o.label}
                    onChange={(e) =>
                      setOptions((cur) =>
                        cur.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove option ${i + 1}`}
                    onClick={() => setOptions((cur) => cur.filter((_, j) => j !== i))}
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                </div>
              ))}
              <Button
                variant="secondary"
                size="sm"
                disabled={options.length >= MAX_FIELD_OPTIONS}
                onClick={() => setOptions((cur) => [...cur, { label: '' }])}
              >
                <Plus className="size-4" aria-hidden /> Add option
              </Button>
              {field && (
                <p className="text-[13px] text-muted-foreground">
                  Removing an option clears it from every issue that chose it.
                </p>
              )}
              {errors.options && <p className="text-[13px] text-danger">{errors.options}</p>}
            </div>
          )}
          {effectiveType !== 'checkbox' && (
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4 rounded border-border"
                checked={required}
                onChange={(e) => setRequired(e.target.checked)}
              />
              Required: needed when creating an issue and when moving it to another status
            </label>
          )}
          {errors.required && <p className="text-[13px] text-danger">{errors.required}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {field ? 'Save' : 'Create field'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
