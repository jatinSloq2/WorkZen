import type { IncomingHttpHeaders } from 'node:http';
import { AppError } from '../../../lib/errors';
import { logger } from '../../../lib/logger';
import type {
  BillingProvider,
  CheckoutInput,
  CheckoutResult,
  CustomerInput,
  NormalizedEvent,
  ParsedWebhook,
  ProviderSubscriptionState,
} from './types';

const API = 'https://api.razorpay.com/v1';
/** Razorpay needs a number of billing cycles up front. 120 monthly cycles is ten years. */
const TOTAL_CYCLES = 120;
const TIMEOUT_MS = 15_000;

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;
const asString = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const asUnixDate = (v: unknown): Date | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? new Date(v * 1000) : null;

function headerValue(headers: IncomingHttpHeaders, name: string): string | null {
  const v = headers[name];
  return asString(Array.isArray(v) ? v[0] : v);
}

/** Razorpay's subscription statuses, in the app's four words. Unknown ones are left alone. */
function mapStatus(status: unknown): 'pending' | 'active' | 'past_due' | 'canceled' | null {
  switch (status) {
    case 'created':
    case 'authenticated':
      return 'pending';
    case 'active':
      return 'active';
    case 'pending': // a charge failed and Razorpay is retrying
    case 'halted': // retries ran out
      return 'past_due';
    case 'cancelled':
    case 'completed':
    case 'expired':
      return 'canceled';
    default:
      return null;
  }
}

/**
 * Turns a verified Razorpay webhook body into an app event. Pure, so it is unit tested with sample
 * payloads. The event id is the x-razorpay-event-id header; the timestamp is the body's created_at.
 * Unknown events become `ignored` (they are stored and answered with 200).
 */
export function parseRazorpayWebhook(headers: IncomingHttpHeaders, body: unknown): ParsedWebhook | null {
  const root = asObject(body);
  const type = asString(root?.event);
  const eventId = headerValue(headers, 'x-razorpay-event-id');
  if (!root || !type || !eventId) return null;

  const occurredAt = asUnixDate(root.created_at) ?? new Date();
  const payload = asObject(root.payload);
  const subscription = asObject(asObject(payload?.subscription)?.entity);
  const payment = asObject(asObject(payload?.payment)?.entity);
  const subscriptionId = asString(subscription?.id);
  const periodStart = asUnixDate(subscription?.current_start);
  const periodEnd = asUnixDate(subscription?.current_end);

  const done = (event: NormalizedEvent): ParsedWebhook => ({ eventId, type, occurredAt, event });
  const ignored = done({ kind: 'ignored' });
  if (!subscriptionId) return ignored;

  switch (type) {
    case 'subscription.charged': {
      const paymentId = asString(payment?.id);
      const amount = payment?.amount;
      if (!paymentId || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) {
        return ignored;
      }
      return done({
        kind: 'payment_succeeded',
        providerSubscriptionId: subscriptionId,
        paymentId,
        amountPaise: amount,
        currency: asString(payment?.currency) ?? 'INR',
        invoiceRef: asString(payment?.invoice_id),
        paidAt: asUnixDate(payment?.created_at) ?? occurredAt,
        periodStart,
        periodEnd,
      });
    }
    case 'subscription.pending':
    case 'subscription.halted': {
      const amount = payment?.amount;
      return done({
        kind: 'payment_failed',
        providerSubscriptionId: subscriptionId,
        paymentId: asString(payment?.id),
        amountPaise: typeof amount === 'number' && Number.isSafeInteger(amount) ? amount : null,
        currency: asString(payment?.currency) ?? 'INR',
        failureReason:
          asString(payment?.error_description) ??
          (type === 'subscription.halted'
            ? 'The provider stopped retrying the charge'
            : 'The charge failed and will be retried'),
      });
    }
    case 'subscription.activated':
    case 'subscription.updated':
    case 'subscription.authenticated': {
      const status = mapStatus(subscription?.status);
      if (!status) return ignored;
      return done({
        kind: 'subscription_updated',
        providerSubscriptionId: subscriptionId,
        status,
        periodStart,
        periodEnd,
      });
    }
    case 'subscription.cancelled':
    case 'subscription.completed':
      return done({
        kind: 'subscription_cancelled',
        providerSubscriptionId: subscriptionId,
        endedAt: asUnixDate(subscription?.ended_at),
      });
    default:
      return ignored;
  }
}

