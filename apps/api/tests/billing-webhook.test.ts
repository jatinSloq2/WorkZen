import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, resetDatabase, signedInClient } from './helpers';
import {
  WEBHOOK_SECRET,
  event,
  fake,
  payCheckout,
  postWebhook,
  sign,
  startCheckout,
  useFakeBilling,
  useNoBilling,
} from './billing-helpers';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2027-07-10T10:00:00.000Z');
const at = (days: number) => new Date(T0.getTime() + days * DAY);

beforeEach(async () => {
  await resetDatabase();
  await prisma.webhookEvent.deleteMany();
  useFakeBilling();
});

/** A workspace on a paid Starter plan, activated through a real signed webhook at T0. */
async function paidOrg() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = (await owner.post('/organizations', { name: 'Acme Studio' }).expect(201)).body.data
    .organization as { id: string };
  const { providerSubscriptionId } = await startCheckout(owner, org.id, 'starter');
  await payCheckout(providerSubscriptionId, T0, 30).expect(200);
  return { owner, org, sid: providerSubscriptionId };
}

const sub = (orgId: string) =>
  prisma.organizationSubscription.findUniqueOrThrow({ where: { organizationId: orgId }, include: { plan: true } });

const success = (sid: string, when: Date, periodEnd: Date, paymentId: string) =>
  event(when, {
    kind: 'payment_succeeded',
    providerSubscriptionId: sid,
    paymentId,
    amountPaise: 29900,
    invoiceRef: `inv_${paymentId}`,
    periodStart: when.toISOString(),
    periodEnd: periodEnd.toISOString(),
  });
const failure = (sid: string, when: Date, paymentId: string | null = null) =>
  event(when, {
    kind: 'payment_failed',
    providerSubscriptionId: sid,
    ...(paymentId ? { paymentId, amountPaise: 29900 } : {}),
    failureReason: 'Card declined',
  });

