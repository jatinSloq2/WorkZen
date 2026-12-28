'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput } from '@work/shared';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/text-field';
import { authApi } from '@/features/auth/api';
import { GoogleButton } from '@/features/auth/google-button';
import { applyApiError } from '@/features/auth/form-errors';
import { ApiError } from '@/lib/api-client';

function RegisterForm() {
  const emailHint = useSearchParams().get('email') ?? '';
  const [formError, setFormError] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const [resent, setResent] = useState(false);

  const { register, handleSubmit, setError, formState } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: emailHint, password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      await authApi.register(values);
      setSentTo(values.email);
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  async function resend() {
    if (!sentTo) return;
    try {
      await authApi.resendVerification({ email: sentTo });
      setResent(true);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">Check your email</h1>
          <p className="text-[13px] text-muted-foreground">
            We sent a confirmation link to{' '}
            <span className="font-medium text-foreground">{sentTo}</span>. It works once and expires
            in 24 hours.
          </p>
        </div>
        {formError && <Alert variant="error">{formError}</Alert>}
        {resent && <Alert variant="success">We sent a new link.</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={resend}>
            Send a new link
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/login">Back to sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
        <p className="text-[13px] text-muted-foreground">
          Start with your details. You can set up your organization next.
        </p>
      </div>
      {formError && <Alert variant="error">{formError}</Alert>}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <TextField
          label="Full name"
          autoComplete="name"
          autoFocus
          error={formState.errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Work email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          hint="At least 10 characters. A few unrelated words work well."
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>
          Create account
        </Button>
      </form>
      <GoogleButton label="Sign up with Google" />
      <p className="text-[13px] text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="text-link underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
