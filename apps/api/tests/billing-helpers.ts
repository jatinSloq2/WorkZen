import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { prisma } from '../src/lib/prisma';
import { useBillingForTests } from '../src/modules/billing/providers';
import { FakeBillingProvider } from './fake-billing';
import { app, client } from './helpers';

type Client = ReturnType<typeof client>;

export const WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
export const fake = new FakeBillingProvider();

export function useFakeBilling() {
  fake.reset();
  useBillingForTests({ provider: fake, webhookSecret: WEBHOOK_SECRET });
}
export const useNoBilling = () => useBillingForTests(null);
export const useEnvBilling = () => useBillingForTests(undefined);

export const sign = (raw: string, secret = WEBHOOK_SECRET) =>
  createHmac('sha256', secret).update(raw).digest('hex');

/** Posts a webhook. `signature: null` sends none; a string sends exactly that. */
export function postWebhook(body: object | string, opts: { signature?: string | null } = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const req = request(app).post('/api/v1/billing/webhook').set('Content-Type', 'application/json');
  if (opts.signature !== null) req.set(fake.signatureHeader, opts.signature ?? sign(raw));
  return req.send(raw);
}

export type FakeEvent = Record<string, unknown> & { kind: string; providerSubscriptionId: string };
let counter = 0;
export function event(at: Date, data: FakeEvent, id = `evt_${++counter}_${randomUUID().slice(0, 6)}`) {
  return { id, type: `fake.${data.kind}`, created_at: Math.floor(at.getTime() / 1000), data };
}

export const paise = (rupees: number) => rupees * 100;

/** Starts a checkout through the API and returns the pending provider subscription id. */
export async function startCheckout(owner: Client, orgId: string, planCode = 'starter') {
  const res = await owner.post(`/organizations/${orgId}/billing/checkout`, { planCode }).expect(201);
  const sub = await prisma.organizationSubscription.findUniqueOrThrow({ where: { organizationId: orgId } });
  return { res, providerSubscriptionId: sub.pendingProviderSubscriptionId! };
}

/** Pays a pending checkout through a signed webhook, so the plan becomes active. */
export async function payCheckout(
  providerSubscriptionId: string,
  at = new Date(),
  periodDays = 30,
) {
  const end = new Date(at.getTime() + periodDays * 24 * 60 * 60 * 1000);
  return postWebhook(
    event(at, {
      kind: 'payment_succeeded',
      providerSubscriptionId,
      paymentId: `pay_${randomUUID().slice(0, 8)}`,
      amountPaise: paise(299),
      invoiceRef: 'inv_1',
      periodStart: at.toISOString(),
      periodEnd: end.toISOString(),
    }),
  );
}

export async function setSubscription(
  organizationId: string,
  planCode: string,
  data: Record<string, unknown> = {},
) {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { code: planCode } });
  await prisma.organizationSubscription.update({
    where: { organizationId },
    data: { planId: plan.id, ...data },
  });
}

export const clearWebhookEvents = () => prisma.webhookEvent.deleteMany();
