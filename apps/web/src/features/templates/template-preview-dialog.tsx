'use client';

import { useQuery } from '@tanstack/react-query';
import {
  descriptionText,
  expandVariables,
  shiftDate,
  templateVariables,
  type IssueTemplateDto,
  type IssueTemplateNodeDto,
} from '@work/shared';
import { useState } from 'react';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select';
import { useMe } from '@/features/auth/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';

/** Shows what the template would create today, with the same function the server uses. */
export function TemplatePreviewDialog({
  template,
  onOpenChange,
}: {
  template: IssueTemplateDto | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const me = useMe();
  const [projectId, setProjectId] = useState('');
  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-template-preview'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: template !== null,
  });
  const fits = (projects.data?.items ?? []).filter(
    (p) => !template || template.scope === 'organization' || template.projectIds.includes(p.id),
  );
  const project = fits.find((p) => p.id === projectId) ?? fits[0];

  const values = templateVariables({
    timezone: organization.timezone,
    now: new Date(),
    projectName: project?.name ?? '(project)',
    creatorName: me.data?.name ?? '(you)',
  });

  const render = (node: IssueTemplateNodeDto, path: string): React.ReactNode => {
    const text = descriptionText(node.description, values);
    return (
      <li key={path} className="space-y-1">
        <p className="font-medium">{expandVariables(node.title, values)}</p>
        <p className="text-[13px] text-muted-foreground">
          {node.priority}
          {node.estimateHours !== null ? ` · ${node.estimateHours} h` : ''}
          {node.dueInDays !== null ? ` · due ${shiftDate(values.date, node.dueInDays)}` : ''}
        </p>
        {text && <p className="whitespace-pre-wrap text-[13px]">{text}</p>}
        {node.children.length > 0 && (
          <ul className="ml-4 space-y-3 border-l border-border pl-3">
            {node.children.map((c, i) => render(c, `${path}.${i}`))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <Dialog open={template !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Preview: {template?.name}</DialogTitle>
          <DialogDescription>
            What using this template today would create. Nothing is saved.
          </DialogDescription>
        </DialogHeader>
        {template && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-preview-project">Project</Label>
              <SelectField
                id="tpl-preview-project"
                value={project?.id ?? ''}
                onValueChange={setProjectId}
                placeholder={projects.isPending ? 'Loading…' : 'No project'}
                options={fits.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))}
              />
            </div>
            <ul className="space-y-3">{render(template, 'root')}</ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
