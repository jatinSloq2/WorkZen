'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ROLE_LABELS,
  ROLE_SUMMARIES,
  ROLES,
  updateOrganizationSchema,
  type UpdateOrganizationInput,
} from '@work/shared';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Combobox } from '@/components/ui/combobox';
import { ApiKeysLinkCard } from '@/features/api-keys/settings-link-card';
import { applyApiError } from '@/features/auth/form-errors';
import { membersApi } from '@/features/members/api';
import { RoleBadge } from '@/features/members/role-badge';
import { organizationsApi } from '@/features/organizations/api';
import { ORGS_KEY } from '@/features/organizations/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { timezoneOptions } from '@/lib/format';

function GeneralCard() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const editable = can('org.settings');
  const [formError, setFormError] = useState<string>();
  const zones = useMemo(() => {
    const all = timezoneOptions();
    return all.includes(organization.timezone) ? all : [organization.timezone, ...all];
  }, [organization.timezone]);

  const { register, handleSubmit, setError, reset, watch, setValue, formState } =
    useForm<UpdateOrganizationInput>({
      resolver: zodResolver(updateOrganizationSchema),
      defaultValues: { name: organization.name, timezone: organization.timezone },
    });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const updated = await organizationsApi.update(organization.id, values);
      await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
      reset({ name: updated.name, timezone: updated.timezone });
      toast.success('Settings saved');
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>General</CardTitle>
        <CardDescription>
          The time zone decides which day a deadline falls on for everyone in the workspace.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="max-w-md space-y-4" noValidate>
          {!editable && (
            <Alert variant="info">Only owners and admins can change these settings.</Alert>
          )}
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Workspace name"
            disabled={!editable}
            error={formState.errors.name?.message}
            {...register('name')}
          />
          <TextField
            label="Address"
            value={organization.slug}
            readOnly
            disabled
            hint="The address can’t be changed yet."
            onChange={() => undefined}
          />
          <div className="space-y-1.5">
            <Label htmlFor="timezone">Time zone</Label>
            <Combobox
              id="timezone"
              disabled={!editable}
              value={watch('timezone') ?? ''}
              onValueChange={(v) => setValue('timezone', v, { shouldDirty: true })}
              options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))}
              searchPlaceholder="Search time zones"
              invalid={Boolean(formState.errors.timezone)}
            />
            {formState.errors.timezone && (
              <p className="text-[13px] text-danger">{formState.errors.timezone.message}</p>
            )}
          </div>
          {editable && (
            <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
              Save changes
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function RolesCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Roles</CardTitle>
        <CardDescription>
          What each role is for. Only the owner can make someone an admin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="divide-y divide-divider">
          {ROLES.map((r) => (
            <div
              key={r}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
            >
              <dt className="w-28 shrink-0">
                <RoleBadge role={r} />
              </dt>
              <dd className="text-[13px] text-muted-foreground">{ROLE_SUMMARIES[r]}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function LeaveCard() {
  const { organization } = useOrg();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const leave = useMutation({
    mutationFn: () => membersApi.remove(organization.id, organization.memberId),
    onSuccess: async () => {
      toast.success(`You left ${organization.name}`);
      await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
      router.replace('/');
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Leave this workspace</CardTitle>
        <CardDescription>
          {organization.role === 'owner'
            ? `You are the owner. Transfer ownership from the Members page before you can leave. Your role: ${ROLE_LABELS.owner}.`
            : 'You lose access until someone invites you again.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          variant="destructive"
          disabled={organization.role === 'owner'}
          onClick={() => setOpen(true)}
        >
          Leave workspace
        </Button>
      </CardContent>
      <ConfirmationDialog
        open={open}
        onOpenChange={setOpen}
        title={`Leave ${organization.name}?`}
        description="You lose access to this workspace until someone invites you again."
        confirmLabel="Leave workspace"
        onConfirm={() => leave.mutateAsync()}
      />
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Settings" description="Workspace details and roles." />
      <GeneralCard />
      <RolesCard />
      <ApiKeysLinkCard />
      <LeaveCard />
    </PageContainer>
  );
}
