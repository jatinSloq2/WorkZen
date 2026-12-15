'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  createOrganizationSchema,
  type CreateOrganizationForm,
  type CreateOrganizationInput,
} from '@work/shared';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Combobox } from '@/components/ui/combobox';
import { applyApiError } from '@/features/auth/form-errors';
import { organizationsApi } from '@/features/organizations/api';
import { ORGS_KEY, rememberWorkspace, useOrganizations } from '@/features/organizations/hooks';
import { browserTimezone, timezoneOptions } from '@/lib/format';

export default function NewWorkspacePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: orgs } = useOrganizations();
  const [formError, setFormError] = useState<string>();
  const zones = useMemo(() => timezoneOptions(), []);
  const first = (orgs?.length ?? 0) === 0;

  const { register, handleSubmit, setError, watch, setValue, formState } = useForm<
    CreateOrganizationForm,
    unknown,
    CreateOrganizationInput
  >({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: { name: '', slug: undefined, timezone: browserTimezone() },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const org = await organizationsApi.create({ ...values, slug: values.slug || undefined });
      await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
      rememberWorkspace(org.slug);
      router.replace(`/w/${org.slug}`);
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <PageContainer className="max-w-xl">
      <PageHeader
        title={first ? 'Create your workspace' : 'New workspace'}
        description="A workspace holds your projects, people and work. You become its owner."
      />
      <Card variant="neo">
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {formError && <Alert variant="error">{formError}</Alert>}
            <TextField
              label="Workspace name"
              autoFocus
              autoComplete="organization"
              error={formState.errors.name?.message}
              {...register('name')}
            />
            <TextField
              label="Address (optional)"
              hint="Lowercase letters, numbers and hyphens. We pick one from the name if you leave it empty."
              error={formState.errors.slug?.message}
              {...register('slug', { setValueAs: (v: string) => (v ? v : undefined) })}
            />
            <div className="space-y-1.5">
              <Label htmlFor="timezone">Time zone</Label>
              <Combobox
                id="timezone"
                value={watch('timezone') ?? ''}
                onValueChange={(v) => setValue('timezone', v, { shouldDirty: true })}
                options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))}
                searchPlaceholder="Search time zones"
                invalid={Boolean(formState.errors.timezone)}
              />
              <p className="text-[13px] text-muted-foreground">
                Deadlines and reports use this zone for everyone.
              </p>
            </div>
            <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>
              Create workspace
            </Button>
          </form>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
