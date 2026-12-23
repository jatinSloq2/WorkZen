'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/page';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { platformApi } from './api';
import { QueryBoundary } from './platform-shell';

const KEY = ['platform', 'mail'] as const;

const RESULTS: Record<string, string> = {
  connected: 'Gmail is connected. Send a test email to check it.',
  cancelled: 'Google sign-in was cancelled.',
  expired: 'That sign-in expired. Try again.',
  noscope: 'Permission to send email was not granted. Connect again and allow it.',
  failed: 'Google did not return a usable sign-in. Try again.',
};

export function MailScreen() {
  const client = useQueryClient();
  const result = useSearchParams().get('result') ?? '';
  const query = useQuery({ queryKey: KEY, queryFn: platformApi.mail, retry: false });
  const connect = useMutation({
    mutationFn: platformApi.mailConnect,
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const test = useMutation({ mutationFn: platformApi.mailTest });
  const disconnect = useMutation({
    mutationFn: platformApi.mailDisconnect,
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
  const error = connect.error ?? test.error ?? disconnect.error;
  const mail = query.data;

  return (
    <>
      <PageHeader title="Platform email" description="The Google account that sends verification, reset and notification emails." />
      {RESULTS[result] && (
        <Alert variant={result === 'connected' ? 'info' : 'warning'}>
          <p>{RESULTS[result]}</p>
        </Alert>
      )}
      <QueryBoundary query={query}>
        {mail && (
          <div className="space-y-3 rounded-card border border-border bg-surface p-4 text-[13px]">
            <p>
              {mail.email
                ? `Sending as ${mail.email} (connected by ${mail.connectedBy}).`
                : 'No Google account connected. Email uses the SMTP settings.'}
            </p>
            {!mail.configured && (
              <p>
                Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API. Authorised redirect URI:{' '}
                <code className="break-all">{mail.redirectUri}</code>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!mail.configured || connect.isPending} onClick={() => connect.mutate()}>
                {mail.email ? 'Connect a different account' : 'Connect Google account'}
              </Button>
              <Button size="sm" variant="secondary" disabled={test.isPending} onClick={() => test.mutate()}>
                Send test email
              </Button>
              {mail.email && (
                <Button size="sm" variant="secondary" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
                  Disconnect
                </Button>
              )}
            </div>
            {test.isSuccess && <p role="status">Test email sent to your address.</p>}
          </div>
        )}
      </QueryBoundary>
      {error && (
        <Alert variant="error">
          <p>{error.message}</p>
        </Alert>
      )}
    </>
  );
}
