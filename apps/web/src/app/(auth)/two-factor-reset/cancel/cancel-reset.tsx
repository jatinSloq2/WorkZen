'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { membersApi } from '@/features/members/api';

/**
 * The email link asks for a click before it does anything, so mail scanners that open links
 * cannot spend the single-use token.
 */
export function CancelReset() {
  const token = useSearchParams().get('token');
  const cancel = useMutation({ mutationFn: (t: string) => membersApi.cancelTwoFactorResetByToken(t) });

  if (cancel.isSuccess) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">The reset was cancelled</h1>
          <p className="text-[13px] text-muted-foreground">
            Nothing about your account changed. If you did not expect this request, change your
            password and tell your workspace admin.
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href="/">Go to Work</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Cancel the two-factor reset</h1>
        <p className="text-[13px] text-muted-foreground">
          Someone asked to remove two-factor authentication from your account. Confirm to cancel
          the request. Nothing has changed yet.
        </p>
      </div>
      {(!token || cancel.isError) && (
        <Alert variant="error">
          This link is not valid or was already used. If the request is still waiting, signing in
          with your authenticator app also cancels it.
        </Alert>
      )}
      {token && !cancel.isError && (
        <Button loading={cancel.isPending} onClick={() => cancel.mutate(token)}>
          Cancel the reset
        </Button>
      )}
    </div>
  );
}