describe('signature', () => {
  it('refuses a missing, wrong or forged signature with 400 and writes nothing', async () => {
    const { org, sid } = await paidOrg();
    const before = await sub(org.id);
    const body = failure(sid, at(1), 'pay_forged');
    const raw = JSON.stringify(body);
    const eventsBefore = await prisma.webhookEvent.count();

    expect((await postWebhook(body, { signature: null })).status).toBe(400);
    expect((await postWebhook(body, { signature: 'not-hex' })).status).toBe(400);
    expect((await postWebhook(body, { signature: '0'.repeat(64) })).status).toBe(400);
    expect((await postWebhook(body, { signature: sign(raw, 'some-other-secret-entirely') })).status).toBe(400);
    // A valid signature for a different body does not cover this one.
    expect((await postWebhook(raw, { signature: sign(raw + ' ') })).status).toBe(400);

    expect(await prisma.webhookEvent.count()).toBe(eventsBefore);
    expect(await prisma.payment.count({ where: { providerPaymentId: 'pay_forged' } })).toBe(0);
    const after = await sub(org.id);
    expect(after.status).toBe(before.status);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('checks the signature over the raw bytes, not a re-serialised body', async () => {
    const { sid } = await paidOrg();
    const raw = `{ "id" : "evt_spaced",\n "type":"fake.x", "created_at": ${Math.floor(at(1).getTime() / 1000)},` +
      ` "data": {"kind":"payment_failed","providerSubscriptionId":"${sid}"} }`;
    expect((await postWebhook(raw, { signature: sign(raw) })).status).toBe(200);
    expect((await postWebhook(raw.replace('evt_spaced', 'evt_2'), { signature: sign(raw) })).status).toBe(400);
  });

  it('answers 503 when billing is not configured', async () => {
    useNoBilling();
    const res = await postWebhook({ id: 'x' });
    expect(res.status).toBe(503);
  });

  it('keeps the secret out of the response and the stored event', async () => {
    const { sid } = await paidOrg();
    const res = await postWebhook(failure(sid, at(1)));
    expect(JSON.stringify(res.body)).not.toContain(WEBHOOK_SECRET);
    const rows = await prisma.webhookEvent.findMany();
    expect(JSON.stringify(rows)).not.toContain(WEBHOOK_SECRET);
  });
});

describe('idempotency', () => {
  it('processes an event once; the same event id again changes nothing', async () => {
    const { org, sid } = await paidOrg();
    const body = success(sid, at(30), at(60), 'pay_renew');
    const first = await postWebhook(body);
    expect(first.status).toBe(200);
    expect(first.body.data.duplicate).toBe(false);
    const afterFirst = await sub(org.id);

    const second = await postWebhook(body);
    expect(second.status).toBe(200);
    expect(second.body.data.duplicate).toBe(true);

    const afterSecond = await sub(org.id);
    expect(afterSecond.updatedAt.getTime()).toBe(afterFirst.updatedAt.getTime());
    expect(await prisma.payment.count({ where: { providerPaymentId: 'pay_renew' } })).toBe(1);
    const row = await prisma.webhookEvent.findFirstOrThrow({ where: { providerEventId: body.id } });
    expect(row.processedAt).not.toBeNull();
    expect(row.error).toBeNull();
    expect(await prisma.webhookEvent.count({ where: { providerEventId: body.id } })).toBe(1);
  });

  it('records a payment once even if the provider reports it in two different events', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(success(sid, at(30), at(60), 'pay_same')).expect(200);
    await postWebhook(success(sid, at(30), at(60), 'pay_same')).expect(200);
    expect(await prisma.payment.count({ where: { organizationId: org.id, providerPaymentId: 'pay_same' } })).toBe(1);
  });

  it('answers 500 and stores the error when processing fails, so the provider retries', async () => {
    const { org, sid } = await paidOrg();
    const before = await sub(org.id);
    // An amount that does not fit the column makes the database refuse it.
    const bad = event(at(2), {
      kind: 'payment_succeeded',
      providerSubscriptionId: sid,
      paymentId: 'pay_huge',
      amountPaise: 9_000_000_000,
      periodEnd: at(40).toISOString(),
    });
    const res = await postWebhook(bad);
    expect(res.status).toBe(500);
    const row = await prisma.webhookEvent.findFirstOrThrow({ where: { providerEventId: bad.id } });
    expect(row.processedAt).toBeNull();
    expect(row.error).toBeTruthy();
    // The transaction rolled back: nothing half-applied.
    expect((await sub(org.id)).updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await prisma.payment.count({ where: { providerPaymentId: 'pay_huge' } })).toBe(0);
    // A retry of the same event is processed again rather than ignored.
    expect((await postWebhook(bad)).status).toBe(500);
    expect(await prisma.webhookEvent.count({ where: { providerEventId: bad.id } })).toBe(1);
  });

  it('stores unknown events and unknown subscriptions and answers 200 without changing anything', async () => {
    const { org, sid } = await paidOrg();
    const before = await sub(org.id);
    const unknownKind = event(at(1), { kind: 'something_new', providerSubscriptionId: sid });
    expect((await postWebhook(unknownKind)).status).toBe(200);
    const stranger = event(at(1), {
      kind: 'subscription_cancelled',
      providerSubscriptionId: 'sub_not_ours',
    });
    expect((await postWebhook(stranger)).status).toBe(200);
    expect(await prisma.webhookEvent.count({ where: { providerEventId: { in: [unknownKind.id, stranger.id] } } })).toBe(2);
    const after = await sub(org.id);
    expect(after.status).toBe(before.status);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });
});

describe('payments and grace', () => {
  it('activates the paid plan and records the payment on the first success', async () => {
    const { org } = await paidOrg();
    const s = await sub(org.id);
    expect(s.plan.code).toBe('starter');
    expect(s.status).toBe('active');
    expect(s.currentPeriodEnd?.toISOString()).toBe(at(30).toISOString());
    const payment = await prisma.payment.findFirstOrThrow({ where: { organizationId: org.id } });
    expect(payment).toMatchObject({ amountPaise: 29900, currency: 'INR', status: 'succeeded', planCode: 'starter' });
  });

  it('starts the grace period on a failed payment, without extending it on more failures', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(failure(sid, at(30), 'pay_f1')).expect(200);
    let s = await sub(org.id);
    expect(s.status).toBe('past_due');
    expect(s.graceEndsAt?.toISOString()).toBe(at(37).toISOString()); // 7 days
    await postWebhook(failure(sid, at(32), 'pay_f2')).expect(200);
    s = await sub(org.id);
    expect(s.graceEndsAt?.toISOString()).toBe(at(37).toISOString());
    expect(await prisma.payment.count({ where: { organizationId: org.id, status: 'failed' } })).toBe(2);
    expect((await activityActions(org.id)).filter((a) => a === 'billing.payment_failed')).toHaveLength(1);
  });

  it('clears the grace period when a payment succeeds, and nobody lost anything meanwhile', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(failure(sid, at(30))).expect(200);
    expect((await sub(org.id)).status).toBe('past_due');
    await postWebhook(success(sid, at(33), at(63), 'pay_retry')).expect(200);
    const s = await sub(org.id);
    expect(s.status).toBe('active');
    expect(s.graceEndsAt).toBeNull();
    expect(s.currentPeriodEnd?.toISOString()).toBe(at(63).toISOString());
    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(1);
  });

  it('does not let a failed first payment of a new checkout touch the current plan', async () => {
    const { owner, org } = await paidOrg();
    const next = await startCheckout(owner, org.id, 'growth');
    await postWebhook(failure(next.providerSubscriptionId, at(1), 'pay_new_fail')).expect(200);
    const s = await sub(org.id);
    expect(s.plan.code).toBe('starter');
    expect(s.status).toBe('active');
    expect(s.pendingPlanId).not.toBeNull();
  });

  it('ends the subscription when the provider cancels it, keeping members and data', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(event(at(31), { kind: 'subscription_cancelled', providerSubscriptionId: sid })).expect(200);
    const s = await sub(org.id);
    expect(s.status).toBe('canceled');
    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(1);
    expect(await activityActions(org.id)).toContain('billing.subscription_ended');
  });

  it('applies a subscription update that renews the period', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(
      event(at(31), {
        kind: 'subscription_updated',
        providerSubscriptionId: sid,
        status: 'active',
        periodStart: at(30).toISOString(),
        periodEnd: at(60).toISOString(),
      }),
    ).expect(200);
    expect((await sub(org.id)).currentPeriodEnd?.toISOString()).toBe(at(60).toISOString());
  });
});

