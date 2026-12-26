import type { CheckoutDto, Cycle } from '@work/shared';
import type { Request, Response } from 'express';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { heldBy } from './billing.service';
import { CYCLE_DAYS, DAY_MS, daysLeft, isUpgrade, priceOf, quote, rateOf } from './pricing';
import { keepBest, termsOf, type Terms } from './terms';
import { keyId, keySecret, paymentsEnabled, razorpay, validSignature } from './razorpay';

/** Kept with the payment, to apply exactly what was offered. */
type Offer = {
  cycle: Cycle;
  price: number;
  days: number;
  basePlanId: string | null;
  baseUntil: string | null;
};

export type VerifyPayment = { orderId: string; paymentId: string; signature: string };

export async function checkout(
  organizationId: string,
  planId: string,
  cycle: Cycle,
): Promise<CheckoutDto> {
  if (!paymentsEnabled()) {
    throw new AppError(503, 'PAYMENTS_OFF', 'Online payment is not set up yet. Contact us.');
  }
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  const allowed = plan?.active && (!plan.organizationId || plan.organizationId === organizationId);
  if (!plan || !allowed || plan.trialDays || priceOf(plan, cycle) === null) {
    throw new AppError(409, 'PLAN_NOT_SOLD', 'That plan cannot be bought online');
  }
  // The amount is always worked out here, never taken from the browser.
  const held = await heldBy(organizationId);
  const offer = quote(held, plan, cycle)!;
  if (offer.reason) throw new AppError(409, 'UPGRADE_ONLY', offer.reason);
  const amount = offer.payable;
  const order = await razorpay<{ id: string }>('/orders', {
    amount,
    currency: plan.currency,
    notes: { organizationId, planId },
  });
  await prisma.payment.create({
    data: {
      organizationId,
      planId,
      planName: plan.name,
      orderId: order.id,
      amount,
      currency: plan.currency,
      // What the customer saw when paying.
      terms: termsOf(plan),
      quote: {
        cycle,
        price: offer.price,
        days: offer.days,
        basePlanId: held?.planId ?? null,
        baseUntil: held?.paidUntil?.toISOString() ?? null,
      } satisfies Offer,
    },
  });
  return { keyId: keyId(), orderId: order.id, amount, currency: plan.currency, name: plan.name };
}

/** Applies a paid order. Safe to call twice: only the first call changes anything. */
async function activate(orderId: string, paymentId: string) {
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { orderId, paidAt: null },
      data: { paidAt: new Date(), paymentId },
    });
    if (claimed.count !== 1) return;
    const payment = await tx.payment.findUniqueOrThrow({ where: { orderId } });
    const { organizationId, amount } = payment;
    const offer = payment.quote as Offer;
    const bought = payment.terms as Terms;
    const sub = await tx.orgSubscription.findUnique({ where: { organizationId } });
    const held = sub?.terms
      ? {
          planId: sub.planId,
          terms: sub.terms as Terms,
          cycle: sub.cycle as Cycle | null,
          paidUntil: sub.paidUntil,
          dayRate: sub.dayRate,
          assigned: !sub.paidUntil,
        }
      : null;
    const now = Date.now();
    const left = daysLeft(held, now);
    const value = held ? left * rateOf(held) : 0;
    const newRate = offer.price / CYCLE_DAYS[offer.cycle];

    let { planId } = payment;
    let terms = bought;
    let cycle = offer.cycle;
    let days: number;
    let dayRate = newRate;
    if (held && left > 0 && held.planId === planId) {
      // Renewal: keep the days left and add the new ones.
      days = left + amount / newRate;
      dayRate = (value + amount) / days;
      terms = keepBest(held.terms, bought);
    } else if (
      offer.basePlanId === (held?.planId ?? null) &&
      offer.baseUntil === (held?.paidUntil?.toISOString() ?? null)
    ) {
      days = offer.days;
    } else if (held && left > 0 && !isUpgrade(held.terms, bought)) {
      // A bigger plan was bought meanwhile: the money becomes time on that one.
      planId = held.planId;
      terms = held.terms;
      cycle = held.cycle ?? cycle;
      dayRate = rateOf(held);
      days = left + amount / dayRate;
    } else {
      // The subscription changed since checkout: give what the money and unused days are worth.
      days = (value + amount) / newRate;
    }
    const data = {
      planId,
      terms,
      cycle,
      dayRate,
      paidUntil: new Date(now + days * DAY_MS),
      trialEndsAt: null,
    };
    await tx.orgSubscription.upsert({
      where: { organizationId },
      create: { organizationId, ...data },
      update: data,
    });
  });
}

export async function verify(organizationId: string, input: VerifyPayment) {
  const payment = await prisma.payment.findUnique({ where: { orderId: input.orderId } });
  const signed = validSignature(
    `${input.orderId}|${input.paymentId}`,
    input.signature,
    keySecret(),
  );
  if (!payment || payment.organizationId !== organizationId || !signed) {
    throw new AppError(400, 'PAYMENT_INVALID', 'That payment could not be verified');
  }
  // A signed payment may only be authorised. Activate once Razorpay says the order is paid.
  const order = await razorpay<{ status: string }>(`/orders/${input.orderId}`);
  if (order.status !== 'paid') {
    throw new AppError(
      409,
      'PAYMENT_PENDING',
      'Payment is still processing. Your plan updates soon.',
    );
  }
  await activate(input.orderId, input.paymentId);
}

/** Razorpay calls this even if the customer closed the tab. */
export async function razorpayWebhook(req: Request, res: Response) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? '';
  const body = req.body as Buffer;
  if (!validSignature(body, String(req.headers['x-razorpay-signature'] ?? ''), secret)) {
    res.status(400).json({ success: false });
    return;
  }
  const event = JSON.parse(body.toString('utf8')) as {
    event: string;
    payload?: { payment?: { entity?: { id: string; order_id: string } } };
  };
  const payment = event.payload?.payment?.entity;
  if (event.event === 'order.paid' && payment) await activate(payment.order_id, payment.id);
  res.json({ success: true });
}
