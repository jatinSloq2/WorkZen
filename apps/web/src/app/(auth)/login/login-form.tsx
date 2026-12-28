'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  loginSchema,
  twoFactorCodeSchema,
  type LoginInput,
  type TwoFactorChallengeDto,
} from '@work/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/text-field';
import { authApi } from '@/features/auth/api';
import { GoogleButton } from '@/features/auth/google-button';
import { applyApiError } from '@/features/auth/form-errors';
import { ME_KEY } from '@/features/auth/hooks';
import { ApiError } from '@/lib/api-client';
import { busy } from '@/lib/busy';

/** The second step: the code from an authenticator app, or a recovery code. */
function TwoFactorStep({
  challenge,
  onDone,
  onExpired,
}: {
  challenge: TwoFactorChallengeDto;
  onDone: () => void;
  onExpired: () => void;
}) {
  const queryClient = useQueryClient();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = twoFactorCodeSchema.safeParse(code);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const user = await authApi.loginWithCode({
        challengeToken: challenge.challengeToken,
        code: parsed.data,
      });
      queryClient.setQueryData(ME_KEY, user);
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_CHALLENGE') onExpired();
      else setError(err instanceof ApiError ? (err.fieldErrors?.code?.[0] ?? err.message) : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Two-step verification</h1>
        <p className="text-[13px] text-muted-foreground">
          {recovery
            ? 'Enter one of your recovery codes. Each one works once.'
            : 'Enter the 6-digit code from your authenticator app.'}
        </p>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField
          label={recovery ? 'Recovery code' : 'Authentication code'}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          inputMode={recovery ? 'text' : 'numeric'}
          autoFocus
          spellCheck={false}
          placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
        />
        <Button type="submit" className="w-full" loading={busy}>
          Verify and sign in
        </Button>
      </form>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <button
          type="button"
          className="text-link underline-offset-4 hover:underline"
          onClick={() => {
            setRecovery((r) => !r);
            setCode('');
            setError(undefined);
          }}
        >
          {recovery ? 'Use my authenticator app' : 'Use a recovery code'}
        </button>
        <button
          type="button"
          className="text-link underline-offset-4 hover:underline"
          onClick={onExpired}
        >
          Back to sign in
        </button>
      </div>
    </div>
  );
}

/** Only follow same-site paths, never an address from the query string. */
const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : '/');

/**
 * A full page load, not router.replace: the router can still hold the redirect to /login that
 * it cached before the session cookie existed, which left people on this screen.
 */
function enterApp(path: string) {
  busy.block('Opening your workspace…');
  window.location.assign(path);
}

export function LoginForm() {
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const nextPath = safeNext(params.get('next'));
  const google = params.get('google');
  const [formError, setFormError] = useState<string>();
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const [challenge, setChallenge] = useState<TwoFactorChallengeDto>();

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const { register, handleSubmit, setError, getValues, formState } = form;

  // After Google, a person with two-factor on arrives here for the code step.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const token = hash.get('challenge');
    if (!token) return;
    setChallenge({
      twoFactorRequired: true,
      challengeToken: token,
      expiresAt: hash.get('expiresAt') ?? '',
    });
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    setUnverified(false);
    setResent(false);
    try {
      const result = await authApi.login(values);
      if ('twoFactorRequired' in result) {
        setChallenge(result);
        return;
      }
      queryClient.setQueryData(ME_KEY, result.user);
      enterApp(nextPath);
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

  if (challenge) {
    return (
      <TwoFactorStep
        challenge={challenge}
        onDone={() => enterApp(nextPath)}
        onExpired={() => {
          setChallenge(undefined);
          form.setValue('password', '');
        }}
      />
    );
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
      {google === 'confirm' && (
        <Alert variant="info">
          You already have an account. We emailed you a link: open it to connect Google, then sign in
          with Google again.
        </Alert>
      )}
      {(google === 'failed' || google === 'off') && (
        <Alert variant="error">Google sign-in did not work. Try again or use your password.</Alert>
      )}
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

      <GoogleButton label="Sign in with Google" next={nextPath} />

      <p className="text-[13px] text-muted-foreground">
        New here?{' '}
        <Link href="/register" className="text-link underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
