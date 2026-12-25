'use client';

import {
  createProjectFromTemplateSchema,
  suggestProjectKey,
  type ProjectTemplateDto,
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
import { useProjectCache } from '@/features/projects/hooks';
import { ApiError } from '@/lib/api-client';
import { projectTemplatesApi } from './api';
import { useProjectTemplates } from './hooks';

type Errors = Partial<Record<'name' | 'key' | 'description' | 'startDate' | 'targetDate', string>>;

/**
 * The "From template" choice of the New project dialog. Picking a template opens a second dialog
 * that asks for the name, key and start date, and makes the whole project in one call.
 * `onDone` closes the New project dialog once the project exists.
 */
export function FromTemplateChoice({ onDone }: { onDone: () => void }) {
  const { organization, can } = useOrg();
  const list = useProjectTemplates(organization.id, can('projects.create'));
  const [picked, setPicked] = useState<ProjectTemplateDto | null>(null);

  if (list.isError) {
    return (
      <p className="text-[13px] text-muted-foreground" role="status">
        Project templates could not be loaded.{' '}
        <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void list.refetch()}>
          Try again
        </Button>
      </p>
    );
  }
  const templates = list.data ?? [];
  if (list.isPending || templates.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <Label htmlFor="project-from-template">From template (optional)</Label>
      <SelectField
        id="project-from-template"
        value=""
        placeholder="Start from a template…"
        onValueChange={(id) => setPicked(templates.find((t) => t.id === id) ?? null)}
        options={templates.map((t) => ({ value: t.id, label: t.name }))}
      />
      {picked && (
        <CreateFromTemplateDialog
          template={picked}
          onClose={() => setPicked(null)}
          onDone={() => {
            setPicked(null);
            onDone();
          }}
        />
      )}
    </div>
  );
}

function CreateFromTemplateDialog({
  template,
  onClose,
  onDone,
}: {
  template: ProjectTemplateDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useProjectCache(organization.id);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [targetDate, setTargetDate] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = createProjectFromTemplateSchema.safeParse({
      key,
      name,
      description,
      startDate,
      targetDate: targetDate || null,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0]) as keyof Errors] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      const made = await projectTemplatesApi.use(organization.id, template.id, parsed.data);
      cache.set(made.project);
      if (made.warnings.length > 0) {
        toast.warning(`${made.project.name} created, with ${made.warnings.length} skipped`, {
          description: made.warnings.map((w) => w.message).join(' '),
          duration: 15_000,
        });
      } else {
        toast.success(`${made.project.name} created`);
      }
      onDone();
      router.push(workspacePath(organization.slug, `/projects/${made.project.id}`));
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Errors = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k as keyof Errors] = v[0];
        setErrors(next);
        if (Object.keys(next).length === 0) setFormError(err.message);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New project from “{template.name}”</DialogTitle>
          <DialogDescription>
            {template.milestones.length} milestone{template.milestones.length === 1 ? '' : 's'},{' '}
            {template.fields.length} custom field{template.fields.length === 1 ? '' : 's'} and{' '}
            {template.issueTemplates.length} starter issue template
            {template.issueTemplates.length === 1 ? '' : 's'} will be added. You will be its owner.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          {template.warnings.length > 0 && (
            <Alert variant="warning">
              {template.warnings.length} part{template.warnings.length === 1 ? '' : 's'} of this
              template no longer exist and will be skipped.
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <TextField
              label="Project name"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!keyTouched) setKey(suggestProjectKey(e.target.value));
              }}
              error={errors.name}
            />
            <TextField
              label="Key"
              value={key}
              maxLength={10}
              className="font-mono uppercase"
              onChange={(e) => {
                setKey(e.target.value.toUpperCase());
                setKeyTouched(true);
              }}
              error={errors.key}
              hint="Cannot change later."
            />
          </div>
          <TextareaField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pft-start">Start date</Label>
              <DatePicker id="pft-start" value={startDate} onChange={setStartDate} />
              {errors.startDate && <p className="text-[13px] text-danger">{errors.startDate}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pft-target">Target date (optional)</Label>
              <DatePicker id="pft-target" clearable value={targetDate} onChange={setTargetDate} />
              {errors.targetDate && <p className="text-[13px] text-danger">{errors.targetDate}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
