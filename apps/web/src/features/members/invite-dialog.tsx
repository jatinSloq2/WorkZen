'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  assignableRoles,
  inviteMemberSchema,
  ROLE_SUMMARIES,
  ROLE_LABELS,
  type InviteMemberInput,
} from '@work/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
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
import { invitationsApi } from '@/features/invitations/api';
import { overviewKey } from '@/features/organizations/hooks';
import { useOrg } from '@/features/organizations/org-context';

export function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const roles = assignableRoles(organization.role);
  const [formError, setFormError] = useState<string>();

  const { register, handleSubmit, setError, reset, watch, setValue, formState } =
    useForm<InviteMemberInput>({
      resolver: zodResolver(inviteMemberSchema),
      defaultValues: { email: '', role: roles.includes('employee') ? 'employee' : roles[0] },
    });
  const role = watch('role');

  const invite = useMutation({
    mutationFn: (body: InviteMemberInput) => invitationsApi.invite(organization.id, body),
    onSuccess: (invitation) => {
      toast.success(`Invitation sent to ${invitation.email}`);
      void queryClient.invalidateQueries({ queryKey: ['invitations', organization.id] });
      void queryClient.invalidateQueries({ queryKey: overviewKey(organization.id) });
      reset();
      onOpenChange(false);
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      await invite.mutateAsync(values);
    } catch (err) {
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
          <DialogTitle>Invite a member</DialogTitle>
          <DialogDescription>
            They get an email with a link that works once and expires in 7 days.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Email address"
            type="email"
            autoComplete="off"
            autoFocus
            error={formState.errors.email?.message}
            {...register('email')}
          />
          <div className="space-y-1.5">
            <Label htmlFor="invite-role">Role</Label>
            <SelectField
              id="invite-role"
              value={role}
              onValueChange={(v) =>
                setValue('role', v as InviteMemberInput['role'], { shouldDirty: true })
              }
              options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            />
            <p className="text-[13px] text-muted-foreground">{ROLE_SUMMARIES[role]}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={formState.isSubmitting}>
              Send invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
