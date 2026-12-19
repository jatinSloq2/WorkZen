'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { notificationsApi } from '@/features/notifications/api';

/**
 * The link asks for a click before it does anything, so mail scanners that open links
 * cannot spend the single-use token.
 */
export function Unsubscribe() {
  const token = useSearchParams().get('token');
  const unsubscribe = useMutation({ mutationFn: (t: string) => notificationsApi.unsubscribe(t) });

  if (unsubscribe.isSuccess) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">You are unsubscribed</h1>
          <p className="text-[13px] text-muted-foreground">
            {unsubscribe.data.label} will no longer be sent by email. You can change this any time
            in your notification settings.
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
        <h1 className="text-2xl font-bold tracking-tight">Unsubscribe from these emails</h1>
        <p className="text-[13px] text-muted-foreground">
          Confirm to stop this kind of email. You will still see everything in your inbox.
        </p>
      </div>
      {(!token || unsubscribe.isError) && (
        <Alert variant="error">
          This link is not valid or was already used. You can change email settings from the
          notification settings in your workspace.
        </Alert>
      )}
      {token && !unsubscribe.isError && (
        <Button loading={unsubscribe.isPending} onClick={() => unsubscribe.mutate(token)}>
          Unsubscribe
        </Button>
      )}
    </div>
  );
}
