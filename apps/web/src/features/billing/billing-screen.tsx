'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatPaise,
  type BillingOverviewDto,
  type PaymentDto,
  type PlanDto,
} from '@work/shared';
import { CreditCard } from 'lucide-react';
import { useState } from 'react';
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
import { formatDate, formatDateTime } from '@/lib/format';
import { billingApi, billingKey } from './api';

const errorText = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Something went wrong. Try again.';

const priceLabel = (p: PlanDto) =>
  p.monthlyPricePaise === null ? 'Custom' : `${formatPaise(p.monthlyPricePaise)}/month`;
const limitLabel = (limit: number | null) =>
  limit === null ? 'No member limit' : `Up to ${limit} members`;

/** The words for the banner. Billing never removes anyone, and the banner says so. */
function Banner({ data, isOwner }: { data: BillingOverviewDto; isOwner: boolean }) {
  const { state, usage, subscription } = data;
  const who = isOwner ? 'You' : 'The owner';
  const over =
    usage.overLimit && usage.limit !== null
      ? `This workspace has ${usage.used} members and invitations, above the limit of ${usage.limit}. Everyone keeps their access; adding more people is paused.`
      : null;

  if (state === 'past_due') {
    return (
      <Alert variant="warning">
        Your last payment did not go through. Your {subscription.plan.name} plan keeps working until{' '}
        {subscription.graceEndsAt ? formatDate(subscription.graceEndsAt) : 'the grace period ends'}.
        Nothing is deleted and nobody is locked out. {who} can fix the payment with the provider.
      </Alert>
    );
  }
  if (state === 'grace_ended' || state === 'canceled') {
    return (
      <Alert variant="warning">
        The {subscription.plan.name} subscription has ended, so the Free limit of {usage.limit}{' '}
        members applies. All members and data are untouched.{' '}
        {over ?? 'You can choose a plan again at any time.'}
      </Alert>
    );
  }
  if (state === 'canceling') {
    return (
      <Alert variant="info">
        This subscription ends on{' '}
        {subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : 'the end of the period'}
        . Until then nothing changes.
      </Alert>
    );
  }
  if (over) return <Alert variant="warning">{over}</Alert>;
  return null;
}