describe('out-of-order and duplicate events never move a subscription backwards', () => {
  it('ignores a failure that happened before a later success', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(success(sid, at(33), at(63), 'pay_later')).expect(200);
    await postWebhook(failure(sid, at(30), 'pay_earlier_fail')).expect(200); // arrives late
    const s = await sub(org.id);
    expect(s.status).toBe('active');
    expect(s.graceEndsAt).toBeNull();
    // The failed payment is still recorded: it is a fact.
    expect(await prisma.payment.count({ where: { providerPaymentId: 'pay_earlier_fail' } })).toBe(1);
  });

  it('ignores a success that happened before a later failure', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(failure(sid, at(40))).expect(200);
    await postWebhook(success(sid, at(35), at(65), 'pay_old_success')).expect(200);
    const s = await sub(org.id);
    expect(s.status).toBe('past_due');
  });

  it('never shortens the paid period', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(success(sid, at(30), at(60), 'pay_p2')).expect(200);
    await postWebhook(
      event(at(30), {
        kind: 'subscription_updated',
        providerSubscriptionId: sid,
        status: 'active',
        periodEnd: at(45).toISOString(),
      }),
    ).expect(200);
    expect((await sub(org.id)).currentPeriodEnd?.toISOString()).toBe(at(60).toISOString());
  });

  it('ignores a cancellation older than a later renewal', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(success(sid, at(30), at(60), 'pay_p3')).expect(200);
    await postWebhook(event(at(20), { kind: 'subscription_cancelled', providerSubscriptionId: sid })).expect(200);
    expect((await sub(org.id)).status).toBe('active');
  });

  it('does not revive an ended subscription with a failure', async () => {
    const { org, sid } = await paidOrg();
    await postWebhook(event(at(31), { kind: 'subscription_cancelled', providerSubscriptionId: sid })).expect(200);
    await postWebhook(failure(sid, at(32))).expect(200);
    expect((await sub(org.id)).status).toBe('canceled');
  });

  it('handles the replaced subscription’s later events as unknown', async () => {
    const { owner, org, sid: oldSid } = await paidOrg();
    const next = await startCheckout(owner, org.id, 'growth');
    await payCheckout(next.providerSubscriptionId, at(5)).expect(200);
    fake.reset();
    await postWebhook(event(at(6), { kind: 'subscription_cancelled', providerSubscriptionId: oldSid })).expect(200);
    const s = await sub(org.id);
    expect(s.plan.code).toBe('growth');
    expect(s.status).toBe('active');
  });
});
