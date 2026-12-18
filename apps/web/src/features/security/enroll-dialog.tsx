'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { TwoFactorEnrollmentDto } from '@work/shared';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PasswordField, TextField } from '@/components/text-field';
import { ApiError } from '@/lib/api-client';
import { securityApi } from './api';
import { RecoveryCodesPanel } from './recovery-codes-panel';

export const TWO_FACTOR_KEY = ['two-factor'] as const;
export const SESSIONS_KEY = ['sessions'] as const;

const message = (err: unknown) =>
  err instanceof ApiError ? (err.fieldErrors?.password?.[0] ?? err.fieldErrors?.code?.[0] ?? err.message) : 'Something went wrong. Try again.';

/** Drawn in the browser, so the secret is never sent to a QR service. */
function QrCode({ value }: { value: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    import('qrcode')
      .then((m) => m.toDataURL(value, { margin: 1, width: 192, errorCorrectionLevel: 'M' }))
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(undefined));
    return () => {
      live = false;
    };
  }, [value]);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      width={192}
      height={192}
      alt="QR code. Scan it with your authenticator app."
      className="rounded-card border-2 border-border-strong bg-white"
    />
  ) : (
    <div className="size-48 rounded-card border-2 border-border bg-surface" aria-hidden />
  );
}

type Step = 'password' | 'scan' | 'codes';

export function EnrollDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [enrollment, setEnrollment] = useState<TwoFactorEnrollmentDto>();
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  function reset() {
    setStep('password');
    setPassword('');
    setCode('');
    setEnrollment(undefined);
    setCodes([]);
    setSaved(false);
    setError(undefined);
    setBusy(false);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      setEnrollment(await securityApi.startEnrollment(password));
      setPassword('');
      setStep('scan');
    });
  };

  const confirm = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      const result = await securityApi.confirmEnrollment(code);
      setCodes(result.recoveryCodes);
      setCode('');
      setStep('codes');
      // Turning it on signed the other devices out, so refresh what the page shows.
      await queryClient.invalidateQueries({ queryKey: TWO_FACTOR_KEY });
      await queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
    });
  };

  const locked = step === 'codes';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (locked && !saved) return; // the codes are shown once: confirm they are saved first
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent hideClose={locked}>
        <DialogHeader>
          <DialogTitle>Turn on two-step verification</DialogTitle>
          <DialogDescription>
            {step === 'password' && 'Confirm your password to start.'}
            {step === 'scan' && 'Scan the code with an authenticator app, then enter the 6-digit code it shows.'}
            {step === 'codes' && 'Two-step verification is on. Keep your recovery codes safe.'}
          </DialogDescription>
        </DialogHeader>

        {error && <Alert variant="error">{error}</Alert>}

        {step === 'password' && (
          <form onSubmit={start} className="space-y-4" noValidate>
            <PasswordField
              label="Your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
            <Button type="submit" className="w-full" loading={busy} disabled={!password}>
              Continue
            </Button>
          </form>
        )}

        {step === 'scan' && enrollment && (
          <form onSubmit={confirm} className="space-y-4" noValidate>
            <div className="flex justify-center">
              <QrCode value={enrollment.otpauthUri} />
            </div>
            <div className="space-y-1">
              <p className="text-[13px] text-muted-foreground">Can’t scan? Enter this key instead:</p>
              <p className="select-all break-all rounded-button border border-border bg-surface px-2 py-1.5 font-mono text-[13px] tracking-wider">
                {enrollment.secret.match(/.{1,4}/g)?.join(' ')}
              </p>
            </div>
            <TextField
              label="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
              placeholder="123456"
              autoFocus
            />
            <Button type="submit" className="w-full" loading={busy} disabled={code.trim().length < 6}>
              Turn on
            </Button>
          </form>
        )}

        {step === 'codes' && (
          <div className="space-y-4">
            <RecoveryCodesPanel codes={codes} />
            <label className="flex items-start gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
                className="mt-0.5 size-4"
              />
              I have saved my recovery codes somewhere safe.
            </label>
            <Button
              type="button"
              className="w-full"
              disabled={!saved}
              onClick={() => {
                onOpenChange(false);
                reset();
              }}
            >
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
