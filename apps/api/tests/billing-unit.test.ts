import { describe, expect, it } from 'vitest';
import { redactPayload } from '../src/modules/billing/billing.webhooks';
import { signBody, verifySignature } from '../src/modules/billing/billing.signature';
import { parseRazorpayWebhook } from '../src/modules/billing/providers/razorpay';

const secret = 'unit-test-secret-0123456789';

describe('verifySignature', () => {
  const raw = Buffer.from('{"a":1}');
  const good = signBody(raw, secret);

  it('accepts only the exact signature of the exact bytes', () => {
    expect(verifySignature(raw, good, secret)).toBe(true);
    expect(verifySignature(raw, good.toUpperCase(), secret)).toBe(true);
    expect(verifySignature(Buffer.from('{"a":2}'), good, secret)).toBe(false);
    expect(verifySignature(raw, good, 'another-secret-0123456789')).toBe(false);
  });

  it('refuses missing and malformed signatures', () => {
    expect(verifySignature(raw, undefined, secret)).toBe(false);
    expect(verifySignature(raw, '', secret)).toBe(false);
    expect(verifySignature(raw, 'abc', secret)).toBe(false);
    expect(verifySignature(raw, good.slice(0, 62), secret)).toBe(false);
    expect(verifySignature(raw, `${good}00`, secret)).toBe(false);
  });
});

describe('redactPayload', () => {
  it('drops personal and payment-method details at any depth', () => {
    const out = redactPayload({
      event: 'subscription.charged',
      payload: { payment: { entity: { id: 'pay_1', amount: 100, email: 'a@b.c', contact: '+91', card: { last4: '1111' }, vpa: 'x@upi' } } },
      list: [{ email: 'x', keep: 1 }],
    });
    expect(JSON.stringify(out)).not.toMatch(/a@b\.c|\+91|1111|x@upi|"email"/);
    expect(JSON.stringify(out)).toContain('pay_1');
    expect(JSON.stringify(out)).toContain('"keep":1');
  });
});

describe('parseRazorpayWebhook', () => {
  const headers = { 'x-razorpay-event-id': 'evt_abc' };
  const body = (event: string, payload: object, created = 1_800_000_000) => ({ event, created_at: created, payload });
  const sub = (extra: object = {}) => ({ entity: { id: 'sub_1', status: 'active', current_start: 1_800_000_000, current_end: 1_802_592_000, ...extra } });

  it('maps a charge to a successful payment with its period, in integer paise', () => {
    const parsed = parseRazorpayWebhook(
      headers,
      body('subscription.charged', { subscription: sub(), payment: { entity: { id: 'pay_1', amount: 29900, currency: 'INR', invoice_id: 'inv_9', created_at: 1_800_000_100 } } }),
    )!;
    expect(parsed.eventId).toBe('evt_abc');
    expect(parsed.occurredAt.toISOString()).toBe(new Date(1_800_000_000_000).toISOString());
    expect(parsed.event).toMatchObject({
      kind: 'payment_succeeded',
      providerSubscriptionId: 'sub_1',
      paymentId: 'pay_1',
      amountPaise: 29900,
      invoiceRef: 'inv_9',
    });
  });

  it('maps pending and halted to a failed payment', () => {
    for (const name of ['subscription.pending', 'subscription.halted']) {
      const parsed = parseRazorpayWebhook(headers, body(name, { subscription: sub({ status: 'pending' }) }))!;
      expect(parsed.event.kind).toBe('payment_failed');
    }
  });

  it('maps cancelled and completed to a cancellation, activated to an update', () => {
    expect(parseRazorpayWebhook(headers, body('subscription.cancelled', { subscription: sub({ status: 'cancelled' }) }))!.event.kind).toBe('subscription_cancelled');
    expect(parseRazorpayWebhook(headers, body('subscription.completed', { subscription: sub() }))!.event.kind).toBe('subscription_cancelled');
    expect(parseRazorpayWebhook(headers, body('subscription.activated', { subscription: sub() }))!.event).toMatchObject({ kind: 'subscription_updated', status: 'active' });
  });

  it('ignores events it does not know and refuses bodies it cannot read', () => {
    expect(parseRazorpayWebhook(headers, body('order.paid', { subscription: sub() }))!.event.kind).toBe('ignored');
    expect(parseRazorpayWebhook(headers, body('subscription.charged', { subscription: sub(), payment: { entity: { id: 'p', amount: 1.5 } } }))!.event.kind).toBe('ignored');
    expect(parseRazorpayWebhook({}, body('subscription.charged', {}))).toBeNull();
    expect(parseRazorpayWebhook(headers, null)).toBeNull();
    expect(parseRazorpayWebhook(headers, { payload: {} })).toBeNull();
  });
});
