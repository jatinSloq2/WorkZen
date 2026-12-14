'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { newPasswordSchema } from '@work/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField } from '@/components/text-field';
import { authApi } from '@/features/auth/api';
import { applyApiError } from '@/features/auth/form-errors';
import { ApiError } from '@/lib/api-client';

const formSchema = z
  .object({ password: newPasswordSchema, confirm: z.string().min(1, 'Re-enter the password') })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords do not match',
  });
type FormValues = z.infer<typeof formSchema>;

export function ResetPasswordForm() {
  const token = useSearchParams().get('token');
  const [formError, setFormError] = useState<string>();
  const [linkDead, setLinkDead] = useState(false);
  const [done, setDone] = useState(false);

  const { register, handleSubmit, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirm: '' },
  });

  const onSubmit = handleSubmit(async ({ password }) => {
    setFormError(undefined);
    try {
      await authApi.resetPassword({ token: token ?? '', password });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') setLinkDead(true);
      else setFormError(applyApiError(err, setError));
    }
  });

  if (done) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">Password updated</h1>
          <p className="text-sm text-muted-foreground">
            You were signed out everywhere. Sign in with your new password.
          </p>
        </div>
        <Button asChild>
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  if (!token || linkDead) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">This link can’t be used</h1>
          <p className="text-sm text-muted-foreground">
            Reset links work once and expire after an hour. Request a new one to continue.
          </p>
        </div>
        <Button asChild>
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
        <p className="text-sm text-muted-foreground">
          You’ll be signed out of all devices once it’s saved.
        </p>
      </div>
      {formError && <Alert variant="error">{formError}</Alert>}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <PasswordField
          label="New password"
          autoComplete="new-password"
          autoFocus
          hint="At least 10 characters."
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          error={formState.errors.confirm?.message}
          {...register('confirm')}
        />
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>
          Save new password
        </Button>
      </form>
    </div>
  );
}
