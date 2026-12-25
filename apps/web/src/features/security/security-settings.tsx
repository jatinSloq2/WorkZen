'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionDto } from '@work/shared';
import { Download, Laptop, ShieldCheck, ShieldOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ME_KEY } from '@/features/auth/hooks';
import { ApiError } from '@/lib/api-client';
import { browserTimezone, formatDateTime } from '@/lib/format';
import { securityApi } from './api';
import { EnrollDialog, SESSIONS_KEY, TWO_FACTOR_KEY } from './enroll-dialog';
import { PasswordCodeDialog } from './password-code-dialog';
import { RecoveryCodesPanel } from './recovery-codes-panel';
import { saveBlob } from './download';

const errorText = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Something went wrong. Try again.';

export function TwoFactorCard() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: TWO_FACTOR_KEY, queryFn: securityApi.twoFactorStatus });
  const [enrolling, setEnrolling] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [newCodes, setNewCodes] = useState<string[]>();

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: TWO_FACTOR_KEY });
    await queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
  };
  const enabled = status.data?.enabled ?? false;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Two-step verification</CardTitle>
          {status.data && (
            <Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? 'On' : 'Off'}</Badge>
          )}
        </div>
        <CardDescription>
          Ask for a code from an authenticator app when you sign in, so a stolen password is not
          enough to get into your account.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status.isError && (
          <Alert variant="error">
            We couldn’t load this.{' '}
            <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => status.refetch()}>
              Try again
            </Button>
          </Alert>
        )}
        {status.data && !enabled && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <ShieldOff className="size-4" aria-hidden /> Your account is protected by your
              password only.
            </p>
            <Button onClick={() => setEnrolling(true)}>Turn on</Button>
          </div>
        )}
        {status.data && enabled && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <ShieldCheck className="size-4 text-success" aria-hidden />
              {status.data.enabledAt
                ? `On since ${formatDateTime(status.data.enabledAt, browserTimezone())}. `
                : ''}
              {status.data.recoveryCodesRemaining} of 10 recovery codes left.
            </p>
            {status.data.recoveryCodesRemaining <= 2 && (
              <Alert variant="warning">You are running low on recovery codes. Make new ones.</Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setRegenerating(true)}>
                New recovery codes
              </Button>
              <Button variant="destructive-ghost" onClick={() => setDisabling(true)}>
                Turn off
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <EnrollDialog open={enrolling} onOpenChange={setEnrolling} />

      <PasswordCodeDialog
        open={disabling}
        onOpenChange={setDisabling}
        title="Turn off two-step verification"
        description="Your account will need only a password to sign in. Your other devices will be signed out."
        submitLabel="Turn off"
        destructive
        onSubmit={async (input) => {
          await securityApi.disableTwoFactor(input);
          await refresh();
          toast.success('Two-step verification is off');
        }}
      />

      <PasswordCodeDialog
        open={regenerating}
        onOpenChange={setRegenerating}
        title="Make new recovery codes"
        description="Your old recovery codes stop working as soon as you make new ones."
        submitLabel="Make new codes"
        onSubmit={async (input) => {
          const result = await securityApi.regenerateRecoveryCodes(input);
          setNewCodes(result.recoveryCodes);
          await refresh();
        }}
      />

      <Dialog open={Boolean(newCodes)} onOpenChange={(open) => !open && setNewCodes(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your new recovery codes</DialogTitle>
            <DialogDescription>The old codes no longer work.</DialogDescription>
          </DialogHeader>
          {newCodes && <RecoveryCodesPanel codes={newCodes} />}
          <Button onClick={() => setNewCodes(undefined)}>I’ve saved them</Button>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function SessionsCard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const tz = browserTimezone();
  const sessions = useQuery({ queryKey: SESSIONS_KEY, queryFn: securityApi.sessions });
  const [confirmOthers, setConfirmOthers] = useState(false);

  const revoke = useMutation({
    mutationFn: (s: SessionDto) => securityApi.revokeSession(s.id),
    onSuccess: async (_data, s) => {
      if (s.current) {
        queryClient.clear();
        queryClient.setQueryData(ME_KEY, null);
        router.replace('/login');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
      toast.success('Device signed out');
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const others = (sessions.data ?? []).filter((s) => !s.current).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where you’re signed in</CardTitle>
        <CardDescription>
          If you don’t recognise a device, sign it out and change your password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sessions.isError && (
          <Alert variant="error">
            We couldn’t load your sessions.{' '}
            <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => sessions.refetch()}>
              Try again
            </Button>
          </Alert>
        )}
        <ul className="divide-y divide-border rounded-card border border-border">
          {(sessions.data ?? []).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
              <Laptop className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {s.device}
                  {s.current && <Badge tone="primary">This device</Badge>}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {s.ipAddress ? `${s.ipAddress} · ` : ''}Last active{' '}
                  {formatDateTime(s.lastSeenAt, tz)}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={revoke.isPending && revoke.variables?.id === s.id}
                onClick={() => revoke.mutate(s)}
                aria-label={`Sign out ${s.device}`}
              >
                Sign out
              </Button>
            </li>
          ))}
        </ul>
        {sessions.data && others > 0 && (
          <Button variant="secondary" onClick={() => setConfirmOthers(true)}>
            Sign out everywhere else
          </Button>
        )}
        <ConfirmationDialog
          open={confirmOthers}
          onOpenChange={setConfirmOthers}
          title="Sign out everywhere else?"
          description="Every device except this one will be signed out at once."
          confirmLabel="Sign out other devices"
          onConfirm={async () => {
            await securityApi.revokeOtherSessions();
            await queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
            toast.success('Signed out everywhere else');
          }}
        />
      </CardContent>
    </Card>
  );
}

export function DataExportCard() {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const { blob, filename } = await securityApi.downloadMyData();
      saveBlob(blob, filename);
      toast.success('Your data was downloaded');
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.status === 429
          ? 'You can download your data three times a day. Try again tomorrow.'
          : errorText(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Download your data</CardTitle>
        <CardDescription>
          A JSON file with your profile, memberships, skills, capacity, time off, the comments you
          wrote, the issues you reported or are assigned that you can still see, and your sessions.
          It never includes other people’s details.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="secondary" onClick={download} loading={busy}>
          <Download className="size-4" aria-hidden /> Download my data
        </Button>
      </CardContent>
    </Card>
  );
}
