'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { loginSchema, type LoginInput } from '@work/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/text-field';
import { authApi } from '@/features/auth/api';
import { applyApiError } from '@/features/auth/form-errors';
import { ME_KEY } from '@/features/auth/hooks';
import { ApiError } from '@/lib/api-client';

/** Only follow same-site paths, never an address from the query string. */
const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : '/');

export function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const nextPath = safeNext(useSearchParams().get('next'));
  const [formError, setFormError] = useState<string>();
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const { register, handleSubmit, setError, getValues, formState } = form;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    setUnverified(false);
    setResent(false);
    try {
      const user = await authApi.login(values);
      queryClient.setQueryData(ME_KEY, user);
      router.replace(nextPath);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') setUnverified(true);
      else setFormError(applyApiError(err, setError));
    }
  });

  async function resend() {
    try {
      await authApi.resendVerification({ email: getValues('email') });
      setResent(true);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
        <p className="text-[13px] text-muted-foreground">
          Welcome back. Enter your details to continue.
        </p>
      </div>

      {formError && <Alert variant="error">{formError}</Alert>}
      {unverified && (
        <Alert variant={resent ? 'success' : 'info'}>
          {resent ? (
            <p>We sent a new confirmation link. Check your inbox.</p>
          ) : (
            <>
              <p>
                Confirm your email address before signing in. We sent you a link when you
                registered.
              </p>
              <Button type="button" variant="secondary" size="sm" onClick={resend}>
                Send a new link
              </Button>
            </>
          )}
        </Alert>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <div className="text-right text-sm">
          <Link href="/forgot-password" className="text-link underline-offset-4 hover:underline">
            Forgot your password?
          </Link>
        </div>
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>
          Sign in
        </Button>
      </form>

      <p className="text-[13px] text-muted-foreground">
        New here?{' '}
        <Link href="/register" className="text-link underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
