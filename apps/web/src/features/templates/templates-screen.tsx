'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { IssueTemplateDto } from '@work/shared';
import { FileStack, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { templatesApi } from './api';
import { templatesKey, useTemplates } from './hooks';
import { TemplateFormDialog } from './template-form-dialog';
import { TemplatePreviewDialog } from './template-preview-dialog';

export function TemplatesScreen() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const allowed = can('issues.create');
  const manage = can('templates.manage');
  const list = useTemplates(organization.id, undefined, allowed);
  const [editing, setEditing] = useState<IssueTemplateDto | 'new' | null>(null);
  const [previewing, setPreviewing] = useState<IssueTemplateDto | null>(null);
  const [removing, setRemoving] = useState<IssueTemplateDto | null>(null);

  if (!allowed) {
    return (
      <PageContainer>
        <EmptyState
          title="Templates are for people who create issues"
          description="Viewers cannot use or see issue templates."
        />
      </PageContainer>
    );
  }

  const templates = list.data ?? [];
  const newButton = manage ? (
    <Button onClick={() => setEditing('new')}>
      <Plus className="size-4" aria-hidden /> New template
    </Button>
  ) : undefined;

  return (
    <PageContainer>
      <PageHeader
        title="Issue templates"
        description="Repeated work in one click. Pick a template in the New issue dialog to create an issue, with its subtasks, in one step."
        actions={newButton}
      />
      {list.isPending && <LoadingState label="Loading templates" />}
      {list.isError && (
        <Alert variant="error">
          Templates could not be loaded.{' '}
          <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </Alert>
      )}
      {list.isSuccess && templates.length === 0 && (
        <Card>
          <EmptyState
            icon={FileStack}
            title="No templates yet"
            description={
              manage
                ? 'Make a template for work your team repeats, such as a weekly report or a release checklist.'
                : 'Ask an owner, admin or manager to make one.'
            }
            action={newButton}
          />
        </Card>
      )}
      {list.isSuccess && templates.length > 0 && (
        <ul className="space-y-3" aria-label="Templates">
          {templates.map((t) => (
            <li key={t.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">{t.name}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{t.title}</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge>{t.issueCount === 1 ? '1 issue' : `${t.issueCount} issues`}</Badge>
                    <Badge>
                      {t.scope === 'organization'
                        ? 'Every project'
                        : `${t.projectIds.length} project${t.projectIds.length === 1 ? '' : 's'}`}
                    </Badge>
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
        <TemplateFormDialog
          key={editing === 'new' ? 'new' : editing.id + editing.updatedAt}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          template={editing === 'new' ? undefined : editing}
        />
      )}
      <TemplatePreviewDialog
        template={previewing}
        onOpenChange={(open) => !open && setPreviewing(null)}
      />
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Delete this template?"
        description={`“${removing?.name ?? ''}” will no longer be offered. Issues already created from it stay as they are.`}
        confirmLabel="Delete template"
        onConfirm={async () => {
          if (!removing) return;
          await templatesApi.remove(organization.id, removing.id);
          await queryClient.invalidateQueries({ queryKey: templatesKey(organization.id) });
          toast.success('Template deleted');
        }}
      />
    </PageContainer>
  );
}
