'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { CYCLES, type Cycle } from '@work/shared';
import { SelectField } from '@/components/ui/select';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { PageContainer, PageHeader, SectionHeader } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { useOrg } from '@/features/organizations/org-context';
import { billingApi, cap, price } from './api';

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://workhuddle-site.jatinsingh098loq2.workers.dev';

type Razorpay = new (options: object) => { open: () => void };

/** Razorpay's checkout script is loaded only when someone decides to pay. */
function loadCheckout() {
  const w = window as unknown as { Razorpay?: Razorpay };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise<Razorpay>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(w.Razorpay!);
    script.onerror = () => reject(new Error('Could not load the payment window. Try again.'));
    document.body.appendChild(script);
  });
}

export function BillingScreen() {
  const { organization } = useOrg();
  const { data, error } = useQuery({
    queryKey: ['billing', organization.id],
    queryFn: () => billingApi.get(organization.id),
  });
  const client = useQueryClient();
  const [chosen, setChosen] = useState<Cycle>('monthly');

  async function pay(planId: string, cycle: Cycle) {
    try {
      const Checkout = await loadCheckout();
      const order = await billingApi.checkout(organization.id, planId, cycle);
      new Checkout({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: 'Workhuddle',
        description: `${order.name} plan, ${cycle}`,
        handler: async (r: Record<string, string>) => {
          try {
            await billingApi.verify(organization.id, {
              orderId: r.razorpay_order_id!,
              paymentId: r.razorpay_payment_id!,
              signature: r.razorpay_signature!,
            });
            toast.success('Payment received. Your plan is active.');
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'We could not confirm the payment yet.');
          }
          await client.invalidateQueries({ queryKey: ['billing', organization.id] });
        },
      }).open();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Payment could not start.');
    }
  }

  if (error) return <Alert variant="error">{error.message}</Alert>;
  if (!data) return <LoadingState />;
  const rows = [
    ['Members', data.usage.members, data.plan.maxMembers],
    ['Active projects', data.usage.projects, data.plan.maxProjects],
  ] as const;
  const until = data.paidUntil ?? data.trialEndsAt;
  // A shorter cycle than the one being paid is never offered.
  const cycles = CYCLES.slice(data.cycle ? CYCLES.indexOf(data.cycle) : 0);
  const cycle = cycles.includes(chosen) ? chosen : cycles[0]!;
  const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;

  return (
    <PageContainer>
      <PageHeader title="Billing" description="Your plan, what you are using and your payments." />
      {data.expired && (
        <Alert variant="error">
          Your free trial has ended. Your work is safe, but you cannot add members or projects.
        </Alert>
      )}
      <Card variant="neo">
        <CardHeader>
          <CardTitle>{data.plan.name} plan</CardTitle>
          {until && !data.expired && (
            <CardDescription>
              {data.paidUntil ? 'Paid until ' : 'Trial ends on '}
              {new Date(until).toLocaleDateString()}. Plans do not renew by themselves.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {rows.map(([label, used, max]) => (
            <div key={label} className="space-y-2 text-sm font-semibold">
              <p>
                {label}: {used} of {cap(max)}
              </p>
              {max !== null && <Progress label={label} value={used} max={max} />}
            </div>
          ))}
        </CardContent>
      </Card>
      <SectionHeader
        title="Plans"
        description="Upgrades take off the value of your unused days. Moving to a smaller plan is not available while a paid plan is running."
        action={
          <SelectField
            aria-label="Billing cycle"
            value={cycle}
            onValueChange={(v) => setChosen(v as Cycle)}
            options={cycles.map((c) => ({ value: c, label: c[0]!.toUpperCase() + c.slice(1) }))}
          />
        }
      />
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.plans.map((plan) => {
          const offer = data.quotes.find((q) => q.planId === plan.id && q.cycle === cycle);
          return (
            <li key={plan.id}>
              <Card className="flex h-full flex-col">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    {plan.name}
                    {plan.id === data.plan.id && <Badge tone="primary">Current</Badge>}
                  </CardTitle>
                  <CardDescription>{plan.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex-1 space-y-1 text-sm">
                  <p className="text-lg font-bold">
                    {offer ? `${money(offer.price)} ${cycle}` : price(plan)}
                  </p>
                  <p>{cap(plan.maxMembers)} members</p>
                  <p>{cap(plan.maxProjects)} active projects</p>
                  {offer && !offer.reason && offer.credit > 0 && (
                    <p className="font-semibold">
                      Unused days: −{money(offer.credit)}. You pay {money(offer.payable)} for{' '}
                      {offer.days} days.
                    </p>
                  )}
                  {offer?.reason && <p className="text-muted-foreground">{offer.reason}</p>}
                </CardContent>
                {data.paymentsEnabled && offer && !offer.reason && (
                  <CardFooter>
                    <Button onClick={() => pay(plan.id, cycle)}>
                      {plan.id === data.plan.id ? 'Renew' : `Pay ${money(offer.payable)}`}
                    </Button>
                  </CardFooter>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        Need a custom plan?{' '}
        <a className="text-link underline" href={`${siteUrl}/contact`}>
          Contact us
        </a>
        .
      </p>
      {data.payments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.payments.map((p) => (
              <p key={p.id} className="flex justify-between gap-4 border-b border-divider pb-2">
                <span>
                  {new Date(p.paidAt).toLocaleDateString()}: {p.planName}
                </span>
                <span className="font-semibold">
                  {p.currency} {p.amount / 100}
                </span>
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </PageContainer>
  );
}
