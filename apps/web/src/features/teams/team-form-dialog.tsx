'use client';

import { useMutation } from '@tanstack/react-query';
import {
  createTeamSchema,
  updateTeamSchema,
  type CreateTeamForm,
  type CreateTeamInput,
  type TeamDetailDto,
  type UpdateTeamForm,
} from '@work/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { TextareaField, TextField } from '@/components/text-field';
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
import { applyApiError } from '@/features/auth/form-errors';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { teamsApi } from './api';
import { useDepartments, useRefreshTeams } from './hooks';

type Values = { name: string; description: string; departmentId: string };

/**
 * Creates a team, or edits one. A team lead editing their own team can change only the
 * description, so the name and department fields are switched off for them.
 */
export function TeamFormDialog({
  open,
  onOpenChange,
  team,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing. */
  team?: TeamDetailDto;
}) {
  const { organization } = useOrg();
  const router = useRouter();
  const refresh = useRefreshTeams(organization.id);
  const departments = useDepartments(organization.id);
  const [formError, setFormError] = useState<string>();
  const editing = Boolean(team);
  const limited = editing && !team!.canAdminister;

  const { register, handleSubmit, setError, reset, watch, setValue, formState } = useForm<Values>({
    defaultValues: {
      name: team?.name ?? '',
      description: team?.description ?? '',
      departmentId: team?.department?.id ?? '',
    },
  });

  const save = useMutation({
    mutationFn: async (v: Values) => {
      // The shared schema is the source of truth for what the API accepts.
      const body = {
        name: v.name,
        description: v.description,
        departmentId: v.departmentId === '' ? null : v.departmentId,
      };
      if (!team) {
        const parsed = createTeamSchema.safeParse(body satisfies CreateTeamForm);
        if (!parsed.success) throw parsed.error;
        return teamsApi.create(organization.id, parsed.data as CreateTeamInput);
      }
      const parsed = updateTeamSchema.safeParse(
        (limited ? { description: v.description } : body) satisfies UpdateTeamForm,
      );
      if (!parsed.success) throw parsed.error;
      return teamsApi.update(organization.id, team.id, parsed.data);
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const saved = await save.mutateAsync(values);
      refresh();
      onOpenChange(false);
      if (editing) {
        toast.success('Team updated');
      } else {
        toast.success(`${saved.name} created. Add its people next`);
        router.push(workspacePath(organization.slug, `/teams/${saved.id}`));
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        const issues = (err as { issues: { path: (string | number)[]; message: string }[] }).issues;
        for (const issue of issues) {
          const field = String(issue.path[0] ?? 'name') as keyof Values;
          setError(field, { message: issue.message });
        }
        return;
      }
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          reset();
          setFormError(undefined);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit team' : 'New team'}</DialogTitle>
          <DialogDescription>
            {limited
              ? 'As a team lead you can change the description. An owner or admin can rename or move the team.'
              : 'A team is a group of people who work together. A person can be in several teams.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Team name"
            autoFocus={!limited}
            disabled={limited}
            error={formState.errors.name?.message}
            {...register('name')}
          />
          <TextareaField
            label="Description (optional)"
            hint="What this team is responsible for."
            autoFocus={limited}
            error={formState.errors.description?.message}
            {...register('description')}
          />
          <div className="space-y-1.5">
            <Label htmlFor="team-department">Department (optional)</Label>
            <SelectField
              id="team-department"
              disabled={limited}
              value={watch('departmentId')}
              onValueChange={(v) => setValue('departmentId', v, { shouldDirty: true })}
              options={[
                { value: '', label: 'No department' },
                ...(departments.data?.items ?? []).map((d) => ({ value: d.id, label: d.name })),
              ]}
            />
            {formState.errors.departmentId?.message && (
              <p className="text-[13px] text-danger">{formState.errors.departmentId.message}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={formState.isSubmitting}>
              {editing ? 'Save changes' : 'Create team'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
