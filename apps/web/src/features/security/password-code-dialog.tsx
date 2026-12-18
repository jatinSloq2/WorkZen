'use client';

import { useState } from 'react';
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

/**
 * Disabling two-step verification and making new recovery codes both ask for the password and a
 * code, so a borrowed, unlocked session is not enough. A recovery code is accepted as the code.
 */
export function PasswordCodeDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  destructive,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  destructive?: boolean;
  onSubmit: (input: { password: string; code: string }) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<{ password?: string; code?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  function close(next: boolean) {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setPassword('');
      setCode('');
      setErrors({});
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await onSubmit({ password, code: code.trim() });
      close(false);
    } catch (err) {
      if (err instanceof ApiError) {
        const password = err.fieldErrors?.password?.[0];
        const code = err.fieldErrors?.code?.[0];
        setErrors(password || code ? { password, code } : { form: err.message });
      } else setErrors({ form: 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {errors.form && <Alert variant="error">{errors.form}</Alert>}
        <form onSubmit={submit} className="space-y-4" noValidate>
          <PasswordField
            label="Your password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            autoFocus
          />
          <TextField
            label="Authentication code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            spellCheck={false}
            hint="The 6-digit code from your app, or a recovery code. If you just used your app’s code, wait for the next one."
            error={errors.code}
          />
          <Button
            type="submit"
            variant={destructive ? 'destructive' : 'primary'}
            className="w-full"
            loading={busy}
            disabled={!password || code.trim().length < 6}
          >
            {submitLabel}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
