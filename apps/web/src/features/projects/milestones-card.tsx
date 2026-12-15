'use client';

import { createMilestoneSchema, type MilestoneDto, type ProjectDetailDto } from '@work/shared';
import { CheckCircle2, Circle, Flag, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { EmptyState } from '@/components/layout/states';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateOnly } from '@/lib/format';
import { cn } from '@/lib/utils';
import { projectsApi } from './api';
import { useProjectCache } from './hooks';

type Errors = Partial<Record<'name' | 'description' | 'dueDate', string>>;

function MilestoneDialog({
  open,
  onOpenChange,
  project,
  milestone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailDto;
  milestone?: MilestoneDto;
}) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const [name, setName] = useState(milestone?.name ?? '');
  const [description, setDescription] = useState(milestone?.description ?? '');
  const [dueDate, setDueDate] = useState(milestone?.dueDate ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = createMilestoneSchema.safeParse({
      name,
      description,
      dueDate: dueDate || null,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0]) as keyof Errors] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      const updated = milestone
        ? await projectsApi.updateMilestone(organization.id, project.id, milestone.id, parsed.data)
        : await projectsApi.addMilestone(organization.id, project.id, parsed.data);
      cache.set(updated);
      toast.success(milestone ? 'Milestone updated' : 'Milestone added');
      onOpenChange(false);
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{milestone ? 'Edit milestone' : 'New milestone'}</DialogTitle>
          <DialogDescription>
            A checkpoint on the way to the target date, such as “Design approved”.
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
          <TextareaField
            label="Description (optional)"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="space-y-1.5">
            <Label htmlFor="milestone-due">Due date (optional)</Label>
            <DatePicker id="milestone-due" clearable value={dueDate} onChange={setDueDate} />
            {errors.dueDate && <p className="text-[13px] text-danger">{errors.dueDate}</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {milestone ? 'Save milestone' : 'Add milestone'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The project's milestones. Anyone who can see the project sees them; managers can change them. */
export function MilestonesCard({ project }: { project: ProjectDetailDto }) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const editable = project.access.canManage && !project.archivedAt;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<MilestoneDto | null>(null);
  const [deleting, setDeleting] = useState<MilestoneDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function toggle(m: MilestoneDto) {
    setBusy(m.id);
    try {
      cache.set(
        await projectsApi.updateMilestone(organization.id, project.id, m.id, {
          completed: m.completedAt === null,
        }),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  }

  return (
    <BentoCard
      span={8}
      title="Milestones"
      description="Checkpoints, soonest first."
      action={
        editable && (
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden /> Add
          </Button>
        )
      }
    >
      {project.milestones.length === 0 ? (
        <EmptyState
          icon={Flag}
          title="No milestones yet"
          description={editable ? 'Add the checkpoints that mark real progress.' : undefined}
          className="py-6"
        />
      ) : (
        <ul className="divide-y divide-divider rounded-card border border-border">
          {project.milestones.map((m) => {
            const done = m.completedAt !== null;
            return (
              <li key={m.id} className="flex items-start gap-3 px-3 py-3">
                {editable ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={`${m.name}: ${done ? 'completed, press to reopen' : 'press to mark done'}`}
                    disabled={busy === m.id}
                    onClick={() => toggle(m)}
                    className="mt-0.5 shrink-0 rounded-full text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                  >
                    {done ? (
                      <CheckCircle2 className="size-5 text-success" aria-hidden />
                    ) : (
                      <Circle className="size-5" aria-hidden />
                    )}
                  </button>
                ) : done ? (
                  <CheckCircle2
                    className="mt-0.5 size-5 shrink-0 text-success"
                    aria-label="Completed"
                  />
                ) : (
                  <Circle
                    className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                    aria-label="Not done"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      'text-[13px] font-semibold',
                      done && 'text-muted-foreground line-through',
                    )}
                  >
                    {m.name}
                  </p>
                  {m.description && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>
                  )}
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    {m.dueDate ? `Due ${formatDateOnly(m.dueDate)}` : 'No due date'}
                    {m.overdue && <Badge tone="danger">Overdue</Badge>}
                    {done && <Badge tone="success">Done</Badge>}
                  </p>
                </div>
                {editable && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}>
                        <MoreHorizontal className="size-4" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onSelect={() => setEditing(m)}>
                        <Pencil className="size-4" aria-hidden /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem destructive onSelect={() => setDeleting(m)}>
                        <Trash2 className="size-4" aria-hidden /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editable && (
        <>
          <MilestoneDialog
            key={`new-${creating}`}
            open={creating}
            onOpenChange={setCreating}
            project={project}
          />
          {editing && (
            <MilestoneDialog
              key={editing.id}
              open
              onOpenChange={(o) => !o && setEditing(null)}
              project={project}
              milestone={editing}
            />
          )}
          <ConfirmationDialog
            open={deleting !== null}
            onOpenChange={(o) => !o && setDeleting(null)}
            title={`Delete “${deleting?.name}”?`}
            description="The milestone is removed from the project."
            confirmLabel="Delete milestone"
            onConfirm={async () => {
              cache.set(
                await projectsApi.removeMilestone(organization.id, project.id, deleting!.id),
              );
              toast.success('Milestone deleted');
            }}
          />
        </>
      )}
    </BentoCard>
  );
}
