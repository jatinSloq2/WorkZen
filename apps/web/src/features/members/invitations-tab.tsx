'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { canManageRole, type InvitationDto } from '@work/shared';
import { MailPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { Pagination } from '@/components/ui/pagination';
import { invitationsApi } from '@/features/invitations/api';
import { overviewKey } from '@/features/organizations/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { formatDate } from '@/lib/format';
import { RoleBadge } from './role-badge';

export function InvitationsTab({ onInvite }: { onInvite: () => void }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState<InvitationDto | null>(null);

  const invitations = useQuery({
    queryKey: ['invitations', organization.id, page],
    queryFn: () => invitationsApi.list(organization.id, page),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['invitations', organization.id] });
    void queryClient.invalidateQueries({ queryKey: overviewKey(organization.id) });
  };

  const resend = useMutation({
    mutationFn: (i: InvitationDto) => invitationsApi.resend(organization.id, i.id),
    onSuccess: (i) => {
      toast.success(`Invitation resent to ${i.email}`);
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Something went wrong'),
  });

  const columns: Column<InvitationDto>[] = [
    {
      key: 'email',
      header: 'Email',
      cell: (i) => <span className="font-semibold">{i.email}</span>,
    },
    { key: 'role', header: 'Role', cell: (i) => <RoleBadge role={i.role} /> },
    {
      key: 'status',
      header: 'Status',
      cell: (i) =>
        i.status === 'pending' ? (
          <Badge tone="info">Pending</Badge>
        ) : (
          <Badge tone="warning">Expired</Badge>
        ),
    },
    {
      key: 'invitedBy',
      header: 'Invited by',
      hideBelow: 'lg',
      cell: (i) => i.invitedBy?.name ?? <span className="text-subtle">Former member</span>,
    },
    {
      key: 'expires',
      header: 'Expires',
      hideBelow: 'md',
      cell: (i) => (
        <span className="tabular-nums">{formatDate(i.expiresAt, organization.timezone)}</span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (i) =>
        canManageRole(organization.role, i.role) ? (
          <div className="flex justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => resend.mutate(i)}
              loading={resend.isPending && resend.variables?.id === i.id}
              aria-label={`Resend invitation to ${i.email}`}
            >
              Resend
            </Button>
            <Button
              variant="destructive-ghost"
              size="sm"
              onClick={() => setRevoking(i)}
              aria-label={`Revoke invitation to ${i.email}`}
            >
              Revoke
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <>
      {invitations.isError ? (
        <EmptyState
          title="We couldn’t load the invitations"
          action={<Button onClick={() => invitations.refetch()}>Try again</Button>}
        />
      ) : (
        <DataTable
          caption="Open invitations"
          columns={columns}
          rows={invitations.data?.items ?? []}
          getRowId={(i) => i.id}
          loading={invitations.isPending}
          skeletonRows={3}
          empty={
            <EmptyState
              icon={MailPlus}
              title="No open invitations"
              description="Invite teammates by email. Pending and expired invitations show up here."
              action={<Button onClick={onInvite}>Invite a member</Button>}
            />
          }
        />
      )}
      {invitations.data && (
        <Pagination
          page={page}
          pageSize={25}
          total={invitations.data.total}
          onPageChange={setPage}
        />
      )}
      <ConfirmationDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`Revoke the invitation to ${revoking?.email}?`}
        description="The link in their email stops working. You can invite them again."
        confirmLabel="Revoke invitation"
        onConfirm={async () => {
          await invitationsApi.revoke(organization.id, revoking!.id);
          toast.success('Invitation revoked');
          refresh();
        }}
      />
    </>
  );
}
