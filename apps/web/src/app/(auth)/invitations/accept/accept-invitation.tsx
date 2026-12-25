'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_LABELS, ROLE_SUMMARIES } from '@work/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/layout/states';
import { useMe, useSignOut } from '@/features/auth/hooks';
import { invitationsApi } from '@/features/invitations/api';
import { ORGS_KEY, rememberWorkspace } from '@/features/organizations/hooks';
import { ApiError } from '@/lib/api-client';

export function AcceptInvitation() {
  const token = useSearchParams().get('token');
  const router = useRouter();
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const { data: user, isPending: userPending } = useMe();

  const preview = useQuery({
    queryKey: ['invitation-preview', token],
    queryFn: () => invitationsApi.preview(token!),
    enabled: Boolean(token),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () => invitationsApi.accept(token!),
    onSuccess: async (org) => {
      await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
      rememberWorkspace(org.slug);
      router.replace(`/w/${org.slug}`);
    },
  });

  if (!token || preview.isError) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">This invitation can’t be used</h1>
          <p className="text-[13px] text-muted-foreground">
            Invitation links work once and expire after 7 days. Ask the person who invited you to
            send a new one.
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href="/">Go to Workhuddle</Link>
        </Button>
      </div>
    );
  }
  if (preview.isPending || userPending) return <LoadingState label="Checking your invitation" />;

  const invite = preview.data;
  const here = `/invitations/accept?token=${encodeURIComponent(token)}`;
  const mismatch = user && user.email !== invite.email;
  const error =
    accept.error instanceof ApiError
      ? accept.error.message
      : accept.error
        ? 'Something went wrong. Try again.'
        : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Join {invite.organizationName}</h1>
        <p className="text-[13px] text-muted-foreground">
          {invite.inviterName ?? 'Someone'} invited <strong>{invite.email}</strong> to join as{' '}
          <strong>{ROLE_LABELS[invite.role]}</strong>. {ROLE_SUMMARIES[invite.role]}
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {!user && (
        <div className="space-y-3">
          <p className="text-[13px] text-muted-foreground">
            Use the account for {invite.email} to accept.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={`/login?next=${encodeURIComponent(here)}`}>Sign in</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={`/register?email=${encodeURIComponent(invite.email)}`}>
                Create account
              </Link>
            </Button>
          </div>
          <p className="text-xs text-subtle">
            New here? After you confirm your email, open this invitation link again.
          </p>
        </div>
      )}

      {user && mismatch && (
        <div className="space-y-3">
          <Alert variant="warning">
            You are signed in as {user.email}, but this invitation is for {invite.email}.
          </Alert>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out and switch account
          </Button>
        </div>
      )}

      {user && !mismatch && (
        <Button onClick={() => accept.mutate()} loading={accept.isPending}>
          Accept invitation
        </Button>
      )}
    </div>
  );
}
