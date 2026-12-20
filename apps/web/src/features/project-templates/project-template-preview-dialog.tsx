'use client';

import { PROJECT_VISIBILITY_LABELS, shiftDate, type ProjectTemplateDto } from '@work/shared';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

const today = () => new Date().toISOString().slice(0, 10);

/** What a new project would contain, with milestone dates for the chosen start date. */
export function ProjectTemplatePreviewDialog({
  template,
  onOpenChange,
}: {
  template: ProjectTemplateDto | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [start, setStart] = useState(today());
  return (
    <Dialog open={template !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template?.name ?? 'Project template'}</DialogTitle>
          <DialogDescription>
            {template?.description ?? 'What a new project made from this template would contain.'}
          </DialogDescription>
        </DialogHeader>
        {template && (
          <div className="space-y-5 text-[13px]">
            {template.warnings.length > 0 && (
              <Alert variant="warning">
                <ul className="list-disc pl-4">
                  {template.warnings.map((w) => (
                    <li key={`${w.kind}-${w.id}`}>{w.message}</li>
                  ))}
                </ul>
              </Alert>
            )}
            <section aria-labelledby="pt-prev-settings" className="space-y-1">
              <h3 id="pt-prev-settings" className="font-semibold">
                Settings
              </h3>
              <p>Visibility: {PROJECT_VISIBILITY_LABELS[template.visibility]}</p>
              <p>Review: {template.reviewRequired ? 'on' : 'off'}</p>
              <p>Testing: {template.testingRequired ? 'on' : 'off'}</p>
            </section>
            <section aria-labelledby="pt-prev-milestones" className="space-y-2">
              <h3 id="pt-prev-milestones" className="font-semibold">
                Milestones
              </h3>
              <div className="max-w-xs space-y-1.5">
                <Label htmlFor="pt-prev-start">If the project starts on</Label>
                <DatePicker id="pt-prev-start" value={start} onChange={setStart} />
              </div>
              {template.milestones.length === 0 ? (
                <p className="text-muted-foreground">No milestones.</p>
              ) : (
                <ul className="space-y-1">
                  {template.milestones.map((m, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{m.name}</span>
                      <span className="text-muted-foreground">
                        {m.dueOffsetDays === null || !start
                          ? 'No due date'
                          : shiftDate(start, m.dueOffsetDays)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="pt-prev-fields" className="space-y-1">
              <h3 id="pt-prev-fields" className="font-semibold">
                Custom fields
              </h3>
              {template.fields.length === 0 ? (
                <p className="text-muted-foreground">None linked.</p>
              ) : (
                <ul className="list-disc pl-4">
                  {template.fields.map((f) => (
                    <li key={f.id}>{f.name}</li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="pt-prev-issues" className="space-y-1">
              <h3 id="pt-prev-issues" className="font-semibold">
                Starter work
              </h3>
              {template.issueTemplates.length === 0 ? (
                <p className="text-muted-foreground">No starter issues.</p>
              ) : (
                <ol className="list-decimal pl-4">
                  {template.issueTemplates.map((t) => (
                    <li key={t.id}>
                      {t.name}{' '}
                      <span className="text-muted-foreground">
                        ({t.issueCount === 1 ? '1 issue' : `${t.issueCount} issues`})
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="text-muted-foreground">
                Issue templates that need a required custom field the new project does not have are
                skipped and reported when the project is made.
              </p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
