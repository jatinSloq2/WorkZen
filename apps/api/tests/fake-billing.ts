import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type {
  BillingProvider,
  CheckoutInput,
  NormalizedEvent,
  ParsedWebhook,
} from '../src/modules/billing/providers/types';

type Json = Record<string, unknown>;

/**
 * The payment provider used by the tests: no network, everything recorded. Its webhook body is
 * simple JSON: { id, type, created_at (unix seconds), data: <the event in the app's own words> }.
 */
export class FakeBillingProvider implements BillingProvider {
  readonly name = 'fake' as const;
  readonly signatureHeader = 'x-fake-signature';
  calls: Array<{ method: string; args: unknown[] }> = [];
  failNext: string | null = null;

  reset() {
    this.calls = [];
    this.failNext = null;
  }

  callsTo(method: string) {
    return this.calls.filter((c) => c.method === method);
  }

  private record(method: string, ...args: unknown[]) {
    this.calls.push({ method, args });
    if (this.failNext === method) {
      this.failNext = null;
      throw new Error('fake provider failure');
    }
  }

  async createCustomer() {
    this.record('createCustomer');
    return { customerId: `cus_${randomUUID().slice(0, 8)}` };
  }

  async createSubscription(input: CheckoutInput) {
    this.record('createSubscription', input);
    const providerSubscriptionId = `sub_${randomUUID().slice(0, 8)}`;
    return { providerSubscriptionId, checkoutUrl: `https://pay.example.test/${providerSubscriptionId}` };
  }

  async cancelSubscription(id: string, options: { atPeriodEnd: boolean }) {
    this.record('cancelSubscription', id, options);
  }

  async resumeSubscription(id: string) {
    this.record('resumeSubscription', id);
  }

  async fetchSubscription(id: string) {
    this.record('fetchSubscription', id);
    return { providerSubscriptionId: id, status: 'active' as const, currentPeriodStart: null, currentPeriodEnd: null };
  }

  parseWebhook(_headers: IncomingHttpHeaders, body: unknown): ParsedWebhook | null {
    const b = body as Json | null;
    if (!b || typeof b.id !== 'string' || typeof b.type !== 'string' || typeof b.data !== 'object') return null;
    const d = b.data as Json;
    const date = (v: unknown) => (typeof v === 'string' ? new Date(v) : null);
    const occurredAt = new Date((b.created_at as number) * 1000);
    const sub = d.providerSubscriptionId as string;
    let event: NormalizedEvent = { kind: 'ignored' };
    if (d.kind === 'payment_succeeded') {
      event = {
        kind: 'payment_succeeded',
        providerSubscriptionId: sub,
        paymentId: d.paymentId as string,
        amountPaise: d.amountPaise as number,
        currency: 'INR',
        invoiceRef: (d.invoiceRef as string) ?? null,
        paidAt: date(d.paidAt) ?? occurredAt,
        periodStart: date(d.periodStart),
        periodEnd: date(d.periodEnd),
      };
    } else if (d.kind === 'payment_failed') {
      event = {
        kind: 'payment_failed',
        providerSubscriptionId: sub,
        paymentId: (d.paymentId as string) ?? null,
        amountPaise: (d.amountPaise as number) ?? null,
        currency: 'INR',
        failureReason: (d.failureReason as string) ?? null,
      };
    } else if (d.kind === 'subscription_updated') {
      event = {
        kind: 'subscription_updated',
        providerSubscriptionId: sub,
        status: d.status as 'pending' | 'active' | 'past_due' | 'canceled',
        periodStart: date(d.periodStart),
        periodEnd: date(d.periodEnd),
      };
    } else if (d.kind === 'subscription_cancelled') {
      event = { kind: 'subscription_cancelled', providerSubscriptionId: sub, endedAt: date(d.endedAt) };
    }
    return { eventId: b.id, type: b.type, occurredAt, event };
  }
}
