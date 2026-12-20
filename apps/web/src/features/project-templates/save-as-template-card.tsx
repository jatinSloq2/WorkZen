'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetailDto } from '@work/shared';
import { LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { projectTemplatesApi } from './api';
import { projectTemplatesKey } from './hooks';
import { IssueTemplatePicker } from './issue-template-picker';

/**
 * "Save this project as a template", for the project settings tab. Shown only to people who may
 * manage project templates. Copies settings, milestones and linked fields; never issues, members
 * or comments.
 */
export function SaveAsTemplateCard({ project }: { project: ProjectDetailDto }) {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [issueTemplateIds, setIssueTemplateIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  if (!can('project_templates.manage')) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    if (name.trim() === '') {
      setErrors({ name: 'Enter a name' });
      return;
    }
    setPending(true);
    try {
      await projectTemplatesApi.fromProject(organization.id, {
        name: name.trim(),
        description: description.trim() === '' ? null : description.trim(),
        projectId: project.id,
        issueTemplateIds,
      });
      await queryClient.invalidateQueries({ queryKey: projectTemplatesKey(organization.id) });
      toast.success('Saved as a project template');
      setOpen(false);
      setName('');
      setDescription('');
      setIssueTemplateIds([]);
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

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Project template</h2>
          <p className="text-[13px] text-muted-foreground">
            Save its settings, milestones and custom fields as a template for new projects. Issues,
            members and comments are not copied.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          <LayoutTemplate className="size-4" aria-hidden /> Save as template
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Save {project.name} as a template</DialogTitle>
            <DialogDescription>
              Milestone due dates are saved as days from the start date
              {project.startDate ? '' : ' (this project has none, so from the day it was created)'}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {formError && <Alert variant="error">{formError}</Alert>}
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
            <IssueTemplatePicker
              value={issueTemplateIds}
              onChange={setIssueTemplateIds}
              error={errors.issueTemplateIds}
            />
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" loading={pending}>
                Save template
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
