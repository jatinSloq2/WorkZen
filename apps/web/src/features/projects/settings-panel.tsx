'use client';

import {
  PROJECT_PRIORITIES,
  PROJECT_PRIORITY_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  PROJECT_VISIBILITIES,
  PROJECT_VISIBILITY_HINTS,
  PROJECT_VISIBILITY_LABELS,
  canOwnProject,
  updateProjectSchema,
  type ProjectDetailDto,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectVisibility,
} from '@work/shared';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { projectsApi } from './api';
import { useProjectCache } from './hooks';
import { PersonField } from './person-field';
import { SaveAsTemplateCard } from '../project-templates/save-as-template-card'; // Phase 12A-2

type Errors = Partial<
  Record<
    | 'name'
    | 'description'
    | 'status'
    | 'priority'
    | 'visibility'
    | 'startDate'
    | 'targetDate'
    | 'ownerId'
    | 'managerId',
    string
  >
>;

/** Edit the project and archive it. Only people who can manage it see this tab. */
export function SettingsPanel({ project }: { project: ProjectDetailDto }) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const archived = project.archivedAt !== null;
  const locked = archived || !project.access.canManage;

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [priority, setPriority] = useState<ProjectPriority>(project.priority);
  const [visibility, setVisibility] = useState<ProjectVisibility>(project.visibility);
  const [startDate, setStartDate] = useState(project.startDate ?? '');
  const [targetDate, setTargetDate] = useState(project.targetDate ?? '');
  const [owner, setOwner] = useState(project.owner);
  const [manager, setManager] = useState(project.manager);
  const [allowDone, setAllowDone] = useState(project.allowDoneWithOpenChildren ? 'yes' : 'no');
  const [reviewStage, setReviewStage] = useState(project.reviewRequired ? 'on' : 'off');
  const [testingStage, setTestingStage] = useState(project.testingRequired ? 'on' : 'off');
  const [selfApproval, setSelfApproval] = useState(project.allowSelfApproval ? 'yes' : 'no');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const eligible = (m: { role: Parameters<typeof canOwnProject>[0] }) =>
    canOwnProject(m.role) ? null : 'Only managers, admins and owners can run projects';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = updateProjectSchema.safeParse({
      name,
      description,
      status,
      priority,
      visibility,
      startDate: startDate || null,
      targetDate: targetDate || null,
      managerId: manager?.id ?? null,
      ...(project.access.canChangeOwner && owner ? { ownerId: owner.id } : {}),
      // Only owners and admins may set it, so it is not sent for anyone else.
      ...(project.access.canChangeOwner ? { allowDoneWithOpenChildren: allowDone === 'yes' } : {}),
      // Skipping review or testing weakens accountability, so only owners and admins may do it.
      ...(project.access.canChangeOwner
        ? { reviewRequired: reviewStage === 'on', testingRequired: testingStage === 'on' }
        : {}),
      // Phase 9: whether people may approve their own work. Owners and admins only.
      ...(project.access.canChangeOwner ? { allowSelfApproval: selfApproval === 'yes' } : {}),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0]) as keyof Errors] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      cache.set(await projectsApi.update(organization.id, project.id, parsed.data));
      toast.success('Project saved');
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
    <div className="space-y-6">
      {archived && (
        <Alert variant="warning">
          This project is archived and read-only. Restore it below to change anything.
        </Alert>
      )}

      <Card>
        <form onSubmit={save} className="space-y-5 p-5" noValidate>
          <div>
            <h2 className="text-base font-semibold">Details</h2>
            <p className="text-[13px] text-muted-foreground">
              The key <span className="font-mono font-semibold">{project.key}</span> is part of
              every issue number, so it cannot be changed.
            </p>
          </div>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Project name"
            value={name}
            disabled={locked}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <TextareaField
            label="Description"
            value={description}
            disabled={locked}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="settings-status">Status</Label>
              <SelectField
                id="settings-status"
                value={status}
                disabled={locked}
                onValueChange={(v) => setStatus(v as ProjectStatus)}
                options={PROJECT_STATUSES.map((s) => ({
                  value: s,
                  label: PROJECT_STATUS_LABELS[s],
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-priority">Priority</Label>
              <SelectField
                id="settings-priority"
                value={priority}
                disabled={locked}
                onValueChange={(v) => setPriority(v as ProjectPriority)}
                options={PROJECT_PRIORITIES.map((p) => ({
                  value: p,
                  label: PROJECT_PRIORITY_LABELS[p],
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-visibility">Who can see it</Label>
              <SelectField
                id="settings-visibility"
                value={visibility}
                disabled={locked}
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
            {visibility === 'private' && project.visibility === 'public' && (
              <> People who are not in it lose access when you save.</>
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settings-start">Start date</Label>
              <DatePicker
                id="settings-start"
                clearable
                value={startDate}
                disabled={locked}
                onChange={setStartDate}
              />
              {errors.startDate && <p className="text-[13px] text-danger">{errors.startDate}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-target">Target date</Label>
              <DatePicker
                id="settings-target"
                clearable
                value={targetDate}
                disabled={locked}
                onChange={setTargetDate}
              />
              {errors.targetDate && <p className="text-[13px] text-danger">{errors.targetDate}</p>}
            </div>
          </div>

          {project.access.canChangeOwner && (
            <div className="space-y-1.5">
              <Label htmlFor="settings-done-open">Done with open children</Label>
              <SelectField
                id="settings-done-open"
                value={allowDone}
                disabled={locked}
                onValueChange={setAllowDone}
                options={[
                  { value: 'no', label: 'Not allowed (recommended)' },
                  { value: 'yes', label: 'Allowed' },
                ]}
              />
              <p className="text-[13px] text-muted-foreground">
                When not allowed, an epic or task cannot be marked Done while it still has open
                stories, tasks or subtasks.
              </p>
            </div>
          )}

          {project.access.canChangeOwner && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="settings-review">Review stage</Label>
                <SelectField
                  id="settings-review"
                  value={reviewStage}
                  disabled={locked}
                  onValueChange={setReviewStage}
                  options={[
                    { value: 'on', label: 'On (Done needs an approval)' },
                    { value: 'off', label: 'Off (skip In Review)' },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settings-testing">Testing stage</Label>
                <SelectField
                  id="settings-testing"
                  value={testingStage}
                  disabled={locked}
                  onValueChange={setTestingStage}
                  options={[
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off (skip Testing)' },
                  ]}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="settings-self-approval">Approving your own work</Label>
                <SelectField
                  id="settings-self-approval"
                  value={selfApproval}
                  disabled={locked}
                  onValueChange={setSelfApproval}
                  options={[
                    { value: 'no', label: 'Not allowed (someone else must approve)' },
                    { value: 'yes', label: 'Allowed (marked on the review history)' },
                  ]}
                />
                <p className="text-[13px] text-muted-foreground">
                  New projects start with review and testing on. Projects that already existed keep
                  the setting they had.
                </p>
              </div>
            </div>
          )}

          {!locked && (
            <div className="grid gap-5 sm:grid-cols-2">
              {project.access.canChangeOwner ? (
                <PersonField
                  label="Owner"
                  value={owner}
                  clearable={false}
                  onChange={setOwner}
                  isDisabled={eligible}
                  error={errors.ownerId}
                />
              ) : (
                <div className="space-y-1.5">
                  <Label>Owner</Label>
                  <p className="rounded-input border border-border px-3 py-2 text-[13px] font-semibold">
                    {project.owner?.name ?? 'No owner'}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    Only an owner or admin can hand the project to someone else.
                  </p>
                </div>
              )}
              <PersonField
                label="Manager"
                value={manager}
                onChange={setManager}
                isDisabled={eligible}
                error={errors.managerId}
              />
            </div>
          )}

          {!locked && (
            <div className="flex justify-end">
              <Button type="submit" loading={pending}>
                Save changes
              </Button>
            </div>
          )}
        </form>
      </Card>

      {project.access.canArchive && (
        <Card variant="default">
          <div className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="max-w-xl">
              <h2 className="text-base font-semibold">
                {archived ? 'Restore project' : 'Archive project'}
              </h2>
              <p className="text-[13px] text-muted-foreground">
                {archived
                  ? 'Bring it back to the project list and make it editable again.'
                  : 'Archived projects leave the project list and become read-only. Nothing is deleted, and you can restore it at any time.'}
              </p>
            </div>
            {archived ? (
              <Button
                variant="secondary"
                loading={restoring}
                onClick={async () => {
                  setRestoring(true);
                  try {
                    cache.set(await projectsApi.unarchive(organization.id, project.id));
                    toast.success('Project restored');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Something went wrong');
                  } finally {
                    setRestoring(false);
                  }
                }}
              >
                <ArchiveRestore className="size-4" aria-hidden /> Restore project
              </Button>
            ) : (
              <Button variant="destructive-ghost" onClick={() => setConfirmArchive(true)}>
                <Archive className="size-4" aria-hidden /> Archive project
              </Button>
            )}
          </div>
          <ConfirmationDialog
            open={confirmArchive}
            onOpenChange={setConfirmArchive}
            title={`Archive ${project.name}?`}
            description="It leaves the project list and becomes read-only. You can restore it later."
            confirmLabel="Archive project"
            onConfirm={async () => {
              cache.set(await projectsApi.archive(organization.id, project.id));
              toast.success('Project archived');
            }}
          />
        </Card>
      )}
      <SaveAsTemplateCard project={project} />
    </div>
  );
}