/** Razorpay over plain HTTPS. Small on purpose: four calls and a webhook reader. */
export class RazorpayProvider implements BillingProvider {
  readonly name = 'razorpay' as const;
  readonly signatureHeader = 'x-razorpay-signature';
  private readonly authorization: string;

  constructor(keys: { keyId: string; keySecret: string }) {
    this.authorization = `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`;
  }

  /** The keys never leave this class and are never logged. Only the status and Razorpay's message are. */
  private async call(method: 'GET' | 'POST', path: string, body?: Json): Promise<Json> {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: this.authorization,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      logger.error({ path, reason: err instanceof Error ? err.name : 'unknown' }, 'Razorpay unreachable');
      throw providerError();
    }
    const json = asObject(await res.json().catch(() => null)) ?? {};
    if (!res.ok) {
      logger.warn(
        { path, status: res.status, description: asString(asObject(json.error)?.description) },
        'Razorpay refused a request',
      );
      throw providerError();
    }
    return json;
  }

  async createCustomer(input: CustomerInput) {
    const json = await this.call('POST', '/customers', {
      name: input.contactName,
      email: input.contactEmail,
      fail_existing: '0',
      notes: { organization_id: input.organizationId, organization: input.organizationName },
    });
    const customerId = asString(json.id);
    if (!customerId) throw providerError();
    return { customerId };
  }

  async createSubscription(input: CheckoutInput): Promise<CheckoutResult> {
    if (!input.plan.providerPlanId) {
      throw new AppError(
        409,
        'BILLING_PLAN_UNAVAILABLE',
        'This plan cannot be bought yet. Contact us to switch plans',
      );
    }
    const json = await this.call('POST', '/subscriptions', {
      plan_id: input.plan.providerPlanId,
      total_count: TOTAL_CYCLES,
      quantity: 1,
      customer_notify: 1,
      // For people reading the dashboard. Never trusted: webhooks are matched by subscription id.
      notes: { organization_id: input.organizationId, plan_code: input.plan.code },
    });
    const providerSubscriptionId = asString(json.id);
    const checkoutUrl = asString(json.short_url);
    if (!providerSubscriptionId || !checkoutUrl) throw providerError();
    return { providerSubscriptionId, checkoutUrl };
  }

  async cancelSubscription(providerSubscriptionId: string, options: { atPeriodEnd: boolean }) {
    await this.call('POST', `/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`, {
      cancel_at_cycle_end: options.atPeriodEnd ? 1 : 0,
    });
  }

  /**
   * Razorpay documents that a cancelled subscription cannot be reactivated, and does not document
   * a way to undo a cancellation scheduled for the end of the cycle. So this does not pretend to.
   */
  resumeSubscription(): Promise<void> {
    return Promise.reject(
      new AppError(
        409,
        'BILLING_RESUME_UNSUPPORTED',
        'Your payment provider cannot undo a scheduled cancellation. Pick a plan again once the period ends',
      ),
    );
  }

  async fetchSubscription(providerSubscriptionId: string): Promise<ProviderSubscriptionState> {
    const json = await this.call('GET', `/subscriptions/${encodeURIComponent(providerSubscriptionId)}`);
    return {
      providerSubscriptionId,
      status: mapStatus(json.status) ?? 'pending',
      currentPeriodStart: asUnixDate(json.current_start),
      currentPeriodEnd: asUnixDate(json.current_end),
    };
  }

  parseWebhook(headers: IncomingHttpHeaders, body: unknown) {
    return parseRazorpayWebhook(headers, body);
  }
}

const providerError = () =>
  new AppError(
    502,
    'BILLING_PROVIDER_ERROR',
    'The payment provider could not complete that. Nothing was charged. Try again in a moment',
  );