export function BillingScreen() {
  const { organization, can } = useOrg();
  const isOwner = can('billing.manage');
  const queryClient = useQueryClient();
  const orgId = organization.id;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string>();

  const overview = useQuery({
    queryKey: [...billingKey(orgId), 'overview'],
    queryFn: () => billingApi.overview(orgId),
  });
  const plans = useQuery({
    queryKey: [...billingKey(orgId), 'plans'],
    queryFn: () => billingApi.plans(orgId),
  });
  const payments = useQuery({
    queryKey: [...billingKey(orgId), 'payments', page],
    queryFn: () => billingApi.payments(orgId, page),
    enabled: isOwner,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: billingKey(orgId) });

  const checkout = useMutation({
    mutationFn: (planCode: 'starter' | 'growth' | 'business') =>
      billingApi.checkout(orgId, { planCode }),
    onSuccess: (r) => {
      refresh();
      window.location.assign(r.checkoutUrl);
    },
    onError: (err) => setActionError(errorText(err)),
  });
  const resume = useMutation({
    mutationFn: () => billingApi.resume(orgId),
    onSuccess: refresh,
    onError: (err) => setActionError(errorText(err)),
  });

  const data = overview.data;
  const current = data?.subscription.plan;
  const notConfigured = data && !data.configured;

  const paymentColumns: Column<PaymentDto>[] = [
    {
      key: 'date',
      header: 'Date',
      cell: (p) => formatDateTime(p.paidAt ?? p.createdAt, organization.timezone),
    },
    {
      key: 'amount',
      header: 'Amount',
      cell: (p) => <span className="tabular-nums">{formatPaise(p.amountPaise)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (p) =>
        p.status === 'succeeded' ? (
          <Badge tone="success">Paid</Badge>
        ) : (
          <Badge tone="danger">Failed{p.failureReason ? `: ${p.failureReason}` : ''}</Badge>
        ),
    },
    { key: 'plan', header: 'Plan', hideBelow: 'sm', cell: (p) => p.planCode ?? '—' },
    { key: 'ref', header: 'Reference', hideBelow: 'md', cell: (p) => p.invoiceRef ?? '—' },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Billing"
        description={
          isOwner
            ? 'Your plan, your usage and your payments. A late or failed payment never deletes data or locks anyone out.'
            : 'A summary of this workspace’s plan. Only the owner can change it.'
        }
      />

      {overview.isError && (
        <Alert variant="error">
          Could not load billing.{' '}
          <button type="button" className="underline" onClick={() => void overview.refetch()}>
            Try again
          </button>
        </Alert>
      )}
      {overview.isPending && <Card className="h-40 animate-pulse" aria-busy aria-label="Loading" />}

      {data && (
        <div className="space-y-6">
          <Banner data={data} isOwner={isOwner} />
          {notConfigured && (
            <Alert variant="info">
              Billing is not configured on this server, so plans cannot be bought here. The workspace
              keeps working on its current plan.
            </Alert>
          )}
          {actionError && <Alert variant="error">{actionError}</Alert>}

          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold">{current?.name} plan</h2>
              <Badge tone={data.state === 'active' || data.state === 'free' ? 'success' : 'warning'}>
                {data.state.replace('_', ' ')}
              </Badge>
            </div>
            <p className="text-sm" aria-live="polite">
              <span className="font-semibold tabular-nums">
                {data.usage.used} of {data.usage.limit ?? 'unlimited'}
              </span>{' '}
              members{' '}
              <span className="text-muted-foreground">
                ({data.usage.members} members, {data.usage.openInvitations} open invitations)
              </span>
            </p>
            {data.subscription.currentPeriodEnd && (
              <p className="text-sm text-muted-foreground">
                {data.subscription.cancelAtPeriodEnd ? 'Ends' : 'Renews'} on{' '}
                {formatDate(data.subscription.currentPeriodEnd)}
              </p>
            )}
            {data.subscription.pendingPlanCode && (
              <p className="text-sm text-muted-foreground">
                A checkout for the {data.subscription.pendingPlanCode} plan is waiting for payment.
              </p>
            )}
            {isOwner && !notConfigured && (
              <div className="flex flex-wrap gap-2 pt-1">
                {data.state === 'canceling' ? (
                  <Button variant="secondary" loading={resume.isPending} onClick={() => resume.mutate()}>
                    Resume subscription
                  </Button>
                ) : (
                  current?.code !== 'free' &&
                  data.state !== 'canceled' &&
                  data.state !== 'grace_ended' && (
                    <Button variant="secondary" onClick={() => setConfirmCancel(true)}>
                      Cancel at period end
                    </Button>
                  )
                )}
              </div>
            )}
          </Card>

          <section aria-labelledby="plans-heading" className="space-y-3">
            <h2 id="plans-heading" className="text-lg font-semibold">
              Plans
            </h2>
            {plans.isError && <Alert variant="error">Could not load the plans.</Alert>}
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {(plans.data ?? []).map((p) => {
                const isCurrent = p.code === current?.code && data.state !== 'canceled' && data.state !== 'grace_ended';
                return (
                  <li key={p.code}>
                    <Card className="flex h-full flex-col gap-2 p-4">
                      <h3 className="font-semibold">{p.name}</h3>
                      <p className="text-xl font-semibold tabular-nums">{priceLabel(p)}</p>
                      <p className="text-sm text-muted-foreground">{limitLabel(p.memberLimit)}</p>
                      <div className="mt-auto pt-2">
                        {isCurrent ? (
                          <Badge tone="success">Current plan</Badge>
                        ) : p.code === 'enterprise' ? (
                          <p className="text-sm">Contact us for a plan that fits.</p>
                        ) : p.selfServe && isOwner && !notConfigured ? (
                          <Button
                            variant="secondary"
                            loading={checkout.isPending && checkout.variables === p.code}
                            onClick={() => {
                              setActionError(undefined);
                              checkout.mutate(p.code as 'starter' | 'growth' | 'business');
                            }}
                          >
                            Choose {p.name}
                          </Button>
                        ) : null}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>

          {isOwner && (
            <section aria-labelledby="payments-heading" className="space-y-3">
              <h2 id="payments-heading" className="text-lg font-semibold">
                Payment history
              </h2>
              {payments.isError ? (
                <Alert variant="error">
                  Could not load payments.{' '}
                  <button type="button" className="underline" onClick={() => void payments.refetch()}>
                    Try again
                  </button>
                </Alert>
              ) : (
                <Card>
                  <DataTable
                    caption="Payments"
                    columns={paymentColumns}
                    rows={payments.data?.items ?? []}
                    getRowId={(p) => p.id}
                    loading={payments.isPending}
                    empty={
                      <EmptyState
                        icon={CreditCard}
                        title="No payments yet"
                        description="Payments appear here once you subscribe to a paid plan."
                      />
                    }
                  />
                </Card>
              )}
              {payments.data && payments.data.total > payments.data.pageSize && (
                <div className="flex gap-2">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={page * payments.data.pageSize >= payments.data.total}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel at the end of the period?"
        description="Your plan keeps working until the paid period ends. After that the Free member limit applies. Nobody is removed and no data is deleted."
        confirmLabel="Cancel at period end"
        onConfirm={async () => {
          await billingApi.cancel(orgId);
          refresh();
        }}
      />
    </PageContainer>
  );
}
