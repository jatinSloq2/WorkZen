'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@work/shared';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/text-field';
import { authApi } from '@/features/auth/api';
import { applyApiError } from '@/features/auth/form-errors';

export default function ForgotPasswordPage() {
  const [formError, setFormError] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();

  const { register, handleSubmit, setError, formState } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      await authApi.forgotPassword(values);
      setSentTo(values.email);
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  if (sentTo) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">Check your email</h1>
          <p className="text-[13px] text-muted-foreground">
            If an account exists for <span className="font-medium text-foreground">{sentTo}</span>,
            we sent a link to reset the password. It works once and expires in 1 hour.
          </p>
        </div>
        <Button variant="ghost" asChild>
          <Link href="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Reset your password</h1>
        <p className="text-[13px] text-muted-foreground">
          Enter your email and we’ll send you a link to choose a new password.
        </p>
      </div>
      {formError && <Alert variant="error">{formError}</Alert>}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>
          Send reset link
        </Button>
      </form>
      <p className="text-[13px] text-muted-foreground">
        <Link href="/login" className="text-link underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
