'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ProjectTemplateDto } from '@work/shared';
import { LayoutTemplate, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { projectTemplatesApi } from './api';
import { projectTemplatesKey, useProjectTemplates } from './hooks';
import { ProjectTemplateFormDialog } from './project-template-form-dialog';
import { ProjectTemplatePreviewDialog } from './project-template-preview-dialog';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The "Project templates" tab of the Templates screen. */
export function ProjectTemplatesTab() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const allowed = can('projects.create');
  const manage = can('project_templates.manage');
  const list = useProjectTemplates(organization.id, allowed);
  const [editing, setEditing] = useState<ProjectTemplateDto | 'new' | null>(null);
  const [previewing, setPreviewing] = useState<ProjectTemplateDto | null>(null);
  const [removing, setRemoving] = useState<ProjectTemplateDto | null>(null);

  if (!allowed) {
    return (
      <EmptyState
        title="Project templates are for people who create projects"
        description="Ask an owner, admin or manager for access."
      />
    );
  }

  const templates = list.data ?? [];
  const newButton = manage ? (
    <Button onClick={() => setEditing('new')}>
      <Plus className="size-4" aria-hidden /> New project template
    </Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-[13px] text-muted-foreground">
          Start a project of a known kind in one step: the same settings, milestones, fields and
          starter work every time. Choose “From template” when you create a project.
        </p>
        {newButton}
      </div>
      {list.isPending && <LoadingState label="Loading project templates" />}
      {list.isError && (
        <Alert variant="error">
          Project templates could not be loaded.{' '}
          <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </Alert>
      )}
      {list.isSuccess && templates.length === 0 && (
        <Card>
          <EmptyState
            icon={LayoutTemplate}
            title="No project templates yet"
            description={
              manage
                ? 'Make one from scratch, or open a project’s settings and save it as a template.'
                : 'Ask an owner, admin or manager to make one.'
            }
            action={newButton}
          />
        </Card>
      )}
      {list.isSuccess && templates.length > 0 && (
        <ul className="space-y-3" aria-label="Project templates">
          {templates.map((t) => (
            <li key={t.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">{t.name}</p>
                  {t.description && (
                    <p className="truncate text-[13px] text-muted-foreground">{t.description}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Badge>{plural(t.milestones.length, 'milestone', 'milestones')}</Badge>
                    <Badge>{plural(t.fields.length, 'field', 'fields')}</Badge>
                    <Badge>{plural(t.issueTemplates.length, 'starter template', 'starter templates')}</Badge>
                    {t.warnings.length > 0 && (
                      <Badge>{plural(t.warnings.length, 'warning', 'warnings')}</Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setPreviewing(t)}>
                    Preview
                  </Button>
                  {t.canManage && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                        Edit
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(t)}>
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ProjectTemplateFormDialog
          key={editing === 'new' ? 'new' : editing.id + editing.updatedAt}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          template={editing === 'new' ? undefined : editing}
        />
      )}
      <ProjectTemplatePreviewDialog
        template={previewing}
        onOpenChange={(open) => !open && setPreviewing(null)}
      />
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Delete this project template?"
        description={`“${removing?.name ?? ''}” will no longer be offered. Projects already made from it stay as they are.`}
        confirmLabel="Delete template"
        onConfirm={async () => {
          if (!removing) return;
          await projectTemplatesApi.remove(organization.id, removing.id);
          await queryClient.invalidateQueries({ queryKey: projectTemplatesKey(organization.id) });
          toast.success('Project template deleted');
        }}
      />
    </div>
  );
}
