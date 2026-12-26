import type { CheckoutDto } from '@work/shared';
import type { Request, Response } from 'express';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { keepBest, termsOf, type Terms } from './terms';
import { keyId, keySecret, paymentsEnabled, razorpay, validSignature } from './razorpay';

const PERIOD_MS = 30 * 86_400_000;

export type VerifyPayment = { orderId: string; paymentId: string; signature: string };

export async function checkout(organizationId: string, planId: string): Promise<CheckoutDto> {
  if (!paymentsEnabled()) {
    throw new AppError(503, 'PAYMENTS_OFF', 'Online payment is not set up yet. Contact us.');
  }
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  const allowed = plan?.active && (!plan.organizationId || plan.organizationId === organizationId);
  if (!plan || !allowed || plan.trialDays || !plan.priceMonthly) {
    throw new AppError(409, 'PLAN_NOT_SOLD', 'That plan cannot be bought online');
  }
  // The amount always comes from the database, in the smallest unit (paise).
  const amount = plan.priceMonthly * 100;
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
    },
  });
  return { keyId: keyId(), orderId: order.id, amount, currency: plan.currency, name: plan.name };
}

/** Gives the workspace its 30 days. Safe to call twice: only the first call changes anything. */
async function activate(orderId: string, paymentId: string) {
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { orderId, paidAt: null },
      data: { paidAt: new Date(), paymentId },
    });
    if (claimed.count !== 1) return;
    const payment = await tx.payment.findUniqueOrThrow({ where: { orderId } });
    const { organizationId, planId } = payment;
    const sub = await tx.orgSubscription.findUnique({ where: { organizationId } });
    // Renewing early adds to the time left; changing plan starts a new period.
    const from = sub?.planId === planId && sub.paidUntil ? sub.paidUntil.getTime() : 0;
    const paidUntil = new Date(Math.max(Date.now(), from) + PERIOD_MS);
    let terms = payment.terms as Terms;
    if (from > Date.now() && sub?.terms) terms = keepBest(sub.terms as Terms, terms);
    await tx.orgSubscription.upsert({
      where: { organizationId },
      create: { organizationId, planId, paidUntil, terms },
      update: { planId, paidUntil, trialEndsAt: null, terms },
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
