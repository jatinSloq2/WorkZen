'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordInput,
  type UpdateProfileInput,
} from '@work/shared';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PasswordField, TextField } from '@/components/text-field';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { authApi } from '@/features/auth/api';
import { applyApiError } from '@/features/auth/form-errors';
import { ME_KEY, useMe } from '@/features/auth/hooks';

function ProfileForm({ name, email }: { name: string; email: string }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string>();
  const { register, handleSubmit, setError, reset, formState } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const user = await authApi.updateProfile(values);
      queryClient.setQueryData(ME_KEY, user);
      reset({ name: user.name });
      toast.success('Profile saved');
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Your name appears on issues, comments and reviews.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="max-w-md space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Full name"
            autoComplete="name"
            error={formState.errors.name?.message}
            {...register('name')}
          />
          <TextField
            label="Email"
            value={email}
            readOnly
            disabled
            hint="Your email address can’t be changed yet."
          />
          <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
            Save changes
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function PasswordForm() {
  const [formError, setFormError] = useState<string>();
  const { register, handleSubmit, setError, reset, formState } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      await authApi.changePassword(values);
      reset();
      toast.success('Password updated. Other devices were signed out.');
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>
          Changing your password signs you out on every other device.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="max-w-md space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            error={formState.errors.currentPassword?.message}
            {...register('currentPassword')}
          />
          <PasswordField
            label="New password"
            autoComplete="new-password"
            hint="At least 10 characters."
            error={formState.errors.newPassword?.message}
            {...register('newPassword')}
          />
          <Button type="submit" loading={formState.isSubmitting}>
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function ProfilePage() {
  const { data: user } = useMe();
  // The form's initial values come from the user, so mount it once the user is known.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(Boolean(user)), [user]);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Profile" description="Your name and sign-in details." />
      {user && ready && <ProfileForm name={user.name} email={user.email} />}
      <PasswordForm />
      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>
            Two-step verification, your signed-in devices and your personal data download.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="secondary">
            <Link href="/profile/security">
              <ShieldCheck className="size-4" aria-hidden /> Open security settings
            </Link>
          </Button>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
