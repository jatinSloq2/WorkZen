'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemberDto } from '@work/shared';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { toast } from 'sonner';
import { membersApi } from './api';

/**
 * Phase 13B. Starts a delayed two-factor reset, or shows the one that is waiting with a cancel
 * button. The person is emailed and can cancel from the link; nothing changes until the time shown.
 */
export function TwoFactorResetDialog({
  member,
  open,
  onOpenChange,
}: {
  member: MemberDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const memberId = member?.id ?? '';
  const key = ['two-factor-reset', organization.id, memberId];

  const state = useQuery({
    queryKey: key,
    queryFn: () => membersApi.twoFactorReset(organization.id, memberId),
    enabled: open && memberId !== '',
    gcTime: 0,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const start = useMutation({
    mutationFn: () => membersApi.startTwoFactorReset(organization.id, memberId),
    onSuccess: async () => {
      toast.success(`${member?.name} was emailed`);
      await refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => membersApi.cancelTwoFactorReset(organization.id, memberId),
    onSuccess: async () => {
      toast.success('The reset was cancelled');
      await refresh();
    },
  });

  const s = state.data;
  const busy = start.isPending || cancel.isPending;
  const error = start.error ?? cancel.error;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent aria-busy={busy}>
        <DialogHeader>
          <DialogTitle>Reset two-factor for {member?.name}</DialogTitle>
          <DialogDescription>
            Use this when they lost their device and their recovery codes.
          </DialogDescription>
        </DialogHeader>

        {state.isPending && <LoadingState label="Checking their two-factor status" />}
        {state.isError && (
          <EmptyState
            title="We couldn’t load this"
            description={state.error instanceof Error ? state.error.message : undefined}
            action={<Button onClick={() => state.refetch()}>Try again</Button>}
          />
        )}

        {s && (
          <div className="mt-4 space-y-4">
            {s.pending ? (
              <Alert variant="warning">
                <p className="font-semibold">A reset is waiting</p>
                <p>
                  {s.pending.requestedBy?.name ?? 'Someone'} asked for it on{' '}
                  {formatDateTime(s.pending.requestedAt, organization.timezone)}. It takes effect on{' '}
                  <strong>{formatDateTime(s.pending.effectiveAt, organization.timezone)}</strong>{' '}
                  unless {member?.name} or an owner or admin cancels it first. Signing in with their
                  second factor also cancels it.
                </p>
              </Alert>
            ) : s.twoFactorEnabled ? (
              <div className="space-y-2 text-[13px]">
                <p>
                  We email {member?.name} at their registered address, saying who asked and when it
                  takes effect, with a “this wasn’t me” link that cancels it.
                </p>
                <p>
                  <strong>Nothing changes for {s.delayHours} hours.</strong> After that, their
                  authenticator and recovery codes are removed and they are signed out everywhere.
                  They can then sign in with their password alone and should turn two-factor on
                  again. This applies to every workspace they belong to, and each one’s audit log
                  records it.
                </p>
              </div>
            ) : (
              <Alert variant="info">{member?.name} has not turned on two-factor, so there is nothing to reset.</Alert>
            )}
            {error && <Alert variant="error">{error instanceof Error ? error.message : 'Something went wrong'}</Alert>}
          </div>
        )}

        <DialogFooter className="mt-6">
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {s?.pending && (
            <Button variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel the reset
            </Button>
          )}
          {s && !s.pending && s.twoFactorEnabled && (
            <Button variant="destructive" loading={start.isPending} onClick={() => start.mutate()}>
              Start reset
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
