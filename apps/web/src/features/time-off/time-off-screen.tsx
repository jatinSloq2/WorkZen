'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TIME_OFF_STATUS_LABELS,
  TIME_OFF_TYPE_LABELS,
  type TimeOffDto,
  type TimeOffStatus,
} from '@work/shared';
import { CalendarOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateOnly } from '@/lib/format';
import { timeOffApi, timeOffKey } from './api';
import { RejectDialog } from './reject-dialog';
import { RequestTimeOffDialog } from './request-time-off-dialog';

const statusTone: Record<TimeOffStatus, 'warning' | 'success' | 'danger'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

function dates(e: TimeOffDto) {
  if (e.startDate === e.endDate) {
    return `${formatDateOnly(e.startDate)}${e.halfDay ? ' (half day)' : ''}`;
  }
  return `${formatDateOnly(e.startDate)} to ${formatDateOnly(e.endDate)}`;
}

function QueryError({ what, retry }: { what: string; retry: () => void }) {
  return (
    <Alert variant="error">
      Could not load {what}.{' '}
      <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={retry}>
        Try again
      </Button>
    </Alert>
  );
}

/** Requests I made, and (for approvers) requests waiting for my decision. */
export function TimeOffScreen() {
  const { organization, can } = useOrg();
  const canRequest = can('timeoff.request');
  const canApprove = can('timeoff.approve');
  const queryClient = useQueryClient();
  const [requesting, setRequesting] = useState(false);
  const [cancelling, setCancelling] = useState<TimeOffDto | null>(null);
  const [rejecting, setRejecting] = useState<TimeOffDto | null>(null);
  const [busyId, setBusyId] = useState<string>();

  const mine = useQuery({
    queryKey: [...timeOffKey(organization.id), 'mine'],
    queryFn: () => timeOffApi.list(organization.id, { scope: 'mine' }),
  });
  const review = useQuery({
    queryKey: [...timeOffKey(organization.id), 'review'],
    queryFn: () => timeOffApi.list(organization.id, { scope: 'review', status: 'pending' }),
    enabled: canApprove,
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: timeOffKey(organization.id) });

  async function decide(entry: TimeOffDto, decision: 'approved' | 'rejected') {
    setBusyId(entry.id);
    try {
      await timeOffApi.decide(organization.id, entry.id, { decision });
      toast.success(decision === 'approved' ? 'Time off approved' : 'Time off rejected');
      refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      refresh();
    } finally {
      setBusyId(undefined);
    }
  }

  const mineColumns: Column<TimeOffDto>[] = [
    {
      key: 'dates',
      header: 'Dates',
      cell: (e) => <span className="tabular-nums">{dates(e)}</span>,
    },
    { key: 'type', header: 'Type', hideBelow: 'sm', cell: (e) => TIME_OFF_TYPE_LABELS[e.type] },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => <Badge tone={statusTone[e.status]}>{TIME_OFF_STATUS_LABELS[e.status]}</Badge>,
    },
    {
      key: 'decision',
      header: 'Decided by',
      hideBelow: 'md',
      cell: (e) =>
        e.approver ? (
          <span>
            {e.approver.name}
            {e.decisionNote && (
              <span className="block text-muted-foreground">&ldquo;{e.decisionNote}&rdquo;</span>
            )}
          </span>
        ) : (
          'Waiting'
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (e) =>
        e.canCancel && (
          <Button variant="ghost" size="sm" onClick={() => setCancelling(e)}>
            {e.status === 'pending' ? 'Withdraw' : 'Cancel'}
            <span className="sr-only"> time off {dates(e)}</span>
          </Button>
        ),
    },
  ];

  const reviewColumns: Column<TimeOffDto>[] = [
    {
      key: 'who',
      header: 'Person',
      cell: (e) => <span className="font-semibold">{e.member.name}</span>,
    },
    {
      key: 'dates',
      header: 'Dates',
      cell: (e) => <span className="tabular-nums">{dates(e)}</span>,
    },
    { key: 'type', header: 'Type', hideBelow: 'sm', cell: (e) => TIME_OFF_TYPE_LABELS[e.type] },
    { key: 'reason', header: 'Reason', hideBelow: 'md', cell: (e) => e.reason ?? '' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (e) =>
        e.canDecide && (
          <span className="flex justify-end gap-1">
            <Button size="sm" disabled={busyId === e.id} onClick={() => void decide(e, 'approved')}>
              Approve<span className="sr-only"> {e.member.name}</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busyId === e.id}
              onClick={() => setRejecting(e)}
            >
              Reject<span className="sr-only"> {e.member.name}</span>
            </Button>
          </span>
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Time off"
        description="Approved time off lowers available hours in Workload. It is not leave management: there are no balances."
        actions={
          canRequest && (
            <Button onClick={() => setRequesting(true)}>
              <Plus className="size-4" aria-hidden /> Request time off
            </Button>
          )
        }
      />

      {canApprove && (
        <section aria-labelledby="timeoff-review" className="mb-8">
          <h2 id="timeoff-review" className="mb-3 text-[15px] font-semibold">
            To review
          </h2>
          {review.isError ? (
            <QueryError what="requests to review" retry={() => void review.refetch()} />
          ) : (
            <Card>
              <DataTable
                caption="Time off requests waiting for your decision"
                columns={reviewColumns}
                rows={review.data ?? []}
                getRowId={(e) => e.id}
                loading={review.isPending}
                empty={
                  <EmptyState
                    icon={CalendarOff}
                    title="Nothing to review"
                    description="Requests from the people you approve for show up here."
                  />
                }
              />
            </Card>
          )}
        </section>
      )}

      <section aria-labelledby="timeoff-mine">
        <h2 id="timeoff-mine" className="mb-3 text-[15px] font-semibold">
          My time off
        </h2>
        {mine.isError ? (
          <QueryError what="your time off" retry={() => void mine.refetch()} />
        ) : (
          <Card>
            <DataTable
              caption="Your time off requests"
              columns={mineColumns}
              rows={mine.data ?? []}
              getRowId={(e) => e.id}
              loading={mine.isPending}
              empty={
                <EmptyState
                  icon={CalendarOff}
                  title="No time off yet"
                  description={canRequest ? 'Request some when you need it.' : 'Nothing to show.'}
                  action={
                    canRequest && (
                      <Button onClick={() => setRequesting(true)}>Request time off</Button>
                    )
                  }
                />
              }
            />
          </Card>
        )}
      </section>

      {requesting && (
        <RequestTimeOffDialog
          open
          onOpenChange={(o) => !o && setRequesting(false)}
          onSaved={refresh}
        />
      )}
      <ConfirmationDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={
          cancelling?.status === 'pending' ? 'Withdraw this request?' : 'Cancel this time off?'
        }
        description={
          cancelling
            ? `${dates(cancelling)} will no longer be ${cancelling.status === 'approved' ? 'approved, so your hours count again' : 'requested'}.`
            : ''
        }
        confirmLabel={cancelling?.status === 'pending' ? 'Withdraw request' : 'Cancel time off'}
        onConfirm={async () => {
          await timeOffApi.cancel(organization.id, cancelling!.id);
          toast.success('Time off cancelled');
          refresh();
        }}
      />
      {rejecting && (
        <RejectDialog
          entry={rejecting}
          dates={dates(rejecting)}
          onClose={() => setRejecting(null)}
          onDone={refresh}
        />
      )}
    </PageContainer>
  );
}
