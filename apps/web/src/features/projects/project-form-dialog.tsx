'use client';

import {
  PROJECT_PRIORITIES,
  PROJECT_PRIORITY_LABELS,
  PROJECT_VISIBILITIES,
  PROJECT_VISIBILITY_HINTS,
  PROJECT_VISIBILITY_LABELS,
  createProjectSchema,
  suggestProjectKey,
  type ProjectPriority,
  type ProjectVisibility,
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
import { ApiError } from '@/lib/api-client';
import { projectsApi } from './api';
import { useProjectCache } from './hooks';
import { FromTemplateChoice } from '../project-templates/from-template-choice'; // Phase 12A-2

type Errors = Partial<
  Record<
    'name' | 'key' | 'description' | 'visibility' | 'priority' | 'startDate' | 'targetDate',
    string
  >
>;

/** Creates a project. The key follows the name until you type your own, and cannot change afterwards. */
export function ProjectFormDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useProjectCache(organization.id);

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ProjectVisibility>('public');
  const [priority, setPriority] = useState<ProjectPriority>('medium');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  function reset() {
    setName('');
    setKey('');
    setKeyTouched(false);
    setDescription('');
    setVisibility('public');
    setPriority('medium');
    setStartDate('');
    setTargetDate('');
    setErrors({});
    setFormError(undefined);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = createProjectSchema.safeParse({
      key,
      name,
      description,
      visibility,
      priority,
      startDate: startDate || null,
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
      const project = await projectsApi.create(organization.id, parsed.data);
      cache.set(project);
      toast.success(`${project.name} created`);
      reset();
      onOpenChange(false);
      router.push(workspacePath(organization.slug, `/projects/${project.id}`));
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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            You will be its owner. Add people, teams and milestones next.
          </DialogDescription>
        <FromTemplateChoice onDone={() => onOpenChange(false)} />
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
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
              <Label htmlFor="project-priority">Priority</Label>
              <SelectField
                id="project-priority"
                value={priority}
                onValueChange={(v) => setPriority(v as ProjectPriority)}
                options={PROJECT_PRIORITIES.map((p) => ({
                  value: p,
                  label: PROJECT_PRIORITY_LABELS[p],
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="project-visibility">Who can see it</Label>
              <SelectField
                id="project-visibility"
                value={visibility}
                onValueChange={(v) => setVisibility(v as ProjectVisibility)}
                options={PROJECT_VISIBILITIES.map((v) => ({
                  value: v,
                  label: PROJECT_VISIBILITY_LABELS[v],
                }))}
              />
            </div>
          </div>
          <p className="-mt-2 text-[13px] text-muted-foreground">
            {PROJECT_VISIBILITY_HINTS[visibility]}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="project-start">Start date (optional)</Label>
              <DatePicker id="project-start" clearable value={startDate} onChange={setStartDate} />
              {errors.startDate && <p className="text-[13px] text-danger">{errors.startDate}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="project-target">Target date (optional)</Label>
              <DatePicker
                id="project-target"
                clearable
                value={targetDate}
                onChange={setTargetDate}
              />
              {errors.targetDate && <p className="text-[13px] text-danger">{errors.targetDate}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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
